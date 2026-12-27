//! One project per object. Only personal knowledge cards sync pin preferences.
use crate::{db::Store, model::*};
use information_core::placement::Edge;
use rusqlite::params;
use serde::Deserialize;
use serde_json::{json, Value};

const PAGE: usize = 24;
const PREVIEW: usize = 80;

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
        let mut stmt = self.db.prepare_cached(include_str!("projects.sql"))?;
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

    fn preview(&self, kind: &str, body: &str, item: &mut Value) -> Result<()> {
        let mut nodes = Vec::new();
        let mut titles = self.db.prepare_cached(
            "SELECT title FROM objects WHERE space=?1 AND id=?2 AND kind='card' AND archived=0",
        )?;
        let mut add = |key: &str, card: &str, x: f64, y: f64, fields: &Fields| -> Result<()> {
            let name: String = titles.query_row([self.space, card], |r| r.get(0))?;
            nodes.push(
                json!({"id":key,"title":name.chars().take(96).collect::<String>(),
                "x":x,"y":y,"width":extent(fields.get("width"),240.0),
                "height":extent(fields.get("height"),120.0)}),
            );
            Ok(())
        };
        let edges: Index<Edge>;
        if kind == "graph" {
            let graph: Graph = serde_json::from_str(body)?;
            item["count"] = json!(graph.nodes.len());
            let fields = Fields::default();
            for (key, pin) in graph.nodes.iter().take(PREVIEW) {
                add(key, &pin.card, pin.x, pin.y, &fields)?;
            }
            edges = graph.edges;
        } else {
            let sheet = self.decode_layout(body)?;
            item["count"] = json!(sheet.pins.len() + sheet.drawings.len());
            for (key, pin) in sheet.pins.iter().take(PREVIEW) {
                add(key, &pin.card, pin.x, pin.y, &pin.attributes)?;
            }
            for (key, row) in sheet.drawings.iter().take(PREVIEW - nodes.len()) {
                let drawing = row["media"]
                    .as_array()
                    .and_then(|a| a.iter().find_map(|m| m.get("canvasObject")))
                    .filter(|d| d["points"].as_array().is_some_and(|p| p.len() <= 1024));
                nodes.push(json!({"id":key,"title":row["title"].as_str().unwrap_or_default().chars().take(96).collect::<String>(),
                    "x":row["x"].as_f64().unwrap_or_default(),"y":row["y"].as_f64().unwrap_or_default(),
                    "width":extent(row.get("width"),120.0),"height":extent(row.get("height"),80.0),"drawing":drawing}));
            }
            edges = sheet
                .edges
                .into_iter()
                .map(|(key, w)| (key, w.edge))
                .collect();
        }
        let keys = nodes
            .iter()
            .filter_map(|n| n["id"].as_str())
            .collect::<std::collections::HashSet<_>>();
        let lines = edges
            .values()
            .filter(|e| keys.contains(e.source.as_str()) && keys.contains(e.target.as_str()))
            .take(PREVIEW * 2)
            .map(|e| json!({"source":e.source,"target":e.target}))
            .collect();
        item["lines"] = json!(edges.len());
        item["preview_edges"] = Value::Array(lines);
        item["preview_nodes"] = Value::Array(nodes);
        Ok(())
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
