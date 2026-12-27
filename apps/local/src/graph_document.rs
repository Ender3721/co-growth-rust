//! Round-trip metadata is owned by a view. The existing store still owns the
//! actual editable nodes, relations and placements. All changes below are
//! committed by the same SQLite transaction as the corresponding canvas.
use crate::{
    db::Store,
    model::{Error, Result},
};
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Archive {
    version: u8,
    parts: Vec<Part>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Part {
    name: String,
    hash: String,
    bytes: u32,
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
            if p.hash.len() != 64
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
        let mut clean = self.clone();
        for p in &mut clean.parts {
            p.data = None;
        }
        Ok(serde_json::to_string(&clean)?)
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
