//! Round-trip metadata is owned by a view. The existing store still owns the
//! actual editable nodes, relations and placements. All changes below are
//! committed by the same SQLite transaction as the corresponding canvas.
use crate::{
    db::Store,
    model::{Error, Result},
};
use base64::{engine::general_purpose::STANDARD, Engine};
use flate2::read::DeflateDecoder;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    io::Read,
};

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Archive {
    version: u8,
    parts: Vec<Part>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    embedded: Vec<(usize, usize, String)>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Part {
    name: String,
    hash: String,
    bytes: u32,
    #[serde(rename = "urlHash", skip_serializing_if = "Option::is_none")]
    url_hash: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    data: Option<String>,
}
pub fn hash(data: &[u8]) -> String {
    format!("{:x}", Sha256::digest(data))
}
const MIB: usize = 1024 * 1024;

impl Archive {
    fn check(&self) -> Result<()> {
        if self.version != 1 || !(2..=1025).contains(&self.parts.len()) {
            return Err(Error::Invalid);
        }
        let mut names = HashSet::new();
        let mut total = 0usize;
        for (i, p) in self.parts.iter().enumerate() {
            if p.url_hash
                .as_ref()
                .is_some_and(|h| h.len() != 64 || !h.bytes().all(|b| b.is_ascii_hexdigit()))
                || p.hash.len() != 64
                || !p.hash.bytes().all(|b| b.is_ascii_hexdigit())
                || p.name.len() > 512
                || !names.insert(p.name.to_lowercase())
            {
                return Err(Error::Invalid);
            }
            if i == 0 {
                if !p.name.is_empty() || p.bytes as usize > 24 * MIB {
                    return Err(Error::Invalid);
                }
            } else {
                total += p.bytes as usize;
                if p.bytes as usize > 32 * MIB
                    || total > 64 * MIB
                    || p.name.contains(['\\', ':'])
                    || p.name.chars().any(char::is_control)
                    || p.name.split('/').any(|s| matches!(s, "" | "." | ".."))
                {
                    return Err(Error::Invalid);
                }
            }
        }
        if !self.parts.iter().any(|p| p.name == "graph.txt") {
            return Err(Error::Invalid);
        }
        Ok(())
    }
    fn index(&self) -> Result<String> {
        // Never copy base64 payloads to make a comparison or persist a manifest.
        let clean = Self {
            version: self.version,
            embedded: Vec::new(),
            parts: self
                .parts
                .iter()
                .map(|p| Part {
                    name: p.name.clone(),
                    hash: p.hash.clone(),
                    bytes: p.bytes,
                    url_hash: p.url_hash.clone(),
                    data: None,
                })
                .collect(),
        };
        Ok(serde_json::to_string(&clean)?)
    }
    fn inline_parts(&self) -> HashMap<&str, &Part> {
        self.parts
            .iter()
            .filter(|p| p.data.is_some() && p.name.starts_with("media/"))
            .filter_map(|p| p.url_hash.as_deref().map(|k| (k, p)))
            .collect()
    }
    /// Only use bytes present on this very wire message. Never look up
    /// another document's part or a path supplied by an attachment.
    pub fn compact(&mut self, nodes: &mut [Value]) {
        let mut refs = Vec::new();
        let parts = self.inline_parts();
        if parts.is_empty() {
            return;
        }
        for (i, node) in nodes.iter_mut().enumerate() {
            let Some(media) = node.get_mut("media").and_then(Value::as_array_mut) else {
                continue;
            };
            for (j, item) in media.iter_mut().enumerate() {
                let Some(url) = item.get("url").and_then(Value::as_str) else {
                    continue;
                };
                if url.len() <= 1024 || !url.starts_with("data:") || refs.len() >= 4096 {
                    continue;
                }
                let Some((mime, _)) = url.split_once(";base64,") else {
                    continue;
                };
                if mime.len() > 248 {
                    continue;
                }
                let key = hash(url.as_bytes());
                if parts.contains_key(key.as_str()) {
                    refs.push((i, j, key));
                    item["url"] = Value::String(format!("{mime};base64,"));
                }
            }
        }
        self.embedded = refs;
    }
    pub fn restore(&mut self, nodes: &mut [Value]) -> Result<()> {
        if self.embedded.is_empty() {
            return Ok(());
        }
        self.check()?;
        if self.embedded.len() > 4096 {
            return Err(Error::Invalid);
        }
        let refs = std::mem::take(&mut self.embedded);
        let parts = self.inline_parts();
        let mut filled = HashMap::<String, String>::new();
        let mut bytes = 0usize;
        for (i, j, key) in refs {
            let p = parts.get(key.as_str()).ok_or(Error::Invalid)?;
            let url = nodes
                .get_mut(i)
                .and_then(|n| n.get_mut("media"))
                .and_then(|m| m.get_mut(j))
                .and_then(|m| m.get_mut("url"))
                .ok_or(Error::Invalid)?;
            let prefix = url.as_str().ok_or(Error::Invalid)?;
            bytes += p.bytes as usize;
            if bytes > 64 * MIB
                || p.bytes == 0
                || prefix.len() > 256
                || !prefix.starts_with("data:")
                || !prefix.ends_with(";base64,")
            {
                return Err(Error::Invalid);
            }
            if let Some(full) = filled.get(&key) {
                if !full.starts_with(prefix) {
                    return Err(Error::Invalid);
                }
                *url = Value::String(full.clone());
                continue;
            }
            let stream = STANDARD
                .decode(p.data.as_ref().ok_or(Error::Invalid)?)
                .map_err(|_| Error::Invalid)?;
            if hash(&stream) != p.hash {
                return Err(Error::Invalid);
            }
            let mut data = Vec::new();
            DeflateDecoder::new(stream.as_slice())
                .take(u64::from(p.bytes) + 1)
                .read_to_end(&mut data)
                .map_err(|_| Error::Invalid)?;
            if data.len() != p.bytes as usize {
                return Err(Error::Invalid);
            }
            let mut full = prefix.to_owned();
            STANDARD.encode_string(data, &mut full);
            if hash(full.as_bytes()) != key {
                return Err(Error::Invalid);
            }
            filled.insert(key, full.clone());
            *url = Value::String(full);
        }
        Ok(())
    }
}
impl Store<'_> {
    pub fn set_document(&self, view: &str, doc: Archive, remote: bool) -> Result<()> {
        doc.check()?;
        let manifest = doc.index()?;
        self.db.execute(
            "INSERT INTO graph_documents(space,view,manifest,dirty) VALUES(?,?,?,?)
            ON CONFLICT(space,view) DO UPDATE SET dirty=CASE WHEN excluded.dirty=0 THEN 0
              WHEN manifest=excluded.manifest THEN dirty ELSE 1 END,manifest=excluded.manifest",
            params![self.space, view, manifest, !remote],
        )?;
        let mut seen = HashSet::new();
        let mut total = 0usize;
        for p in doc.parts {
            if !seen.insert(p.hash.clone()) {
                continue;
            }
            if let Some(data) = p.data {
                let data = STANDARD.decode(data).map_err(|_| Error::Invalid)?;
                if hash(&data) != p.hash {
                    return Err(Error::Invalid);
                }
                total += data.len();
                self.db.execute("INSERT INTO graph_parts(space,view,digest,data,confirmed) VALUES(?,?,?,?,?)
                    ON CONFLICT(space,view,digest) DO UPDATE SET confirmed=MAX(confirmed,excluded.confirmed)",
                    params![self.space,view,p.hash,data,remote])?;
            } else {
                total+=self.db.query_row("SELECT length(data) FROM graph_parts WHERE space=? AND view=? AND digest=?",
                    params![self.space,view,p.hash],|r|r.get::<_,usize>(0)).optional()?.ok_or(Error::Conflict)?;
            }
            if total > 44 * MIB {
                return Err(Error::Invalid);
            }
        }
        self.db.execute(
            "DELETE FROM graph_parts WHERE space=? AND view=? AND digest NOT IN
            (SELECT json_extract(value,'$.hash') FROM json_each(?,'$.parts'))",
            params![self.space, view, manifest],
        )?;
        if remote {
            self.db.execute(
                "UPDATE graph_parts SET confirmed=1 WHERE space=? AND view=? AND confirmed=0",
                [self.space, view],
            )?;
        }
        Ok(())
    }
    pub fn document_parts(&self, view: &str, changes: bool) -> Result<Option<Archive>> {
        let manifest=self.db.query_row("SELECT manifest FROM graph_documents WHERE space=? AND view=? AND (?=0 OR dirty=1)",
            params![self.space,view,changes],|r|r.get::<_,String>(0)).optional()?;
        let Some(data) = manifest else {
            return Ok(None);
        };
        let mut doc: Archive = serde_json::from_str(&data)?;
        doc.check()?;
        let mut seen = HashSet::new();
        let mut query = self.db.prepare_cached(
            "SELECT CASE WHEN ?=1 AND confirmed=1 THEN NULL ELSE data END
            FROM graph_parts WHERE space=? AND view=? AND digest=?",
        )?;
        for p in &mut doc.parts {
            if !seen.insert(p.hash.clone()) {
                continue;
            }
            let data: Option<Vec<u8>> =
                query.query_row(params![changes, self.space, view, p.hash], |r| r.get(0))?;
            if let Some(data) = data {
                if hash(&data) != p.hash {
                    return Err(Error::Storage);
                }
                p.data = Some(STANDARD.encode(data));
            }
        }
        Ok(Some(doc))
    }
    pub fn document_hashes(&self, view: &str) -> Result<Vec<String>> {
        let mut q = self.db.prepare_cached(
            "SELECT digest FROM graph_parts WHERE space=? AND view=? ORDER BY digest",
        )?;
        let rows = q.query_map([self.space, view], |r| r.get(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }
    pub fn confirm_document(&self, view: &str, doc: &Archive) -> Result<()> {
        // If a second save raced this acknowledgement the next upload must
        // still send its new manifest and every unacknowledged part.
        if self.db.execute(
            "UPDATE graph_documents SET dirty=0 WHERE space=? AND view=? AND manifest=?",
            params![self.space, view, doc.index()?],
        )? == 1
        {
            self.db.execute(
                "UPDATE graph_parts SET confirmed=1 WHERE space=? AND view=?",
                [self.space, view],
            )?;
        }
        Ok(())
    }
    pub fn document_matches(&self, view: &str, remote: Option<&Archive>) -> Result<bool> {
        let local = self
            .db
            .query_row(
                "SELECT manifest FROM graph_documents WHERE space=? AND view=?",
                [self.space, view],
                |r| r.get::<_, String>(0),
            )
            .optional()?;
        Ok(local == remote.map(Archive::index).transpose()?)
    }
}
