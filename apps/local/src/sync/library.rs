//! Display metadata for the personal card library. Never part of an object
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
pub(super) struct Library {
    types: Vec<CardType>,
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
    pub packs: Vec<Pack>,
    pub gem: Option<Gem>,
    pub available: bool,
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
    Ok(LocalLibrary {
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
