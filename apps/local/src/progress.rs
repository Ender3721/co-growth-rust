//! Extension-owned progress. References never carry permission to mutate cards.
use crate::{db::Store, model::*};
#[path = "reading.rs"]
pub mod reading;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Task {
    id: Id,
    title: String,
    node: Option<Id>,
    done: bool,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Guide {
    version: u64,
    goal: String,
    tasks: Vec<Task>,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Answer {
    pub card: Id,
    pub version: u64,
    pub result: String,
    pub answer: String,
    pub key: Id,
}
impl Store<'_> {
    pub fn progress(&self, vid: &str) -> Result<Value> {
        self.require("guide.tasks")?;
        self.view(vid)?;
        let field: Option<String> = self
            .db
            .query_row(
                "SELECT data FROM progress WHERE space=?1 AND kind='guide' AND id=?2",
                [self.space, vid],
                |r| r.get(0),
            )
            .optional()?;
        Ok(match field {
            Some(v) => serde_json::from_str(&v)?,
            None => json!({"version":0,"goal":"","tasks":[]}),
        })
    }
    pub fn save_progress(&self, vid: &str, plan: Guide) -> Result<Value> {
        let current = self.progress(vid)?;
        let old: Guide = serde_json::from_value(current)?;
        if old.version + 1 != plan.version {
            return Err(Error::Conflict);
        }
        if plan.tasks.len() > 500 || plan.goal.chars().count() > 180 {
            return Err(Error::Invalid);
        }
        let view = self.view(vid)?;
        let mut seen = std::collections::BTreeSet::new();
        for t in &plan.tasks {
            if !seen.insert(&t.id)
                || !valid(&t.id)
                || t.title.is_empty()
                || t.title.chars().count() > 240
            {
                return Err(Error::Invalid);
            }
            if let Some(n) = &t.node {
                if !view.sheet.pins.contains_key(n)
                    && !old.tasks.iter().any(|p| p.id == t.id && p.node == t.node)
                {
                    return Err(Error::Missing);
                }
            }
        }
        let n = self.db.execute(
            "INSERT INTO progress(space,kind,id,version,data) VALUES (?1,'guide',?2,?3,?4)
           ON CONFLICT(space,kind,id) DO UPDATE SET data=excluded.data, version=excluded.version
           WHERE progress.version=excluded.version-1",
            params![self.space, vid, plan.version, serde_json::to_string(&plan)?],
        )?;
        if n != 1 {
            return Err(Error::Conflict);
        }
        Ok(json!({"version":plan.version}))
    }
    pub fn answer(&self, a: Answer) -> Result<Value> {
        self.require("study.session")?;
        let o = self.get(&a.card)?;
        if o.kind != "card"
            || crate::sync::privacy::cards(*self)?.contains(&a.card)
            || !valid(&a.key)
            || !matches!(a.result.as_str(), "again" | "learned")
            || a.answer.len() > 20000
        {
            return Err(Error::Invalid);
        }
        if o.version != a.version {
            return Err(Error::Conflict);
        }
        let value = serde_json::to_string(&a)?;
        let mut time = now();
        let n=self.db.execute("INSERT OR IGNORE INTO progress(space,kind,id,version,data) VALUES (?1,'answer',?2,?3,?4)",
             params![self.space,a.key,time,value])?;
        if n == 0 {
            let (prior, original): (String, u64) = self.db.query_row(
                "SELECT data,version FROM progress WHERE space=?1 AND kind='answer' AND id=?2",
                [self.space, &a.key],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?;
            time = original;
            if prior != value {
                return Err(Error::Conflict);
            }
        }
        Ok(json!({"ok":true,"time":time}))
    }
    pub fn study_history(&self, card: &str, before: Option<Id>) -> Result<Value> {
        self.require("study.session")?;
        if self.get(card)?.kind != "card" || crate::sync::privacy::cards(*self)?.contains(card) {
            return Err(Error::Missing);
        }
        if before.as_deref().is_some_and(|id| !valid(id)) {
            return Err(Error::Invalid);
        }
        let mut statement = self.db.prepare(
            "SELECT id,version,json_extract(data,'$.result'),json_extract(data,'$.answer')
             FROM progress WHERE space=?1 AND kind='answer' AND json_extract(data,'$.card')=?2
               AND (?3 IS NULL OR (version,rowid)<(SELECT version,rowid FROM progress
                    WHERE space=?1 AND kind='answer' AND json_extract(data,'$.card')=?2 AND id=?3))
             ORDER BY version DESC,rowid DESC LIMIT 21",
        )?;
        let mut reviews = statement
            .query_map(params![self.space, card, before], |r| {
                Ok(json!({
                    "review_id":r.get::<_,String>(0)?, "studied_at":r.get::<_,u64>(1)?,
                    "result":r.get::<_,String>(2)?, "user_answer":r.get::<_,String>(3)?
                }))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let next = (reviews.len() > 20).then(|| reviews[19]["review_id"].clone());
        reviews.truncate(20);
        Ok(json!({"reviews":reviews,"next_cursor":next}))
    }
    pub fn study(&self) -> Result<Value> {
        self.require("study.session")?;
        let mut q=self.db.prepare("WITH recent AS (
          SELECT json_extract(data,'$.card') AS card,json_extract(data,'$.result') AS result,version AS time,
          COUNT(*) OVER (PARTITION BY json_extract(data,'$.card')) AS attempts,
          ROW_NUMBER() OVER (PARTITION BY json_extract(data,'$.card') ORDER BY version DESC,rowid DESC) AS rn
          FROM progress WHERE space=?1 AND kind='answer')
          SELECT o.id,o.title,o.revision,r.result,r.time,COALESCE(r.attempts,0) FROM objects o LEFT JOIN recent r ON r.card=o.id AND r.rn=1
          WHERE o.space=?1 AND o.archived=0 AND o.kind='card' AND o.redirect IS NULL ORDER BY COALESCE(r.time,0),o.created,o.id")?;
        let items=q.query_map([self.space],|r|Ok(json!({"id":r.get::<_,String>(0)?,"title":r.get::<_,String>(1)?,
            "version":r.get::<_,u64>(2)?,"result":r.get::<_,Option<String>>(3)?,"time":r.get::<_,Option<u64>>(4)?,"attempts":r.get::<_,u64>(5)?})))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        self.study_items(items)
    }
}
