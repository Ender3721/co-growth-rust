use crate::{
    db::{self, Store},
    model::*,
    service::execute,
};
#[path = "extension_tests.rs"]
mod extensions;
#[path = "project_tests.rs"]
mod projects;
#[path = "storage_tests.rs"]
mod storage;
use rusqlite::Connection;
use serde_json::{json, Value};
fn store(db: &Connection) -> Store<'_> {
    Store::authorized(db, "personal")
        .unwrap()
        .for_session(crate::runtime::Audience::Personal)
}
fn runtime_change(db: &mut Connection, req: Value) -> Result<Value> {
    crate::runtime::control(
        db,
        crate::runtime::Audience::Personal,
        serde_json::from_value(req)?,
    )
}
fn change(db: &mut Connection, op: Value) -> Value {
    let mut req = json!({"operation":op,"revision":store(db).runtime().unwrap()["revision"]});
    let preview = runtime_change(db, req.clone()).unwrap();
    req["confirm"] = preview["token"].clone();
    runtime_change(db, req).unwrap()
}
#[test]
fn login_limits_runtime_and_offline_ui_never_rewrites_wires() {
    use crate::runtime::{self, Audience::*};
    let home = tempfile::tempdir().unwrap();
    let mut db = db::open(&home.path().join("library.sqlite3")).unwrap();
    runtime::attach(&db, home.path()).unwrap();
    let view = |db: &Connection, audience| store(db).for_session(audience).runtime().unwrap();
    let guest = view(&db, Guest);
    assert_eq!(guest["appVersion"], env!("CARGO_PKG_VERSION"));
    assert_eq!(view(&db, Personal)["appVersion"], guest["appVersion"]);
    for id in [
        "device.sync",
        "ai.hosted",
        "online.gateway",
        "friends.chat",
        "knowledge.qa",
        "trace.square",
        "recycle.cloud",
    ] {
        assert!(!guest.to_string().contains(id));
    }
    assert_eq!(guest["network"], json!([]));
    assert_eq!(guest["hideOffline"], false);
    assert_eq!(guest["report"]["bound"]["model"], json!(["ai.local"]));
    assert_eq!(
        view(&db, Account)["network"],
        json!([
            "ai.hosted",
            "friends.chat",
            "knowledge.qa",
            "online.gateway",
            "recycle.cloud",
            "trace.square"
        ])
    );
    assert_eq!(
        view(&db, Personal)["network"],
        json!([
            "ai.hosted",
            "device.sync",
            "friends.chat",
            "knowledge.qa",
            "online.gateway",
            "recycle.cloud",
            "trace.square"
        ])
    );
    let mut cloud =
        json!({"revision":0,"operation":{"op":"connect","slot":"model","id":"ai.hosted"}});
    assert!(runtime::control(
        &mut db,
        Guest,
        serde_json::from_value(cloud.clone()).unwrap()
    )
    .is_err());
    cloud["confirm"] = runtime_change(&mut db, cloud.clone()).unwrap()["token"].clone();
    cloud["outbound"] = json!(true);
    let signed = runtime_change(&mut db, cloud).unwrap();
    assert_eq!(
        signed["network"],
        json!([
            "ai.explain",
            "ai.hosted",
            "device.sync",
            "friends.chat",
            "knowledge.qa",
            "online.gateway",
            "recycle.cloud",
            "trace.square"
        ])
    );
    assert!(signed["enabled"]
        .as_array()
        .unwrap()
        .contains(&json!("canvas.workspace")));
    assert!(store(&db).for_session(Guest).require("ai.explain").is_err());
    let mut req = json!({"revision":1,"operation":{"op":"disable","id":"study.practice"}});
    let guest_edit = |db: &mut Connection, req: Value| {
        runtime::control(db, Guest, serde_json::from_value(req).unwrap()).unwrap()
    };
    req["confirm"] = guest_edit(&mut db, req.clone())["token"].clone();
    let changed = guest_edit(&mut db, req);
    assert!(!changed.to_string().contains("ai.hosted"));
    let expected = view(&db, Personal);
    assert_eq!(expected["report"]["bound"]["model"], json!(["ai.hosted"]));
    runtime::set_visibility(
        &db,
        serde_json::from_value(json!({"hideOffline":true})).unwrap(),
    )
    .unwrap();
    drop(db);
    let reopened = db::open(&home.path().join("account.sqlite3")).unwrap();
    runtime::attach(&reopened, home.path()).unwrap();
    let restored = view(&reopened, Personal);
    assert_eq!(restored["hideOffline"], true);
    assert_eq!(restored["revision"], expected["revision"]);
    assert_eq!(restored["device"], expected["device"]);
}
#[test]
fn selection_is_built_in_for_both_saved_revisions_and_v4_is_kept_for_rollback() {
    use crate::runtime;
    let home = tempfile::tempdir().unwrap();
    let mut old = runtime::catalog().defaults();
    old.installed.insert("canvas.selection".into(), false);
    old.links
        .insert("selection".into(), vec!["canvas.selection".into()]);
    old.installed.insert("canvas.interaction".into(), false);
    old.links.remove("tracesOnline");
    let undo = serde_json::to_string(&old).unwrap();
    old.installed.insert("canvas.interaction".into(), true);
    old.links.remove("selection");
    let saved = serde_json::to_string(&old).unwrap();
    let device = Connection::open(home.path().join("modules.sqlite3")).unwrap();
    device.execute_batch("CREATE TABLE runtime_settings_v4(scope TEXT PRIMARY KEY, revision INTEGER, current TEXT, previous TEXT);").unwrap();
    device
        .execute(
            "INSERT INTO runtime_settings_v4 VALUES('@device',8,?1,?2)",
            [&saved, &undo],
        )
        .unwrap();
    drop(device);

    let mut db = db::open(&home.path().join("library.sqlite3")).unwrap();
    runtime::attach(&db, home.path()).unwrap();
    let state = store(&db).runtime().unwrap();
    assert_eq!(state["revision"], 8);
    assert!(!state.to_string().contains("canvas.selection"));
    assert!(state["catalog"]["slots"].get("selection").is_none());
    assert!(store(&db).require("canvas.workspace").is_ok());
    assert!(store(&db).require("trace.square").is_err());
    change(&mut db, json!({"undo":"device"}));
    assert!(store(&db).require("canvas.interaction").is_err());
    change(&mut db, json!({"op":"enable","id":"canvas.interaction"}));
    assert!(store(&db).require("canvas.workspace").is_ok());
    let legacy: (String, String) = db
        .query_row(
            "SELECT current,previous FROM module_host.runtime_settings_v4",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(legacy, (saved, undo));
}

#[test]
fn version_three_profiles_gain_online_features_once_without_rewiring_or_overwriting_undo() {
    use crate::runtime;
    let home = tempfile::tempdir().unwrap();
    let mut old = runtime::catalog().defaults();
    let online = [
        "online.gateway",
        "friends.chat",
        "knowledge.qa",
        "trace.square",
        "recycle.cloud",
    ];
    old.installed.retain(|id, _| !online.contains(&id.as_str()));
    old.links
        .retain(|slot, _| !online.contains(&runtime::catalog().slots[slot].consumer.as_str()));
    old.links.remove("projectStars");
    let undo = serde_json::to_string(&old).unwrap();
    old.installed.insert("study.practice".into(), false);
    let original = serde_json::to_string(&old).unwrap();
    let device = Connection::open(home.path().join("modules.sqlite3")).unwrap();
    device.execute_batch("CREATE TABLE runtime_settings_v3(scope TEXT PRIMARY KEY, revision INTEGER, current TEXT, previous TEXT);").unwrap();
    device
        .execute(
            "INSERT INTO runtime_settings_v3 VALUES('@device',3,?1,?2)",
            [&original, &undo],
        )
        .unwrap();
    drop(device);

    let mut db = db::open(&home.path().join("library.sqlite3")).unwrap();
    runtime::attach(&db, home.path()).unwrap();
    let state = store(&db).runtime().unwrap();
    assert_eq!(state["revision"], 3);
    assert_eq!(state["undo"], true);
    assert!(!state["report"]["bound"]
        .get("projectStars")
        .is_some_and(|v| v.as_array().is_some_and(|items| !items.is_empty())));
    assert!(store(&db).require("study.practice").is_err());
    for id in online {
        store(&db).require(id).unwrap();
    }
    change(&mut db, json!({"undo":"device"}));
    store(&db).require("study.practice").unwrap();
    store(&db).require("friends.chat").unwrap();
    change(&mut db, json!({"op":"uninstall","id":"friends.chat"}));
    change(
        &mut db,
        json!({"op":"disconnect","slot":"tracesOnline","id":"online.gateway"}),
    );
    drop(db);

    let db = db::open(&home.path().join("other.sqlite3")).unwrap();
    runtime::attach(&db, home.path()).unwrap();
    assert!(store(&db).require("friends.chat").is_err());
    assert!(store(&db).require("trace.square").is_err());
    store(&db).require("knowledge.qa").unwrap();
    let preserved: String = db
        .query_row(
            "SELECT current FROM module_host.runtime_settings_v3",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(preserved, original);
}

#[test]
fn first_change_is_reversible_and_old_preview_cannot_modify_new_config() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let start = store(&db).runtime().unwrap();
    let mut cloud =
        json!({"revision":0,"operation":{"op":"connect","id":"ai.hosted","slot":"model"}});
    let plan = runtime_change(&mut db, cloud.clone()).unwrap();
    assert_eq!(plan["outbound"], true);
    cloud["confirm"] = plan["token"].clone();
    assert!(matches!(
        runtime_change(&mut db, cloud.clone()),
        Err(Error::Rule(_))
    ));
    let after = change(&mut db, json!({"op":"disable","id":"canvas.interaction"}));
    assert_eq!(after["undo"], true);
    assert!(!after["enabled"]
        .as_array()
        .unwrap()
        .contains(&json!("canvas.workspace")));
    cloud["outbound"] = json!(true);
    assert!(matches!(
        runtime_change(&mut db, cloud),
        Err(Error::Conflict)
    ));
    assert_eq!(
        change(&mut db, json!({"undo":"device"}))["device"],
        start["device"]
    );
    let revision = store(&db).runtime().unwrap()["revision"].clone();
    for op in [
        json!({"op":"feature","id":"guide.tasks","enabled":false}),
        json!({"undo":"space"}),
    ] {
        assert!(runtime_change(&mut db, json!({"operation":op,"revision":revision})).is_err());
    }
    assert!(store(&db).require("guide.tasks").is_ok());
}
#[test]
fn confirmed_storage_shutdown_blocks_object_io_preserving_the_library() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let v = new(&mut db, "before");
    let saved = initial(&mut db, &v);
    let mut input = json!({"revision":0,"operation":{"op":"disable","id":"storage.sqlite"}});
    let plan = runtime_change(&mut db, input.clone()).unwrap();
    assert_eq!(plan["stopIO"], true);
    input["confirm"] = plan["token"].clone();
    assert!(matches!(
        runtime_change(&mut db, input.clone()),
        Err(Error::Rule(_))
    ));
    input["stopIo"] = json!(true);
    runtime_change(&mut db, input).unwrap();
    assert!(matches!(
        execute(&mut db, "personal", &id(), command(&saved)),
        Err(Error::Stopped)
    ));
    change(&mut db, json!({"undo":"device"}));
    assert_eq!(saved, read(&db, &v));
}
#[test]
fn dashboard_counts_objects_and_searches_literal_titles_and_card_text() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let view = new(&mut db, "A_100% Study");
    initial(&mut db, &view);
    let library = store(&db);
    let catalog = library.catalog().unwrap();
    assert_eq!(catalog["counts"]["card"], 4);
    assert_eq!(catalog["counts"]["graph"], 1);
    let search = |term: &str| {
        library
            .list(crate::library::Filter {
                q: Some(term.into()),
                ..Default::default()
            })
            .unwrap()["items"]
            .clone()
    };
    assert_eq!(search("正文 D")[0]["kind"], "card");
    assert_eq!(search("100% study")[0]["kind"], "canvas");
    assert_eq!(search("___%"), json!([]));
}

fn new(db: &mut Connection, title: &str) -> String {
    execute(
        db,
        "personal",
        &id(),
        json!({"action":"newCanvas","title":title}),
    )
    .unwrap()["view"]
        .as_str()
        .unwrap()
        .to_string()
}
fn read(db: &Connection, v: &str) -> Value {
    store(db).detail(v).unwrap()
}
fn node(key: &str, x: f64) -> Value {
    json!({"id":key,"type":"note","title":key,"content":format!("正文 {key}"),"x":x,"y":90})
}
fn edge(key: &str, a: &str, b: &str) -> Value {
    json!({"id":key,"source":a,"target":b,"label":"edge","directed":true})
}
fn command(detail: &Value) -> Value {
    json!({"action":"save","view":detail["canvas"]["id"],"version":detail["canvas"]["version"],
    "draft":{"title":detail["canvas"]["title"],"nodes":detail["nodes"],"edges":detail["edges"]}})
}
fn save(db: &mut Connection, v: &str, d: &Value) -> Value {
    execute(db, "personal", &id(), command(d)).unwrap();
    read(db, v)
}
fn initial(db: &mut Connection, v: &str) -> Value {
    let mut d = read(db, v);
    d["nodes"] = json!([
        node("a", 80.),
        node("b", 440.),
        node("c", 800.),
        node("d", 1200.)
    ]);
    d["edges"] = json!([edge("ab", "a", "b"), edge("bc", "b", "c")]);
    save(db, v, &d)
}
fn get<'a>(d: &'a Value, name: &str) -> &'a Value {
    d["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["title"] == name)
        .unwrap()
}
fn edit<'a>(d: &'a mut Value, name: &str) -> &'a mut Value {
    d["nodes"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|v| v["title"] == name)
        .unwrap()
}
fn graph<'a>(d: &'a Value, k: &str) -> &'a str {
    get(d, k)["identity"]["graph"]["id"].as_str().unwrap()
}
fn card<'a>(d: &'a Value, k: &str) -> &'a str {
    get(d, k)["identity"]["card"]["id"].as_str().unwrap()
}
fn place(db: &mut Connection, v: &str, key: &str) -> Value {
    let version = read(db, v)["canvas"]["version"].clone();
    execute(
        db,
        "personal",
        &id(),
        json!({"action":"place","object":key,"view":v,"version":version,"independent":false}),
    )
    .unwrap()
}
fn preview(db: &mut Connection, req: &Value) -> Value {
    execute(
        db,
        "personal",
        &id(),
        json!({"action":"preview","request":req}),
    )
    .unwrap()
}
fn link(db: &mut Connection, req: Value) -> Value {
    let p = preview(db, &req);
    execute(
        db,
        "personal",
        &id(),
        json!({"action":"link","request":req,"token":p["token"]}),
    )
    .unwrap()
}

#[test]
fn relationship_notes_survive_local_copy_reopen_and_edit() {
    let t = tempfile::tempdir().unwrap();
    let path = t.path().join("library.sqlite");
    let mut db = db::open(&path).unwrap();
    let view = new(&mut db, "多条关系");
    let mut draft = read(&db, &view);
    draft["nodes"] = json!([node("a", 80.), node("b", 440.)]);
    draft["edges"] = json!([
        edge("first", "a", "b"),
        edge("second", "a", "b"),
        edge("reply", "b", "a")
    ]);
    for (i, text) in ["指导", "资助", "反馈"].iter().enumerate() {
        draft["edges"][i]["description"] = json!(text);
    }
    save(&mut db, &view, &draft);
    drop(db);
    let mut db = db::open(&path).unwrap();
    let mut loaded = read(&db, &view);
    assert_eq!(loaded["edges"].as_array().unwrap().len(), 3);
    for e in loaded["edges"].as_array_mut().unwrap() {
        match e["id"].as_str().unwrap() {
            "first" => assert_eq!(e["description"], "指导"),
            "second" => {
                assert_eq!(e["description"], "资助");
                e["description"] = json!("材料费");
            }
            "reply" => {
                assert_eq!(e["source"], "b");
                assert_eq!(e["description"], "反馈");
            }
            _ => panic!("unexpected relationship"),
        }
    }
    let changed = save(&mut db, &view, &loaded);
    assert_eq!(loaded["edges"], changed["edges"]);
    let library = store(&db);
    let graph = library.get(graph(&changed, "a")).unwrap();
    let project = library.project_draft(&graph).unwrap();
    let projected = project["edges"].as_array().unwrap();
    assert!(projected.iter().any(|e| e["description"] == "材料费"));
}

#[test]
fn reopen_unstarred_and_retry_once() {
    let t = tempfile::tempdir().unwrap();
    let path = t.path().join("library.sqlite");
    let mut db = db::open(&path).unwrap();
    let v = new(&mut db, "原画布");
    let mut d = initial(&mut db, &v);
    assert_eq!(store(&db).favorites(&v).unwrap()["ids"], json!([]));
    let src = graph(&d, "a").to_owned();
    store(&db).favorite(&src, true).unwrap();
    store(&db).favorite(&src, true).unwrap();
    assert_eq!(store(&db).favorites(&v).unwrap()["ids"], json!([src]));
    d["edges"] = json!([edge("ab", "a", "b")]);
    let key = id();
    let cmd = command(&d);
    let r = execute(&mut db, "personal", &key, cmd.clone()).unwrap();
    assert_eq!(r, execute(&mut db, "personal", &key, cmd.clone()).unwrap());
    assert!(matches!(
        execute(&mut db, "personal", &id(), cmd),
        Err(Error::Conflict)
    ));
    drop(db);
    let db = db::open(&path).unwrap();
    let d = read(&db, &v);
    assert_ne!(graph(&d, "a"), src);
    assert_ne!(graph(&d, "c"), src);
    assert_ne!(graph(&d, "a"), graph(&d, "c"));
    let old = store(&db).object_detail(&src).unwrap();
    assert_eq!(old["favorite"], true);
    assert_eq!(old["locations"], 0);
    assert_eq!(old["successors"].as_array().unwrap().len(), 2);
    assert_eq!(store(&db).favorites(&v).unwrap()["ids"], json!([]));
    for key in ["a", "c"] {
        let target = graph(&d, key);
        let detail = store(&db).object_detail(target).unwrap();
        assert_eq!(detail["favorite"], false);
        assert_eq!(detail["origins"], json!([{"id":src,"version":1}]));
        assert!(old["successors"]
            .as_array()
            .unwrap()
            .iter()
            .any(|g| g["id"] == target && g["sourceVersion"] == 1 && g["version"] == 1));
    }
    let branch = store(&db).object_detail(graph(&d, "c")).unwrap();
    assert_eq!(branch["origins"][0]["id"], src);
    assert_eq!(branch["favorite"], false);
    assert!(branch["title"].as_str().unwrap().contains(" · 分支 "));
    assert!(get(&d, "d")["identity"]["graph"].is_null());
    assert_eq!(
        store(&db).list(Default::default()).unwrap()["items"]
            .as_array()
            .unwrap()
            .len(),
        8
    );
}

#[test]
fn two_canvases_split_keep_position_variant_and_intergraph_wire() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let v = new(&mut db, "甲");
    let other = new(&mut db, "乙");
    let mut d = initial(&mut db, &v);
    let g = graph(&d, "a").to_owned();
    place(&mut db, &other, &g);
    place(&mut db, &other, card(&d, "d"));
    let mut remote = read(&db, &other);
    let b = get(&remote, "b")["id"].clone();
    let c = get(&remote, "c")["id"].clone();
    let last = get(&remote, "d")["id"].clone();
    remote["edges"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":"rel","source":c,"target":last,"role":"relation","directed":false}));
    let remote = save(&mut db, &other, &remote);
    let x = get(&remote, "c")["x"].clone();
    link(
        &mut db,
        json!({"mode":"one","object":card(&d,"b"),"view":other,"placement":b}),
    );
    let mut remote = read(&db, &other);
    edit(&mut remote, "b")["content"] = json!("乙处的独立版本");
    let remote = save(&mut db, &other, &remote);
    let local = card(&remote, "b").to_owned();
    assert_ne!(local, card(&d, "b"));
    assert_eq!(get(&read(&db, &v), "b")["content"], "正文 b");
    d["edges"] = json!([edge("ab", "a", "b")]);
    let d = save(&mut db, &v, &d);
    let d2 = read(&db, &other);
    assert_eq!(get(&d2, "b")["content"], "乙处的独立版本");
    assert_eq!(get(&d2, "c")["id"], c);
    assert_eq!(get(&d2, "c")["x"], x);
    assert_eq!(graph(&d2, "c"), graph(&d, "c"));
    assert_ne!(graph(&d, "c"), g);
    assert_eq!(graph(&d2, "a"), graph(&d, "a"));
    assert_ne!(graph(&d2, "a"), g);
    assert!(d2["edges"]
        .as_array()
        .unwrap()
        .iter()
        .any(|e| e["id"] == "rel"
            && e["source"] == c
            && e["target"] == last
            && e["directed"] == false));
    let req = json!({"mode":"link","object":card(&d,"b")});
    assert_eq!(preview(&mut db, &req)["count"], 1);
    let picked = json!({"mode":"link","object":card(&d,"b"),"base":local,"include":[local]});
    let p = preview(&mut db, &picked);
    assert_eq!(p["count"], 2);
    let mut changed = read(&db, &other);
    edit(&mut changed, "b")["content"] = json!("更新");
    save(&mut db, &other, &changed);
    assert!(matches!(
        execute(
            &mut db,
            "personal",
            &id(),
            json!({"action":"link","request":picked,"token":p["token"]})
        ),
        Err(Error::Conflict)
    ));
    link(&mut db, picked);
    assert_eq!(get(&read(&db, &v), "b")["content"], "更新");
    assert_eq!(store(&db).get(&local).unwrap().content(), "更新");
}

#[test]
fn merge_favorites_scope_history_and_removed_objects() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let v = new(&mut db, "甲");
    let mut d = initial(&mut db, &v);
    d["edges"] = json!([edge("ab", "a", "b")]);
    let mut d = save(&mut db, &v, &d);
    let a = graph(&d, "a").to_owned();
    let c = graph(&d, "c").to_owned();
    for g in [&a, &c] {
        store(&db).favorite(g, true).unwrap();
    }
    d["edges"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":"bc","source":"b","target":"c","mergeTarget":c,"role":"structure"}));
    let mut d = save(&mut db, &v, &d);
    let merged = graph(&d, "a").to_owned();
    assert_eq!(graph(&d, "c"), merged);
    assert_ne!(merged, a);
    assert_ne!(merged, c);
    assert_eq!(store(&db).favorites(&v).unwrap()["ids"], json!([]));
    let result = store(&db).object_detail(&merged).unwrap();
    assert_eq!(result["origins"].as_array().unwrap().len(), 2);
    for key in [&a, &c] {
        let source = store(&db).object_detail(key).unwrap();
        assert_eq!(source["id"], key.as_str());
        assert_eq!(source["favorite"], true);
        assert_eq!(source["successors"][0]["id"], merged);
        assert!(result["origins"]
            .as_array()
            .unwrap()
            .contains(&json!({"id":key,"version":1})));
    }
    let card = card(&d, "d").to_owned();
    d["nodes"]
        .as_array_mut()
        .unwrap()
        .retain(|n| n["title"] != "d");
    save(&mut db, &v, &d);
    assert_eq!(
        store(&db).object_detail(&card).unwrap()["content"],
        "正文 d"
    );
    assert_eq!(store(&db).positions(&card).unwrap().len(), 0);
    let area = execute(
        &mut db,
        "personal",
        &id(),
        json!({"action":"newSpace","title":"隔离"}),
    )
    .unwrap();
    let scope = Store::authorized(&db, area["space"].as_str().unwrap()).unwrap();
    assert!(matches!(scope.resolve(&a), Err(Error::Missing)));
    assert!(matches!(scope.favorite(&card, true), Err(Error::Missing)));
    assert!(matches!(scope.detail(&v), Err(Error::Missing)));
}

#[test]
fn split_rejoin_keeps_shared_placements_and_an_independent_copy() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let a = new(&mut db, "甲");
    let b = new(&mut db, "乙");
    let c = new(&mut db, "丙");
    let mut d = initial(&mut db, &a);
    let source = graph(&d, "a").to_owned();
    place(&mut db, &b, &source);
    let version = read(&db, &c)["canvas"]["version"].clone();
    execute(
        &mut db,
        "personal",
        &id(),
        json!({"action":"place","object":source,
        "view":c,"version":version,"independent":true}),
    )
    .unwrap();
    let independent = read(&db, &c);
    assert_ne!(graph(&independent, "a"), source);
    assert!(store(&db)
        .object_detail(&source)
        .unwrap()
        .get("successors")
        .is_none());
    let linked = read(&db, &b);
    // Undo a cut before saving. No transient split or new history is emitted.
    let bc = d["edges"].as_array_mut().unwrap().pop().unwrap();
    d["edges"].as_array_mut().unwrap().push(bc);
    let mut d = save(&mut db, &a, &d);
    assert_eq!(graph(&d, "a"), source);
    d["edges"] = json!([edge("ab", "a", "b")]);
    let mut split = save(&mut db, &a, &d);
    let left = graph(&split, "a").to_owned();
    let right = graph(&split, "c").to_owned();
    assert_ne!(left, right);
    let mirrored = read(&db, &b);
    for node in ["a", "b", "c"] {
        assert_ne!(graph(&split, node), source);
        assert_eq!(graph(&split, node), graph(&mirrored, node));
        assert_eq!(card(&split, node), card(&d, node));
        assert_eq!(get(&mirrored, node)["id"], get(&linked, node)["id"]);
        assert_eq!(get(&mirrored, node)["x"], get(&linked, node)["x"]);
    }
    assert_eq!(read(&db, &c), independent);
    split["edges"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":"bc","source":"b",
        "target":"c","role":"structure","mergeTarget":right}));
    let joined = save(&mut db, &a, &split);
    let result = graph(&joined, "a");
    assert!(![source.as_str(), left.as_str(), right.as_str()].contains(&result));
    assert_eq!(graph(&read(&db, &b), "c"), result);
    assert_eq!(read(&db, &c), independent);
    assert_eq!(
        store(&db).object_detail(&source).unwrap()["successors"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    for prior in [left, right] {
        assert_eq!(
            store(&db).object_detail(&prior).unwrap()["successors"][0]["id"],
            result
        );
    }
}

#[test]
fn canvas_and_graph_links_can_be_changed_separately() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let v = new(&mut db, "甲");
    let mut d = initial(&mut db, &v);
    let second = place(&mut db, &v, &v)["view"].as_str().unwrap().to_owned();
    let graph_id = graph(&d, "a").to_owned();
    let other = read(&db, &second);
    link(
        &mut db,
        json!({"object":graph_id,"mode":"one","view":second,
        "placement":get(&other,"a")["identity"]["graph"]["placement"]}),
    );
    edit(&mut d, "d")["x"] = json!(1500.);
    d["edges"] = json!([edge("ab", "a", "b")]);
    let d = save(&mut db, &v, &d);
    let other = read(&db, &second);
    assert_eq!(get(&other, "d")["x"], 1500.);
    assert_eq!(graph(&other, "c"), graph(&other, "a"));
    assert_ne!(graph(&d, "c"), graph(&d, "a"));
    link(&mut db, json!({"object":v,"mode":"all"}));
    let mut a = read(&db, &v);
    edit(&mut a, "d")["x"] = json!(1700.);
    save(&mut db, &v, &a);
    assert_eq!(get(&read(&db, &second), "d")["x"], 1500.);
    link(&mut db, json!({"object":v,"mode":"link"}));
    assert_eq!(read(&db, &second)["canvas"]["objectId"], v);
}

#[test]
fn rejoin_is_limited_to_one_placement_and_keeps_copies_and_source() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let v = new(&mut db, "甲");
    let d = initial(&mut db, &v);
    let key = card(&d, "a");
    let gid = graph(&d, "a");
    place(&mut db, &v, gid);
    place(&mut db, &v, gid);
    let board = read(&db, &v);
    let ids: Vec<_> = board["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|n| n["title"] == "a")
        .map(|n| n["id"].clone())
        .collect();
    assert_eq!(ids.len(), 3);
    for pos in &ids[1..] {
        link(
            &mut db,
            json!({"object":key,"mode":"one","view":v,"placement":pos}),
        );
    }
    let by_id = |board: &Value, i: usize| {
        board["nodes"]
            .as_array()
            .unwrap()
            .iter()
            .find(|n| n["id"] == ids[i])
            .unwrap()
            .clone()
    };
    let mut board = read(&db, &v);
    let copy = by_id(&board, 1)["identity"]["card"]["id"].clone();
    let sibling = by_id(&board, 2)["identity"]["card"]["id"].clone();
    assert_ne!(copy, sibling);
    for n in board["nodes"].as_array_mut().unwrap() {
        if n["id"] == ids[1] {
            n["content"] = json!("只留在副本的正文");
        }
    }
    save(&mut db, &v, &board);
    let request = json!({"object":copy,"view":v,"placement":ids[1],"mode":"rejoin"});
    let stale = preview(&mut db, &request);
    assert_eq!(stale["base"], key);
    assert_eq!(stale["choices"][0]["changes"], json!(["正文不同"]));
    assert_eq!(stale["count"], 1);
    assert_eq!(stale["choices"][1]["selected"], false);
    for wrong in [
        json!({"object":copy,"mode":"rejoin","view":v,"placement":ids[0]}),
        json!({"object":copy,"mode":"rejoin","view":v,"placement":ids[1],"base":sibling}),
        json!({"object":key,"mode":"rejoin","view":v,"placement":ids[0]}),
    ] {
        assert!(execute(
            &mut db,
            "personal",
            &id(),
            json!({"action":"preview","request":wrong})
        )
        .is_err());
    }
    let mut board = read(&db, &v);
    for n in board["nodes"].as_array_mut().unwrap() {
        if n["id"] == ids[0] {
            n["content"] = json!("同步的新正文");
        }
    }
    save(&mut db, &v, &board);
    let rev = store(&db).get(key).unwrap().version;
    assert!(matches!(
        execute(
            &mut db,
            "personal",
            &id(),
            json!({"action":"link","request":request,"token":stale["token"]})
        ),
        Err(Error::Conflict)
    ));
    assert_eq!(by_id(&read(&db, &v), 1)["content"], "只留在副本的正文");
    assert_eq!(link(&mut db, request)["count"], 1);
    let after = read(&db, &v);
    assert_eq!(by_id(&after, 1)["identity"]["card"]["id"], key);
    assert_eq!(by_id(&after, 1)["content"], "同步的新正文");
    assert_eq!(by_id(&after, 2)["identity"]["card"]["id"], sibling);
    assert_eq!(by_id(&after, 2)["content"], "正文 a");
    assert_eq!(store(&db).get(key).unwrap().version, rev);
    assert_eq!(
        store(&db).get(copy.as_str().unwrap()).unwrap().content(),
        "只留在副本的正文"
    );
    for i in 0..3 {
        assert_eq!(by_id(&after, i)["identity"]["graph"]["id"], gid);
    }
    link(&mut db, json!({"mode":"all","object":key}));
    assert!(execute(
        &mut db,
        "personal",
        &id(),
        json!({"action":"preview",
        "request":{"object":sibling,"view":v,"placement":ids[2],"mode":"rejoin"}})
    )
    .is_err());
}

#[test]
fn rejoin_graph_and_canvas_leave_the_independent_card_alone() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let v = new(&mut db, "原画布");
    let d = initial(&mut db, &v);
    let second = place(&mut db, &v, &v)["view"].as_str().unwrap().to_owned();
    let other = read(&db, &second);
    let slot = get(&other, "a")["identity"]["graph"]["placement"].clone();
    link(
        &mut db,
        json!({"object":card(&d,"a"),"mode":"one","view":second,"placement":get(&other,"a")["id"]}),
    );
    link(
        &mut db,
        json!({"object":graph(&d,"a"),"mode":"one","view":second,"placement":slot}),
    );
    link(
        &mut db,
        json!({"object":v,"mode":"one","view":second,"placement":second}),
    );
    let other = read(&db, &second);
    let private_card = card(&other, "a");
    assert_ne!(private_card, card(&d, "a"));
    assert_ne!(graph(&other, "a"), graph(&d, "a"));
    assert_ne!(other["canvas"]["objectId"], v);
    link(
        &mut db,
        json!({"object":graph(&other,"a"),"mode":"rejoin","view":second,"placement":slot}),
    );
    let next = read(&db, &second);
    assert_eq!(card(&next, "a"), private_card);
    assert_eq!(graph(&next, "a"), graph(&d, "a"));
    assert_eq!(next["canvas"]["objectId"], other["canvas"]["objectId"]);
    link(
        &mut db,
        json!({"object":other["canvas"]["objectId"],"mode":"rejoin","view":second,"placement":second}),
    );
    let next = read(&db, &second);
    assert_eq!(next["canvas"]["objectId"], v);
    assert_eq!(graph(&next, "a"), graph(&d, "a"));
    assert_eq!(card(&next, "a"), private_card);
}

#[test]
fn all_occurrences_detach_and_relink_and_split_on_same_board() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let v = new(&mut db, "甲");
    let d = initial(&mut db, &v);
    let key = card(&d, "a").to_owned();
    place(&mut db, &v, graph(&d, "a"));
    let result = link(&mut db, json!({"mode":"all","object":key}));
    assert_eq!(result["count"], 2);
    let req = json!({"mode":"link","object":key});
    assert_eq!(preview(&mut db, &req)["count"], 2);
    link(&mut db, req);
    let mut d = read(&db, &v);
    d["edges"]
        .as_array_mut()
        .unwrap()
        .retain(|e| e["id"] != "bc");
    let d = save(&mut db, &v, &d);
    let branches: Vec<_> = d["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|n| n["title"] == "c")
        .collect();
    assert_eq!(branches.len(), 2);
    assert_eq!(
        branches[0]["identity"]["graph"]["id"],
        branches[1]["identity"]["graph"]["id"]
    );
    assert_ne!(
        branches[0]["identity"]["graph"]["placement"],
        branches[1]["identity"]["graph"]["placement"]
    );
    assert_eq!(d["edges"].as_array().unwrap().len(), 2);
}

#[test]
fn library_operations_switch_independently_and_keep_saved_content() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let v = new(&mut db, "最小画布");
    let mut d = initial(&mut db, &v);
    let k = card(&d, "a").to_owned();
    let feature =
        |name: &str, enabled: bool| json!({"op":if enabled{"enable"}else{"disable"},"id":name});
    change(&mut db, feature("object.history", false));
    assert!(store(&db).require("object.reuse").is_ok());
    for op in [
        json!({"action":"restore","object":k,"version":1}),
        json!({"action":"preview","request":{"object":k,"mode":"one"}}),
    ] {
        assert!(matches!(
            execute(&mut db, "personal", &id(), op),
            Err(Error::Stopped)
        ));
    }
    edit(&mut d, "a")["content"] = json!("继续编辑");
    let updated = save(&mut db, &v, &d);
    change(&mut db, feature("object.history", true));
    change(&mut db, feature("object.reuse", false));
    assert!(store(&db).require("linking").is_err());
    assert!(matches!(
        execute(
            &mut db,
            "personal",
            &id(),
            json!({"action":"place","object":k,"view":v,"version":updated["canvas"]["version"],"independent":true})
        ),
        Err(Error::Stopped)
    ));
    assert_eq!(
        store(&db)
            .require("object.history")
            .unwrap()
            .history(&k, None)
            .unwrap()
            .as_array()
            .unwrap()
            .len(),
        2
    );
    change(&mut db, feature("object.reuse", true));
    assert!(store(&db).require("linking").is_ok());
    assert_eq!(get(&read(&db, &v), "a")["content"], "继续编辑");
}

#[test]
fn upgrade_keeps_device_choices_and_does_not_reinstall_removed_modules() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("v2.sqlite");
    let mut db = db::open(&path).unwrap();
    let v = new(&mut db, "保留这张画布");
    let original = initial(&mut db, &v);
    let mut old = crate::runtime::catalog().defaults();
    for k in ["object.history", "object.reuse"] {
        old.installed.remove(k);
    }
    for k in ["reuseCanvas", "historyReader", "linkHistory", "linkReuse"] {
        old.links.remove(k);
    }
    let previous = serde_json::to_string(&old).unwrap();
    old.installed.insert("favorites".into(), false);
    db.execute(
        "INSERT INTO runtime_settings VALUES('@device',6,?1,?2)",
        [serde_json::to_string(&old).unwrap(), previous],
    )
    .unwrap();
    db.execute_batch("PRAGMA user_version=2;").unwrap();
    drop(db);
    let mut db = db::open(&path).unwrap();
    assert!(store(&db).require("favorites").is_err());
    assert!(store(&db).require("linking").is_ok());
    assert_eq!(store(&db).runtime().unwrap()["revision"], json!(7));
    change(&mut db, json!({"undo":"device"}));
    assert!(store(&db).require("favorites").is_ok() && store(&db).require("linking").is_ok());
    change(&mut db, json!({"op":"uninstall","id":"object.history"}));
    drop(db);
    let db = db::open(&path).unwrap();
    assert!(store(&db).require("object.history").is_err());
    assert!(store(&db).require("linking").is_err());
    assert_eq!(original, read(&db, &v));
}

#[test]
fn opening_a_linked_canvas_keeps_children_independent_when_sharing_is_off() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let v = new(&mut db, "独立子层");
    let d = initial(&mut db, &v);
    let canvas = store(&db).view(&v).unwrap().object;
    link(&mut db, json!({"mode":"all","object":card(&d,"a")}));
    link(&mut db, json!({"mode":"all","object":graph(&d,"a")}));
    let here = read(&db, &v);
    let result = place(&mut db, &v, &canvas);
    let view = result["view"].as_str().unwrap();
    let mut other = read(&db, view);
    assert_ne!(graph(&other, "a"), graph(&here, "a"));
    assert_ne!(card(&other, "a"), card(&here, "a"));
    assert_ne!(graph(&other, "a"), graph(&d, "a"));
    assert_ne!(card(&other, "a"), card(&d, "a"));
    assert_eq!(card(&other, "b"), card(&here, "b"));
    edit(&mut other, "a")["content"] = json!("这里独有");
    save(&mut db, view, &other);
    assert_eq!(
        get(&read(&db, &v), "a")["content"],
        get(&here, "a")["content"]
    );
}

#[test]
fn device_assembly_outlives_space_preferences_and_profile_changes() {
    let tmp = tempfile::tempdir().unwrap();
    let home = tmp.path();
    let mut guest = db::open(&home.join("old.sqlite3")).unwrap();
    let board = new(&mut guest, "旧画布");
    let original = initial(&mut guest, &board);
    change(&mut guest, json!({"op":"disable","id":"study.practice"}));
    let old = r#"{"disabled":["guide.tasks"]}"#;
    guest
        .execute(
            "INSERT INTO runtime_settings VALUES('personal',5,?1,NULL)",
            [old],
        )
        .unwrap();
    crate::runtime::attach(&guest, home).unwrap();
    assert!(store(&guest).require("guide.tasks").is_ok());
    assert!(store(&guest).require("study.practice").is_err());
    let mut account = db::open(&home.join("separate.sqlite3")).unwrap();
    crate::runtime::attach(&account, home).unwrap();
    assert_eq!(
        store(&guest).runtime().unwrap(),
        store(&account).runtime().unwrap()
    );
    assert!(store(&account).view(&board).is_err());
    change(&mut account, json!({"op":"disable","id":"guide.tasks"}));
    assert!(store(&guest).require("guide.tasks").is_err());
    assert!(store(&guest).require("study.practice").is_err());
    assert_eq!(read(&guest, &board), original);
    assert_eq!(
        guest
            .query_row(
                "SELECT current FROM main.runtime_settings WHERE scope='personal'",
                [],
                |r| r.get::<_, String>(0)
            )
            .unwrap(),
        old
    );
}
