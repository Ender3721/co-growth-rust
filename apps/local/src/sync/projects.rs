//! Standalone projects have no backing canvas. Only a creation made under a
//! personal device grant or an explicit opt-in may enter this set.
use super::*;
use crate::runtime::Audience;
use rusqlite::OptionalExtension;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct RemoteTarget {
    kind: String,
    id: String,
}

// A cloud id is not a local object id. Resolve only an existing binding in
// this account's personal library, never a title or a similarly named project.
fn bound_target(db: &Connection, kind: &str, id: &str) -> Result<Value> {
    if !matches!(kind, "canvas" | "graph" | "card") || uuid::Uuid::parse_str(id).is_err() {
        return Err(Error::Invalid);
    }
    let result = db.query_row(
        "SELECT i.local, CASE WHEN v.id IS NOT NULL THEN 'canvas' ELSE o.kind END
         FROM sync_items i
         LEFT JOIN views v ON v.space='personal' AND v.id=i.local AND i.kind IN ('canvas','graph')
         LEFT JOIN objects o ON o.space='personal' AND o.id=i.local AND o.kind=i.kind AND o.archived=0 AND i.kind IN ('card','graph')
         WHERE i.kind=? AND i.remote=? AND (v.id IS NOT NULL OR o.id IS NOT NULL)",
        [kind, id],
        |r| Ok(json!({"id":r.get::<_,String>(0)?,"kind":r.get::<_,String>(1)?})),
    ).optional()?;
    Ok(json!({"target":result}))
}

pub(crate) async fn target(
    State(app): State<App>,
    Extension(a): Extension<Active>,
    Query(key): Query<RemoteTarget>,
) -> Result<Json<Value>> {
    if !a.device.as_ref().is_some_and(|d| d.valid() && d.personal) {
        return Err(Error::Forbidden);
    }
    let audience = a.audience();
    app.accounts.unchanged(&a)?;
    let value = a
        .run(move |db| {
            Store::authorized(db, "personal")?
                .for_session(audience)
                .require("device.sync")?;
            bound_target(db, &key.kind, &key.id)
        })
        .await?;
    app.accounts.unchanged(&a)?;
    Ok(value)
}

pub(crate) fn enroll(store: Store<'_>, key: &str) -> Result<()> {
    if store.space != "personal" || store.audience != Audience::Personal {
        return Err(Error::Forbidden);
    }
    let obj = store.get(key)?;
    if !matches!(obj.kind.as_str(), "card" | "graph") {
        return Err(Error::Invalid);
    }
    store.db.execute(
        "INSERT OR IGNORE INTO sync_projects(kind,local) VALUES(?1,?2)",
        [&obj.kind, &obj.id],
    )?;
    Ok(())
}

pub(crate) fn offer(store: Store<'_>, obj: &Object) -> Result<bool> {
    if store.space != "personal"
        || store.audience != Audience::Personal
        || !matches!(obj.kind.as_str(), "card" | "graph")
    {
        return Ok(false);
    }
    // Older versions promised local-only storage. Never infer consent from an
    // unplaced object: require the original explicit project creation receipt.
    Ok(store.db.query_row(
        "SELECT NOT EXISTS(SELECT 1 FROM sync_projects WHERE local=?1)
        AND NOT EXISTS(SELECT 1 FROM sync_items WHERE local=?1)
        AND NOT EXISTS(SELECT 1 FROM sync_bindings WHERE local=?1)
        AND NOT EXISTS(SELECT 1 FROM refs WHERE space='personal' AND object=?1)
        AND EXISTS(SELECT 1 FROM receipts WHERE space='personal'
          AND json_extract(result,'$.object')=?1 AND json_extract(result,'$.version')=1
          AND json_extract(result,'$.view') IS NULL)",
        [&obj.id],
        |r| r.get(0),
    )?)
}

pub(super) fn is_graph(db: &Connection, key: &str) -> Result<bool> {
    Ok(db.query_row(
        "SELECT EXISTS(SELECT 1 FROM sync_projects WHERE kind='graph' AND local=?)",
        [key],
        |r| r.get(0),
    )?)
}

// The object and its members have separate revisions. Use the high-water
// mark of their append-only history to pick up content-only member edits too.
pub(super) fn revision(db: &Connection, key: &str) -> Result<u64> {
    Ok(db.query_row(
        "SELECT max(h.rowid) FROM history h WHERE h.space='personal' AND h.id IN
      (SELECT ?1 UNION ALL SELECT json_extract(j.value,'$.card')
       FROM current_objects o,json_each(o.snapshot,'$.body.nodes') j WHERE o.space='personal' AND o.id=?1)",
        [key],
        |row| row.get(0),
    )?)
}

pub(super) fn collect(db: &Connection, jobs: &mut Vec<(String, String)>) -> Result<()> {
    let mut q = db.prepare(
        "SELECT p.kind,p.local,o.revision,i.clean FROM sync_projects p
         JOIN objects o ON o.space='personal' AND o.kind=p.kind AND o.id=p.local
         LEFT JOIN sync_items i ON i.kind=p.kind AND i.local=p.local
         WHERE o.archived=0 AND o.redirect IS NULL
           AND NOT EXISTS(SELECT 1 FROM sync_writes w WHERE w.local=p.local AND w.kind=p.kind)
           AND (p.kind='graph' OR i.local IS NULL)
         ORDER BY p.kind,p.local",
    )?;
    let mut rows = q.query([])?;
    while let Some(row) = rows.next()? {
        let kind: String = row.get(0)?;
        let key: String = row.get(1)?;
        let clean: Option<u64> = row.get(3)?;
        if kind == "graph" && clean == Some(revision(db, &key)?) {
            continue;
        }
        jobs.push((kind, key));
    }
    Ok(())
}

// Existing accounts may also have graphs imported by the older canvas-based
// adapter. This path runs only for standalone projects, leaving those untouched.
pub(super) fn receive(s: Store<'_>, key: Option<&str>, draft: Draft) -> Result<(String, u64)> {
    use information_core::placement::Member;
    let mut object = match key {
        Some(key) => s.get(key)?,
        None => Object::new("graph", &draft.title, Value::Null),
    };
    if object.kind != "graph" {
        return Err(Error::Invalid);
    }
    let old = if key.is_some() {
        object.graph()?
    } else {
        Graph {
            anchor: String::new(),
            nodes: Index::new(),
            edges: Index::new(),
        }
    };
    let mut graph = Graph {
        anchor: old.anchor.clone(),
        nodes: Index::new(),
        edges: Index::new(),
    };
    let received = now();
    for (idx, raw) in draft.nodes.into_iter().enumerate() {
        let member = raw["id"]
            .as_str()
            .filter(|k| valid(k))
            .ok_or(Error::Invalid)?
            .to_owned();
        if graph.nodes.contains_key(&member) {
            return Err(Error::Invalid);
        }
        if graph.anchor.is_empty() {
            graph.anchor = member.clone();
        }
        let (pin, body) = parse_node(raw, None, now())?;
        let previous = old.nodes.get(&member);
        let card = previous.map(|p| p.card.clone()).unwrap_or_else(id);
        let title = body["title"].as_str().ok_or(Error::Invalid)?.to_owned();
        if previous.is_some() {
            let mut existing = s.get(&card)?;
            // Do not silently overwrite an edit in a second linked project.
            if !s.related(&card)?.is_empty() && !same_body("card", &existing.body, &body) {
                return Err(Error::Conflict);
            }
            s.update(&mut existing, body, &title)?;
        } else {
            let mut next = Object::new("card", &title, body);
            next.id = card.clone();
            s.put(&next)?;
        }
        graph.nodes.insert(
            member,
            Member {
                card,
                added: previous.map(|p| p.added).unwrap_or(received + idx as u64),
                x: pin.x,
                y: pin.y,
            },
        );
    }
    if !graph.nodes.contains_key(&graph.anchor) {
        graph.anchor = graph.nodes.keys().next().ok_or(Error::Invalid)?.to_owned();
    }
    for e in draft.edges {
        if !valid(&e.id)
            || !graph.nodes.contains_key(&e.edge.source)
            || !graph.nodes.contains_key(&e.edge.target)
            || graph.edges.insert(e.id, e.edge).is_some()
        {
            return Err(Error::Invalid);
        }
    }
    if let Some(key) = key {
        if graph != old && !s.related(key)?.is_empty() {
            return Err(Error::Conflict);
        }
        s.update(&mut object, serde_json::to_value(graph)?, &draft.title)?;
    } else {
        object.body = serde_json::to_value(graph)?;
        s.put(&object)?;
        s.db.execute(
            "INSERT INTO sync_projects(kind,local) VALUES('graph',?)",
            [&object.id],
        )?;
    }
    let clean = revision(s.db, &object.id)?;
    Ok((object.id, clean))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{db, service};
    fn add(db: &mut Connection, content: Value) -> Value {
        service::execute_as(db, "personal", &id(), content, Audience::Personal).unwrap()
    }
    #[test]
    fn resolve_import_uses_the_exact_synced_id_even_for_identical_titles() {
        let db = db::open(":memory:".as_ref()).unwrap();
        super::super::initialize(&db).unwrap();
        let store = Store::authorized(&db, "personal").unwrap();
        let first = store.new_canvas("同名画布").unwrap();
        let second = store.new_canvas("同名画布").unwrap();
        let remote = uuid::Uuid::new_v4().to_string();
        let entry = Entry {
            kind: "canvas".into(),
            id: remote.clone(),
            version: 1,
            stamp: "1".into(),
        };
        assert_eq!(
            bound_target(&db, "canvas", &remote).unwrap()["target"],
            Value::Null
        );
        queue::note(&db, &entry, &second.id, 1, false).unwrap();
        assert_ne!(first.id, second.id);
        assert_eq!(
            bound_target(&db, "canvas", &remote).unwrap()["target"],
            json!({"kind":"canvas","id":second.id})
        );
        assert_eq!(
            bound_target(&db, "graph", &remote).unwrap()["target"],
            Value::Null
        );
        assert!(bound_target(&db, "card", "..").is_err());
        assert!(bound_target(&db, "any", &remote).is_err());
    }
    #[test]
    fn personal_enrollment_never_sweeps_old_or_generated_objects() {
        let mut db = db::open(":memory:".as_ref()).unwrap();
        super::super::initialize(&db).unwrap();
        let local = service::execute(
            &mut db,
            "personal",
            &id(),
            json!({"action":"newCard","title":"旧版","content":"只在本机"}),
        )
        .unwrap();
        let key = local["object"].as_str().unwrap();
        let s = Store::authorized(&db, "personal").unwrap();
        assert_eq!(s.document(key).unwrap()["canInclude"], false);
        assert_eq!(
            s.for_session(Audience::Personal).document(key).unwrap()["canInclude"],
            true
        );
        assert!(queue::dirty(&db).unwrap().is_empty());
        let opt = json!({"action":"includeProject","object":key,"version":1});
        assert!(service::execute(&mut db, "personal", &id(), opt.clone()).is_err());
        add(&mut db, opt);
        let graph = add(
            &mut db,
            json!({"action":"newGraph","title":"两个节点","members":["先","后"]}),
        );
        let graph_id = graph["object"].as_str().unwrap();
        let dirty = queue::dirty(&db).unwrap();
        assert_eq!(dirty.len(), 2);
        assert!(dirty.contains(&("card".to_owned(), key.to_owned())));
        assert!(dirty.contains(&("graph".to_owned(), graph_id.to_owned())));
        let doc = Store::authorized(&db, "personal")
            .unwrap()
            .document(graph_id)
            .unwrap();
        assert_eq!(doc["nodes"].as_array().unwrap().len(), 2);
        assert_eq!(doc["edges"].as_array().unwrap().len(), 1);
        assert_eq!(doc["canInclude"], false);
        assert!(Store::authorized(&db, "personal")
            .unwrap()
            .catalog()
            .unwrap()["views"]
            .as_array()
            .unwrap()
            .is_empty());
        let other = add(&mut db, json!({"action":"newSpace","title":"本机空间"}));
        service::execute_as(
            &mut db,
            other["space"].as_str().unwrap(),
            &id(),
            json!({"action":"newCard","title":"另一空间","content":"不参与上传"}),
            Audience::Personal,
        )
        .unwrap();
        assert_eq!(queue::dirty(&db).unwrap(), dirty);
    }

    #[test]
    fn first_download_is_a_graph_and_an_existing_canvas_binding_stays_a_canvas() {
        let mut db = db::open(":memory:".as_ref()).unwrap();
        super::super::initialize(&db).unwrap();
        let tx = db.transaction().unwrap();
        let store = Store::authorized(&tx, "personal").unwrap();
        let remote = id();
        let make = |key: &str, v: u64| {
            serde_json::from_value(json!({"kind":"graph","id":key,
                "version":v,"stamp":v.to_string(),"draft":{"title":"独立联图",
                  "nodes":[{"id":"a","type":"note","title":"首张卡片","content":"甲","x":0,"y":10},
                           {"id":"b","type":"note","title":"乙","content":"正文","x":210,"y":30}],
                  "edges":[{"id":"ab","source":"a","target":"b","directed":false,"label":"关系"}]}
            }))
            .unwrap()
        };
        assert!(matches!(
            import::apply(&tx, make(&remote, 1), false).unwrap(),
            import::Imported::Applied
        ));
        let item = Entry {
            kind: "graph".into(),
            id: remote.clone(),
            version: 1,
            stamp: "1".into(),
        };
        let local = queue::lookup(&tx, &item).unwrap().unwrap().local;
        let graph = store.document(&local).unwrap();
        assert_eq!(graph["title"], "独立联图");
        assert_eq!(graph["nodes"][0]["title"], "首张卡片");
        assert_eq!(graph["edges"][0]["label"], "关系");
        assert_eq!(graph["edges"][0]["directed"], false);
        assert!(store.catalog().unwrap()["views"]
            .as_array()
            .unwrap()
            .is_empty());
        assert!(matches!(
            import::apply(&tx, make(&remote, 1), false).unwrap(),
            import::Imported::Unchanged
        ));
        assert!(queue::dirty(&tx).unwrap().is_empty());
        let view = store.new_canvas("已有画布").unwrap();
        let legacy = Entry {
            kind: "graph".into(),
            id: id(),
            version: 1,
            stamp: "1".into(),
        };
        queue::note(&tx, &legacy, &view.id, view.version, false).unwrap();
        assert!(matches!(
            import::apply(&tx, make(&legacy.id, 2), false).unwrap(),
            import::Imported::Applied
        ));
        assert_eq!(queue::lookup(&tx, &legacy).unwrap().unwrap().local, view.id);
        assert_eq!(store.view(&view.id).unwrap().sheet.pins.len(), 2);
        assert!(queue::dirty(&tx).unwrap().is_empty());
    }

    #[test]
    fn graph_replay_remote_edit_and_member_edit_keep_the_same_identity() {
        let mut db = db::open(":memory:".as_ref()).unwrap();
        super::super::initialize(&db).unwrap();
        let graph = add(
            &mut db,
            json!({"action":"newGraph","title":"关系","members":["甲","乙"]}),
        );
        let key = graph["object"].as_str().unwrap();
        let tx = db.transaction().unwrap();
        let first = queue::stage(&tx, "graph".into(), key.into()).unwrap();
        assert_eq!(
            first.body,
            queue::stage(&tx, "graph".into(), key.into()).unwrap().body
        );
        let ack = Entry {
            kind: "graph".into(),
            id: id(),
            stamp: "1".into(),
            version: 1,
        };
        queue::complete(&tx, &first, &ack).unwrap();
        assert!(queue::dirty(&tx).unwrap().is_empty());
        let mut downloaded = first.body["draft"].clone();
        downloaded["nodes"][0]["content"] = json!("云端改动");
        downloaded["edges"][0]["directed"] = json!(false);
        let incoming = serde_json::from_value(
            json!({"kind":"graph","id":ack.id,"version":2,"stamp":"2","draft":downloaded}),
        )
        .unwrap();
        assert!(matches!(
            import::apply(&tx, incoming, false).unwrap(),
            import::Imported::Applied
        ));
        let store = Store::authorized(&tx, "personal").unwrap();
        let loaded = store.document(key).unwrap();
        assert_eq!(loaded["nodes"][0]["content"], "云端改动");
        assert_eq!(loaded["edges"][0]["directed"], false);
        assert!(queue::dirty(&tx).unwrap().is_empty());
        let g = store.get(key).unwrap().graph().unwrap();
        let mut node = store.get(&g.nodes.values().next().unwrap().card).unwrap();
        let mut body = node.body.clone();
        body["content"] = json!("本机编辑");
        let name = node.title.clone();
        store.update(&mut node, body, &name).unwrap();
        assert_eq!(
            queue::dirty(&tx).unwrap(),
            vec![("graph".to_owned(), key.to_owned())]
        );
        let again = queue::stage(&tx, "graph".into(), key.into()).unwrap();
        assert_eq!(again.body["id"], ack.id);
        assert_eq!(again.body["base"], "2");
        assert!(again.body["draft"]["nodes"]
            .as_array()
            .unwrap()
            .iter()
            .any(|n| n["content"] == "本机编辑"));
    }
}
