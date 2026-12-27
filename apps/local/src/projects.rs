//! One project per object. Only personal knowledge cards sync pin preferences.
use crate::{db::Store, model::*};
use information_core::placement::Edge;
use rusqlite::params;
use serde::Deserialize;
use serde_json::{json, Value};

const PAGE: usize = 24;
mod thumbnail;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProjectQuery {
    pub kind: String,
    pub category: String,
    #[serde(default)]
    pub offset: u32,
}

impl Store<'_> {
    pub fn projects(&self, q: ProjectQuery) -> Result<Value> {
        let active = self.resolution()?.active;
        if !active.contains("projects.index")
            || (q.category == "starred" && !active.contains("favorites"))
        {
            return Err(Error::Stopped);
        }
        if !matches!(q.kind.as_str(), "card" | "graph" | "canvas")
            || !matches!(
                q.category.as_str(),
                "all" | "pinned" | "starred" | "placed" | "unplaced" | "removed"
            )
        {
            return Err(Error::Invalid);
        }
        let locked = if q.kind == "card" {
            crate::sync::privacy::cards(*self)?
        } else {
            Default::default()
        };
        let mut stmt = crate::sync::dates::query(*self, include_str!("projects.sql"))?;
        let mut rows = stmt.query(params![self.space, q.kind, q.category, PAGE, q.offset])?;
        let mut items = vec![];
        let mut total: usize = 0;
        while let Some(row) = rows.next()? {
            total = row.get(9)?;
            let Some(key) = row.get::<_, Option<String>>(0)? else {
                continue;
            };
            let mut item = json!({
                "id":key,"title":row.get::<_,String>(1)?,"version":row.get::<_,u64>(2)?,
                "pinned":row.get::<_,bool>(3)?,
                "favorite":active.contains("favorites") && row.get::<_,bool>(4)?,
                "locations":row.get::<_,usize>(5)?,"view":row.get::<_,Option<String>>(6)?,
                "updated":row.get::<_,u64>(7)?
            });
            let body = row.get::<_, Option<String>>(8)?.unwrap_or_default();
            if q.kind == "card" {
                if locked.contains(&key) {
                    item["privacyLocked"] = json!(true);
                    items.push(item);
                    continue;
                }
                item["excerpt"] = json!(body);
                if let Some(image) = row.get::<_, Option<String>>(10)? {
                    let meta: Value = serde_json::from_str(&image)?;
                    item["image"] = json!({
                        "name":meta["name"].as_str().unwrap_or_default(),
                        "embedded":meta["embedded"] == 1
                    });
                }
            } else {
                self.preview(&q.kind, &body, &mut item)?;
            }
            items.push(item);
        }
        Ok(
            json!({"items":items,"total":total,"limit":PAGE,"offset":q.offset,"kind":q.kind,"space":self.space}),
        )
    }

    pub fn project_flag(&self, key: &str, kind: &str, on: bool) -> Result<Value> {
        let object = self.get(key)?;
        self.db.execute(
            if on {
                "INSERT OR IGNORE INTO progress(space,kind,id,version,data) VALUES(?1,?2,?3,1,'{}')"
            } else {
                "DELETE FROM progress WHERE space=?1 AND kind=?2 AND id=?3"
            },
            [self.space, kind, key],
        )?;
        if kind == "project-pin"
            && self.space == "personal"
            && object.kind == "card"
            && self.audience == crate::runtime::Audience::Personal
        {
            crate::sync::pins::changed(self.db, key)?;
        }
        Ok(json!({"object":key}))
    }
}

fn extent(value: Option<&Value>, fallback: f64) -> f64 {
    value
        .and_then(Value::as_f64)
        .filter(|n| *n > 0. && *n <= 1e8)
        .unwrap_or(fallback)
}
