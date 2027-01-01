use super::*;
use catalog::{Catalog, TOP};
use std::time::{Duration, Instant};
use tempfile::TempDir;

struct Fixture {
    _dir: TempDir,
    root: PathBuf,
    private: PathBuf,
}
impl Fixture {
    fn new() -> Self {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("资料");
        let private = root.join("data");
        fs::create_dir_all(&private).unwrap();
        fs::write(private.join("secret"), "excluded").unwrap();
        let private = fs::canonicalize(private).unwrap();
        Self {
            _dir: tmp,
            root,
            private,
        }
    }
    fn choose(&self) -> Root {
        Root::choose(&self.root, &self.private).unwrap()
    }
    fn open(&self) -> Catalog {
        Catalog::open(&self.private, &self.private, Some(self.choose())).unwrap()
    }
}
fn drain(tree: &mut Catalog) {
    for _ in 0..10000 {
        if !tree.pending().unwrap() {
            return;
        }
        tree.step().unwrap();
    }
    panic!("scan did not converge")
}
fn page(tree: &mut Catalog, id: i64) -> Value {
    tree.page(id, 0, "").unwrap();
    drain(tree);
    tree.page(id, 0, "").unwrap()
}
fn find(v: &Value, name: &str) -> i64 {
    v["rows"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["name"] == name)
        .unwrap_or_else(|| panic!("missing {name}"))
        .get("id")
        .unwrap()
        .as_i64()
        .unwrap()
}
#[test]
fn pages_are_lazy_and_private_and_cache_is_disposable() {
    let f = Fixture::new();
    let sub = f.root.join("专题");
    fs::create_dir(&sub).unwrap();
    fs::write(sub.join("target.PDF"), "contents must stay on disk").unwrap();
    for i in 0..205 {
        fs::write(f.root.join(format!("a{i:03}.txt")), []).unwrap()
    }
    let mut c = f.open();
    let first = page(&mut c, TOP);
    assert_eq!(first["rows"].as_array().unwrap().len(), 80);
    assert_eq!(first["more"], true);
    assert_eq!(c.stats().unwrap(), (206, 1, 0));
    let second = c
        .page(TOP, first["rows"][79]["id"].as_i64().unwrap(), "")
        .unwrap();
    let third = c
        .page(TOP, second["rows"][79]["id"].as_i64().unwrap(), "")
        .unwrap();
    assert_eq!(second["rows"][0]["name"], "a079.txt");
    assert_eq!(third["rows"].as_array().unwrap().len(), 46);
    assert_eq!(third["more"], false);
    assert_eq!(c.page(TOP, 0, "pdf").unwrap()["rows"], json!([]));
    let dir = find(&first, "专题");
    let target = find(&page(&mut c, dir), "target.PDF");
    let node = id();
    let pin = c.pin(target, &node).unwrap();
    assert_eq!(pin["path"], "专题/target.PDF");
    assert!(!pin.to_string().contains("contents"));
    assert!(!pin
        .to_string()
        .contains(&f.root.to_string_lossy().to_string()));
    c.clear().unwrap();
    assert_eq!(c.stats().unwrap().0, 0);
    assert_eq!(c.links().unwrap()[0]["node"], node);
    let restored = c.locate(&node).unwrap();
    assert_ne!(restored, dir);
    assert!(find(&page(&mut c, restored), "target.PDF") > target);
}
#[test]
fn index_recovers_after_a_gap_and_a_pause() {
    let f = Fixture::new();
    let dir = f.root.join("A").join("B");
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("needle.md"), "sample").unwrap();
    let mut c = f.open();
    c.set_mode("index").unwrap();
    c.reconcile().unwrap();
    drain(&mut c);
    assert_eq!(c.stats().unwrap().0, 3);
    let hit = c.page(TOP, 0, "NEEDLE").unwrap();
    assert_eq!(hit["rows"][0]["where"], "A/B");
    let node = id();
    c.pin(find(&hit, "needle.md"), &node).unwrap();
    c.pause().unwrap();
    drop(c);
    fs::remove_file(dir.join("needle.md")).unwrap();
    let mut c = Catalog::open(&f.private, &f.private, None).unwrap();
    assert_eq!(c.mode, "paused");
    c.check_links(None).unwrap();
    assert_eq!(c.links().unwrap()[0]["state"], "missing");
    c.set_mode("index").unwrap();
    let mut overflow = watch::Changes::default();
    overflow.overflow();
    c.apply(&overflow).unwrap();
    drain(&mut c);
    assert_eq!(c.stats().unwrap().0, 2);
    fs::remove_dir_all(f.root.join("A")).unwrap();
    c.apply(&overflow).unwrap();
    drain(&mut c);
    assert_eq!(c.stats().unwrap().0, 0);
    assert_eq!(c.links().unwrap()[0]["node"], node)
}
#[test]
fn scope_and_handle_guards_reject_input_paths_and_redirects() {
    let f = Fixture::new();
    let root = f.choose();
    assert!(Root::choose(&f.private, &f.private).is_err());
    assert!(root.entry(FsPath::new(r"..\secret")).is_err());
    assert!(root.entry(&f.private).is_err());
    assert!(root.entry(FsPath::new("data/secret")).is_err());
    assert!(root.entry(FsPath::new("a:ads")).is_err());
    assert!(serde_json::from_value::<Request>(
        json!({"op":"connect","english":false,"path":"C:\\"})
    )
    .is_err());
    assert!(serde_json::from_value::<Request>(json!({"op":"state","folder":"C:/"})).is_err());
    let hub = Hub::new(&f.private, None).unwrap();
    assert_ne!(hub.scope("personal", "one"), hub.scope("personal", "two"));
    let account = Hub::new(&f.private, Some(("profile", now() + 10000))).unwrap();
    assert_ne!(
        hub.scope("personal", "one"),
        account.scope("personal", "one")
    );
    fs::rename(&f.root, f.root.with_file_name("moved")).unwrap();
    fs::create_dir(&f.root).unwrap();
    assert!(root.verify(false).is_err());
}
#[test]
fn an_unreadable_replacement_cannot_be_enumerated_under_a_cached_id() {
    let f = Fixture::new();
    let sub = f.root.join("sub");
    fs::create_dir(&sub).unwrap();
    let mut c = f.open();
    let dir = find(&page(&mut c, TOP), "sub");
    fs::rename(&sub, f.root.join("old")).unwrap();
    fs::create_dir(&sub).unwrap();
    fs::write(sub.join("unrelated.txt"), []).unwrap();
    let denied = page(&mut c, dir);
    assert_eq!(denied["denied"], true);
    assert_eq!(denied["rows"], json!([]));
}
async fn state(h: &Arc<Hub>, scope: &str, folder: i64) -> Value {
    h.call(
        scope.to_owned(),
        None,
        Request::State {
            folder: Some(folder),
            after: None,
            query: None,
        },
    )
    .await
    .unwrap()
}
async fn until(h: &Arc<Hub>, scope: &str, folder: i64, done: impl Fn(&Value) -> bool) -> Value {
    let end = Instant::now() + Duration::from_secs(6);
    loop {
        let v = state(h, scope, folder).await;
        if done(&v) {
            return v;
        }
        assert!(Instant::now() < end, "condition timed out: {v}");
        tokio::time::sleep(Duration::from_millis(40)).await;
    }
}
#[tokio::test]
async fn real_watcher_follows_renames_and_does_not_rebind_a_replacement() {
    let f = Fixture::new();
    let old = f.root.join("old");
    fs::create_dir(&old).unwrap();
    fs::write(old.join("memo.txt"), "before").unwrap();
    let hub = Arc::new(Hub::new(&f.private, None).unwrap());
    let scope = &hub.scope("personal", "view");
    let root = hub
        .call(
            scope.clone(),
            Some(f.choose()),
            Request::Connect { english: false },
        )
        .await
        .unwrap();
    assert_eq!(root["watching"], true);
    let token = root["token"].as_str().unwrap().to_string();
    let v = until(&hub, scope, TOP, |v| v["working"] == false).await;
    let dir = find(&v["page"], "old");
    let v = until(&hub, scope, dir, |v| v["working"] == false).await;
    let item = find(&v["page"], "memo.txt");
    let node = id();
    hub.call(
        scope.clone(),
        None,
        Request::Pin {
            token: token.clone(),
            item,
            node: node.clone(),
        },
    )
    .await
    .unwrap();
    let last = state(&hub, scope, dir).await;
    let wait = hub.call(
        scope.clone(),
        None,
        Request::Wait {
            token: token.clone(),
            since: last["revision"].as_u64().unwrap(),
        },
    );
    let new = f.root.join("新位置");
    fs::rename(&old, &new).unwrap();
    assert_eq!(
        tokio::time::timeout(Duration::from_secs(4), wait)
            .await
            .unwrap()
            .unwrap()["changed"],
        true
    );
    let v = until(&hub, scope, dir, |v| v["links"][0]["state"] == "moved").await;
    assert_eq!(v["links"][0]["path"], "新位置/memo.txt");
    assert_eq!(v["page"]["folder"], dir);
    fs::rename(new.join("memo.txt"), new.join("draft.txt")).unwrap();
    until(&hub, scope, dir, |v| {
        v["links"][0]["path"] == "新位置/draft.txt"
    })
    .await;
    fs::remove_file(new.join("draft.txt")).unwrap();
    until(&hub, scope, dir, |v| v["links"][0]["state"] == "missing").await;
    fs::write(new.join("draft.txt"), "unrelated").unwrap();
    until(&hub, scope, dir, |v| v["links"][0]["state"] == "replaced").await;
    assert!(hub
        .call(
            scope.clone(),
            None,
            Request::Disconnect {
                token: "stale".into()
            }
        )
        .await
        .is_err());
    hub.call(scope.clone(), None, Request::Disconnect { token })
        .await
        .unwrap();
    assert_eq!(state(&hub, scope, TOP).await["connected"], false);
    assert_eq!(
        fs::read_to_string(new.join("draft.txt")).unwrap(),
        "unrelated"
    );
    assert!(!f.private.join("folder-cache").join(scope).exists());
    hub.close();
    assert!(hub
        .call(
            scope.clone(),
            None,
            Request::State {
                folder: None,
                after: None,
                query: None
            }
        )
        .await
        .is_err());
}

#[test]
fn only_explicit_replacement_can_exchange_a_link_and_links_survive_clear() {
    let f = Fixture::new();
    fs::write(f.root.join("drop.md"), "one").unwrap();
    fs::write(f.root.join("new.txt"), "two").unwrap();
    fs::write(f.root.join("a_b%^.txt"), "three").unwrap();
    let mut c = f.open();
    let rows = page(&mut c, TOP);
    let root = id();
    let source = id();
    assert!(c.pin(TOP, &root).unwrap()["folder"].as_bool().unwrap());
    c.pin(find(&rows, "drop.md"), &source).unwrap();
    assert_eq!(c.page(TOP, 0, "_%").unwrap()["rows"], json!([]));
    assert_eq!(
        c.page(TOP, 0, "_B%^").unwrap()["rows"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    fs::remove_file(f.root.join("drop.md")).unwrap();
    c.check_links(None).unwrap();
    assert!(c.rebind(TOP, &source).is_err());
    assert!(c.rebind(find(&rows, "drop.md"), &source).is_err());
    assert!(c
        .links()
        .unwrap()
        .as_array()
        .unwrap()
        .iter()
        .any(|l| l["node"] == source && l["state"] == "missing"));
    c.rebind(find(&rows, "new.txt"), &source).unwrap();
    c.clear().unwrap();
    c.check_links(None).unwrap();
    let links = c.links().unwrap();
    assert!(links
        .as_array()
        .unwrap()
        .iter()
        .any(|l| l["node"] == source && l["path"] == "new.txt" && l["state"] == "current"));
    assert_eq!(links.as_array().unwrap().len(), 2);
}

#[test]
fn notification_flood_reconciles_only_open_folders_and_index_resumes() {
    let f = Fixture::new();
    for name in ["a", "b"] {
        fs::create_dir(f.root.join(name)).unwrap();
        for j in 0..250 {
            fs::write(f.root.join(name).join(format!("{j}.txt")), []).unwrap()
        }
    }
    let mut c = f.open();
    let dir = find(&page(&mut c, TOP), "a");
    page(&mut c, dir);
    assert_eq!(c.stats().unwrap().0, 252);
    for j in 0..20 {
        fs::remove_file(f.root.join("a").join(format!("{j}.txt"))).unwrap()
    }
    fs::write(f.root.join("a/new.log"), "fixture").unwrap();
    let mut gap = watch::Changes::default();
    gap.overflow();
    c.apply(&gap).unwrap();
    drain(&mut c);
    assert_eq!(c.stats().unwrap().0, 233);
    c.set_mode("index").unwrap();
    c.reconcile().unwrap();
    drain(&mut c);
    assert_eq!(c.stats().unwrap().0, 483);
    c.pause().unwrap();
    fs::rename(f.root.join("b"), f.root.join("other")).unwrap();
    c.apply(&gap).unwrap();
    drain(&mut c);
    assert_eq!(c.stats().unwrap().0, 233);
    c.set_mode("index").unwrap();
    c.reconcile().unwrap();
    drain(&mut c);
    assert_eq!(c.stats().unwrap().0, 483);
}
#[tokio::test]
async fn inaccessible_root_does_not_silently_authorize_a_different_directory() {
    let f = Fixture::new();
    fs::write(f.root.join("old.txt"), "one").unwrap();
    let outside = tempfile::tempdir().unwrap();
    let hub = Arc::new(Hub::new(outside.path(), None).unwrap());
    let scope = &hub.scope("personal", "one");
    let root = Root::choose(&f.root, &hub.private).unwrap();
    let r = hub
        .call(
            scope.clone(),
            Some(root),
            Request::Connect { english: false },
        )
        .await
        .unwrap();
    let token = r["token"].as_str().unwrap().to_owned();
    let ready = until(&hub, scope, TOP, |v| v["working"] == false).await;
    let item = find(&ready["page"], "old.txt");
    hub.call(
        scope.clone(),
        None,
        Request::Pin {
            node: id(),
            item,
            token: token.clone(),
        },
    )
    .await
    .unwrap();
    let moved = f.root.with_file_name("detached");
    fs::rename(&f.root, &moved).unwrap();
    fs::create_dir(&f.root).unwrap();
    fs::write(f.root.join("secret.txt"), "private").unwrap();
    let offline = state(&hub, scope, TOP).await;
    assert_eq!(offline["online"], false);
    assert!(offline["page"].is_null());
    hub.call(
        scope.clone(),
        None,
        Request::Refresh {
            token: token.clone(),
        },
    )
    .await
    .unwrap();
    assert_eq!(state(&hub, scope, TOP).await["online"], false);
    fs::rename(&f.root, f.root.with_file_name("other")).unwrap();
    fs::rename(&moved, &f.root).unwrap();
    hub.call(
        scope.clone(),
        None,
        Request::Refresh {
            token: token.clone(),
        },
    )
    .await
    .unwrap();
    let again = until(&hub, scope, TOP, |v| v["working"] == false).await;
    assert_eq!(again["online"], true);
    assert_eq!(again["links"][0]["state"], "current");
    assert!(!again.to_string().contains("secret"));
    hub.close();
}

#[test]
fn enumeration_makes_progress_under_constant_writes() {
    let f = Fixture::new();
    let hot = f.root.join("000-hot.txt");
    fs::write(&hot, "start").unwrap();
    for n in 0..1100 {
        fs::write(f.root.join(format!("event-{n}")), []).unwrap()
    }
    let mut c = f.open();
    let mut changes = watch::Changes::default();
    changes.dirty.insert(PathBuf::from("000-hot.txt"));
    for pass in 0..2 {
        c.reconcile().unwrap();
        for n in 0..12 {
            c.step().unwrap();
            fs::write(&hot, vec![0u8; pass * 12 + n + 1]).unwrap();
            c.apply(&changes).unwrap();
            if !c.pending().unwrap() {
                break;
            }
        }
        assert!(
            !c.pending().unwrap(),
            "continuous writes cannot keep resetting the listing"
        );
        assert_eq!(c.stats().unwrap().0, 1101);
        assert_eq!(
            c.page(TOP, 0, "000-hot").unwrap()["rows"][0]["size"],
            fs::metadata(&hot).unwrap().len()
        );
    }
}
