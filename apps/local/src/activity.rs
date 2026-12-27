//! Account activity uses the same UTC counts as the dashboard. Local history
//! records when this device stored a revision, which may be much later.
use crate::{db::Store, model::*};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Deserialize, Serialize)]
pub(crate) struct Day {
    day: String,
    count: u64,
}

pub(crate) fn remember(db: &Connection, days: &[Day]) -> Result<bool> {
    if days.len() > 371
        || days.windows(2).any(|pair| pair[0].day >= pair[1].day)
        || days.iter().any(|item| {
            item.day.len() != 10
                || item.day.bytes().enumerate().any(|(i, c)| {
                    if i == 4 || i == 7 {
                        c != b'-'
                    } else {
                        !c.is_ascii_digit()
                    }
                })
        })
    {
        return Err(Error::Invalid);
    }
    Ok(db.execute(
        "INSERT INTO sync_activity(singleton,days) VALUES(1,?1)
      ON CONFLICT(singleton) DO UPDATE SET days=excluded.days WHERE days<>excluded.days",
        [serde_json::to_string(days)?],
    )? > 0)
}

impl Store<'_> {
    pub(crate) fn account_activity(&self) -> Result<Option<Vec<Day>>> {
        if self.space!="personal" || self.audience!=crate::runtime::Audience::Personal ||
            !self.db.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='sync_activity')",[],|r|r.get::<_,bool>(0))? {
            return Ok(None);
        }
        self.require("home.timeline")?;
        let days: Option<String> = self
            .db
            .query_row(
                "SELECT days FROM sync_activity WHERE singleton=1",
                [],
                |row| row.get(0),
            )
            .optional()?;
        Ok(days.and_then(|data| serde_json::from_str(&data).ok()))
    }
    pub fn activity(&self) -> Result<Vec<Value>> {
        self.require("home.timeline")?;
        let mut stmt = self.db.prepare(
            "SELECT date(saved/1000,'unixepoch'),count(*) FROM history
             WHERE space=?1 AND saved>=unixepoch('now','start of day','-364 days')*1000
             GROUP BY 1 ORDER BY 1",
        )?;
        let result = stmt
            .query_map([self.space], |row| {
                Ok(json!({"day":row.get::<_,String>(0)?,"count":row.get::<_,u64>(1)?}))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{db, runtime::Audience};
    #[test]
    fn account_days_survive_offline_and_never_rewrite_local_history() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("library.sqlite3");
        let db = db::open(&file).unwrap();
        let store = Store::authorized(&db, "personal")
            .unwrap()
            .for_session(Audience::Personal);
        assert!(store.account_activity().unwrap().is_none());
        crate::sync::initialize(&db).unwrap();
        store.new_canvas("local").unwrap();
        let prior = store.activity().unwrap();
        let dates = json!([{"day":"2026-01-10","count":12},{"day":"2026-02-08","count":5}]);
        let days: Vec<Day> = serde_json::from_value(dates.clone()).unwrap();
        assert!(remember(&db, &days).unwrap());
        assert!(!remember(&db, &days).unwrap());
        assert!(Store::authorized(&db, "personal")
            .unwrap()
            .account_activity()
            .unwrap()
            .is_none());
        drop(db);
        let db = db::open(&file).unwrap();
        crate::sync::initialize(&db).unwrap();
        let store = Store::authorized(&db, "personal")
            .unwrap()
            .for_session(Audience::Personal);
        assert_eq!(json!(store.account_activity().unwrap()), dates);
        assert_eq!(store.activity().unwrap(), prior);
        assert!(remember(&db, &[]).unwrap());
        assert_eq!(json!(store.account_activity().unwrap()), json!([]));
    }
}
