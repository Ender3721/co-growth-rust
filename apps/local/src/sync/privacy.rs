//! Owner-supplied labels are separate from content revisions and grants.
//! A placement may have a different local id from the original card.
use super::*;
use crate::runtime::Audience;
use std::collections::BTreeSet;

#[derive(Deserialize, Serialize, PartialOrd, Ord, PartialEq, Eq)]
struct Member {
    graph: String,
    node: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Privacy {
    pub(super) cards: BTreeSet<String>,
    objects: BTreeSet<String>,
    graph_nodes: BTreeSet<Member>,
}

pub(super) fn remember(db: &Connection, privacy: Option<&Privacy>) -> Result<bool> {
    // An older server with no metadata cannot clear the last known labels.
    let Some(labels) = privacy else {
        return Ok(false);
    };
    Ok(db.execute(
        "INSERT INTO sync_privacy(singleton,labels) VALUES(1,?)
        ON CONFLICT(singleton) DO UPDATE SET labels=excluded.labels
        WHERE sync_privacy.labels<>excluded.labels",
        [serde_json::to_string(labels)?],
    )? != 0)
}

pub(crate) fn cards(s: Store<'_>) -> Result<BTreeSet<String>> {
    if s.space != "personal"
        || s.audience != Audience::Personal
        || !s.db.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='sync_privacy')",
            [],
            |r| r.get::<_, bool>(0),
        )?
    {
        return Ok(BTreeSet::new());
    }
    // Resolve only the named graph members. Older clients materialized
    // standalone graphs as canvas views, whose members live in refs.
    let mut stmt = s.db.prepare_cached(
        "WITH members AS (
            SELECT i.local AS graph,json_extract(m.value,'$.node') AS node
            FROM sync_privacy p,json_each(p.labels,'$.graphNodes') m
            JOIN sync_items i ON i.kind='graph' AND i.remote=json_extract(m.value,'$.graph')
         )
         SELECT i.local FROM sync_privacy p,json_each(p.labels,'$.cards') c
           JOIN sync_items i ON i.kind='card' AND i.remote=c.value
         UNION SELECT b.local FROM sync_privacy p,json_each(p.labels,'$.objects') o
           JOIN sync_bindings b ON b.remote=o.value
         UNION SELECT json_extract(n.value,'$.card') FROM members m
           JOIN current_objects g ON g.space='personal' AND g.id=m.graph AND g.kind='graph'
           JOIN json_each(g.snapshot,'$.body.nodes') n ON n.key=m.node
         UNION SELECT r.object FROM members m JOIN refs r
           ON r.space='personal' AND r.view=m.graph AND r.node=m.node",
    )?;
    let keys = stmt
        .query_map([], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(keys)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn privacy_follows_account_links_without_editing_or_uploading_cards() {
        let db = crate::db::open(":memory:".as_ref()).unwrap();
        initialize(&db).unwrap();
        let locked: Privacy =
            serde_json::from_value(json!({"cards":["source"],"objects":["placed"],
            "graphNodes":[{"graph":"cluster","node":"one"}]}))
            .unwrap();
        assert!(remember(&db, Some(&locked)).unwrap());
        let guest = Store::authorized(&db, "personal").unwrap();
        let owner = guest.for_session(Audience::Personal);
        assert!(cards(owner).unwrap().is_empty());
        for (kind, key) in [("card", "source"), ("graph", "cluster")] {
            let doc=serde_json::from_value(json!({"kind":kind,"id":key,"stamp":"1","version":1,
                "draft":{"title":"private","nodes":[{"id":"one","type":"note","title":"private","content":"kept","x":1,"y":0}],"edges":[]}})).unwrap();
            import::apply(&db, doc, false).unwrap();
        }
        let alias = queue::local_for(&db, "placed", Some("local-id")).unwrap();
        let marked = cards(owner).unwrap();
        assert_eq!(marked.len(), 3);
        assert!(marked.contains("source") && marked.contains(&alias));
        assert!(cards(guest).unwrap().is_empty());
        let page = owner
            .projects(serde_json::from_value(json!({"kind":"card","category":"all"})).unwrap())
            .unwrap();
        assert_eq!(page["total"], 2);
        for item in page["items"].as_array().unwrap() {
            assert_eq!(item["privacyLocked"], true);
            assert!(item.get("excerpt").is_none() && item.get("image").is_none());
            let doc = owner.document(item["id"].as_str().unwrap()).unwrap();
            assert_eq!(doc["privacyLocked"], true);
            assert_eq!(doc["nodes"][0]["content"], "kept");
        }
        assert!(!remember(&db, Some(&locked)).unwrap());
        assert!(!remember(&db, None).unwrap());
        assert_eq!(cards(owner).unwrap(), marked);
        let clear =
            serde_json::from_value(json!({"cards":[],"objects":[],"graphNodes":[]})).unwrap();
        assert!(remember(&db, Some(&clear)).unwrap());
        assert!(cards(owner).unwrap().is_empty());
        assert!(queue::dirty(&db).unwrap().is_empty());
        assert_eq!(owner.document("source").unwrap()["version"], 1);
    }
}
