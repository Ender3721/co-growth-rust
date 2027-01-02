//! Display metadata for the personal library. Never part of an object
//! snapshot, an upload, a conflict copy or a guest workspace.
use crate::{db::Store, model::Result, runtime::Audience};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Deserialize, Serialize)]
struct CardType {
    id: String,
    r#type: String,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct Pack {
    id: String,
    name: String,
    cards: Vec<String>,
}

#[derive(Deserialize, Serialize)]
struct Appearance {
    work: String,
    mode: String,
    shape: String,
    proportion: String,
    facets: String,
    corners: String,
    reflection: String,
}

#[derive(Deserialize, Serialize)]
struct Activity {
    level: u8,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct Gem {
    ready: bool,
    appearance: Option<Appearance>,
    activity: Activity,
}

#[derive(Deserialize, Serialize)]
struct Section {
    id: String,
    category: String,
    #[serde(rename = "updatedAt", default, skip_serializing_if = "Option::is_none")]
    updated_at: Option<u64>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Overview {
    counts: BTreeMap<String, u64>,
    recent_cards: Vec<String>,
    recent_canvases: Vec<String>,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Library {
    #[serde(rename = "spaceName", default, skip_serializing_if = "Option::is_none")]
    pub(super) space_name: Option<String>,
    #[serde(
        rename = "accountName",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub(super) account_name: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    sections: Vec<Section>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    overview: Option<Overview>,
    types: Vec<CardType>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    keywords: BTreeMap<String, Vec<String>>,
    packs: Vec<Pack>,
    gem: Option<Gem>,
}

pub(super) fn remember(db: &Connection, library: Option<Library>) -> Result<bool> {
    // A completed download from an older server has no reliable personal labels.
    let Some(data) = library else {
        return Ok(db.execute("DELETE FROM sync_card_library", [])? != 0);
    };
    Ok(db.execute(
        "INSERT INTO sync_card_library(singleton,data) VALUES(1,?)
         ON CONFLICT(singleton) DO UPDATE SET data=excluded.data WHERE data<>excluded.data",
        [serde_json::to_string(&data)?],
    )? != 0)
}

#[derive(Default)]
pub(crate) struct LocalLibrary {
    pub types: BTreeMap<String, String>,
    pub keywords: BTreeMap<String, Vec<String>>,
    pub card_dates: BTreeMap<String, (u64, u64)>,
    pub packs: Vec<Pack>,
    pub gem: Option<Gem>,
    pub available: bool,
}

// Join by the signed-in owner's replicated object/view, never title. Keep
// category through edits, but only reuse the online timestamp for a clean
// revision. An old server may omit sections. Local objects still stay usable.
pub(crate) fn project_index(s: Store<'_>, kind: &str) -> Result<Option<String>> {
    if kind=="card" || s.space!="personal" || s.audience!=Audience::Personal || !s.db.query_row(
        "SELECT count(*)=2 FROM sqlite_schema WHERE type='table' AND name IN ('sync_card_library','sync_items')",
        [],|r|r.get::<_,bool>(0))? {
        return Ok(None);
    }
    if !s.db.query_row(
        "SELECT EXISTS(SELECT 1 FROM sync_card_library WHERE singleton=1 AND
            (json_type(data,'$.overview')='object' OR json_array_length(data,'$.sections')>0))",
        [],
        |r| r.get::<_, bool>(0),
    )? {
        return Ok(None);
    }
    Ok(Some(s.db.query_row(
        "WITH catalog AS MATERIALIZED (
           SELECT json_extract(j.value,'$.id') AS remote,
             json_extract(j.value,'$.category') AS section,json_extract(j.value,'$.updatedAt') AS saved
           FROM sync_card_library lib,json_each(lib.data,'$.sections') j
           WHERE lib.singleton=1 AND
             ((?1='canvas' AND json_extract(j.value,'$.category') IN ('general','summary')) OR
              (?1='graph' AND json_extract(j.value,'$.category') IN ('build','conversation','document')))
         )
         SELECT json_group_array(json_array(COALESCE(v.object,i.local),c.section,
           CASE WHEN i.refresh=0 AND i.clean=COALESCE(v.revision,o.revision) THEN c.saved END,i.remote))
         FROM sync_items i LEFT JOIN views v ON v.space='personal' AND v.id=i.local
           LEFT JOIN objects o ON o.space='personal' AND o.id=i.local AND o.kind=i.kind
           JOIN catalog c ON c.remote=i.remote
         WHERE i.kind=?1", [kind], |row|row.get(0))?))
}

// Resolve only entries for this personal replica. The manifest can arrive
// before the objects, so missing or stale IDs must never open a different view.
pub(crate) fn overview(s: Store<'_>) -> Result<Option<serde_json::Value>> {
    if s.space != "personal" || s.audience != Audience::Personal || !s.db.query_row(
        "SELECT count(*)=2 FROM sqlite_schema WHERE type='table' AND name IN ('sync_card_library','sync_items')",
        [], |r|r.get::<_,bool>(0))? {
        return Ok(None);
    }
    let cached: Option<String> =
        s.db.query_row(
            "SELECT json_extract(data,'$.overview') FROM sync_card_library WHERE singleton=1",
            [],
            |r| r.get(0),
        )
        .optional()?
        .flatten();
    let Some(data) = cached else { return Ok(None) };
    let mut value: Overview = serde_json::from_str(&data)?;
    let mut query = s.db.prepare_cached(
        "SELECT local FROM sync_items WHERE kind=? AND remote=? AND refresh=0 AND stamp NOT LIKE 'protected:%'")?;
    for (kind, ids) in [
        ("canvas", &mut value.recent_canvases),
        ("card", &mut value.recent_cards),
    ] {
        let mut matched = Vec::new();
        for remote in ids.iter().take(6) {
            if let Some(local) = query
                .query_row([kind, remote.as_str()], |r| r.get::<_, String>(0))
                .optional()?
            {
                matched.push(local);
            }
        }
        *ids = matched;
    }
    Ok(Some(serde_json::to_value(value)?))
}

pub(crate) fn read(s: Store<'_>, visible: &BTreeSet<String>) -> Result<LocalLibrary> {
    if s.space != "personal" || s.audience != Audience::Personal || !s.db.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='sync_card_library')",
        [],|r|r.get::<_,bool>(0))? {
        return Ok(LocalLibrary::default());
    }
    let cached: Option<String> =
        s.db.query_row(
            "SELECT data FROM sync_card_library WHERE singleton=1",
            [],
            |r| r.get(0),
        )
        .optional()?;
    let Some(data) = cached else {
        return Ok(LocalLibrary::default());
    };
    let mut library: Library = serde_json::from_str(&data)?;
    let mut query =
        s.db.prepare_cached("SELECT remote,local FROM sync_items WHERE kind='card' AND refresh=0")?;
    let ids = query
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
        .collect::<rusqlite::Result<BTreeMap<_, _>>>()?;
    let resolve = |remote: &str| ids.get(remote).filter(|id| visible.contains(*id)).cloned();
    for pack in &mut library.packs {
        pack.cards = pack.cards.iter().filter_map(|id| resolve(id)).collect();
    }
    // Reuse source dates already downloaded for confirmed revisions.
    let mut dated = s.db.prepare_cached(
        "SELECT i.local,d.created,d.modified FROM sync_items i
        JOIN sync_object_dates d ON d.local=i.local AND d.remote=i.remote AND d.kind='card'
        JOIN objects o ON o.space='personal' AND o.id=i.local AND o.revision=d.revision
        WHERE i.kind='card' AND i.refresh=0 AND i.version=d.version AND i.clean=o.revision",
    )?;
    let card_dates = dated
        .query_map([], |r| Ok((r.get::<_, String>(0)?, (r.get(1)?, r.get(2)?))))?
        .filter(|entry| entry.as_ref().map_or(true, |(id, _)| visible.contains(id)))
        .collect::<rusqlite::Result<BTreeMap<_, _>>>()?;
    Ok(LocalLibrary {
        card_dates,
        keywords: library
            .keywords
            .into_iter()
            .filter_map(|(id, tags)| Some((resolve(&id)?, tags)))
            .collect(),
        types: library
            .types
            .into_iter()
            .filter_map(|t| Some((resolve(&t.id)?, t.r#type)))
            .collect(),
        packs: library.packs,
        gem: library.gem,
        available: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        projects::ProjectQuery,
        sync::{import, initialize, privacy},
    };
    use serde_json::json;

    #[test]
    fn build_graphs_are_a_subset_of_all_local_objects() {
        let db = crate::db::open(":memory:".as_ref()).unwrap();
        initialize(&db).unwrap();
        let owner = Store::authorized(&db, "personal")
            .unwrap()
            .for_session(Audience::Personal);
        let mut sections = Vec::new();
        let mut builds = Vec::new();
        for n in 0..319 {
            let graph = owner
                .new_graph("Same", vec!["A".into(), "B".into()])
                .unwrap();
            let local = graph["object"].as_str().unwrap();
            let section = match n {
                0..=6 => {
                    builds.push(local.to_owned());
                    "build"
                }
                7..=30 => "conversation",
                31..=54 => "document",
                _ => continue,
            };
            let remote = format!("graph-{n:03}");
            db.execute(
                "INSERT INTO sync_items(kind,remote,local,stamp,version,clean)
                 VALUES('graph',?,?,'1',1,1)",
                rusqlite::params![remote, local],
            )
            .unwrap();
            // Tie timestamps in pairs to check that the remote ID breaks ties.
            sections.push(json!({"id":remote,"category":section,"updatedAt":10000+n/2}));
        }
        let metadata = json!({"sections":sections,"types":[],"packs":[]});
        remember(&db, Some(serde_json::from_value(metadata).unwrap())).unwrap();
        let page = |category: &str| {
            owner
                .projects(ProjectQuery {
                    kind: "graph".into(),
                    category: category.into(),
                    ..Default::default()
                })
                .unwrap()
        };
        let build = page("build");
        assert_eq!(build["total"], 7);
        for (i, id) in builds.iter().rev().enumerate() {
            assert_eq!(build["items"][i]["id"], id.as_str());
            assert_eq!(build["items"][i]["updated"], 10000 + (6 - i) / 2);
        }
        assert_eq!(page("conversation")["total"], 24);
        assert_eq!(page("document")["total"], 24);
        assert_eq!(page("local")["total"], 264);
        assert_eq!(page("all")["total"], 319);
    }

    #[test]
    fn recent_canvases_use_owner_view_ids_in_account_order() {
        let db = crate::db::open(":memory:".as_ref()).unwrap();
        initialize(&db).unwrap();
        let guest = Store::authorized(&db, "personal").unwrap();
        let owner = guest.for_session(Audience::Personal);
        let mut views = Vec::new();
        for remote in ["a", "b", "c", "d"] {
            let view = owner.new_canvas("Same").unwrap();
            db.execute(
                "INSERT INTO sync_items(kind,remote,local,stamp,version,clean,refresh)
                 VALUES('canvas',?,?,?,1,?,?)",
                rusqlite::params![
                    remote,
                    view.id,
                    if remote == "b" { "protected:1" } else { "1" },
                    view.version,
                    remote == "d"
                ],
            )
            .unwrap();
            views.push(view.id);
        }
        let metadata = json!({
            "types":[],"packs":[],
            "overview":{"counts":{"canvas":5,"card":1,"graph":2},
                "recentCards":["missing"],"recentCanvases":["c","d","missing","b","a"]}
        });
        remember(&db, Some(serde_json::from_value(metadata).unwrap())).unwrap();
        assert!(overview(guest).unwrap().is_none());
        let data = overview(owner).unwrap().unwrap();
        assert_eq!(data["recentCanvases"], json!([views[2], views[0]]));
        assert_eq!(data["recentCards"], json!([]));
        assert_eq!(data["counts"]["canvas"], 5);
        // An explicitly empty catalog must not fall back to the legacy catch-all.
        let general = owner
            .projects(ProjectQuery {
                kind: "canvas".into(),
                category: "general".into(),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(general["total"], 0);
    }

    #[test]
    fn owner_categories_precede_pagination_and_do_not_overwrite_local_edits() {
        let db = crate::db::open(":memory:".as_ref()).unwrap();
        initialize(&db).unwrap();
        let guest = Store::authorized(&db, "personal").unwrap();
        let owner = guest.for_session(Audience::Personal);
        let mut sections = vec![];
        for n in 0..30 {
            let view = owner.new_canvas("Duplicate name").unwrap();
            let section = if n % 2 == 0 { "general" } else { "summary" };
            let remote = format!("canvas-{n:02}");
            db.execute(
                "INSERT INTO sync_items(kind,remote,local,stamp,version,clean)
                VALUES('canvas',?,?,'1',1,?)",
                rusqlite::params![remote, view.id, view.version],
            )
            .unwrap();
            sections.push(json!({"id":remote,"category":section,"updatedAt":10000+n}));
        }
        let metadata = json!({"sections":sections,"types":[],"packs":[]});
        assert!(remember(&db, Some(serde_json::from_value(metadata.clone()).unwrap())).unwrap());
        assert!(!remember(&db, Some(serde_json::from_value(metadata).unwrap())).unwrap());
        let page = |store: Store<'_>, category: &str| {
            store
                .projects(ProjectQuery {
                    kind: "canvas".into(),
                    category: category.into(),
                    ..Default::default()
                })
                .unwrap()
        };
        assert_eq!(page(owner, "general")["total"], 15);
        let summaries = page(owner, "summary");
        assert_eq!(summaries["total"], 15);
        assert_eq!(summaries["items"][0]["updated"], 10029);
        assert_eq!(page(owner, "all")["total"], 30);
        assert_eq!(page(owner, "local")["total"], 0);
        assert_eq!(page(guest, "summary")["total"], 0);
        owner.new_canvas("Duplicate name").unwrap();
        assert_eq!(page(owner, "local")["total"], 1);
        assert_eq!(page(owner, "general")["total"], 15);
        assert_eq!(page(owner, "all")["total"], 31);
        db.execute(
            "UPDATE sync_items SET clean=clean+1 WHERE remote='canvas-29'",
            [],
        )
        .unwrap();
        assert_eq!(page(owner, "summary")["total"], 15);
        assert!(!page(owner, "summary")["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|i| i["updated"] == 10029));
        remember(
            &db,
            Some(serde_json::from_value(json!({"types":[],"packs":[]})).unwrap()),
        )
        .unwrap();
        assert_eq!(page(owner, "summary")["total"], 0);
        assert_eq!(page(owner, "general")["total"], 31);
    }

    #[test]
    fn project_action_matches_the_owners_clean_sync_identity() {
        let db = crate::db::open(":memory:".as_ref()).unwrap();
        initialize(&db).unwrap();
        let guest = Store::authorized(&db, "personal").unwrap();
        let owner = guest.for_session(Audience::Personal);
        let remote = "cde88090-ffe6-40e6-8988-c49111516263";
        let data = json!({"kind":"card","id":remote,"version":1,"stamp":"1","draft":{
            "title":"Same","nodes":[{"id":"one","type":"note","title":"Same",
            "content":"content","x":0,"y":0}],"edges":[]}});
        import::apply(&db, serde_json::from_value(data).unwrap(), false).unwrap();
        let list = || {
            owner
                .projects(ProjectQuery {
                    kind: "card".into(),
                    category: "all".into(),
                    ..Default::default()
                })
                .unwrap()["items"][0]
                .clone()
        };
        assert_eq!(list()["accountCard"], remote);
        assert_eq!(list()["accountVersion"], 1);
        db.execute(
            "UPDATE sync_items SET stamp='protected:1' WHERE kind='card'",
            [],
        )
        .unwrap();
        let locked = list();
        assert_eq!(locked["viewProtected"], true);
        assert!(locked["excerpt"].is_null());
        db.execute("UPDATE sync_items SET clean=clean+1 WHERE kind='card'", [])
            .unwrap();
        assert!(list()["accountCard"].is_null());
        db.execute(
            "UPDATE sync_items SET refresh=1,clean=clean-1 WHERE kind='card'",
            [],
        )
        .unwrap();
        assert!(list()["accountCard"].is_null());
    }

    #[test]
    fn card_catalog_uses_only_visible_current_owner_mappings() {
        let db = crate::db::open(":memory:".as_ref()).unwrap();
        initialize(&db).unwrap();
        let guest = Store::authorized(&db, "personal").unwrap();
        let owner = guest.for_session(Audience::Personal);
        for id in ["score", "private", "same-title"] {
            let data = json!({"kind":"card","id":id,"version":1,"stamp":"1","draft":{
                "title":"Same title","nodes":[{"id":"one","type":"note","title":"Same title",
                "content":"正文".repeat(184),"x":0,"y":0}],"edges":[]}});
            import::apply(&db, serde_json::from_value(data).unwrap(), false).unwrap();
        }
        let privacy =
            serde_json::from_value(json!({"cards":["private"],"objects":[],"graphNodes":[]}))
                .unwrap();
        privacy::remember(&db, Some(&privacy)).unwrap();
        let record = json!({
            "types":[{"id":"score","type":"learning"},{"id":"private","type":"experience"}],
            "packs":[{"id":"p","name":"Mine","cards":["private","same-title","unknown"]}],
            "gem":{"ready":false,"appearance":null,"activity":{"level":1,"count":42},"answers":"never stored"}
        });
        let save = || remember(&db, Some(serde_json::from_value(record.clone()).unwrap())).unwrap();
        assert!(save());
        assert!(!save());
        let data: String = db
            .query_row("SELECT data FROM sync_card_library", [], |r| r.get(0))
            .unwrap();
        assert!(!data.contains("answers") && !data.contains("count"));
        let query = |mode: &str| ProjectQuery {
            kind: "card".into(),
            category: "all".into(),
            catalog: Some(mode.into()),
            lengths: true,
            ..Default::default()
        };
        let catalog = owner.projects(query("personal")).unwrap();
        let cards = catalog["cards"].as_array().unwrap();
        assert_eq!(cards.len(), 3);
        assert_eq!(cards.iter().filter(|c| c["type"] == "learning").count(), 1);
        assert_eq!(cards.iter().filter(|c| c["length"] == 368).count(), 2);
        let hidden = cards.iter().find(|c| c["privacyLocked"] == true).unwrap();
        assert!(hidden["length"].is_null() && hidden["type"].is_null());
        assert!(!catalog.to_string().contains("正文"));
        assert_eq!(
            owner.projects(query("packs")).unwrap()["groups"][0]["cards"],
            json!(["same-title"])
        );
        assert!(!guest.projects(query("personal")).unwrap()["available"]
            .as_bool()
            .unwrap());
        db.execute("UPDATE sync_items SET refresh=1 WHERE remote='score'", [])
            .unwrap();
        assert!(!owner
            .projects(query("personal"))
            .unwrap()
            .to_string()
            .contains("learning"));
        assert!(remember(&db, None).unwrap());
        assert!(owner.projects(query("personal")).unwrap()["gem"].is_null());
    }
}
