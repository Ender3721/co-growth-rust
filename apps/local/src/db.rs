//! SQLite adapter. The caller owns one transaction for the entire operation.
//! Every query is scoped to the authorized space, including redirects and history.
use crate::model::*;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::path::Path;
mod storage;
mod upgrade;

pub fn open(path: &Path) -> Result<Connection> {
    let mut db = Connection::open(path)?;
    db.busy_timeout(std::time::Duration::from_secs(5))?;
    db.execute_batch("PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;")?;
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let version: u32 = tx.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if version > 5 {
        return Err(Error::Conflict);
    }
    let legacy = version < 5 && upgrade::prepare(&tx, path)?;
    tx.execute_batch(include_str!("schema.sql"))?;
    if version < 4 {
        crate::runtime::upgrade_operations(&tx, version)?;
    }
    if legacy {
        upgrade::convert(&tx)?;
    }
    tx.commit()?;
    Ok(db)
}
#[derive(Clone, Copy)]
pub struct Store<'a> {
    pub db: &'a Connection,
    pub space: &'a str,
    pub(crate) audience: crate::runtime::Audience,
}
impl<'a> Store<'a> {
    pub fn authorized(db: &'a Connection, space: &'a str) -> Result<Self> {
        db.query_row(
            "SELECT 1 FROM spaces WHERE id=?1 AND owner='device'",
            [space],
            |_| Ok(()),
        )?;
        Ok(Self {
            db,
            space,
            audience: crate::runtime::Audience::Guest,
        })
    }
    pub fn for_session(self, audience: crate::runtime::Audience) -> Self {
        Self { audience, ..self }
    }
    pub fn get(&self, oid: &str) -> Result<Object> {
        let q="SELECT snapshot FROM current_objects WHERE space=?1 AND id=?2 AND redirect IS NULL AND archived=0";
        let s: String = self
            .db
            .prepare_cached(q)?
            .query_row([self.space, oid], |r| r.get(0))?;
        self.decode_object(&s)
    }
    pub fn resolve(&self, oid: &str) -> Result<Object> {
        let to: String = self.db.query_row(
            "SELECT COALESCE(redirect,id) FROM objects WHERE space=?1 AND id=?2 AND archived=0",
            [self.space, oid],
            |r| r.get(0),
        )?;
        self.get(&to)
    }
    pub fn put(&self, obj: &Object) -> Result<()> {
        let s = self.encode_object(obj)?;
        let n=self.db.execute("INSERT INTO objects(space,id,kind,title,revision,created,parent,reason)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8)
         ON CONFLICT(space,id) DO UPDATE SET title=excluded.title,revision=excluded.revision,
         parent=excluded.parent,reason=excluded.reason WHERE objects.revision=excluded.revision-1 AND objects.archived=0 AND
         objects.redirect IS NULL AND objects.kind=excluded.kind",
         params![self.space,obj.id,obj.kind,obj.title,obj.version,obj.created,obj.split_from,obj.reason])?;
        if n != 1 {
            return Err(Error::Conflict);
        }
        self.db.execute(
            "INSERT INTO history(space,id,revision,saved,snapshot) VALUES (?1,?2,?3,?4,?5)",
            params![self.space, obj.id, obj.version, now(), s],
        )?;
        Ok(())
    }
    pub fn update(&self, obj: &mut Object, body: Value, title: &str) -> Result<bool> {
        if same_body(&obj.kind, &obj.body, &body) && obj.title == title {
            return Ok(false);
        }
        obj.version += 1;
        obj.body = body;
        obj.title = title.into();
        self.put(obj)?;
        Ok(true)
    }
    pub fn favorite(&self, id: &str, add: bool) -> Result<Value> {
        let o = self.resolve(id)?;
        self.db.execute(
            if add {
                "INSERT OR IGNORE INTO favorites(space,id) VALUES (?1,?2)"
            } else {
                "DELETE FROM favorites WHERE space=?1 AND id=?2"
            },
            [self.space, &o.id],
        )?;
        Ok(json!({"favorite":add,"id":o.id}))
    }
    pub fn related(&self, oid: &str) -> Result<Vec<String>> {
        let mut stmt = self
            .db
            .prepare("SELECT DISTINCT view FROM refs WHERE space=?1 AND object=?2 ORDER BY view")?;
        let ids = stmt
            .query_map([self.space, oid], |r| r.get(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(ids)
    }
    pub fn view(&self, vid: &str) -> Result<View> {
        let (object, version, s): (String, u64, String) = self.db.query_row(
            "SELECT object,revision,layout FROM view_layouts WHERE space=?1 AND id=?2",
            [self.space, vid],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )?;
        Ok(View {
            id: vid.into(),
            object,
            version,
            sheet: self.decode_layout(&s)?,
        })
    }
    /// Wire acknowledgements preserve the editor revision. A visible layout
    /// repair advances it so an open editor cannot overwrite the restored view.
    /// Neither change alters physical edges, history or object references.
    pub(crate) fn confirm_layout(
        &self,
        mut view: View,
        ids: Vec<(&str, &str)>,
        restored: bool,
    ) -> Result<u64> {
        if ids.is_empty() && !restored {
            return Ok(view.version);
        }
        for (id, member) in ids {
            let wire = view.sheet.edges.get_mut(id).ok_or(Error::Conflict)?;
            *wire.member.as_mut().ok_or(Error::Conflict)? = member.to_owned();
        }
        view.sheet.check()?;
        let (layout, base) = self.encode_view(&view.object, &view.sheet)?;
        let n = self.db.execute(
            "UPDATE views SET layout=?1,base_revision=?2,revision=revision+?7 WHERE space=?3 AND id=?4 AND revision=?5 AND object=?6",
            params![layout, base, self.space, view.id, view.version, view.object, restored],
        )?;
        if n != 1 {
            return Err(Error::Conflict);
        }
        Ok(view.version + u64::from(restored))
    }
    pub fn put_view(&self, v: &View) -> Result<()> {
        v.sheet.check()?;
        let (layout, base) = self.encode_view(&v.object, &v.sheet)?;
        let n=self.db.execute("INSERT INTO views(space,id,object,revision,layout,base_revision) VALUES (?1,?2,?3,?4,?5,?6)
            ON CONFLICT(space,id) DO UPDATE SET revision=excluded.revision,object=excluded.object,layout=excluded.layout,base_revision=excluded.base_revision
            WHERE views.revision=excluded.revision-1",params![self.space,v.id,v.object,v.version,layout,base])?;
        if n != 1 {
            return Err(Error::Conflict);
        }
        self.db.execute(
            "DELETE FROM refs WHERE space=?1 AND view=?2",
            [self.space, &v.id],
        )?;
        let mut stmt = self.db.prepare_cached(
            "INSERT INTO refs(space,view,object,placement,node) VALUES (?1,?2,?3,?4,?5)",
        )?;
        stmt.execute([self.space, &v.id, &v.object, &v.id, ""])?;
        for (node, pin) in &v.sheet.pins {
            stmt.execute([self.space, &v.id, &pin.card, node, node])?;
            if let Some(g) = &pin.group {
                stmt.execute([self.space, &v.id, &g.graph, &g.placement, node])?;
            }
        }
        Ok(())
    }
    pub fn load(&self, view: &str) -> Result<Index<Object>> {
        let mut stmt = self.db.prepare(
            "SELECT o.snapshot FROM current_objects o WHERE o.space=?1 AND o.redirect IS NULL
            AND o.archived=0 AND o.id IN (SELECT object FROM refs WHERE space=?1 AND view=?2)",
        )?;
        let mut rows = stmt.query([self.space, view])?;
        let mut objects = Index::new();
        while let Some(row) = rows.next()? {
            let o = self.decode_object(&row.get::<_, String>(0)?)?;
            objects.insert(o.id.clone(), o);
        }
        Ok(objects)
    }
    pub fn detail(&self, id: &str) -> Result<Value> {
        let v = self.view(id)?;
        render(&v, &self.load(id)?)
    }
    pub fn new_canvas(&self, name: &str) -> Result<View> {
        let sheet = Sheet::default();
        let o = Object::new(
            "canvas",
            &title(name, "未命名画布"),
            serde_json::to_value(&sheet)?,
        );
        self.put(&o)?;
        let view = View {
            id: o.id.clone(),
            object: o.id,
            version: 1,
            sheet,
        };
        self.put_view(&view)?;
        Ok(view)
    }
    pub fn check_version(&self, id: &str, expected: u64) -> Result<View> {
        let v = self.view(id)?;
        if v.version != expected {
            return Err(Error::Conflict);
        }
        Ok(v)
    }
    pub fn receipt(&self, key: &str, hash: &str) -> Result<Option<Value>> {
        let old: Option<(String, String)> = self
            .db
            .query_row(
                "SELECT digest,result FROM receipts WHERE space=?1 AND id=?2",
                [self.space, key],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        match old {
            Some((prev, body)) if prev == hash => Ok(Some(serde_json::from_str(&body)?)),
            Some(_) => Err(Error::Conflict),
            None => Ok(None),
        }
    }
    pub fn remember(&self, key: &str, hash: &str, result: &Value) -> Result<()> {
        self.db.execute(
            "INSERT INTO receipts (space,id,digest,result) VALUES (?1,?2,?3,?4)",
            params![self.space, key, hash, serde_json::to_string(result)?],
        )?;
        Ok(())
    }
}
