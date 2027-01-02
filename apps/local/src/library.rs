mod search;
use crate::{db::Store, model::*};
use rusqlite::params;
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize, Default)]
pub struct Filter {
    pub offset: Option<u32>,
    pub kind: Option<String>,
    pub favorites: Option<u8>,
    pub q: Option<String>,
}
impl Store<'_> {
    pub fn list(&self, q: Filter) -> Result<Value> {
        let kind = q.kind.unwrap_or_default();
        let search = q.q.unwrap_or_default();
        let term = search.trim();
        if term.chars().count() > 120 || !matches!(kind.as_str(), "card" | "graph" | "canvas" | "")
        {
            return Err(Error::Invalid);
        }
        let mut query=self.db.prepare("SELECT o.id,o.kind,o.title,o.revision,json_extract(o.snapshot,'$.linked'),
            json_extract(o.snapshot,'$.origins'),f.id IS NOT NULL,
            (SELECT COUNT(*) FROM (SELECT 1 FROM refs r WHERE r.space=o.space AND r.object=o.id GROUP BY view,placement)),
            o.parent,o.reason FROM current_objects o
            LEFT JOIN favorites f ON f.space=o.space AND f.id=o.id
            WHERE o.space=?1 AND o.archived=0 AND o.redirect IS NULL AND (?2='' OR o.kind=?2)
            AND (?3=0 OR f.id IS NOT NULL)
            AND (?5='' OR instr(lower(o.title),lower(?5))>0
                OR (o.kind='card' AND instr(lower(json_extract(o.snapshot,'$.body.content')),lower(?5))>0))
            ORDER BY CASE WHEN ?5='' THEN 0 WHEN lower(o.title)=lower(?5) THEN 0
                     WHEN instr(lower(o.title),lower(?5))>0 THEN 1 ELSE 2 END,
                     CASE WHEN ?3=1 THEN f.rowid ELSE o.created END DESC,o.id LIMIT 101 OFFSET ?4")?;
        let mut rows = query.query(params![
            self.space,
            kind,
            q.favorites.unwrap_or(0),
            q.offset.unwrap_or(0),
            term
        ])?;
        let mut items = vec![];
        while let Some(r) = rows.next()? {
            items.push(json!({"id":r.get::<_,String>(0)?,"kind":r.get::<_,String>(1)?,"title":r.get::<_,String>(2)?,
                "version":r.get::<_,u64>(3)?,"linked":r.get::<_,bool>(4)?,
                "origins":serde_json::from_str::<Value>(&r.get::<_,String>(5)?)?,
                "favorite":r.get::<_,bool>(6)?,"teamId":self.space,"locations":r.get::<_,usize>(7)?,
                "parent":r.get::<_,Option<String>>(8)?,"reason":r.get::<_,String>(9)?}));
        }
        let more = items.len() > 100;
        items.truncate(100);
        if !term.is_empty() && !items.is_empty() {
            search::attach(*self, &mut items)?;
        }
        Ok(json!({"items":items,"more":more}))
    }
    pub fn positions(&self, oid: &str) -> Result<Vec<Value>> {
        let mut stmt=self.db.prepare("SELECT r.view,r.placement,c.title,json_group_array(r.node),v.revision
            FROM refs r JOIN views v ON r.space=v.space AND r.view=v.id
            JOIN objects c ON v.space=c.space AND v.object=c.id
            WHERE r.space=?1 AND r.object=?2 GROUP BY r.view,r.placement ORDER BY r.view,r.placement")?;
        let mut rows = stmt.query([self.space, oid])?;
        let mut list = vec![];
        while let Some(r) = rows.next()? {
            let nodes: Vec<String> = serde_json::from_str(&r.get::<_, String>(3)?)?;
            list.push(json!({"canvasId":r.get::<_,String>(0)?,"placement":r.get::<_,String>(1)?,
                "title":r.get::<_,String>(2)?,"nodeIds":nodes.into_iter().filter(|s|!s.is_empty()).collect::<Vec<_>>(),
                "version":r.get::<_,u64>(4)?}));
        }
        Ok(list)
    }
    pub fn object_detail_with_sources(&self, id: &str, include: bool) -> Result<Value> {
        let mut detail = self.object_detail(id)?;
        // Imported placements can be visited but never acquire the source
        // card's edit/unlink actions. Reuse the scoped search resolution.
        if include && detail["kind"] == "card" {
            search::attach(*self, std::slice::from_mut(&mut detail))?;
            if let Some(targets) = detail["targets"].as_array_mut() {
                targets.retain(|value| value["kind"] == "canvas");
            }
        }
        Ok(detail)
    }
    pub fn object_detail(&self, id: &str) -> Result<Value> {
        let o = self.resolve(id)?;
        let positions = self.positions(&o.id)?;
        let favorite: bool = self.db.query_row(
            "SELECT EXISTS(SELECT 1 FROM favorites WHERE space=?1 AND id=?2)",
            [self.space, &o.id],
            |r| r.get(0),
        )?;
        let mut detail = json!({"teamId":self.space,"kind":o.kind,"id":o.id,"title":o.title,"version":o.version,
            "linked":o.linked,"origins":o.origins,"locations":positions.len(),"positions":positions,
            "favorite":favorite,"parent":o.split_from,"reason":o.reason});
        if let Some((created, updated)) = crate::sync::dates::detail(*self, &o)? {
            if created > 0 {
                detail["createdAt"] = json!(created);
            }
            if updated > 0 {
                detail["updatedAt"] = json!(updated);
            }
        }
        if o.kind == "graph" {
            let mut stmt = self.db.prepare(
                "SELECT j.key,c.id,c.title FROM current_objects o,json_each(o.snapshot,'$.body.nodes') j
                JOIN objects c ON c.space=o.space AND c.id=json_extract(j.value,'$.card')
                WHERE o.space=?1 AND o.id=?2 ORDER BY j.key",
            )?;
            let members = stmt
                .query_map([self.space, &o.id], |r| {
                    Ok(
                        json!({"id":r.get::<_,String>(0)?,"card":r.get::<_,String>(1)?,
                "title":r.get::<_,String>(2)?}),
                    )
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            detail["members"] = json!(members);
            // Only a structural result has origins without a copy parent.
            // Resolve it in this space at read time, never by a global ID.
            let mut query = self.db.prepare(
                "SELECT g.id,g.title,g.revision,json_extract(src.value,'$.version')
                 FROM current_objects g, json_each(g.snapshot,'$.origins') src
                 WHERE g.space=?1 AND g.kind='graph' AND g.parent IS NULL
                 AND g.archived=0 AND g.redirect IS NULL AND json_extract(src.value,'$.id')=?2
                 ORDER BY g.created,g.title,g.id",
            )?;
            let successors = query
                .query_map([self.space, &o.id], |r| {
                    Ok(
                        json!({"id":r.get::<_,String>(0)?,"title":r.get::<_,String>(1)?,
                        "version":r.get::<_,u64>(2)?,"sourceVersion":r.get::<_,u64>(3)?}),
                    )
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            if !successors.is_empty() {
                detail["successors"] = json!(successors);
            }
        } else if o.kind == "card" {
            detail["content"] = json!(o.content());
        }
        Ok(detail)
    }
    pub fn favorites(&self, vid: &str) -> Result<Value> {
        let mut stmt = self.db.prepare(
            "SELECT f.id FROM favorites f WHERE space=?1 AND id IN
            (SELECT object FROM refs WHERE space=?1 AND view=?2)",
        )?;
        let ids = stmt
            .query_map([self.space, vid], |row| row.get::<_, String>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(json!({"ids":ids}))
    }
    pub fn catalog(&self) -> Result<Value> {
        let active = self.resolution()?.active;
        let counts = if active.contains("object.operations") {
            self.db.query_row(
                "SELECT COUNT(*) FILTER (WHERE kind='card'), COUNT(*) FILTER (WHERE kind='graph'),
                 COUNT(*) FILTER (WHERE kind='canvas') FROM objects
                 WHERE space=?1 AND archived=0 AND redirect IS NULL",
                [self.space],
                |r| Ok(json!({"card":r.get::<_,usize>(0)?, "graph":r.get::<_,usize>(1)?, "canvas":r.get::<_,usize>(2)?})),
            )?
        } else {
            Value::Null
        };
        let views = if active.contains("canvas.library") {
            let mut stmt=crate::sync::dates::query(*self,"SELECT v.id,o.id,o.title,v.revision,(SELECT COUNT(*) FROM refs r JOIN objects b
           ON b.space=r.space AND b.id=r.object WHERE r.space=v.space AND r.view=v.id AND b.kind='card'),
           (SELECT MAX(saved) FROM timed_objects h WHERE h.space=v.space AND
              h.id IN (SELECT v.object UNION ALL SELECT object FROM refs WHERE space=v.space AND view=v.id))
           FROM views v JOIN objects o ON v.space=o.space AND v.object=o.id WHERE v.space=?1 ORDER BY v.rowid")?;
            let views=stmt.query_map([self.space],|r|Ok(json!({"id":r.get::<_,String>(0)?,"object":r.get::<_,String>(1)?,
            "title":r.get::<_,String>(2)?,"version":r.get::<_,u64>(3)?,"count":r.get::<_,usize>(4)?,"updated":r.get::<_,Option<u64>>(5)?.unwrap_or_default()})))?.collect::<rusqlite::Result<Vec<_>>>()?;
            views
        } else {
            vec![]
        };
        let mut spaces = self.db.prepare(
            "SELECT s.id,s.title,CASE WHEN ?1 THEN
                (SELECT count(*) FROM views v WHERE v.space=s.id) END
                FROM spaces s WHERE s.owner='device' ORDER BY s.rowid",
        )?;
        let spaces = spaces
            .query_map([active.contains("canvas.library")], |r| {
                Ok(
                    json!({"id":r.get::<_,String>(0)?,"title":r.get::<_,String>(1)?,
                    "canvases":r.get::<_,Option<u64>>(2)?}),
                )
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let (activity, account_activity) = if active.contains("home.activity") {
            (self.activity()?, self.account_activity()?)
        } else {
            (vec![], None)
        };
        let overview = if active.contains("device.sync") && active.contains("object.operations") {
            crate::sync::library::overview(*self)?
        } else {
            None
        };
        Ok(
            json!({"views":views,"spaces":spaces,"counts":counts,"overview":overview,"activity":activity,
            "accountActivity":account_activity}),
        )
    }
    pub fn remove_view(&self, key: &str, version: u64) -> Result<Value> {
        self.check_version(key, version)?;
        self.db.execute(
            "DELETE FROM views WHERE space=?1 AND id=?2",
            [self.space, key],
        )?;
        Ok(json!({"removed":key}))
    }
    pub fn archive(&self, key: &str, version: u64) -> Result<Value> {
        let obj = self.get(key)?;
        if obj.version != version {
            return Err(Error::Conflict);
        }
        if !self.related(key)?.is_empty() {
            return Err(Error::InUse);
        }
        let used:bool=self.db.query_row("SELECT EXISTS(
            SELECT 1 FROM current_objects o,json_each(o.snapshot,'$.body.nodes') n WHERE o.space=?1 AND o.kind='graph'
            AND o.archived=0 AND o.redirect IS NULL AND json_extract(n.value,'$.card')=?2
            UNION ALL SELECT 1 FROM current_objects o,json_each(o.snapshot,'$.body.pins') p WHERE o.space=?1 AND o.kind='canvas'
            AND o.archived=0 AND (json_extract(p.value,'$.card')=?2 OR json_extract(p.value,'$.group.graph')=?2))",
            [self.space,key],|r|r.get(0))?;
        if used {
            return Err(Error::InUse);
        }
        self.db.execute(
            "UPDATE objects SET archived=1 WHERE space=?1 AND id=?2",
            [self.space, key],
        )?;
        Ok(json!({"archived":key}))
    }
}
