use super::*;
use crate::projects::ProjectQuery;

fn page(db: &Connection, kind: &str, category: &str, offset: u32) -> Value {
    store(db)
        .projects(ProjectQuery {
            kind: kind.into(),
            category: category.into(),
            offset,
            ..Default::default()
        })
        .unwrap()
}

#[test]
fn rename_a_device_space_keeps_its_contents_and_rejects_stale_edits() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let made = execute(
        &mut db,
        "personal",
        &id(),
        json!({"action":"newSpace","title":"复习"}),
    )
    .unwrap();
    let workspace = made["space"].as_str().unwrap();
    let view = made["view"].as_str().unwrap();
    let before = Store::authorized(&db, workspace)
        .unwrap()
        .detail(view)
        .unwrap();
    let op = json!({"action":"renameSpace","id":workspace,"previous":"复习","title":"复习笔记"});
    let key = id();
    let receipt = execute(&mut db, "personal", &key, op.clone()).unwrap();
    assert_eq!(
        execute(&mut db, "personal", &key, op.clone()).unwrap(),
        receipt
    );
    assert!(matches!(
        execute(&mut db, "personal", &id(), op),
        Err(Error::Conflict)
    ));
    assert!(matches!(
        execute(
            &mut db,
            "personal",
            &id(),
            json!({"action":"renameSpace","id":"personal","previous":"个人空间","title":"其他"})
        ),
        Err(Error::Invalid)
    ));
    let catalog = store(&db).catalog().unwrap();
    let space = catalog["spaces"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["id"] == workspace)
        .unwrap();
    assert_eq!(space["title"], "复习笔记");
    assert_eq!(space["canvases"], 1);
    assert_eq!(
        Store::authorized(&db, workspace)
            .unwrap()
            .detail(view)
            .unwrap(),
        before
    );
}

#[test]
fn card_list_marks_local_covers_without_sending_images_or_external_links() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let v = new(&mut db, "图片");
    let mut draft = read(&db, &v);
    draft["nodes"] = json!([node("photo", 0.), node("remote", 410.)]);
    let remote = json!({"id":"photo","kind":"image","title":"remote.png","url":"https://example.invalid/img.png"});
    draft["nodes"][0]["media"] = json!([remote,{"id":"sample","kind":"image","title":"photo.png","url":"data:image/png;base64,AAAA"}]);
    draft["nodes"][1]["media"] = json!([remote]);
    save(&mut db, &v, &draft);
    let result = page(&db, "card", "all", 0);
    assert!(!result.to_string().contains("base64"));
    assert!(!result.to_string().contains("example.invalid"));
    let rows = result["items"].as_array().unwrap();
    assert!(rows
        .iter()
        .any(|r| r["image"] == json!({"name":"photo.png","embedded":true})));
    assert!(rows
        .iter()
        .any(|r| r["image"] == json!({"name":"remote.png","embedded":false})));
}

#[test]
fn projects_follow_the_real_graph_and_card_without_creating_a_canvas() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let req = json!({"action":"newGraph","title":"生长","members":["种子","发芽","长叶"]});
    let key = id();
    let saved = execute(&mut db, "personal", &key, req.clone()).unwrap();
    assert_eq!(execute(&mut db, "personal", &key, req).unwrap(), saved);
    assert_eq!(page(&db, "canvas", "all", 0)["total"], 0);
    assert_eq!(page(&db, "card", "unplaced", 0)["total"], 3);
    let result = page(&db, "graph", "all", 0);
    assert_eq!(result["total"], 1);
    let graph = &result["items"][0];
    assert_eq!(graph["id"], saved["object"]);
    assert_eq!(graph["title"], "生长");
    assert_eq!(graph["count"], 3);
    assert_eq!(graph["lines"], 2);
    assert_eq!(graph["preview_edges"].as_array().unwrap().len(), 2);
    let view = new(&mut db, "预览画布");
    place(&mut db, &view, saved["object"].as_str().unwrap());
    assert_eq!(page(&db, "graph", "placed", 0)["total"], 1);
    let canvas = page(&db, "canvas", "all", 0);
    assert_eq!(canvas["items"][0]["count"], 3);
    assert_eq!(canvas["items"][0]["lines"], 2);
    assert!(canvas["items"][0]["preview_nodes"]
        .as_array()
        .unwrap()
        .iter()
        .any(|n| n["title"] == "发芽"));
    let other = new(&mut db, "再用一次");
    place(&mut db, &other, saved["object"].as_str().unwrap());
    let result = page(&db, "graph", "all", 0);
    assert_eq!(result["total"], 1);
    assert_eq!(result["items"][0]["locations"], 2);
    let bad = json!({"action":"newGraph","title":"未完成","members":["只有一个"]});
    assert!(matches!(
        execute(&mut db, "personal", &id(), bad),
        Err(Error::Invalid)
    ));
    assert_eq!(page(&db, "card", "all", 0)["total"], 3);
}

#[test]
fn project_flags_are_local_reversible_independent_of_stars_and_paged() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let created = execute(
        &mut db,
        "personal",
        &id(),
        json!({"action":"newCard","title":"原卡","content":"甲".repeat(310)}),
    )
    .unwrap();
    let key = created["object"].as_str().unwrap();
    for i in 0..24 {
        execute(
            &mut db,
            "personal",
            &id(),
            json!({"action":"newCard","title":format!("样本{i}"),"content":"乙"}),
        )
        .unwrap();
    }
    assert_eq!(
        page(&db, "card", "all", 24)["items"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert_eq!(page(&db, "card", "all", 48)["total"], 25);
    let pin = json!({"action":"pinProject","object":key,"pinned":true});
    execute(&mut db, "personal", &id(), pin.clone()).unwrap();
    let result = page(&db, "card", "all", 0);
    assert_eq!(result["items"][0]["id"], key);
    assert_eq!(
        result["items"][0]["excerpt"]
            .as_str()
            .unwrap()
            .chars()
            .count(),
        280
    );
    assert_eq!(page(&db, "card", "pinned", 0)["total"], 1);
    assert_eq!(page(&db, "card", "starred", 0)["total"], 0);
    store(&db).favorite(key, true).unwrap();
    let other = execute(
        &mut db,
        "personal",
        &id(),
        json!({"action":"newSpace","title":"隔离"}),
    )
    .unwrap();
    assert!(matches!(
        execute(&mut db, other["space"].as_str().unwrap(), &id(), pin),
        Err(Error::Missing)
    ));
    for removed in [true, false] {
        execute(
            &mut db,
            "personal",
            &id(),
            json!({"action":"removeProject","object":key,"removed":removed}),
        )
        .unwrap();
        assert_eq!(
            page(&db, "card", "removed", 0)["total"],
            if removed { 1 } else { 0 }
        );
        assert_eq!(
            page(&db, "card", "starred", 0)["total"],
            if removed { 0 } else { 1 }
        );
        assert_eq!(store(&db).get(key).unwrap().version, 1);
    }
    change(&mut db, json!({"op":"disable","id":"favorites"}));
    assert!(matches!(
        store(&db).projects(ProjectQuery {
            kind: "card".into(),
            category: "starred".into(),
            offset: 0,
            ..Default::default()
        }),
        Err(Error::Stopped)
    ));
    assert_eq!(
        page(&db, "card", "pinned", 0)["items"][0]["favorite"],
        false
    );
    change(&mut db, json!({"op":"disable","id":"graph.structure"}));
    assert!(matches!(
        execute(
            &mut db,
            "personal",
            &id(),
            json!({"action":"newGraph","title":"暂停","members":["甲","乙"]})
        ),
        Err(Error::Stopped)
    ));
}

#[test]
fn project_query_and_interface_have_separate_real_effects() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let view = new(&mut db, "保持可用");
    let cmd = json!({"action":"pinProject","object":view,"pinned":true});
    change(&mut db, json!({"op":"disable","id":"projects.ui"}));
    assert!(store(&db).require("projects.index").is_ok());
    assert_eq!(page(&db, "canvas", "all", 0)["total"], 1);
    change(&mut db, json!({"op":"enable","id":"projects.ui"}));
    change(&mut db, json!({"op":"disable","id":"projects.index"}));
    assert!(matches!(
        store(&db).require("projects.ui"),
        Err(Error::Stopped)
    ));
    assert!(matches!(
        execute(&mut db, "personal", &id(), cmd.clone()),
        Err(Error::Stopped)
    ));
    assert!(matches!(
        store(&db).projects(ProjectQuery {
            kind: "canvas".into(),
            category: "all".into(),
            offset: 0,
            ..Default::default()
        }),
        Err(Error::Stopped)
    ));
    assert_eq!(read(&db, &view)["canvas"]["title"], "保持可用");
    change(&mut db, json!({"op":"enable","id":"projects.index"}));
    execute(&mut db, "personal", &id(), cmd).unwrap();
    assert_eq!(page(&db, "canvas", "pinned", 0)["total"], 1);
}

#[test]
fn edit_from_card_grid_preserves_revision_and_all_placements() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let added = execute(
        &mut db,
        "personal",
        &id(),
        json!({"action":"newCard","title":"原题","content":"原文"}),
    )
    .unwrap();
    let key = added["object"].as_str().unwrap();
    let first = new(&mut db, "第一处");
    let second = new(&mut db, "第二处");
    place(&mut db, &first, key);
    place(&mut db, &second, key);
    let change = json!({"action":"editCard","object":key,"version":1,"title":"修订","content":"正文已经更新"});
    let nonce = id();
    let result = execute(&mut db, "personal", &nonce, change.clone()).unwrap();
    assert_eq!(result["version"], 2);
    assert_eq!(
        execute(&mut db, "personal", &nonce, change.clone()).unwrap(),
        result
    );
    assert!(execute(&mut db, "personal", &id(), change).is_err());
    let loaded = store(&db).get(key).unwrap();
    assert_eq!(loaded.title, "修订");
    assert_eq!(loaded.body["content"], "正文已经更新");
    let cards = page(&db, "card", "all", 0);
    assert_eq!(cards["total"], 1);
    assert_eq!(cards["items"][0]["locations"], 2);
}
