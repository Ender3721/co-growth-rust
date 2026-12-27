//! Reuse only media acknowledged on this exact server revision. The client
//! can omit an array, never smuggle in a reference to another user's content.
use super::{queue, Entry};
use crate::{
    db::Store,
    graph_document::hash,
    model::{Error, Result},
};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::collections::BTreeMap;

type Digests = BTreeMap<String, String>;
fn fingerprint(media: &Value) -> Option<String> {
    if !media.as_array().is_some_and(|a| !a.is_empty()) {
        return None;
    }
    let bytes = serde_json::to_vec(media).ok()?;
    (bytes.len() > 1024).then(|| hash(&bytes))
}
pub(super) fn remember(s: Store<'_>, local: &str, stamp: &str) -> Result<()> {
    let draft = queue::draft(s, "canvas", local)?;
    let mut hashes = Digests::new();
    for n in draft["nodes"].as_array().ok_or(Error::Invalid)? {
        if let Some(value) = fingerprint(&n["media"]) {
            hashes.insert(n["id"].as_str().ok_or(Error::Invalid)?.into(), value);
        }
    }
    if hashes.is_empty() {
        s.db.execute("DELETE FROM sync_media WHERE view=?", [local])?;
    } else {
        s.db.execute(
            "INSERT OR REPLACE INTO sync_media(view,stamp,hashes) VALUES(?,?,?)",
            params![local, stamp, serde_json::to_string(&hashes)?],
        )?;
    }
    Ok(())
}
pub(super) fn reuse(db: &Connection, local: &str, stamp: &str, body: &mut Value) -> Result<()> {
    let raw = db
        .query_row(
            "SELECT hashes FROM sync_media WHERE view=? AND stamp=?",
            [local, stamp],
            |r| r.get::<_, String>(0),
        )
        .optional()?;
    let Some(raw) = raw else { return Ok(()) };
    let known: Digests = serde_json::from_str(&raw)?;
    let mut refs = Vec::new();
    for node in body["draft"]["nodes"]
        .as_array_mut()
        .ok_or(Error::Invalid)?
    {
        let id = node["id"].as_str().ok_or(Error::Invalid)?;
        if let Some(old) = known.get(id) {
            if fingerprint(&node["media"]).as_ref() == Some(old) {
                refs.push(id.to_owned());
                node.as_object_mut().ok_or(Error::Invalid)?.remove("media");
            }
        }
    }
    if !refs.is_empty() {
        body["reuseMedia"] = json!(refs);
    }
    Ok(())
}

pub(super) struct Request {
    pub body: Value,
    cache: BTreeMap<String, String>,
}
pub(super) fn request(db: &Connection, item: &Entry) -> Result<Request> {
    let mut body = json!({"kind":item.kind,"id":item.id});
    let mut cache = BTreeMap::new();
    if item.kind == "canvas" {
        body["documentParts"] = json!([]);
        if let Some(row) = queue::lookup(db, item)? {
            let s = Store::authorized(db, "personal")?;
            body["documentParts"] = json!(s.document_hashes(&row.local)?);
            let has: bool = db.query_row(
                "SELECT EXISTS(SELECT 1 FROM sync_media WHERE view=?)",
                [&row.local],
                |r| r.get(0),
            )?;
            if has {
                let draft = queue::draft(s, "canvas", &row.local)?;
                for node in draft["nodes"].as_array().ok_or(Error::Invalid)? {
                    for m in node["media"].as_array().into_iter().flatten() {
                        if let Some(url) = m["url"]
                            .as_str()
                            .filter(|s| s.len() > 1024 && s.starts_with("data:"))
                        {
                            if cache.len() < 4096 {
                                cache
                                    .entry(hash(url.as_bytes()))
                                    .or_insert_with(|| url.to_owned());
                            }
                        }
                    }
                }
            }
            if !cache.is_empty() {
                body["mediaHashes"] = json!(cache.keys().collect::<Vec<_>>());
            }
        }
    }
    Ok(Request { body, cache })
}
impl Request {
    pub fn restore(self, mut value: Value) -> Result<Value> {
        let Some(reused) = value.as_object_mut().and_then(|o| o.remove("reusedMedia")) else {
            return Ok(value);
        };
        let refs: Vec<(usize, usize, String)> = serde_json::from_value(reused)?;
        for (node, index, digest) in refs {
            let media = value["draft"]["nodes"]
                .get_mut(node)
                .and_then(|n| n["media"].get_mut(index))
                .filter(|m| m.is_object() && m.get("url").is_none())
                .ok_or(Error::Invalid)?;
            media["url"] = json!(self.cache.get(&digest).ok_or(Error::Invalid)?);
        }
        Ok(value)
    }
}
