//! One project per object. Only personal knowledge cards sync pin preferences.
use crate::{db::Store, model::*};
use information_core::placement::Edge;
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};

const PAGE: usize = 24;
mod cards;
mod thumbnail;

#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProjectQuery {
    pub kind: String,
    pub category: String,
    #[serde(default)]
    pub offset: u32,
    pub catalog: Option<String>,
    #[serde(default)]
    pub lengths: bool,
    pub ids: Option<String>,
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
                (q.kind.as_str(), q.category.as_str()),
                (
                    _,
                    "all" | "pinned" | "starred" | "placed" | "unplaced" | "removed"
                ) | ("canvas", "general" | "summary" | "local")
                    | ("graph", "build" | "conversation" | "document" | "local")
            )
        {
            return Err(Error::Invalid);
        }
        let locked = if q.kind == "card" {
            crate::sync::privacy::cards(*self)?
        } else {
            Default::default()
        };
        if (q.catalog.is_some() && (q.kind != "card" || q.offset != 0))
            || (q.ids.is_some() && (q.kind == "graph" || q.offset != 0))
        {
            return Err(Error::Invalid);
        }
        if let Some(mode) = q.catalog {
            if q.ids.is_some()
                || !matches!(mode.as_str(), "cards" | "linked" | "packs" | "personal")
            {
                return Err(Error::Invalid);
            }
            return cards::catalog(*self, &q.category, &mode, q.lengths, &locked);
        }
        if q.lengths {
            return Err(Error::Invalid);
        }
        if let Some(ids) = q.ids.as_ref() {
            let ids: Vec<String> = serde_json::from_str(ids).map_err(|_| Error::Invalid)?;
            if ids.is_empty()
                || ids.len() > PAGE
                || ids.iter().any(|id| id.is_empty() || id.len() > 255)
            {
                return Err(Error::Invalid);
            }
        }
        // Never match by title or local UUID. Only the current owner may act
        // on a confirmed sync mapping, and never from an unsent revision.
        let mut account_card = if q.kind == "card"
            && self.space == "personal"
            && self.audience == crate::runtime::Audience::Personal
            && active.contains("device.sync")
            && self.db.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='sync_items')", [], |r| r.get::<_,bool>(0))?
        {
            Some(self.db.prepare_cached("SELECT remote,stamp,version FROM sync_items
                WHERE kind='card' AND local=? AND clean=? AND refresh=0")?)
        } else { None };
        let filtered = crate::sync::library::project_index(*self, &q.kind)?;
        let mut stmt = crate::sync::dates::query(
            *self,
            concat!(
                include_str!("projects/keys.sql"),
                include_str!("projects.sql")
            ),
        )?;
        let mut rows = stmt.query(params![
            self.space, q.kind, q.category, PAGE, q.offset, q.ids, filtered
        ])?;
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
                if let Some(ref mut stmt) = account_card {
                    if let Some((remote, stamp, account_version)) = stmt
                        .query_row(params![key, row.get::<_, u64>(2)?], |r| {
                            Ok((
                                r.get::<_, String>(0)?,
                                r.get::<_, String>(1)?,
                                r.get::<_, u64>(2)?,
                            ))
                        })
                        .optional()?
                    {
                        if uuid::Uuid::parse_str(&remote).is_ok_and(|id| id.to_string() == remote) {
                            item["accountCard"] = json!(remote);
                            item["accountVersion"] = json!(account_version);
                            if stamp.starts_with("protected:") {
                                item["viewProtected"] = json!(true);
                                item["privacyLocked"] = json!(true);
                                items.push(item);
                                continue;
                            }
                        }
                    }
                }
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
        if q.kind == "card" && !items.is_empty() {
            let visible = items
                .iter()
                .filter(|item| item["privacyLocked"] != true)
                .filter_map(|item| item["id"].as_str().map(str::to_owned))
                .collect();
            let mut library = crate::sync::library::read(*self, &visible)?;
            for item in &mut items {
                if item["privacyLocked"] == true {
                    continue;
                }
                let Some(id) = item["id"].as_str().map(str::to_owned) else {
                    continue;
                };
                item["cardType"] =
                    json!(library.types.remove(&id).as_deref().unwrap_or("knowledge"));
                if let Some(&(_, updated)) = library.card_dates.get(&id) {
                    item["updated"] = json!(updated);
                }
                if let Some(tags) = library.keywords.remove(&id) {
                    item["keywords"] = json!(tags);
                }
            }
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
