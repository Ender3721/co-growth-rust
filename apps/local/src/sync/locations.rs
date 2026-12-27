//! Source references for search only. Never connect otherwise independent objects
//! or queue an upload because a source card and its placement share a name.
use super::Manifest;
use crate::{db::Store, model::Result, runtime::Audience};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(super) enum Location {
    Canvas {
        card: String,
        target: String,
        node: String,
        object: String,
    },
    Graph {
        card: String,
        target: String,
        node: String,
    },
}

pub(super) fn remember(db: &Connection, manifest: &Manifest) -> Result<()> {
    // Older servers cannot describe these relationships. Keep existing verified
    // links until a server sends the new field, including a real empty list.
    let Some(entries) = &manifest.card_locations else {
        return Ok(());
    };
    let stamps = manifest
        .items
        .iter()
        .map(|e| ((e.kind.as_str(), e.id.as_str()), &e.stamp))
        .collect::<BTreeMap<_, _>>();
    let records = entries
        .iter()
        .filter_map(|r| {
            let (card, kind, target) = match r {
                Location::Canvas { card, target, .. } => (card, "canvas", target),
                Location::Graph { card, target, .. } => (card, "graph", target),
            };
            if !stamps.contains_key(&("card", card.as_str())) {
                return None;
            }
            Some((r, stamps.get(&(kind, target.as_str()))?))
        })
        .collect::<Vec<_>>();
    db.execute("INSERT INTO sync_card_locations(singleton,entries) VALUES(1,?)
       ON CONFLICT(singleton) DO UPDATE SET entries=excluded.entries WHERE entries<>excluded.entries",
       [serde_json::to_string(&records)?])?;
    Ok(())
}

// Resolve remote identities in the authorized account each time. A deleted
// placement, independent copy or out-of-date target must never receive a jump.
pub(crate) fn sources(
    s: Store<'_>,
    wanted: &str,
) -> Result<Vec<(String, String, String, String, String)>> {
    if s.space!="personal" || s.audience!=Audience::Personal || !s.db.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='sync_card_locations')",[],|r|r.get::<_,bool>(0))? {
        return Ok(vec![]);
    }
    let mut statement=s.db.prepare_cached(
        "WITH links AS MATERIALIZED (
            SELECT i.local AS source,d.kind,d.local AS target,
                   json_extract(e.value,'$[0].node') AS node,json_extract(e.value,'$[0].object') AS object
            FROM sync_card_locations p, json_each(p.entries) e
            JOIN sync_items i ON i.kind='card' AND i.refresh=0 AND i.remote=json_extract(e.value,'$[0].card')
            JOIN sync_items d ON d.kind=json_extract(e.value,'$[0].kind')
              AND d.remote=json_extract(e.value,'$[0].target') AND d.refresh=0 AND d.stamp=json_extract(e.value,'$[1]')
            WHERE i.local IN (SELECT value FROM json_each(?1))
        )
        SELECT l.source,r.object,'canvas',l.target,l.node FROM links l JOIN sync_bindings b ON b.remote=l.object
          JOIN refs r ON r.space='personal' AND r.object=b.local AND r.view=l.target AND r.node=l.node
          WHERE l.kind='canvas'
        UNION SELECT l.source,json_extract(n.value,'$.card'),'graph',l.target,l.node FROM links l
          JOIN current_objects g ON g.space='personal' AND g.id=l.target AND g.kind='graph'
            AND g.archived=0 AND g.redirect IS NULL
          JOIN json_each(g.snapshot,'$.body.nodes') n ON n.key=l.node
          WHERE l.kind='graph' AND json_type(n.value,'$.card')='text'
        UNION SELECT l.source,r.object,'canvas',l.target,l.node FROM links l JOIN refs r
          ON r.space='personal' AND r.view=l.target AND r.node=l.node
          JOIN objects o ON o.space=r.space AND o.id=r.object AND o.kind='card'
          WHERE l.kind='graph'")?;
    let values = statement
        .query_map([wanted], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(values)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sync::{import, initialize, queue};
    use serde_json::json;

    #[test]
    fn sources_are_scoped_to_the_owner_and_the_current_placement() {
        let db = crate::db::open(":memory:".as_ref()).unwrap();
        initialize(&db).unwrap();
        let guest = Store::authorized(&db, "personal").unwrap();
        let owner = guest.for_session(Audience::Personal);
        let mut items = Vec::new();
        for (kind, id) in [
            ("card", "source"),
            ("card", "same-title"),
            ("graph", "cluster"),
        ] {
            let mut doc = json!({"kind":kind,"id":id,"stamp":"1","version":1});
            items.push(doc.clone());
            doc["draft"] = json!({"title":"duplicate","nodes":[{"id":"one","type":"note","title":"duplicate","content":"local","x":0,"y":0}],"edges":[]});
            import::apply(&db, serde_json::from_value(doc).unwrap(), false).unwrap();
        }
        let mut data = json!({"items":items, "favorites":[]});
        let save = |data: &serde_json::Value| {
            remember(&db, &serde_json::from_value(data.clone()).unwrap()).unwrap()
        };
        let links = || sources(owner, r#"["source","same-title"]"#).unwrap();
        save(&data);
        assert!(links().is_empty());
        let legacy = data.clone();
        data["cardLocations"] = json!([
            {"kind":"graph","card":"source","target":"cluster","node":"one"},
            {"kind":"graph","card":"source","target":"cluster","node":"missing"},
            {"kind":"graph","card":"foreign","target":"cluster","node":"one"},
            {"kind":"graph","card":"source","target":"unreadable","node":"one"}
        ]);
        save(&data);
        let actual = links();
        assert_eq!(actual.len(), 1);
        assert_eq!(actual[0].0, "source");
        let target: String = db
            .query_row(
                "SELECT local FROM sync_items WHERE kind='graph' AND remote='cluster'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(actual[0].3, target);
        assert_eq!(actual[0].4, "one");
        assert!(sources(guest, r#"["source"]"#).unwrap().is_empty());
        assert!(sources(owner, r#"["same-title"]"#).unwrap().is_empty());
        save(&legacy);
        assert_eq!(links(), actual);
        db.execute("UPDATE sync_items SET stamp='2' WHERE remote='cluster'", [])
            .unwrap();
        assert!(links().is_empty());
        db.execute("UPDATE sync_items SET stamp='1' WHERE remote='cluster'", [])
            .unwrap();
        db.execute("UPDATE sync_items SET refresh=1 WHERE remote='source'", [])
            .unwrap();
        assert!(links().is_empty());
        db.execute("UPDATE sync_items SET refresh=0 WHERE remote='source'", [])
            .unwrap();
        assert_eq!(links(), actual);
        data["cardLocations"] = json!([]);
        save(&data);
        assert!(links().is_empty());
        assert!(queue::dirty(&db).unwrap().is_empty());
    }
}
