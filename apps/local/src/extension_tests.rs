//! Exercise the shipped manifest, not just the small runtime fixture.
use super::*;
use crate::runtime::catalog;
use capability_runtime::{Authority, Change, Layer, Space};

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
    let scope = Space::default();
    let owner = Authority {
        administrator: true,
        device: true,
    };
    let before = catalog.resolve(&base, &scope).unwrap();
    for slot in catalog.slots.values() {
        for provider in &slot.defaults {
            let change = Change::Disconnect {
                slot: slot.id.clone(),
                id: provider.clone(),
            };
            let (next, _) = catalog.edit(&base, &scope, owner, &change).unwrap();
            let after = catalog.resolve(&next, &scope).unwrap();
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
            let (reconnected, _) = catalog
                .edit(
                    &next,
                    &scope,
                    owner,
                    &Change::Connect {
                        slot: slot.id.clone(),
                        id: provider.clone(),
                    },
                )
                .unwrap();
            assert_eq!(
                catalog.resolve(&reconnected, &scope).unwrap().bound,
                before.bound
            );
        }
    }
}
