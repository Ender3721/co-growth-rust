//! Narrow keys for cross-page filters and locale-aware sorting. The caller
//! requests just the selected page of previews through the regular project query.
use crate::{db::Store, model::Result, sync};
use rusqlite::params;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

pub(super) fn catalog(
    s: Store<'_>,
    category: &str,
    mode: &str,
    lengths: bool,
    locked: &BTreeSet<String>,
) -> Result<Value> {
    let mut query = sync::dates::query(s, concat!(include_str!("keys.sql"),"
        SELECT id,title,created,saved,pinned,
          CASE WHEN ?4 AND id NOT IN (SELECT value FROM json_each(?5)) THEN
            (SELECT coalesce(length(json_extract(h.snapshot,'$.body.content')),0)
               FROM history h WHERE h.space=?1 AND h.id=projects.id AND h.revision=projects.revision)
          END AS size
        FROM projects ORDER BY pinned DESC,saved DESC,created DESC,id"))?;
    let mut rows = query.query(params![
        s.space,
        "card",
        category,
        lengths,
        serde_json::to_string(locked)?,
        Option::<String>::None,
        Option::<String>::None
    ])?;
    let mut cards = vec![];
    let mut visible = BTreeSet::new();
    while let Some(r) = rows.next()? {
        let id = r.get::<_, String>(0)?;
        let mut card = json!({"id":id,"title":r.get::<_,String>(1)?,
            "created":r.get::<_,u64>(2)?,"updated":r.get::<_,u64>(3)?,
            "pinned":r.get::<_,bool>(4)?});
        if locked.contains(&id) {
            card["privacyLocked"] = json!(true);
        } else {
            visible.insert(id);
            if lengths {
                card["length"] = json!(r.get::<_, u64>(5)?);
            }
        }
        cards.push(card);
    }
    let library = sync::library::read(s, &visible)?;
    for card in &mut cards {
        if let Some(kind) = card["id"].as_str().and_then(|id| library.types.get(id)) {
            card["type"] = json!(kind);
        }
    }
    let mut result =
        json!({"space":s.space,"cards":cards,"limit":super::PAGE,"available":library.available});
    match mode {
        "personal" => result["gem"] = json!(library.gem),
        "packs" => result["groups"] = json!(library.packs),
        "linked" => result["groups"] = graphs(s, &visible)?,
        _ => {}
    }
    Ok(result)
}

fn graphs(s: Store<'_>, visible: &BTreeSet<String>) -> Result<Value> {
    let mut graphs = BTreeMap::<String, (String, BTreeSet<String>)>::new();
    let mut stmt = s.db.prepare_cached(
        "SELECT g.id,g.title,json_extract(n.value,'$.card') FROM current_objects g
         JOIN json_each(g.snapshot,'$.body.nodes') n
         WHERE g.space=?1 AND g.kind='graph' AND g.archived=0 AND g.redirect IS NULL
           AND json_type(n.value,'$.card')='text'
           AND NOT EXISTS(SELECT 1 FROM progress p WHERE p.space=g.space AND p.id=g.id AND p.kind='project-removed')"
    )?;
    let mut rows = stmt.query([s.space])?;
    while let Some(r) = rows.next()? {
        let members = &mut graphs
            .entry(r.get(0)?)
            .or_insert((r.get(1)?, BTreeSet::new()))
            .1;
        let id: String = r.get(2)?;
        if visible.contains(&id) {
            members.insert(id);
        }
    }
    // A synchronized source and the graph's copy have distinct local IDs.
    for (source, local, kind, target, _) in
        sync::locations::sources(s, &serde_json::to_string(visible)?)?
    {
        if kind == "graph" {
            if let Some((_, members)) = graphs.get_mut(&target) {
                members.remove(&local);
                members.insert(source);
            }
        }
    }
    Ok(Value::Array(
        graphs
            .into_iter()
            .filter(|(_, (_, cards))| !cards.is_empty())
            .map(|(id, (name, cards))| json!({"id":id,"name":name,"cards":cards}))
            .collect(),
    ))
}
