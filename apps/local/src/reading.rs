//! Space-owned learning progress never edits a card or queues a content upload.
use crate::{db::Store, model::*, sync};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

const DURATION: u64 = 15_000;
const POINTS: u64 = 5;
fn day(timestamp: u64) -> u64 {
    (timestamp + 8 * 3_600_000) / 86_400_000
}

#[derive(Deserialize)]
pub struct Input {
    card: Id,
    version: u64,
    #[serde(flatten)]
    action: Action,
}
#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
enum Action {
    Membership { enabled: bool },
    Start {},
    Finish { reading: Id },
}
#[derive(Serialize, Deserialize, Default)]
struct Reading {
    enabled: bool,
    mastery: u64,
    day: Option<u64>,
}
#[derive(Deserialize, Serialize)]
struct Visit {
    id: Id,
    card: Id,
    version: u64,
    started: u64,
    receipt: Option<Value>,
}

impl Store<'_> {
    pub(super) fn study_items(&self, rows: Vec<Value>) -> Result<Value> {
        let locked = sync::privacy::cards(*self)?;
        let mut remote = BTreeMap::new();
        if self.space=="personal" && self.audience==crate::runtime::Audience::Personal &&
            self.db.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='sync_items')",[],|r|r.get::<_,bool>(0))? {
            let mut query=self.db.prepare_cached("SELECT local,remote FROM sync_items WHERE kind='card' AND refresh=0")?;
            remote=query.query_map([],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?)))?.collect::<rusqlite::Result<_>>()?;
        }
        let mut stmt = self
            .db
            .prepare_cached("SELECT id,data FROM progress WHERE space=? AND kind='reading'")?;
        let saved = stmt
            .query_map([self.space], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?
            .collect::<rusqlite::Result<BTreeMap<_, _>>>()?;
        let today = day(now());
        let mut items = vec![];
        for mut row in rows {
            let card = row["id"].as_str().ok_or(Error::Invalid)?.to_owned();
            if locked.contains(&card) {
                continue;
            }
            let progress: Reading = saved
                .get(&card)
                .map(|s| serde_json::from_str(s))
                .transpose()?
                .unwrap_or_default();
            row["remote"] = json!(remote.get(&card));
            row["enabled"] = json!(progress.enabled);
            row["mastery"] = json!(progress.mastery);
            row["today"] = json!(progress.day.is_some_and(|d| d >= today));
            items.push(row);
        }
        Ok(json!({"items":items}))
    }
    pub fn reading(&self, input: Input) -> Result<Value> {
        self.reading_at(input, now())
    }
    fn reading_at(&self, input: Input, timestamp: u64) -> Result<Value> {
        self.require("study.session")?;
        let tx = self.db.unchecked_transaction()?;
        let card = self.get(&input.card)?;
        if card.kind != "card" || sync::privacy::cards(*self)?.contains(&input.card) {
            return Err(Error::Missing);
        }
        if card.version != input.version {
            return Err(Error::Conflict);
        }
        let raw: Option<String> = tx
            .query_row(
                "SELECT data FROM progress WHERE space=? AND kind='reading' AND id=?",
                [self.space, &card.id],
                |r| r.get(0),
            )
            .optional()?;
        let mut state: Reading = raw
            .map(|r| serde_json::from_str(&r))
            .transpose()?
            .unwrap_or_default();
        let save_visit = |v: &Visit| -> Result<()> {
            tx.execute("INSERT INTO progress(space,kind,id,version,data) VALUES(?1,'reading-visit','active',?2,?3)
                ON CONFLICT(space,kind,id) DO UPDATE SET version=excluded.version,data=excluded.data",
                params![self.space,timestamp,serde_json::to_string(v)?])?;
            Ok(())
        };
        let today = day(timestamp);
        let credited = state.day.is_some_and(|d| d >= today);
        let response = match input.action {
            Action::Membership { enabled } => {
                state.enabled = enabled;
                tx.execute("DELETE FROM progress WHERE space=? AND kind='reading-visit' AND json_extract(data,'$.card')=?",
                    [self.space,&card.id])?;
                json!({"card_id":card.id,"study_enabled":enabled})
            }
            _ if !state.enabled => return Err(Error::Missing),
            Action::Start {} => {
                let visit = Visit {
                    id: id(),
                    card: card.id.clone(),
                    version: card.version,
                    started: timestamp,
                    receipt: None,
                };
                save_visit(&visit)?;
                json!({"card_id":card.id,"reading_id":visit.id,"duration_ms":DURATION,"already_read_today":credited})
            }
            Action::Finish { reading } => {
                let raw:String=tx.query_row("SELECT data FROM progress WHERE space=? AND kind='reading-visit' AND id='active'",
                    [self.space],|r|r.get(0))?;
                let mut visit: Visit = serde_json::from_str(&raw)?;
                if visit.id != reading
                    || visit.card != card.id
                    || visit.version != card.version
                    || timestamp.saturating_sub(visit.started) < DURATION
                {
                    return Err(Error::Conflict);
                }
                if let Some(receipt) = visit.receipt {
                    return Ok(receipt);
                }
                let gained = if credited {
                    0
                } else {
                    POINTS.min(100_u64.saturating_sub(state.mastery))
                };
                if !credited {
                    state.day = Some(today);
                    state.mastery += gained;
                }
                let receipt = json!({"card_id":card.id,"reading_id":reading,"gained":gained,"knowledge_mastery":state.mastery});
                visit.receipt = Some(receipt.clone());
                save_visit(&visit)?;
                receipt
            }
        };
        tx.execute(
            "INSERT INTO progress(space,kind,id,version,data) VALUES(?1,'reading',?2,?3,?4)
            ON CONFLICT(space,kind,id) DO UPDATE SET version=excluded.version,data=excluded.data",
            params![
                self.space,
                card.id,
                timestamp,
                serde_json::to_string(&state)?
            ],
        )?;
        tx.commit()?;
        Ok(response)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn practice_history_is_scoped_paginated_and_survives_removing_from_learning() {
        let home = tempfile::tempdir().unwrap();
        let db = crate::db::open(&home.path().join("library.sqlite3")).unwrap();
        crate::runtime::attach(&db, home.path()).unwrap();
        let store = Store::authorized(&db, "personal").unwrap();
        let card = Object::new("card", "复习", json!({"content":"正文"}));
        let other = Object::new("card", "另一张", json!({"content":"分开"}));
        store.put(&card).unwrap();
        store.put(&other).unwrap();
        let membership = |enabled: bool| {
            store
                .reading(
                    serde_json::from_value(
                        json!({"action":"membership","enabled":enabled,"card":card.id,"version":1}),
                    )
                    .unwrap(),
                )
                .unwrap();
        };
        membership(true);
        for n in 0..21 {
            let key = id();
            let save = || {
                store
                    .answer(crate::progress::Answer {
                        card: card.id.clone(),
                        version: 1,
                        result: "learned".into(),
                        answer: n.to_string(),
                        key: key.clone(),
                    })
                    .unwrap()
            };
            assert_eq!(save(), save());
        }
        membership(false);
        let first = store.study_history(&card.id, None).unwrap();
        assert_eq!(first["reviews"].as_array().unwrap().len(), 20);
        let cursor = first["next_cursor"].as_str().unwrap().to_owned();
        let second = store.study_history(&card.id, Some(cursor.clone())).unwrap();
        assert_eq!(second["reviews"].as_array().unwrap().len(), 1);
        assert!(second["next_cursor"].is_null());
        assert_eq!(
            store.study_history(&other.id, Some(cursor)).unwrap()["reviews"],
            json!([])
        );
        let page = store.study().unwrap();
        let row = page["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["id"] == card.id)
            .unwrap();
        assert_eq!(row["attempts"], 21);
        assert_eq!(row["enabled"], false);
    }
    #[test]
    fn dwell_is_continuous_daily_scoped_and_replay_safe() {
        let home = tempfile::tempdir().unwrap();
        let db = crate::db::open(&home.path().join("library.sqlite3")).unwrap();
        crate::runtime::attach(&db, home.path()).unwrap();
        let store = Store::authorized(&db, "personal").unwrap();
        let card = Object::new("card", "读一读", json!({"content":"正文"}));
        store.put(&card).unwrap();
        let call = |action: Value, ms: u64| {
            let mut body = action;
            body["card"] = json!(card.id);
            body["version"] = json!(1);
            store.reading_at(serde_json::from_value(body).unwrap(), ms)
        };
        let begin = |at| call(json!({"action":"start"}), at);
        let finish = |v: &Value, at| call(json!({"action":"finish","reading":v["reading_id"]}), at);
        assert!(begin(0).is_err());
        call(json!({"action":"membership","enabled":true}), 1).unwrap();
        let early = begin(2).unwrap();
        assert!(finish(&early, 14999).is_err());
        let active = begin(5000).unwrap();
        assert!(finish(&early, 20000).is_err());
        let receipt = finish(&active, 20000).unwrap();
        assert_eq!(receipt["gained"], 5);
        assert_eq!(receipt, finish(&active, 22000).unwrap());
        let duplicate = begin(30000).unwrap();
        assert_eq!(duplicate["already_read_today"], true);
        assert_eq!(finish(&duplicate, 45000).unwrap()["gained"], 0);
        let tomorrow = begin(16 * 3600000).unwrap();
        assert_eq!(tomorrow["already_read_today"], false);
        assert_eq!(
            finish(&tomorrow, 16 * 3600000 + DURATION).unwrap()["knowledge_mastery"],
            10
        );
        call(json!({"action":"membership","enabled":false}), 17 * 3600000).unwrap();
        assert!(begin(18 * 3600000).is_err());
        assert_eq!(store.get(&card.id).unwrap().version, 1);
        assert_eq!(store.study().unwrap()["items"][0]["mastery"], 10);
    }
}
