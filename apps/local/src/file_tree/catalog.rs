//! A disposable SQLite tree. Parent IDs avoid repeating each ancestor in every
//! row. A different database holds the user's grant and explicit canvas links.
use super::{
    platform::{self, Entry, Identity, Listing, Root},
    watch::Changes,
};
use crate::model::{Error, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::{
    fs, io,
    path::{Path, PathBuf},
};

pub(super) const TOP: i64 = 1;
#[cfg(test)]
#[path = "scale.rs"]
mod scale;
const PAGE: usize = 80;
const LINK_LIMIT: usize = 512;

pub(super) struct Catalog {
    folder: PathBuf,
    pub root: Root,
    pub db: Connection,
    pub mode: String,
    pub scan: Option<Scan>,
}
pub(super) struct Scan {
    id: i64,
    path: PathBuf,
    handle: Listing,
    priority: i64,
    recheck: bool,
}
struct Row {
    id: i64,
    parent: i64,
    item: Entry,
    listed: i64,
}
impl Row {
    fn read(r: &rusqlite::Row) -> rusqlite::Result<Self> {
        Ok(Self {
            id: r.get(0)?,
            parent: r.get::<_, Option<i64>>(1)?.unwrap_or(0),
            item: Entry {
                folder: r.get::<_, i64>(2)? == 0,
                name: r.get(3)?,
                fid: r.get(4)?,
                created: r.get(5)?,
                size: r.get(6)?,
                written: r.get(7)?,
            },
            listed: r.get(8)?,
        })
    }
    fn same(&self, other: &Entry) -> bool {
        self.item.folder == other.folder
            && self.item.fid == other.fid
            && self.item.created == other.created
    }
    fn view(&self) -> Value {
        json!({"id":self.id,"parent":self.parent,"name":self.item.name,
            "folder":self.item.folder,"size":self.item.size})
    }
}

fn rel(raw: &str) -> Result<PathBuf> {
    if raw.is_empty() {
        return Ok(PathBuf::new());
    }
    if !raw.split('/').all(platform::valid_name) {
        return Err(Error::Invalid);
    }
    Ok(raw.split('/').collect())
}
fn slash(path: &Path) -> Result<String> {
    platform::slash(path).map_err(|_| Error::Invalid)
}
fn io_failure(_: io::Error) -> Error {
    Error::Storage
}

impl Catalog {
    pub fn open(folder: &Path, private: &Path, chosen: Option<Root>) -> Result<Self> {
        fs::create_dir_all(folder).map_err(io_failure)?;
        let db = Connection::open(folder.join("binding.sqlite3"))?;
        db.execute_batch("
            PRAGMA foreign_keys=ON;
            PRAGMA cache_size=-256;
            PRAGMA temp_store=FILE;
            PRAGMA temp.cache_size=-256;
            PRAGMA mmap_size=0;
            CREATE TABLE IF NOT EXISTS grant_root(
              id INTEGER PRIMARY KEY CHECK(id=1),path TEXT NOT NULL,volume INTEGER,fid INTEGER,born INTEGER,mode TEXT);
            CREATE TABLE IF NOT EXISTS links(node TEXT PRIMARY KEY,original TEXT,path TEXT,fid INTEGER,born INTEGER,
              folder INTEGER,bytes INTEGER,written INTEGER,state TEXT) WITHOUT ROWID;")?;
        let stored = db
            .query_row(
                "SELECT path,volume,fid,born,mode FROM grant_root WHERE id=1",
                [],
                |r| {
                    Ok((
                        Root {
                            path: PathBuf::from(r.get::<_, String>(0)?),
                            private: private.to_owned(),
                            key: Identity {
                                volume: r.get(1)?,
                                file: r.get(2)?,
                                created: r.get(3)?,
                            },
                        },
                        r.get::<_, String>(4)?,
                    ))
                },
            )
            .optional()?;
        let (root, mode) = match (stored, chosen) {
            (Some(v), None) => v,
            (None, Some(root)) => {
                db.execute(
                    "INSERT INTO grant_root VALUES(1,?1,?2,?3,?4,'browse')",
                    params![
                        root.path.to_str(),
                        root.key.volume,
                        root.key.file,
                        root.key.created
                    ],
                )?;
                (root, "browse".into())
            }
            (None, None) => return Err(Error::Missing),
            (Some(_), Some(_)) => return Err(Error::Conflict),
        };
        let path = folder.join("catalog.sqlite3");
        db.execute(
            "ATTACH DATABASE ?1 AS cat",
            [path.to_str().ok_or(Error::Storage)?],
        )?;
        db.execute_batch("
            PRAGMA cat.cache_size=-1024;
            PRAGMA cat.mmap_size=0;
            PRAGMA cat.journal_mode=WAL;
            PRAGMA cat.synchronous=NORMAL;
            PRAGMA wal_autocheckpoint=512;
            PRAGMA cat.journal_size_limit=2097152;
            CREATE TABLE IF NOT EXISTS cat.items(
              id INTEGER PRIMARY KEY AUTOINCREMENT,parent INTEGER REFERENCES items(id) ON DELETE CASCADE,
              kind INTEGER,name TEXT,fid INTEGER,born INTEGER,bytes INTEGER,written INTEGER,
              listed INTEGER DEFAULT 0, skipped INTEGER DEFAULT 0, UNIQUE(parent,kind,name));
            CREATE TABLE IF NOT EXISTS cat.tally(n INTEGER,skipped INTEGER,denied INTEGER);
            INSERT INTO cat.tally SELECT -1,0,0 WHERE NOT EXISTS(SELECT 1 FROM cat.tally);
            CREATE TRIGGER IF NOT EXISTS cat.add_row AFTER INSERT ON items BEGIN
              UPDATE tally SET n=n+1; END;
            CREATE TRIGGER IF NOT EXISTS cat.del_row AFTER DELETE ON items BEGIN
              UPDATE tally SET n=n-1,skipped=skipped-old.skipped,denied=denied-(old.listed=-1); END;
            CREATE TRIGGER IF NOT EXISTS cat.stats AFTER UPDATE OF listed,skipped ON items BEGIN
              UPDATE tally SET skipped=skipped+new.skipped-old.skipped,denied=denied+(new.listed=-1)-(old.listed=-1); END;
            CREATE TEMP TABLE todo(id INTEGER PRIMARY KEY, priority INTEGER);
            CREATE INDEX temp.by_priority ON todo(priority,id);
            CREATE TEMP TABLE done(id INTEGER PRIMARY KEY);
            CREATE TEMP TABLE seen(id INTEGER PRIMARY KEY);
            CREATE TEMP TRIGGER forget_item AFTER DELETE ON cat.items BEGIN
              DELETE FROM todo WHERE id=old.id; DELETE FROM done WHERE id=old.id; END;")?;
        db.execute("INSERT OR IGNORE INTO cat.items(id,parent,kind,name,fid,born,bytes,written) VALUES(1,NULL,0,?1,?2,?3,0,0)",
            params![root.label(),root.key.file,root.key.created])?;
        Ok(Self {
            db,
            root,
            mode,
            scan: None,
            folder: folder.to_owned(),
        })
    }
    fn row(&self, id: i64) -> Result<Row> {
        self.db
            .prepare_cached("SELECT * FROM cat.items WHERE id=?1")?
            .query_row([id], Row::read)
            .map_err(Into::into)
    }
    fn child(&self, parent: i64, name: &str) -> Result<Option<Row>> {
        Ok(self
            .db
            .prepare_cached(
                "SELECT * FROM cat.items WHERE parent=?1 AND kind IN (0,1) AND name=?2",
            )?
            .query_row(params![parent, name], Row::read)
            .optional()?)
    }
    fn path(&self, id: i64) -> Result<PathBuf> {
        let mut names = Vec::new();
        let mut here = id;
        while here != TOP {
            let node = self.row(here)?;
            if names.len() >= 1024 || !platform::valid_name(&node.item.name) {
                return Err(Error::Invalid);
            }
            names.push(node.item.name);
            here = node.parent;
        }
        Ok(names.into_iter().rev().collect())
    }
    fn find(&self, path: &Path) -> Result<Option<i64>> {
        let mut here = TOP;
        for part in path {
            let Some(node) = self.child(here, part.to_str().ok_or(Error::Invalid)?)? else {
                return Ok(None);
            };
            if !node.item.folder {
                return Ok(None);
            }
            here = node.id;
        }
        Ok(Some(here))
    }
    fn put(&self, parent: i64, item: &Entry, prior: Option<Row>) -> Result<(i64, bool)> {
        if let Some(old) = prior {
            if old.same(item) {
                let changed = old.item.size != item.size || old.item.written != item.written;
                if changed {
                    self.db
                        .prepare_cached("UPDATE cat.items SET bytes=?1,written=?2 WHERE id=?3")?
                        .execute(params![item.size, item.written, old.id])?;
                }
                return Ok((old.id, changed));
            }
            self.remove(old.id)?;
        }
        self.db.prepare_cached("INSERT INTO cat.items(parent,kind,name,fid,born,bytes,written) VALUES(?1,?2,?3,?4,?5,?6,?7)")?
            .execute(params![parent,!item.folder,item.name,item.fid,item.created,item.size,item.written])?;
        Ok((self.db.last_insert_rowid(), true))
    }
    fn remove(&self, id: i64) -> Result<()> {
        self.db
            .prepare_cached("DELETE FROM cat.items WHERE id=?1 AND id<>1")?
            .execute([id])?;
        Ok(())
    }
    pub fn stats(&self) -> Result<(i64, i64, i64)> {
        Ok(self.db.query_row("SELECT * FROM cat.tally", [], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })?)
    }
    pub fn set_mode(&mut self, mode: &str) -> Result<()> {
        self.db.execute("UPDATE grant_root SET mode=?1", [mode])?;
        self.mode = mode.into();
        Ok(())
    }
    pub fn clear(&mut self) -> Result<()> {
        self.scan = None;
        self.set_mode("browse")?;
        // Clearing a million-row cache must not cascade a million DELETEs.
        // Preserve the ID high-water mark so an old page cannot pin a new file.
        let last: i64 = self.db.query_row(
            "SELECT seq FROM cat.sqlite_sequence WHERE name='items'",
            [],
            |r| r.get(0),
        )?;
        self.db.flush_prepared_statement_cache();
        self.db
            .execute_batch("DROP TRIGGER temp.forget_item; DETACH DATABASE cat;")?;
        let removed = fs::remove_file(self.folder.join("catalog.sqlite3"));
        *self = Self::open(&self.folder, &self.root.private, None)?;
        self.db.execute(
            "UPDATE cat.sqlite_sequence SET seq=max(seq,?1) WHERE name='items'",
            [last],
        )?;
        removed.map_err(io_failure)
    }

    // Only explicit browsing and indexing feed this queue. A million siblings,
    // the reconciliation set and the index frontier all stay in SQLite.
    pub fn queue(&self, id: i64, foreground: bool) -> Result<()> {
        self.db
            .prepare_cached(
                "INSERT INTO todo VALUES(?1,?2)
            ON CONFLICT(id) DO UPDATE SET priority=min(priority,excluded.priority)",
            )?
            .execute(params![id, !foreground])?;
        Ok(())
    }
    pub fn reconcile(&mut self) -> Result<()> {
        self.scan = None;
        self.db
            .execute_batch("DELETE FROM seen; DELETE FROM todo; DELETE FROM done;")?;
        self.queue(TOP, true)?;
        if self.mode != "index" {
            // An overflow during a session invalidates only materialized folders.
            self.db.execute(
                "INSERT OR IGNORE INTO todo SELECT id,1 FROM cat.items WHERE kind=0 AND listed<>0",
                [],
            )?;
        }
        Ok(())
    }
    pub fn foreground(&self) -> bool {
        self.scan.as_ref().is_some_and(|s| s.priority == 0)
    }
    pub fn pending(&self) -> Result<bool> {
        Ok(self
            .db
            .query_row("SELECT EXISTS(SELECT 1 FROM todo)", [], |r| r.get(0))?)
    }
    pub fn pause(&mut self) -> Result<()> {
        self.set_mode("paused")?;
        if self.scan.as_ref().is_some_and(|s| s.priority != 0) {
            self.scan = None
        }
        self.db.execute("DELETE FROM todo WHERE priority>0", [])?;
        Ok(())
    }
    fn finish(&self, id: i64, success: bool, skipped: u64, recheck: bool) -> Result<()> {
        let tx = self.db.unchecked_transaction()?;
        if success && recheck {
            tx.execute(
                "DELETE FROM cat.items WHERE parent=?1 AND id NOT IN (SELECT id FROM seen)",
                [id],
            )?;
        }
        tx.execute(
            "UPDATE cat.items SET listed=?1,skipped=?2 WHERE id=?3",
            params![if success { 1 } else { -1 }, skipped, id],
        )?;
        tx.execute("DELETE FROM todo WHERE id=?1", [id])?;
        tx.execute("INSERT OR IGNORE INTO done VALUES(?1)", [id])?;
        if success && self.mode == "index" {
            tx.execute(
                "INSERT OR IGNORE INTO todo SELECT id,1 FROM cat.items
                WHERE parent=?1 AND kind=0 AND id NOT IN (SELECT id FROM done)",
                [id],
            )?;
        }
        tx.commit()?;
        Ok(())
    }
    pub fn step(&mut self) -> Result<()> {
        if self.scan.is_none() {
            let next = self
                .db
                .prepare_cached("SELECT id,priority FROM todo ORDER BY priority,id LIMIT 1")?
                .query_row([], |r| Ok((r.get(0)?, r.get(1)?)))
                .optional()?;
            let Some((id, priority)) = next else {
                return Ok(());
            };
            let row = self.row(id)?;
            let path = self.path(id)?;
            self.db.execute("DELETE FROM seen", [])?;
            let Ok(handle) = self.root.listing(&path, row.item.fid, row.item.created) else {
                return self.finish(id, false, 0, false);
            };
            let recheck = self.db.query_row(
                "SELECT EXISTS(SELECT 1 FROM cat.items WHERE parent=?1)",
                [id],
                |r| r.get(0),
            )?;
            self.scan = Some(Scan {
                id,
                path,
                priority,
                handle,
                recheck,
            });
        }
        let mut scan = self.scan.take().unwrap();
        let id = scan.id;
        if !self
            .db
            .query_row("SELECT EXISTS(SELECT 1 FROM todo WHERE id=?1)", [id], |r| {
                r.get::<_, bool>(0)
            })?
        {
            return Ok(());
        }
        match scan.handle.batch() {
            Err(_) => self.finish(id, false, 0, false),
            Ok(None) => self.finish(id, true, scan.handle.skipped, scan.recheck),
            Ok(Some(items)) => {
                let tx = self.db.unchecked_transaction()?;
                for item in items {
                    if !self.root.allowed(&scan.path.join(&item.name)) {
                        scan.handle.skipped += 1;
                        continue;
                    }
                    let prior = self.child(id, &item.name)?;
                    let (key, _) = self.put(id, &item, prior)?;
                    if scan.recheck {
                        tx.prepare_cached("INSERT OR IGNORE INTO seen VALUES(?1)")?
                            .execute([key])?;
                    }
                }
                tx.commit()?;
                self.scan = Some(scan);
                Ok(())
            }
        }
    }
    pub fn page(&mut self, requested: i64, after: i64, query: &str) -> Result<Value> {
        let folder = match self.row(requested) {
            Ok(r) if r.item.folder => r,
            Err(Error::Missing) => self.row(TOP)?,
            Ok(_) => return Err(Error::Invalid),
            Err(e) => return Err(e),
        };
        let id = folder.id;
        let done =
            self.db
                .query_row("SELECT EXISTS(SELECT 1 FROM done WHERE id=?1)", [id], |r| {
                    r.get::<_, bool>(0)
                })?;
        if !done {
            self.queue(id, true)?;
            if self
                .scan
                .as_ref()
                .is_some_and(|s| s.id != id && s.priority > 0)
            {
                self.scan = None;
            }
            if let Some(scan) = self.scan.as_mut().filter(|s| s.id == id) {
                scan.priority = 0
            }
        }
        let path = self.path(id)?;
        let mut rows = Vec::new();
        let global = self.mode != "browse" && !query.is_empty();
        // LIKE uses SQLite's ASCII case folding without allocating a lowercase
        // copy of every file name. User-entered wildcards are literal characters.
        let pattern = format!(
            "%{}%",
            query
                .replace('^', "^^")
                .replace('%', "^%")
                .replace('_', "^_")
        );
        let mut cursor = after;
        if global {
            let mut q=self.db.prepare_cached("SELECT * FROM cat.items WHERE id>?1 AND name LIKE ?2 ESCAPE '^' ORDER BY id LIMIT ?3")?;
            let results = q.query_map(params![after.max(TOP), pattern, PAGE + 1], Row::read)?;
            for row in results {
                let r = row?;
                let mut v = r.view();
                v["where"] = json!(slash(&self.path(r.parent)?)?);
                rows.push(v);
            }
        } else if folder.listed != -1 || !done {
            let previous = match self.row(after) {
                Ok(r) if r.parent == id => Some(r),
                Ok(_) | Err(Error::Missing) => None,
                Err(e) => return Err(e),
            };
            if previous.is_none() {
                cursor = 0
            }
            let (kind, name) = previous.map_or((-1, String::new()), |p| {
                (i64::from(!p.item.folder), p.item.name)
            });
            let mut q = self.db.prepare_cached(
                "SELECT * FROM cat.items WHERE parent=?1 AND (kind,name)>(?2,?3)
                AND (?4='%%' OR name LIKE ?4 ESCAPE '^') ORDER BY kind,name LIMIT ?5",
            )?;
            let results = q.query_map(params![id, kind, name, pattern, PAGE + 1], Row::read)?;
            for row in results {
                rows.push(row?.view())
            }
        }
        let more = rows.len() > PAGE;
        rows.truncate(PAGE);
        Ok(
            json!({"folder":id,"parent":folder.parent,"path":slash(&path)?,"after":cursor,
            "rows":rows,"more":more,"loading":!done,"denied":done && folder.listed<0}),
        )
    }

    pub fn pin(&self, id: i64, node: &str) -> Result<Value> {
        if uuid::Uuid::parse_str(node).is_err() {
            return Err(Error::Invalid);
        }
        if self
            .db
            .query_row("SELECT count(*) FROM links", [], |r| r.get::<_, usize>(0))?
            >= LINK_LIMIT
        {
            return Err(Error::Rule(
                "这幅画布已关联 512 项，请先解除不再使用的关联。",
            ));
        }
        let row = self.row(id)?;
        let path = self.path(id)?;
        let item = self.root.entry(&path).map_err(|_| Error::Missing)?;
        if !row.same(&item) {
            return Err(Error::Conflict);
        }
        let path = slash(&path)?;
        self.db.execute(
            "INSERT INTO links VALUES(?1,?2,?2,?3,?4,?5,?6,?7,'current')",
            params![
                node,
                path,
                item.fid,
                item.created,
                item.folder,
                item.size,
                item.written
            ],
        )?;
        Ok(json!({"node":node,"name":row.item.name,"path":path,
            "folder":item.folder,"size":item.size}))
    }
    pub fn rebind(&self, id: i64, node: &str) -> Result<()> {
        // Only an explicit replacement request can exchange the local
        // identity behind a note. Roll back if the destination is stale.
        let tx = self.db.unchecked_transaction()?;
        let folder: bool = tx.query_row("SELECT folder FROM links WHERE node=?1", [node], |r| {
            r.get(0)
        })?;
        if self.row(id)?.item.folder != folder {
            return Err(Error::Invalid);
        }
        tx.execute("DELETE FROM links WHERE node=?1", [node])?;
        self.pin(id, node)?;
        tx.commit()?;
        Ok(())
    }
    pub fn links(&self) -> Result<Value> {
        let mut stmt = self
            .db
            .prepare_cached("SELECT node,path,state,folder FROM links ORDER BY node")?;
        let rows=stmt.query_map([],|r|Ok(json!({"node":r.get::<_,String>(0)?,
            "path":r.get::<_,String>(1)?,"state":r.get::<_,String>(2)?,"folder":r.get::<_,bool>(3)?})))?;
        Ok(Value::Array(rows.collect::<rusqlite::Result<_>>()?))
    }
    // Paths are hints. Validate every move against both identity and birth time.
    // Missing, same-name replacements and denied access never change a note.
    pub fn check_links(&self, changes: Option<&Changes>) -> Result<bool> {
        let mut changed = false;
        let mut stmt = self.db.prepare_cached("SELECT * FROM links")?;
        let links = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, i64>(4)?,
                    r.get::<_, bool>(5)?,
                    r.get::<_, i64>(6)?,
                    r.get::<_, i64>(7)?,
                    r.get::<_, String>(8)?,
                ))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        for (node, original, before, fid, born, folder, bytes, written, old) in links {
            let mut path = rel(&before)?;
            let same = |i: &Entry| i.fid == fid && i.created == born && i.folder == folder;
            if let Some(ch) = changes.filter(|c| !c.lost) {
                if !path.ancestors().any(|p| ch.dirty.contains(p)) {
                    continue;
                }
                let mut proposed = path.clone();
                for (from, to) in &ch.moved {
                    if let Ok(tail) = proposed.strip_prefix(from) {
                        proposed = if tail.as_os_str().is_empty() {
                            to.clone()
                        } else {
                            to.join(tail)
                        }
                    }
                }
                if proposed != path && self.root.entry(&proposed).is_ok_and(|i| same(&i)) {
                    path = proposed;
                }
            }
            let here = slash(&path)?;
            let state = match self.root.entry(&path) {
                Ok(i) if !same(&i) => "replaced",
                Ok(_) if here != original => "moved",
                Ok(i) if !folder && (i.size != bytes || i.written != written) => "changed",
                Ok(_) => "current",
                Err(e) if e.kind() == io::ErrorKind::NotFound => "missing",
                Err(_) => "unavailable",
            };
            if state != old || here != before {
                self.db.execute(
                    "UPDATE links SET state=?1,path=?2 WHERE node=?3",
                    params![state, here, node],
                )?;
                changed = true;
            }
        }
        Ok(changed)
    }
    pub fn locate(&self, node: &str) -> Result<i64> {
        let raw = self.db.query_row(
            "SELECT path FROM links WHERE node=?1 AND state IN ('current','changed','moved')",
            [node],
            |r| r.get::<_, String>(0),
        )?;
        let path = rel(&raw)?;
        let mut here = TOP;
        let mut walk = PathBuf::new();
        for part in &path {
            walk.push(part);
            let item = self.root.entry(&walk).map_err(|_| Error::Missing)?;
            if !item.folder {
                break;
            }
            let prior = self.child(here, &item.name)?;
            here = self.put(here, &item, prior)?.0;
        }
        Ok(here)
    }

    fn move_item(&self, from: &Path, to: &Path) -> Result<bool> {
        let Some(old) = self.find(from.parent().ok_or(Error::Invalid)?)? else {
            return Ok(false);
        };
        let Some(new) = self.find(to.parent().ok_or(Error::Invalid)?)? else {
            return Ok(false);
        };
        let Some(name) = from.file_name().and_then(|v| v.to_str()) else {
            return Ok(false);
        };
        let Some(row) = self.child(old, name)? else {
            return Ok(false);
        };
        let Ok(item) = self.root.entry(to) else {
            return Ok(false);
        };
        if !row.same(&item) || to.starts_with(from) {
            return Ok(false);
        }
        if let Some(target) = self.child(new, &item.name)? {
            if target.id == row.id {
                return Ok(false);
            }
            self.remove(target.id)?;
        }
        self.db.execute(
            "UPDATE cat.items SET parent=?1,name=?2 WHERE id=?3",
            params![new, item.name, row.id],
        )?;
        Ok(true)
    }
    // Coalesced notifications are hints too. Read the final metadata once and
    // ignore unvisited branches in browse mode. Never infer deletion on denial.
    pub fn apply(&mut self, ch: &Changes) -> Result<bool> {
        let mut changed = self.check_links(Some(ch))?;
        if ch.lost {
            self.reconcile()?;
            return Ok(true);
        }
        let tx = self.db.unchecked_transaction()?;
        // Reopen a moved ancestor by identity. A hot file in a wide folder,
        // however, must not rewind enumeration to the first page on every write.
        if self
            .scan
            .as_ref()
            .is_some_and(|scan| scan.path.ancestors().any(|p| ch.dirty.contains(p)))
        {
            self.scan = None;
        }
        for (from, to) in &ch.moved {
            changed |= self.move_item(from, to)?;
        }
        for path in &ch.dirty {
            let Some(parent) = self.find(path.parent().ok_or(Error::Invalid)?)? else {
                continue;
            };
            let prior = self.child(
                parent,
                path.file_name()
                    .and_then(|p| p.to_str())
                    .ok_or(Error::Invalid)?,
            )?;
            let scanning = self.scan.as_ref().filter(|s| s.id == parent);
            if scanning.is_none()
                && prior.is_none()
                && self.mode != "index"
                && self.row(parent)?.listed == 0
            {
                continue;
            }
            match self.root.entry(path) {
                Ok(item) => {
                    let (key, updated) = self.put(parent, &item, prior)?;
                    if scanning.is_some_and(|s| s.recheck) {
                        tx.prepare_cached("INSERT OR IGNORE INTO seen VALUES(?1)")?
                            .execute([key])?;
                    }
                    changed |= updated;
                    if updated && item.folder && self.mode == "index" && self.row(key)?.listed == 0
                    {
                        self.queue(key, false)?;
                    }
                }
                Err(e) if e.kind() == io::ErrorKind::NotFound => {
                    if let Some(old) = prior {
                        self.remove(old.id)?;
                        changed = true;
                    }
                }
                Err(_) => {
                    if prior.is_some() {
                        self.queue(parent, false)?;
                        changed = true
                    }
                }
            }
        }
        tx.commit()?;
        Ok(changed)
    }
}
