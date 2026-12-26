//! Exercise the shipped manifest, not just the small runtime fixture.
use super::*;
use crate::runtime::catalog;
use capability_runtime::{Authority, Change, Layer};

#[test]
fn base_workflow_survives_every_extension_being_removed_and_reinstalled() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let original = store(&db).runtime().unwrap();
    let extensions: Vec<_> = catalog()
        .modules
        .values()
        .filter(|m| m.layer == Layer::Extension)
        .map(|m| m.id.clone())
        .collect();
    assert!(extensions.len() >= 10);
    let view = new(&mut db, "最小任务");
    let before = initial(&mut db, &view);
    let saved_id = graph(&before, "a").to_owned();
    store(&db).favorite(&saved_id, true).unwrap();
    for id in &extensions {
        change(&mut db, json!({"op":"disable","id":id}));
        assert!(
            matches!(store(&db).require(id), Err(Error::Stopped)),
            "{id}"
        );
        assert!(store(&db).require("canvas.workspace").is_ok(), "{id}");
        change(&mut db, json!({"op":"uninstall","id":id}));
    }
    let r = store(&db).runtime().unwrap();
    for id in [
        "identity",
        "space.access",
        "runtime",
        "storage.sqlite",
        "object.operations",
        "card.content",
        "graph.structure",
        "canvas.library",
        "canvas.selection",
        "canvas.interaction",
        "canvas.workspace",
        "ui.basic",
    ] {
        assert!(store(&db).require(id).is_ok(), "base workflow lost {id}");
    }
    for id in &extensions {
        assert!(r["device"]["installed"].get(id).is_none());
    }
    assert_eq!(read(&db, &view), before);
    let mut minimal = read(&db, &view);
    edit(&mut minimal, "a")["content"] = json!("只装基础模块时保存");
    minimal["edges"]
        .as_array_mut()
        .unwrap()
        .push(edge("cd", "c", "d"));
    let result = save(&mut db, &view, &minimal);
    assert_eq!(graph(&result, "d"), saved_id);
    let another = new(&mut db, "第二幅画布");
    assert_eq!(
        initial(&mut db, &another)["nodes"]
            .as_array()
            .unwrap()
            .len(),
        4
    );
    for id in &extensions {
        change(&mut db, json!({"op":"install","id":id}));
    }
    for s in catalog().slots.values() {
        for provider in &s.defaults {
            if extensions.contains(&s.consumer) || extensions.contains(provider) {
                change(&mut db, json!({"op":"connect","id":provider,"slot":s.id}));
            }
        }
    }
    let restored = store(&db).runtime().unwrap();
    assert_eq!(restored["enabled"], original["enabled"]);
    assert_eq!(restored["report"]["bound"], original["report"]["bound"]);
    assert_eq!(
        store(&db).favorites(&view).unwrap()["ids"],
        json!([saved_id])
    );
    assert_eq!(read(&db, &view), result);
    assert_eq!(get(&result, "a")["content"], "只装基础模块时保存");
}

#[test]
fn a_disconnected_required_port_stops_only_its_dependency_chain() {
    let catalog = catalog();
    let base = catalog.defaults();
    let owner = Authority { device: true };
    let before = catalog.resolve(&base).unwrap();
    for slot in catalog.slots.values() {
        for provider in &slot.defaults {
            let change = Change::Disconnect {
                slot: slot.id.clone(),
                id: provider.clone(),
            };
            let next = catalog.edit(&base, owner, &change).unwrap();
            let after = catalog.resolve(&next).unwrap();
            let mut must_stop = std::collections::BTreeSet::new();
            if slot.min >= slot.defaults.len() {
                must_stop.insert(slot.consumer.clone());
            }
            loop {
                let mut added = false;
                for s in catalog.slots.values() {
                    if s.defaults
                        .iter()
                        .filter(|id| !must_stop.contains(*id))
                        .count()
                        < s.min
                    {
                        added |= must_stop.insert(s.consumer.clone());
                    }
                }
                if !added {
                    break;
                }
            }
            for m in &before.active {
                assert_eq!(
                    after.active.contains(m),
                    !must_stop.contains(m),
                    "{} -> {}",
                    slot.id,
                    m
                );
            }
            let reconnected = catalog
                .edit(
                    &next,
                    owner,
                    &Change::Connect {
                        slot: slot.id.clone(),
                        id: provider.clone(),
                    },
                )
                .unwrap();
            assert_eq!(catalog.resolve(&reconnected).unwrap().bound, before.bound);
        }
    }
}

#[test]
fn optional_home_link_cannot_disable_library_favorites() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    for op in [
        json!({"op":"disable","id":"home.start"}),
        json!({"op":"disconnect","slot":"startStars","id":"favorites"}),
    ] {
        let next = change(&mut db, op);
        assert_eq!(next["phases"]["favorites"], "running");
        assert_eq!(next["report"]["bound"]["startStars"], json!([]));
        assert!(store(&db).require("favorites").is_ok());
        assert!(store(&db).require("canvas.workspace").is_ok());
        change(&mut db, json!({"undo":"device"}));
    }
}

#[test]
fn each_preview_matches_the_actual_feature_gate_and_builder_state() {
    use std::collections::BTreeSet as Set;
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let initial = store(&db).runtime().unwrap();
    let ids = |v: &Value| serde_json::from_value::<Set<String>>(v.clone()).unwrap();
    let before = ids(&initial["enabled"]);
    for slot in catalog().slots.values() {
        for id in &slot.defaults {
            let op = json!({"op":"disconnect","slot":slot.id,"id":id});
            let mut req =
                json!({"operation":op,"revision":store(&db).runtime().unwrap()["revision"]});
            let plan = runtime_change(&mut db, req.clone()).unwrap();
            req["confirm"] = plan["token"].clone();
            req["stopIo"] = json!(true);
            let actual = runtime_change(&mut db, req).unwrap();
            let enabled = ids(&actual["enabled"]);
            let stopped: Set<_> = before.difference(&enabled).cloned().collect();
            assert_eq!(
                stopped,
                ids(&plan["impact"]["changes"]["stopped"]),
                "{}",
                slot.id
            );
            assert_eq!(enabled, ids(&actual["report"]["active"]));
            for node in actual["diagram"]["nodes"].as_array().unwrap() {
                let key = node["id"].as_str().unwrap();
                assert_eq!(node["active"], enabled.contains(key), "{}/{}", slot.id, key);
                assert_eq!(actual["phases"][key] == "running", enabled.contains(key));
            }
            assert_eq!(
                store(&db).require(&slot.consumer).is_ok(),
                enabled.contains(&slot.consumer)
            );
            let restored = change(&mut db, json!({"undo":"device"}));
            assert_eq!(restored["enabled"], initial["enabled"]);
            assert_eq!(restored["device"], initial["device"]);
        }
    }
}
