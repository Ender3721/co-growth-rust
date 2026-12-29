use super::*;
use sha2::{Digest, Sha256};
use std::{fs, thread};

struct Room {
    _temp: tempfile::TempDir,
    bridge: Bridge,
    owner: Active,
    binding: Id,
    view: Id,
    token: String,
}

impl Room {
    fn new(write: bool) -> Self {
        let temp = tempfile::tempdir().unwrap();
        let (accounts, secret) = Accounts::open(temp.path().to_path_buf()).unwrap();
        let owner = accounts
            .authorized(format!("Bearer {secret}").as_bytes(), false)
            .unwrap();
        let view = Store::authorized(&owner.db.lock().unwrap(), "personal")
            .unwrap()
            .new_canvas("Team")
            .unwrap()
            .id;
        let bridge = Bridge {
            accounts,
            root: Some(temp.path().join("rooms")),
            port: 5678,
            current: Mutex::new(None),
            revision: watch::channel(1).0,
        };
        let mut room = Self {
            _temp: temp,
            bridge,
            owner,
            binding: String::new(),
            view,
            token: String::new(),
        };
        room.connect(write);
        room
    }
    fn connect(&mut self, write: bool) {
        let key = "a".repeat(64);
        let dir = self.bridge.root.as_ref().unwrap().join(&key);
        fs::create_dir_all(&dir).unwrap();
        self.binding = id();
        self.token = format!("{:x}", Sha256::digest(self.binding.as_bytes()));
        let proof = format!("{:x}", Sha256::digest(self.token.as_bytes()));
        let request = json!({"binding_id":self.binding,"workspace":self._temp.path(),"proof":proof,
                           "expires":now()+600_000,"dedicated":false});
        fs::write(dir.join("request.json"), request.to_string()).unwrap();
        let pending = self.bridge.owner(&self.owner, None, true).unwrap();
        assert_eq!(pending["pending"][0]["binding_id"], self.binding);
        assert!(!pending.to_string().contains(&proof));
        let control = Control::Connect {
            key,
            binding_id: self.binding.clone(),
            space: "personal".into(),
            view: self.view.clone(),
            write,
        };
        let status = self.bridge.owner(&self.owner, Some(control), true).unwrap();
        assert_eq!(status["current"]["write"], write);
        assert!(!dir.join("request.json").exists());
        let ready = fs::read_to_string(dir.join("ready.json")).unwrap();
        assert!(!ready.contains(&proof) && !ready.contains(&self.token));
    }
    fn call(&self, op: Value) -> Result<Value> {
        self.bridge.agent(
            &self.token,
            &Call {
                binding_id: self.binding.clone(),
                operation: serde_json::from_value(op)?,
            },
        )
    }
    fn read(&self) -> Value {
        self.call(json!({"action":"messages","after":0,"limit":50}))
            .unwrap()
    }
    fn edit(&self, version: u64, change: Value) -> Result<Value> {
        self.call(
            json!({"action":"edit","expected_version":version,"request_id":id(),"change":change}),
        )
    }
}

fn message(event: &str, sender: &str) -> Value {
    json!({"action":"post","message":{"event_id":event,"text":"请检查待办项","sender":sender,"kind":"question"}})
}

#[test]
fn owner_only_access_revocation_and_switch() {
    let mut r = Room::new(false);
    let old = Call {
        binding_id: r.binding.clone(),
        operation: Operation::Status {},
    };
    assert!(matches!(
        r.bridge.agent(&"0".repeat(64), &old),
        Err(Error::Forbidden)
    ));
    assert!(matches!(
        r.call(message("1", "test")),
        Err(Error::Forbidden)
    ));
    assert!(matches!(
        r.edit(1, json!({"action":"newCard","title":"Title","content":""})),
        Err(Error::Forbidden)
    ));
    let reply = Control::Reply {
        binding_id: r.binding.clone(),
        message: serde_json::from_value(message("1", "我")["message"].clone()).unwrap(),
    };
    r.bridge.owner(&r.owner, Some(reply), false).unwrap();
    assert_eq!(r.read()["messages"][0]["sender"], "我");
    r.bridge
        .owner(
            &r.owner,
            Some(Control::Disconnect {
                binding_id: r.binding.clone(),
            }),
            false,
        )
        .unwrap();
    assert!(matches!(
        r.bridge.agent(&r.token, &old),
        Err(Error::Forbidden)
    ));
    let old_token = r.token.clone();
    r.connect(true);
    assert!(matches!(
        r.bridge.agent(&r.token, &old),
        Err(Error::Forbidden)
    ));
    assert!(matches!(
        r.bridge.agent(
            &old_token,
            &Call {
                binding_id: r.binding.clone(),
                operation: Operation::Status {}
            }
        ),
        Err(Error::Forbidden)
    ));
    assert!(r.call(message("fake", "Me")).is_err());
    r.bridge.accounts.switch(&r.owner, None).unwrap();
    assert!(matches!(
        r.call(json!({"action":"canvas"})),
        Err(Error::Forbidden)
    ));
    assert!(matches!(
        r.call(message("2", "test")),
        Err(Error::Forbidden)
    ));
}

#[test]
fn simultaneous_retries_are_exactly_once_and_incremental() {
    let r = Room::new(true);
    let post = message("same", "First");
    thread::scope(|s| {
        let handles: Vec<_> = (0..12)
            .map(|_| s.spawn(|| r.call(post.clone()).unwrap()))
            .collect();
        let expected = r.call(post.clone()).unwrap();
        for h in handles {
            assert_eq!(h.join().unwrap(), expected);
        }
    });
    let mut changed = post.clone();
    changed["message"]["text"] = json!("不同内容");
    assert!(matches!(r.call(changed), Err(Error::Conflict)));
    let first = r.call(post).unwrap();
    let send = |i| {
        let mut reply = message("same", &format!("Session {i}"));
        reply["message"]["reply_to"] = first["node"].clone();
        r.call(reply).unwrap();
    };
    thread::scope(|s| {
        for i in 0..8 {
            let send = &send;
            s.spawn(move || send(i));
        }
    });
    let feed = r.read();
    assert_eq!(feed["messages"].as_array().unwrap().len(), 9);
    let mut cursor = first["seq"].as_u64().unwrap();
    for i in 1..=4 {
        let chunk = r
            .call(json!({"action":"messages","after":cursor,"limit":2}))
            .unwrap();
        assert_eq!(chunk["messages"][0]["reply_to"], first["node"]);
        assert_eq!(chunk["cursor"], cursor + 2);
        assert_eq!(chunk["more"], i < 4);
        cursor += 2;
    }
    let recent = r
        .call(json!({"action":"messages","recent":true,"after":0,"limit":1}))
        .unwrap();
    assert_eq!(recent["earlier"], true);
    assert_eq!(recent["messages"][0]["seq"], cursor);
    let canvas = r.call(json!({"action":"canvas"})).unwrap();
    assert_eq!(canvas["edges"].as_array().unwrap().len(), 8);
    assert_eq!(canvas["nodes"].as_array().unwrap().len(), 9);
    assert_eq!(
        r.call(json!({"action":"leave"})).unwrap()["disconnected"],
        true
    );
    assert!(r.call(json!({"action":"canvas"})).is_err());
}

#[test]
fn history_keeps_its_place_when_new_messages_arrive() {
    let r = Room::new(true);
    let read = |before| {
        r.bridge
            .owner(
                &r.owner,
                Some(Control::Read {
                    binding_id: r.binding.clone(),
                    before,
                }),
                false,
            )
            .unwrap()
    };
    for i in 0..32 {
        r.call(message(&i.to_string(), "A")).unwrap();
    }
    let recent = read(None);
    assert_eq!(recent["earlier"], true);
    let marker = recent["messages"][0]["seq"].as_u64();
    let earlier = read(marker);
    assert_eq!(earlier["messages"].as_array().unwrap().len(), 2);
    assert_eq!(earlier["earlier"], false);
    r.call(message("new", "B")).unwrap();
    assert_eq!(read(marker)["messages"], earlier["messages"]);
    assert!(r
        .call(json!({"action":"messages","after":0,"before":marker,"limit":50}))
        .is_err());
}

#[test]
fn edits_are_versioned_scoped_and_preserve_authorship() {
    let r = Room::new(true);
    let first = r.call(message("1", "A")).unwrap();
    let v = first["version"].as_u64().unwrap();
    let request = json!({"action":"edit","expected_version":v,"request_id":id(),
        "change":{"action":"newCard","title":"方案","content":"草稿"}});
    let card = r.call(request.clone()).unwrap();
    assert_eq!(card, r.call(request).unwrap());
    let update =
        json!({"action":"updateNode","node":card["node"],"changes":{"content":"正文","x":550}});
    assert!(matches!(r.edit(v, update.clone()), Err(Error::Conflict)));
    r.edit(v + 1, update).unwrap();
    assert!(r
        .edit(
            v + 2,
            json!({"action":"updateNode","node":first["node"],"changes":{"content":"篡改"}})
        )
        .is_err());
    assert!(r
        .edit(
            v + 2,
            json!({"action":"updateNode","node":card["node"],"changes":{"unknown":true}})
        )
        .is_err());
    assert!(r.call(json!({"action":"canvas","view":id()})).is_err());
    r.edit(
        v + 2,
        json!({"action":"connect","source":first["node"],"target":card["node"],"label":"依据"}),
    )
    .unwrap();
    let canvas = r.call(json!({"action":"canvas"})).unwrap();
    assert_eq!(canvas["edges"][0]["label"], "依据");
    assert!(canvas["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .any(|n| n["content"] == "正文" && n["x"] == 550.));
    assert_eq!(r.read()["messages"][0]["text"], "请检查待办项");
    let draft = Draft {
        title: "Team".into(),
        nodes: vec![],
        edges: vec![],
    };
    Store::authorized(&r.owner.db.lock().unwrap(), "personal")
        .unwrap()
        .save(&r.view, v + 3, draft)
        .unwrap();
    assert!(r.read()["messages"].as_array().unwrap().is_empty());
    let mut reply = message("2", "B");
    reply["message"]["reply_to"] = first["node"].clone();
    assert!(matches!(r.call(reply), Err(Error::Missing)));
}

#[test]
fn cannot_attach_another_view_or_use_dedicated_mode_on_the_desktop_library() {
    let r = Room::new(true);
    let mut post = message("1", "test");
    post["message"]["reply_to"] = json!(id());
    assert!(matches!(r.call(post), Err(Error::Missing)));
    assert!(r
        .call(json!({"action":"messages","limit":51,"after":0}))
        .is_err());
    let key = "b".repeat(64);
    let root = r.bridge.root.as_ref().unwrap();
    let dir = root.join(&key);
    fs::create_dir_all(&dir).unwrap();
    let request = json!({"binding_id":id(),"workspace":r._temp.path(),"proof":"a".repeat(64),
                       "expires":now()+600_000,"dedicated":true});
    fs::write(dir.join("request.json"), request.to_string()).unwrap();
    assert!(grant::pending(root).is_empty());
    assert!(matches!(
        Grant::dedicated(root, 9001, &r.owner, r._temp.path(), &key),
        Err(Error::Forbidden)
    ));
    assert_eq!(r.read()["version"], 1);
}
