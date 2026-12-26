//! Device-only plans. Progress is stored per authorized library and space.
//! Version checks prevent a stale tab from deleting or replacing another edit.
use crate::{account::Active, db::Store, model::*};
use axum::{
    extract::{Path, Query},
    routing::{get, put},
    Extension, Json, Router,
};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Draft {
    title: String,
    notes: String,
    due_date: Option<String>,
    priority: String,
    completed: bool,
    #[serde(skip_serializing)]
    version: Option<u32>,
}
#[derive(Deserialize)]
struct Expected {
    version: u32,
}

fn plans(store: Store<'_>) -> Result<Value> {
    store.require("plans.local")?;
    let mut stmt = store
        .db
        .prepare("SELECT data FROM progress WHERE space=?1 AND kind='plan' ORDER BY rowid DESC")?;
    let mut rows = stmt.query([store.space])?;
    let mut items = vec![];
    while let Some(row) = rows.next()? {
        items.push(serde_json::from_str::<Value>(&row.get::<_, String>(0)?)?);
    }
    Ok(json!({"plans":items}))
}

fn save(store: Store<'_>, key: Option<Id>, mut draft: Draft) -> Result<Value> {
    store.require("plans.local")?;
    draft.title = draft.title.trim().to_string();
    if draft.title.is_empty()
        || draft.title.chars().count() > 200
        || draft.notes.chars().count() > 2000
        || !matches!(draft.priority.as_str(), "normal" | "important")
    {
        return Err(Error::Invalid);
    }
    if let Some(date) = draft.due_date.as_ref() {
        let valid:bool=store.db.query_row(
            "SELECT COALESCE((?1 BETWEEN '1000-01-01' AND '9999-12-31') AND date(?1,'+0 days')=?1,0)",
            [date],|r|r.get(0))?;
        if !valid {
            return Err(Error::Invalid);
        }
    }
    let (key, previous) = match (key, draft.version) {
        (None, None) => (id(), 0),
        (Some(key), Some(v)) if v > 0 && valid(&key) => (key, v),
        _ => return Err(Error::Invalid),
    };
    let version = previous.checked_add(1).ok_or(Error::Invalid)?;
    let mut plan = serde_json::to_value(&draft)?;
    plan["id"] = json!(key);
    plan["version"] = json!(version);
    let data = serde_json::to_string(&plan)?;
    let count = if previous == 0 {
        store.db.execute(
            "INSERT INTO progress(space,kind,id,version,data) VALUES(?1,'plan',?2,1,?3)",
            params![store.space, key, data],
        )?
    } else {
        store.db.execute(
            "UPDATE progress SET version=?3,data=?4
           WHERE space=?1 AND kind='plan' AND id=?2 AND version=?5",
            params![store.space, key, version, data, previous],
        )?
    };
    if count != 1 {
        return Err(Error::Conflict);
    }
    Ok(json!({"plan":plan}))
}

fn remove(store: Store<'_>, key: &str, version: u32) -> Result<Value> {
    store.require("plans.local")?;
    let count = store.db.execute(
        "DELETE FROM progress WHERE space=?1 AND kind='plan' AND id=?2 AND version=?3",
        params![store.space, key, version],
    )?;
    if count != 1 {
        return Err(Error::Conflict);
    }
    Ok(json!({"removed":true}))
}

type Reply = Result<Json<Value>>;
async fn all(Extension(a): Extension<Active>, Path(space): Path<Id>) -> Reply {
    a.run(move |db| plans(Store::authorized(db, &space)?)).await
}
async fn create(
    Extension(a): Extension<Active>,
    Path(space): Path<Id>,
    Json(plan): Json<Draft>,
) -> Reply {
    a.run(move |db| save(Store::authorized(db, &space)?, None, plan))
        .await
}
async fn update(
    Extension(a): Extension<Active>,
    Path((space, key)): Path<(Id, Id)>,
    Json(plan): Json<Draft>,
) -> Reply {
    a.run(move |db| save(Store::authorized(db, &space)?, Some(key), plan))
        .await
}
async fn delete(
    Extension(a): Extension<Active>,
    Path((space, key)): Path<(Id, Id)>,
    Query(q): Query<Expected>,
) -> Reply {
    a.run(move |db| remove(Store::authorized(db, &space)?, &key, q.version))
        .await
}
pub fn routes() -> Router<crate::http::App> {
    Router::new()
        .route("/api/spaces/{space}/plans", get(all).post(create))
        .route(
            "/api/spaces/{space}/plans/{key}",
            put(update).delete(delete),
        )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn isolate_plans_and_reject_stale_writes() {
        let db = crate::db::open(":memory:".as_ref()).unwrap();
        db.execute(
            "INSERT INTO spaces(id,title,owner) VALUES ('other','two','device')",
            [],
        )
        .unwrap();
        let first = Store::authorized(&db, "personal").unwrap();
        let second = Store::authorized(&db, "other").unwrap();
        let draft = |version| Draft {
            title: "Plan".into(),
            notes: String::new(),
            due_date: Some("2028-02-29".into()),
            priority: "normal".into(),
            completed: false,
            version,
        };
        let mut invalid = draft(None);
        invalid.due_date = Some("2027-02-29".into());
        assert!(matches!(save(first, None, invalid), Err(Error::Invalid)));
        let key = save(first, None, draft(None)).unwrap()["plan"]["id"]
            .as_str()
            .unwrap()
            .to_owned();
        assert_eq!(plans(second).unwrap()["plans"], json!([]));
        assert!(matches!(
            save(second, Some(key.clone()), draft(Some(1))),
            Err(Error::Conflict)
        ));
        save(first, Some(key.clone()), draft(Some(1))).unwrap();
        assert!(matches!(
            save(first, Some(key.clone()), draft(Some(1))),
            Err(Error::Conflict)
        ));
        assert!(matches!(remove(first, &key, 1), Err(Error::Conflict)));
        remove(first, &key, 2).unwrap();
        assert_eq!(plans(first).unwrap()["plans"], json!([]));
    }
}
