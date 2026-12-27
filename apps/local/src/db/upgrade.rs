//! One-time conversion. The caller holds an IMMEDIATE transaction for the
//! whole backup, validation, schema change and round-trip check.
use super::*;
use rusqlite::{backup::Backup, OpenFlags};

fn check(db: &Connection) -> Result<()> {
    let ok: String = db.query_row("PRAGMA quick_check", [], |r| r.get(0))?;
    if ok != "ok" || db.prepare("PRAGMA foreign_key_check")?.exists([])? {
        return Err(Error::Storage);
    }
    Ok(())
}

fn backup(path: &Path) -> Result<()> {
    let dir = path
        .parent()
        .filter(|v| !v.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let tmp = tempfile::Builder::new()
        .prefix(".before-v5-")
        .suffix(".partial")
        .tempfile_in(dir)
        .map_err(|_| Error::Storage)?;
    let mut out = Connection::open(tmp.path())?;
    // A distinct reader observes the committed pre-upgrade snapshot, including
    // the WAL, while the reserved write lock blocks any concurrent writer.
    let source = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    Backup::new(&source, &mut out)?.run_to_completion(
        256,
        std::time::Duration::from_millis(1),
        None,
    )?;
    out.execute_batch("PRAGMA journal_mode=DELETE;")?;
    check(&out)?;
    let source_version: i64 = source.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    let saved_version: i64 = out.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if source_version != saved_version {
        return Err(Error::Storage);
    }
    drop(out);
    tmp.as_file().sync_all().map_err(|_| Error::Storage)?;
    let mut name = path.file_name().ok_or(Error::Storage)?.to_os_string();
    name.push(format!(".before-v5-{}.bak", id()));
    tmp.persist_noclobber(dir.join(name))
        .map_err(|_| Error::Storage)?;
    Ok(())
}

pub(super) fn prepare(tx: &Connection, path: &Path) -> Result<bool> {
    if !tx
        .prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='objects'")?
        .exists([])?
    {
        return Ok(false);
    }
    backup(path)?;
    if !tx
        .prepare("SELECT 1 FROM pragma_table_info('objects') WHERE name='snapshot'")?
        .exists([])?
    {
        // Replaying a device settings upgrade on an already converted library.
        if !tx
            .prepare("SELECT 1 FROM pragma_table_info('views') WHERE name='base_revision'")?
            .exists([])?
        {
            return Err(Error::Invalid);
        }
        return Ok(false);
    }
    if tx
        .prepare(
            "SELECT 1 FROM objects o LEFT JOIN history h
        ON h.space=o.space AND h.id=o.id AND h.revision=o.revision
        WHERE h.snapshot IS NULL OR h.snapshot<>o.snapshot LIMIT 1",
        )?
        .exists([])?
    {
        return Err(Error::Conflict);
    }
    // Do not rebuild history: its rowid is the standalone graph sync cursor.
    tx.execute_batch(
        "ALTER TABLE objects DROP COLUMN snapshot;
        ALTER TABLE views RENAME TO old_views;
        ALTER TABLE refs RENAME TO old_refs;
        DROP INDEX IF EXISTS view_objects;
        DROP INDEX IF EXISTS locations;",
    )?;
    Ok(true)
}

pub(super) fn convert(tx: &Connection) -> Result<()> {
    let mut stmt = tx.prepare(
        "SELECT h.space,h.rowid FROM history h JOIN objects o
        ON o.space=h.space AND o.id=h.id WHERE o.kind='canvas' ORDER BY h.rowid",
    )?;
    let ids = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    for (space, row) in ids {
        let s = Store::authorized(tx, &space)?;
        let raw: String =
            tx.query_row("SELECT snapshot FROM history WHERE rowid=?", [row], |r| {
                r.get(0)
            })?;
        let obj: Object = serde_json::from_str(&raw)?;
        let saved = s.encode_object(&obj)?;
        if s.decode_object(&saved)? != obj {
            return Err(Error::Conflict);
        }
        tx.execute(
            "UPDATE history SET snapshot=? WHERE rowid=?",
            params![saved, row],
        )?;
    }
    {
        let mut stmt = tx.prepare("SELECT rowid,space,id,object,revision,layout FROM old_views")?;
        let mut rows = stmt.query([])?;
        while let Some(r) = rows.next()? {
            let space: String = r.get(1)?;
            let view: String = r.get(2)?;
            let object: String = r.get(3)?;
            let sheet: Sheet = serde_json::from_str(&r.get::<_, String>(5)?)?;
            let s = Store::authorized(tx, &space)?;
            let (layout, base) = s.encode_view(&object, &sheet)?;
            tx.execute("INSERT INTO views(rowid,space,id,object,revision,layout,base_revision) VALUES(?,?,?,?,?,?,?)",
                params![r.get::<_,i64>(0)?,space,view,object,r.get::<_,u64>(4)?,layout,base])?;
            if s.view(&view)?.sheet != sheet {
                return Err(Error::Conflict);
            }
        }
    }
    tx.execute_batch(
        "INSERT INTO refs(rowid,space,view,object,placement,node)
        SELECT rowid,space,view,object,placement,node FROM old_refs;
        DROP TABLE old_refs; DROP TABLE old_views;",
    )?;
    check(tx)
}
