//! Revisions observed in the authenticated personal library.
use super::*;
use rusqlite::{params, OptionalExtension};
use std::collections::BTreeMap;

pub(super) fn remember(db: &Connection, remote: &str, version: u64) -> Result<()> {
    if !valid(remote) || version == 0 {
        return Err(Error::Invalid);
    }
    db.prepare_cached(
        "INSERT INTO sync_object_versions(remote,version) VALUES(?,?)
        ON CONFLICT(remote) DO UPDATE SET version=excluded.version WHERE excluded.version>version",
    )?
    .execute(rusqlite::params![remote, version])?;
    Ok(())
}

pub(super) fn remember_all(db: &Connection, revisions: &BTreeMap<String, u64>) -> Result<()> {
    for (remote, revision) in revisions {
        remember(db, remote, *revision)?;
    }
    Ok(())
}

/// Only an already synchronized personal view has a remote slot. A new view
/// is uploaded through the regular placement and source protocol.
pub(crate) fn record(
    s: Store<'_>,
    v: &View,
    slot: &str,
    at: &Value,
    mode: &str,
    old: &Object,
    target: &Object,
) -> Result<()> {
    if s.space != "personal" || s.audience != crate::runtime::Audience::Personal {
        return Ok(());
    }
    let node = match old.kind.as_str() {
        "canvas" => None,
        "card" => Some(slot),
        "graph" => Some(at["nodeIds"][0].as_str().ok_or(Error::Invalid)?),
        _ => return Err(Error::Invalid),
    };
    s.db.execute("INSERT INTO sync_scope_changes(view,revision,layer,slot,node,mode,previous,target,parent_version)
        SELECT ?1,?2,?3,?4,?5,?6,?7,?8,
            (SELECT v.version FROM sync_bindings b JOIN sync_object_versions v ON v.remote=b.remote WHERE b.local=?8)
        WHERE EXISTS(SELECT 1 FROM sync_items WHERE kind='canvas' AND local=?1)",
        params![v.id,v.version+1,old.kind,slot,node,mode,old.id,target.id])?;
    Ok(())
}

struct Change {
    slot: String,
    node: Option<String>,
    layer: String,
    mode: String,
    previous: String,
    target: String,
    version: Option<u64>,
}

fn batch_through(db: &Connection, view: &str, revision: u64) -> Result<Vec<Change>> {
    let mut stmt = db.prepare(
        "SELECT slot,node,layer,mode,previous,target,parent_version
        FROM sync_scope_changes WHERE view=? AND revision<=? ORDER BY revision",
    )?;
    let changes = stmt.query_map(params![view, revision], |row| {
        Ok(Change {
            slot: row.get(0)?,
            node: row.get(1)?,
            layer: row.get(2)?,
            mode: row.get(3)?,
            previous: row.get(4)?,
            target: row.get(5)?,
            version: row.get(6)?,
        })
    })?;
    let mut batch: Vec<Change> = vec![];
    for change in changes {
        let c = change?;
        // Making a copy and immediately rejoining it needs no remote object.
        // A previous in-flight sync is replayed from its saved request instead.
        if let Some(at) = batch
            .iter()
            .rposition(|p| p.layer == c.layer && p.slot == c.slot)
        {
            let p = &batch[at];
            if p.mode == "one"
                && c.mode == "rejoin"
                && p.previous == c.target
                && p.target == c.previous
            {
                batch.remove(at);
                continue;
            }
        }
        batch.push(c);
    }
    Ok(batch)
}

pub(super) fn needs_assignment(db: &Connection, view: &str, revision: u64) -> Result<bool> {
    Ok(db.query_row("SELECT EXISTS(SELECT 1 FROM sync_scope_changes WHERE view=? AND revision<=? AND mode='one')",
        params![view,revision], |r|r.get(0))?)
}

/// Use the copy we actually sent, even if the user changed this location
/// again before the receipt reached us. Never bind an unrelated newer object.
pub(super) fn bind_copies(
    db: &Connection,
    sent: &queue::Delivery,
    object: &str,
    sheet: &Sheet,
    parents: &BTreeMap<&str, &str>,
) -> Result<()> {
    for change in batch_through(db, &sent.local, sent.revision)? {
        if change.mode != "one" {
            continue;
        }
        let pin = change.node.as_ref().and_then(|key| sheet.pins.get(key));
        let remote = match change.layer.as_str() {
            "canvas" => Some(object),
            "card" => pin.map(|p| p.card.as_str()),
            "graph" => pin.and_then(|p| p.group.as_ref()).map(|g| g.graph.as_str()),
            _ => None,
        };
        // The draft may also have removed the node or split the graph.
        let Some(remote) = remote else {
            continue;
        };
        let Some(&source) = parents.get(remote) else {
            continue;
        };
        let matched: bool = db.query_row(
            "SELECT EXISTS(SELECT 1 FROM sync_bindings WHERE remote=? AND local=?)",
            params![source, change.previous],
            |r| r.get(0),
        )?;
        if matched && queue::local_for(db, remote, Some(&change.target))? != change.target {
            return Err(Error::Conflict);
        }
    }
    Ok(())
}

pub(super) fn pending(db: &Connection, view: &str) -> Result<Vec<Value>> {
    let batch = batch_through(db, view, i64::MAX as u64)?;
    let binding = |id: &str| -> Result<Option<String>> {
        Ok(db
            .query_row(
                "SELECT remote FROM sync_bindings WHERE local=?",
                [id],
                |r| r.get(0),
            )
            .optional()?)
    };
    let mut result = vec![];
    for change in batch {
        // The existing copyOf claim creates the independent card atomically.
        if change.mode == "one" && change.layer == "card" {
            continue;
        }
        let Some(previous) = binding(&change.previous)? else {
            continue;
        };
        let mut value = json!({"layer":change.layer,"mode":change.mode,"object":previous});
        if let Some(node) = change.node {
            value["node"] = json!(node);
        }
        if change.mode == "rejoin" {
            let parent = binding(&change.target)?.ok_or(Error::Conflict)?;
            let version = change
                .version
                .ok_or(Error::Rule("请先下载同步来源的最新版本，已保留本机改动。"))?;
            value["parent"] = json!(parent);
            value["version"] = json!(version);
        }
        result.push(value);
    }
    Ok(result)
}

pub(super) fn acknowledged(db: &Connection, view: &str, revision: u64) -> Result<()> {
    db.execute(
        "DELETE FROM sync_scope_changes WHERE view=? AND revision<=?",
        params![view, revision],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{db, link::LinkRequest, runtime::Audience};

    fn exchange(s: Store<'_>, req: Value) {
        let command: LinkRequest = serde_json::from_value(req).unwrap();
        let plan = s.link(&command, None).unwrap();
        s.link(&command, plan["token"].as_str()).unwrap();
    }
    fn initial(db: &Connection) -> (Store<'_>, View, Entry) {
        initialize(db).unwrap();
        let s = Store::authorized(db, "personal")
            .unwrap()
            .for_session(Audience::Personal);
        let view = s.new_canvas("来源").unwrap();
        s.save(&view.id,view.version,serde_json::from_value(json!({
          "title":"来源","nodes":[{"id":"drop","title":"雨","type":"note","content":"雨水","x":40,"y":20},
          {"id":"pond","title":"池","type":"note","content":"池水","x":460,"y":20}],
          "edges":[{"id":"flow","source":"drop","target":"pond","label":"流入","directed":true}]
        })).unwrap()).unwrap();
        let v = s.view(&view.id).unwrap();
        let e = Entry {
            kind: "canvas".into(),
            id: "board".into(),
            version: 9,
            stamp: "stamped".into(),
        };
        queue::note(db, &e, &v.id, v.version, false).unwrap();
        for (remote, local) in [
            ("canvas-src", &v.object),
            ("card-src", &v.sheet.pins["drop"].card),
            (
                "graph-src",
                &v.sheet.pins["drop"].group.as_ref().unwrap().graph,
            ),
        ] {
            assert_eq!(queue::local_for(db, remote, Some(local)).unwrap(), *local);
            remember(db, remote, 7).unwrap();
            remember(db, remote, 3).unwrap();
        }
        (s, v, e)
    }
    #[test]
    fn changes_keep_original_version_replay_and_ack_only_one_delivery() {
        let db = db::open(":memory:".as_ref()).unwrap();
        let (s, view, mut e) = initial(&db);
        let id = &view.id;
        let g = view.sheet.pins["drop"].group.as_ref().unwrap();
        for (object, slot) in [
            (&view.sheet.pins["drop"].card, "drop"),
            (&g.graph, g.placement.as_str()),
            (&view.object, id.as_str()),
        ] {
            exchange(
                s,
                json!({"mode":"one","view":id,"placement":slot,"object":object}),
            );
        }
        let own = s.view(id).unwrap();
        let copy = &own.sheet.pins["drop"].card;
        let d = queue::stage(&db, "canvas".into(), id.clone()).unwrap();
        assert_eq!(d.body["scopeChanges"].as_array().unwrap().len(), 2);
        assert_eq!(d.body["scopeChanges"][0]["object"], "graph-src");
        assert_eq!(d.body["scopeChanges"][1]["object"], "canvas-src");
        assert!(d.body["placements"]
            .as_array()
            .unwrap()
            .iter()
            .any(|p| p["copyOf"] == "card-src"));
        queue::local_for(&db, "card-copy", Some(copy)).unwrap();
        exchange(
            s,
            json!({"mode":"rejoin","view":id,"placement":"drop","object":copy}),
        );
        let retry = queue::stage(&db, "canvas".into(), id.clone()).unwrap();
        assert_eq!(retry.body, d.body);
        e.version += 1;
        e.stamp = "next".into();
        queue::complete(&db, &d, &e).unwrap();
        remember(&db, "card-src", 8).unwrap();
        let next = queue::stage(&db, "canvas".into(), id.clone()).unwrap();
        assert_eq!(
            next.body["scopeChanges"],
            json!([{"layer":"card","object":"card-copy","node":"drop","mode":"rejoin","parent":"card-src","version":7}])
        );
        queue::complete(&db, &next, &e).unwrap();
        assert!(pending(&db, id).unwrap().is_empty());
    }
    #[test]
    fn canceled_offline_copy_does_not_create_a_remote_variant() {
        let db = db::open(":memory:".as_ref()).unwrap();
        let (s, v, _) = initial(&db);
        exchange(
            s,
            json!({"mode":"one","object":v.object,"view":v.id,"placement":v.id}),
        );
        exchange(
            s,
            json!({"mode":"rejoin","object":s.view(&v.id).unwrap().object,"view":v.id,"placement":v.id}),
        );
        let d = queue::stage(&db, "canvas".into(), v.id).unwrap();
        assert!(d.body.get("scopeChanges").is_none());
    }
    #[test]
    fn rejoin_precedes_dirty_siblings_even_when_their_view_ids_sort_first() {
        let db = db::open(":memory:".as_ref()).unwrap();
        let (s, v, mut e) = initial(&db);
        let mut sibling = v.clone();
        sibling.id = "00000000-0000-0000-0000-000000000001".into();
        s.put_view(&sibling).unwrap();
        e.id = "earlier-sibling".into();
        queue::note(&db, &e, &sibling.id, sibling.version - 1, false).unwrap();
        exchange(
            s,
            json!({"mode":"one","view":v.id,"placement":"drop","object":v.sheet.pins["drop"].card}),
        );
        let own = s.view(&v.id).unwrap();
        let step = queue::stage(&db, "canvas".into(), v.id.clone()).unwrap();
        let copy = &own.sheet.pins["drop"].card;
        queue::local_for(&db, "detached", Some(copy)).unwrap();
        e.id = "board".into();
        queue::complete(&db, &step, &e).unwrap();
        exchange(
            s,
            json!({"mode":"rejoin","view":v.id,"placement":"drop","object":copy}),
        );
        let jobs = queue::dirty(&db).unwrap();
        assert_eq!(
            jobs,
            vec![("canvas".into(), v.id), ("canvas".into(), sibling.id)]
        );
    }
    fn legacy_fixture(db: &Connection) -> (Store<'_>, View, Entry, Value) {
        let (s, view, entry) = initial(db);
        let mut remote = view.sheet.clone();
        for p in remote.pins.values_mut() {
            p.group.as_mut().unwrap().graph = "graph-src".into();
        }
        remote.pins.get_mut("drop").unwrap().card = "card-src".into();
        queue::local_for(db, "card-pond", Some(&view.sheet.pins["pond"].card)).unwrap();
        remote.pins.get_mut("pond").unwrap().card = "card-pond".into();
        let reply = json!({"kind":"canvas","id":entry.id,"version":entry.version,"stamp":entry.stamp,
            "object":"canvas-src","draft":queue::draft(s,"canvas",&view.id).unwrap(),
            "placement":{"sheet":remote,"graphs":[]}});
        (s, view, entry, reply)
    }

    #[test]
    fn old_layout_restores_once_and_stays_clean_on_reopen() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("profile.sqlite3");
        let (id, e, before, reply) = {
            let db = db::open(&file).unwrap();
            let (s, v, e, mut reply) = legacy_fixture(&db);
            // A completed wire pass may still have missing display fields.
            db.execute(
                "DELETE FROM sync_repairs WHERE name='legacy-display-v1'",
                [],
            )
            .unwrap();
            initialize(&db).unwrap();
            assert!(queue::lookup(&db, &e).unwrap().unwrap().verify_wires);
            let pin = &mut reply["draft"]["nodes"][0];
            pin["maximized"] = json!(true);
            pin["restoreWidth"] = json!(304.5);
            pin["restoreHeight"] = json!(101.);
            pin["x"] = json!(40.000000000001);
            reply["draft"]["nodes"][1]["collapsed"] = json!(true);
            reply["placement"]["sheet"]["pins"]["drop"]["x"] = json!(40.000000000001);
            reply["placement"]["sheet"]["edges"]["flow"]["member"] = json!("server-wire");
            assert!(matches!(
                import::apply(&db, serde_json::from_value(reply.clone()).unwrap(), false).unwrap(),
                import::Imported::Applied
            ));
            let updated = s.view(&v.id).unwrap();
            assert_eq!(updated.version, v.version + 1);
            assert_eq!(
                updated.sheet.edges["flow"].member.as_deref(),
                Some("server-wire")
            );
            assert_eq!(updated.sheet.pins["drop"].attributes["restoreWidth"], 304.5);
            assert_eq!(updated.sheet.pins["drop"].attributes["maximized"], true);
            assert_eq!(updated.sheet.pins["pond"].attributes["collapsed"], true);
            assert_eq!(updated.object, v.object);
            assert_eq!(updated.sheet.pins["drop"].card, v.sheet.pins["drop"].card);
            (v.id, e, updated, reply)
        };
        let db = db::open(&file).unwrap();
        initialize(&db).unwrap();
        let s = Store::authorized(&db, "personal").unwrap();
        let row = queue::lookup(&db, &e).unwrap().unwrap();
        assert!(!row.refresh);
        assert_eq!(before.version, row.clean);
        assert!(!queue::dirty(&db)
            .unwrap()
            .contains(&("canvas".into(), id.clone())));
        assert!(matches!(
            import::apply(&db, serde_json::from_value(reply).unwrap(), false).unwrap(),
            import::Imported::Unchanged
        ));
        assert_eq!(s.view(&id).unwrap(), before);
    }

    #[test]
    fn legacy_repair_never_masks_real_changes() {
        let db = db::open(":memory:".as_ref()).unwrap();
        let (s, v, e, reply) = legacy_fixture(&db);
        db.execute("UPDATE sync_items SET refresh=2 WHERE local=?", [&v.id])
            .unwrap();
        for name in [
            "text",
            "attachment",
            "title",
            "id",
            "move",
            "label",
            "wire",
            "card",
            "graph",
        ] {
            let mut copy = reply.clone();
            copy["draft"]["nodes"][0]["collapsed"] = json!(true);
            let n = &mut copy["draft"]["nodes"][1];
            match name {
                "text" => n["content"] = json!("另一份正文"),
                "attachment" => n["media"] = json!([{"url":"data:,new"}]),
                "title" => n["title"] = json!("新标题"),
                "id" => n["id"] = json!("drop"),
                "move" => n["x"] = json!(460.01),
                "label" => copy["placement"]["sheet"]["edges"]["flow"]["label"] = json!("另一条"),
                "wire" => copy["placement"]["sheet"]["edges"]["flow"]["member"] = Value::Null,
                "card" => copy["placement"]["sheet"]["pins"]["pond"]["card"] = json!("new-id"),
                "graph" => {
                    copy["placement"]["sheet"]["pins"]["drop"]["group"]["graph"] =
                        json!("new-graph")
                }
                _ => unreachable!(),
            }
            assert!(
                matches!(
                    import::apply(&db, serde_json::from_value(copy).unwrap(), false),
                    Err(Error::Rule(_))
                ),
                "{}",
                name
            );
            assert_eq!(s.view(&v.id).unwrap(), v);
            assert!(queue::lookup(&db, &e).unwrap().unwrap().verify_wires);
        }
        db.execute(
            "INSERT INTO sync_writes VALUES('canvas',?,?,'{}')",
            params![v.id, v.version],
        )
        .unwrap();
        assert!(matches!(
            import::apply(&db, serde_json::from_value(reply).unwrap(), false).unwrap(),
            import::Imported::Deferred
        ));
        assert!(queue::lookup(&db, &e).unwrap().unwrap().verify_wires);
        assert_eq!(s.view(&v.id).unwrap(), v);
    }

    #[test]
    fn confirmed_wire_identity_survives_reload_without_invalidating_the_editor() {
        let db = db::open(":memory:".as_ref()).unwrap();
        let (s, view, entry) = initial(&db);
        let mut remote = view.sheet.clone();
        for pin in remote.pins.values_mut() {
            pin.group.as_mut().unwrap().graph = "graph-src".into();
        }
        remote.pins.get_mut("drop").unwrap().card = "card-src".into();
        queue::local_for(&db, "card-pond", Some(&view.sheet.pins["pond"].card)).unwrap();
        remote.pins.get_mut("pond").unwrap().card = "card-pond".into();
        remote.edges.get_mut("flow").unwrap().member = Some("server-wire".into());
        let reply = json!({"kind":"canvas","id":entry.id,"version":entry.version,"stamp":entry.stamp,
            "object":"canvas-src","draft":queue::draft(s,"canvas",&view.id).unwrap(),
            "placement":{"sheet":remote,"graphs":[]}});
        let incoming = || serde_json::from_value(reply.clone()).unwrap();
        db.execute_batch("DROP TABLE sync_repairs").unwrap();
        initialize(&db).unwrap();
        assert!(queue::lookup(&db, &entry).unwrap().unwrap().refresh);
        let mut invalid = reply.clone();
        invalid["placement"]["sheet"]["pins"]["drop"]["card"] = json!("new-generation");
        let other = serde_json::from_value(invalid).unwrap();
        assert!(matches!(
            import::apply(&db, other, false),
            Err(Error::Rule(_))
        ));
        assert_eq!(s.view(&view.id).unwrap(), view);
        let extra: i64 = db
            .query_row(
                "SELECT count(*) FROM sync_bindings WHERE remote='new-generation'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(extra, 0);
        import::apply(&db, incoming(), false).unwrap();
        let mut expected = view.clone();
        expected.sheet.edges.get_mut("flow").unwrap().member = Some("server-wire".into());
        assert_eq!(s.view(&view.id).unwrap(), expected);
        initialize(&db).unwrap();
        assert!(!queue::lookup(&db, &entry).unwrap().unwrap().refresh);
        import::apply(&db, incoming(), false).unwrap();
        assert_eq!(s.view(&view.id).unwrap(), expected);
    }
    #[test]
    fn conflict_copy_keeps_shared_card_and_split_singleton_independent_of_source() {
        let db = db::open(":memory:".as_ref()).unwrap();
        let (s, v, _) = initial(&db);
        let mut draft = queue::draft(s, "canvas", &v.id).unwrap();
        draft["edges"] = json!([]);
        s.save(&v.id, v.version, serde_json::from_value(draft).unwrap())
            .unwrap();
        let original = s.view(&v.id).unwrap();
        let key = &original.sheet.pins["drop"].card;
        s.place(key, &v.id, original.version, false).unwrap();
        let original = s.view(&v.id).unwrap();
        let repeated = original
            .sheet
            .pins
            .iter()
            .find(|(id, pin)| id.as_str() != "drop" && pin.card == *key)
            .unwrap()
            .0;
        let copy_id = queue::fork(s, "canvas", &v.id).unwrap();
        let copy = s.view(&copy_id).unwrap();
        let pin = &copy.sheet.pins["drop"];
        assert_ne!(pin.card, *key);
        assert_eq!(pin.card, copy.sheet.pins[repeated].card);
        let group = pin.group.as_ref().unwrap();
        assert_ne!(
            group.graph,
            original.sheet.pins["drop"].group.as_ref().unwrap().graph
        );
        let graph = s.get(&group.graph).unwrap().graph().unwrap();
        assert_eq!(graph.nodes.len(), 1);
        assert_eq!(graph.nodes[&group.member].card, pin.card);
        assert_eq!(copy.sheet.pins[repeated].x, original.sheet.pins[repeated].x);
        assert_eq!(s.view(&v.id).unwrap(), original);
        assert!(!queue::dirty(&db)
            .unwrap()
            .contains(&("canvas".into(), copy_id)));
    }
    #[test]
    fn wire_backfill_skips_dirty_and_queued_canvases() {
        for queued in [false, true] {
            let db = db::open(":memory:".as_ref()).unwrap();
            let (s, view, entry) = initial(&db);
            db.execute_batch("DROP TABLE sync_repairs").unwrap();
            if queued {
                db.execute(
                    "INSERT INTO sync_writes VALUES('canvas',?,?,'{}')",
                    params![view.id, view.version],
                )
                .unwrap();
            } else {
                queue::note(&db, &entry, &view.id, view.version - 1, false).unwrap();
            }
            initialize(&db).unwrap();
            assert!(!queue::lookup(&db, &entry).unwrap().unwrap().refresh);
            assert_eq!(s.view(&view.id).unwrap(), view);
            assert!(queue::dirty(&db)
                .unwrap()
                .contains(&("canvas".into(), view.id)));
        }
    }
    #[test]
    fn previous_profiles_refresh_metadata_once_without_advancing_an_open_canvas() {
        let db = db::open(":memory:".as_ref()).unwrap();
        let prior = include_str!("schema.sql")
            .split("CREATE TABLE IF NOT EXISTS sync_object_versions")
            .next()
            .unwrap();
        db.execute_batch(prior).unwrap();
        let s = Store::authorized(&db, "personal")
            .unwrap()
            .for_session(Audience::Personal);
        let mut v = s.new_canvas("保留本机布局").unwrap();
        let parent = s.get(&v.object).unwrap();
        let mut child = parent.fork("one");
        child.origins.clear();
        s.put(&child).unwrap();
        v.object = child.id.clone();
        v.version += 1;
        s.put_view(&v).unwrap();
        queue::local_for(&db, "remote-parent", Some(&parent.id)).unwrap();
        queue::local_for(&db, "remote-child", Some(&child.id)).unwrap();
        db.execute("INSERT INTO sync_items(kind,remote,local,stamp,version,clean) VALUES('canvas','remote-view',?,'old',7,?)",
            params![v.id,v.version]).unwrap();
        initialize(&db).unwrap();
        let data = json!({"kind":"canvas","id":"remote-view","version":7,"stamp":"old",
          "object":"remote-child","draft":queue::draft(s,"canvas",&v.id).unwrap(),
          "placement":{"sheet":v.sheet,"graphs":[],"revisions":{"remote-child":9},
            "settings":{"remote-child":{"linked":false,"parent":"remote-parent","reason":"one",
              "origins":[{"id":"remote-parent","version":6}]}}}});
        let e: Entry = serde_json::from_value(data.clone()).unwrap();
        assert!(queue::lookup(&db, &e).unwrap().unwrap().refresh);
        let incoming = serde_json::from_value(data).unwrap();
        assert!(matches!(
            import::apply(&db, incoming, false).unwrap(),
            import::Imported::Unchanged
        ));
        assert_eq!(s.view(&v.id).unwrap(), v);
        let copy = s.get(&child.id).unwrap();
        assert_eq!(copy.origins[0].id, parent.id);
        assert_eq!(copy.origins[0].version, 6);
        assert_eq!(copy.split_from, Some(parent.id));
        initialize(&db).unwrap();
        let after = queue::lookup(&db, &e).unwrap().unwrap();
        assert!(!after.refresh);
        assert_eq!(after.clean, v.version);
        assert!(queue::dirty(&db).unwrap().is_empty());
    }
    #[test]
    fn origins_are_mapped_without_borrowing_a_different_objects_local_id() {
        let db = db::open(":memory:".as_ref()).unwrap();
        let (s, v, _) = initial(&db);
        let key = &v.sheet.pins["drop"].card;
        let remote = "new-child";
        let entry = Entry {
            kind: "stored".into(),
            id: remote.into(),
            version: 1,
            stamp: "stored1".into(),
        };
        let row = json!({"kind":"stored","id":remote,"objectKind":"card","version":1,"stamp":"stored1","title":"副本",
            "linked":false,"parent":"card-src","reason":"one","origins":[{"id":"card-src","version":5}],
            "body":{"content":"旧的正文","title":"副本","type":"note","id":"x"}});
        assert!(import::stored(&db, entry.clone(), row.clone()).unwrap());
        assert!(!import::stored(&db, entry, row).unwrap());
        let item = s.get(remote).unwrap();
        assert_eq!(item.split_from.as_ref(), Some(key));
        assert_eq!(item.origins[0].id, *key);
        assert_eq!(item.origins[0].version, 5);
        assert!(!item.linked);
    }
}
