use super::*;
use rusqlite::{params, OptionalExtension};

#[derive(Clone)]
pub struct Row {
    pub local: String,
    pub version: u64,
    pub stamp: String,
    pub clean: u64,
    pub refresh: bool,
    // An upgrade must verify existing bindings. Normal acknowledgements
    // (refresh=1) may still need to allocate bindings for a new upload.
    pub verify_wires: bool,
}
pub fn lookup(db: &Connection, e: &Entry) -> Result<Option<Row>> {
    Ok(db
        .query_row(
            "SELECT local,stamp,clean,refresh,version FROM sync_items WHERE kind=? AND remote=?",
            [&e.kind, &e.id],
            |r| {
                Ok(Row {
                    local: r.get(0)?,
                    stamp: r.get(1)?,
                    clean: r.get(2)?,
                    refresh: r.get(3)?,
                    verify_wires: r.get::<_, i64>(3)? == 2,
                    version: r.get(4)?,
                })
            },
        )
        .optional()?)
}
pub fn note(db: &Connection, e: &Entry, local: &str, revision: u64, refresh: bool) -> Result<()> {
    db.execute("INSERT INTO sync_items(kind,remote,local,stamp,version,clean,refresh) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(kind,remote) DO UPDATE SET stamp=excluded.stamp,version=excluded.version,
      clean=excluded.clean,refresh=excluded.refresh WHERE sync_items.local=excluded.local",
      params![e.kind,e.id,local,e.stamp,e.version,revision,refresh])?;
    if db.changes() != 1 {
        return Err(Error::Conflict);
    }
    if e.kind == "canvas" {
        super::scopes::acknowledged(db, local, revision)?;
    }
    Ok(())
}
pub fn revision(s: Store<'_>, kind: &str, key: &str) -> Result<u64> {
    if kind == "card" {
        Ok(s.get(key)?.version)
    } else if kind == "graph" && projects::is_graph(s.db, key)? {
        projects::revision(s.db, key)
    } else {
        Ok(s.view(key)?.version)
    }
}
pub fn draft(s: Store<'_>, kind: &str, local: &str) -> Result<Value> {
    if kind == "card" {
        let obj = s.get(local)?;
        let mut node = obj.body;
        node["id"] = json!(local);
        node["x"] = json!(0);
        node["y"] = json!(0);
        return Ok(json!({"title":obj.title,"nodes":[node],"edges":[]}));
    }
    if kind == "graph" && projects::is_graph(s.db, local)? {
        return s.project_draft(&s.get(local)?);
    }
    let mut data = s.detail(local)?;
    for n in data["nodes"].as_array_mut().ok_or(Error::Invalid)? {
        if let Some(map) = n.as_object_mut() {
            for field in [
                "identity",
                "agentAuthor",
                "agentRecipient",
                "generation",
                "cardId",
                "collectionCardId",
                "createdAt",
                "updatedAt",
            ] {
                map.remove(field);
            }
        }
    }
    Ok(json!({"title":data["canvas"]["title"],"nodes":data["nodes"],"edges":data["edges"]}))
}
pub struct Delivery {
    pub kind: String,
    pub local: String,
    pub revision: u64,
    pub body: Value,
}
pub fn dirty(db: &Connection) -> Result<Vec<(String, String)>> {
    // An anonymous library never opens this schema. Only personal account
    // views participate. Other local spaces and conflict copies are excluded.
    // A rejoin and a subsequent edit also dirty all linked siblings. Send the
    // switch first, before those same edits advance the previewed parent.
    let mut q = db.prepare(
        "SELECT jobs.kind,jobs.local FROM (SELECT kind,local FROM sync_writes UNION
      SELECT COALESCE(i.kind,'canvas'),v.id FROM views v
      LEFT JOIN sync_items i ON i.kind IN ('canvas','graph') AND i.local=v.id
      WHERE v.space='personal' AND (i.local IS NULL OR v.revision<>i.clean)
        AND NOT EXISTS(SELECT 1 FROM sync_copies b WHERE b.local=v.id)
      UNION SELECT 'card',o.id FROM objects o JOIN sync_items i ON i.kind='card' AND i.local=o.id
        WHERE o.space='personal' AND o.archived=0 AND o.redirect IS NULL AND o.revision<>i.clean) jobs
      LEFT JOIN sync_writes retry ON retry.kind=jobs.kind AND retry.local=jobs.local
      LEFT JOIN sync_items item ON item.kind=jobs.kind AND item.local=jobs.local
      LEFT JOIN views v ON v.space='personal' AND v.id=jobs.local
      LEFT JOIN objects o ON o.space=v.space AND o.id=v.object
      ORDER BY retry.local IS NULL,item.remote IS NULL,
        NOT EXISTS(SELECT 1 FROM sync_scope_changes x WHERE x.view=jobs.local AND x.mode='rejoin'),
        o.parent IS NOT NULL,jobs.kind,jobs.local",
    )?;
    let mut rows = q
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    projects::collect(db, &mut rows)?;
    Ok(rows)
}
pub fn stage(db: &Connection, kind: String, local: String) -> Result<Delivery> {
    let args = [kind.as_str(), local.as_str()];
    let previous = db
        .query_row(
            "SELECT revision,body FROM sync_writes WHERE kind=? AND local=?",
            args,
            |r| Ok((r.get::<_, u64>(0)?, r.get::<_, String>(1)?)),
        )
        .optional()?;
    let (revision, body) = if let Some((revision, saved)) = previous {
        (revision, serde_json::from_str(&saved)?)
    } else {
        let s = Store::authorized(db, "personal")?;
        let revision = revision(s, &kind, &local)?;
        let current = db
            .query_row(
                "SELECT remote,stamp FROM sync_items WHERE kind=? AND local=?",
                args,
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
            )
            .optional()?;
        let mut body = json!({"operation":id(),"kind":kind,"id":current.as_ref().map(|v|&v.0),
            "base":current.as_ref().map(|v|&v.1),"draft":draft(s,&kind,&local)?});
        if kind == "canvas" {
            if current.is_none() {
                if let Some(source) = super::placements::source(db, &local)? {
                    body["source"] = source;
                }
            }
            if current.is_some() {
                let switches = super::scopes::pending(db, &local)?;
                if !switches.is_empty() {
                    body["scopeChanges"] = Value::Array(switches);
                }
            }
            // A rejoin can replace a node before media reuse is resolved.
            let rejoining = body["scopeChanges"]
                .as_array()
                .is_some_and(|xs| xs.iter().any(|op| op["mode"] == "rejoin"));
            if let Some(stamp) = body["base"]
                .as_str()
                .filter(|_| !rejoining)
                .map(str::to_owned)
            {
                super::media::reuse(db, &local, &stamp, &mut body)?;
            }
            if let Some(mut parts) = s.document_parts(&local, true)? {
                parts.compact(
                    body["draft"]["nodes"]
                        .as_array_mut()
                        .ok_or(Error::Invalid)?,
                );
                body["document"] = json!(parts);
            }
            let positions = super::placements::describe(s, &local)?;
            if positions.as_array().is_some_and(|v| !v.is_empty()) {
                body["placements"] = positions;
            }
        }
        db.execute(
            "INSERT INTO sync_writes(kind,local,revision,body) VALUES(?,?,?,?)",
            params![kind, local, revision, serde_json::to_string(&body)?],
        )?;
        (revision, body)
    };
    Ok(Delivery {
        kind,
        local,
        revision,
        body,
    })
}
pub fn complete(db: &Connection, d: &Delivery, e: &Entry) -> Result<()> {
    if d.kind != e.kind || d.body["id"].as_str().is_some_and(|v| v != e.id) {
        return Err(Error::Invalid);
    }
    if e.kind == "canvas" {
        let s = Store::authorized(db, "personal")?;
        if let Some(doc) = d.body.get("document") {
            s.confirm_document(&d.local, &serde_json::from_value(doc.clone())?)?;
        }
        if s.view(&d.local)?.version == d.revision {
            super::media::remember(s, &d.local, &e.stamp)?;
        }
    }
    note(db, e, &d.local, d.revision, e.kind == "canvas")?;
    clear(db, &d.kind, &d.local)
}
pub fn clear(db: &Connection, kind: &str, local: &str) -> Result<()> {
    db.execute(
        "DELETE FROM sync_writes WHERE kind=? AND local=?",
        [kind, local],
    )?;
    Ok(())
}
fn conflict_title(name: &str) -> String {
    title(&format!("本机冲突副本 · {name}"), "本机冲突副本")
}

// A draft is a flat export. Reimporting it would lose a singleton graph and
// split a card used twice into two unrelated cards. Copy the local occurrence
// and give each distinct visible object one independent identity.
fn copy_canvas(s: Store<'_>, local: &str) -> Result<View> {
    let source = s.view(local)?;
    let objects = s.load(local)?;
    let canvas = objects.get(&source.object).ok_or(Error::Missing)?;
    let mut sheet = source.sheet;
    let mut cards = Index::new();
    let mut members: Index<Index<Id>> = Index::new();
    for pin in sheet.pins.values_mut() {
        if !cards.contains_key(&pin.card) {
            let item = objects.get(&pin.card).ok_or(Error::Missing)?;
            let copy = Object::new("card", &item.title, item.body.clone());
            s.put(&copy)?;
            cards.insert(pin.card.clone(), copy.id);
        }
        pin.card = cards[&pin.card].clone();
        if let Some(g) = &pin.group {
            members
                .entry(g.graph.clone())
                .or_default()
                .entry(g.member.clone())
                .or_insert_with(|| pin.card.clone());
        }
    }
    let mut graphs = Index::new();
    for (key, placed) in members {
        let item = objects.get(&key).ok_or(Error::Missing)?;
        let mut graph = item.graph()?;
        for (member, node) in &mut graph.nodes {
            // An independent placement can override the graph default. Never
            // pull content from outside the conflicting canvas into the copy.
            node.card = cards
                .get(&node.card)
                .or_else(|| placed.get(member))
                .ok_or(Error::Missing)?
                .clone();
        }
        let copy = Object::new("graph", &item.title, serde_json::to_value(graph)?);
        s.put(&copy)?;
        graphs.insert(key, copy.id);
    }
    for pin in sheet.pins.values_mut() {
        if let Some(g) = &mut pin.group {
            g.graph = graphs.get(&g.graph).ok_or(Error::Missing)?.clone();
        }
    }
    let copy = Object::new(
        "canvas",
        &conflict_title(&canvas.title),
        serde_json::to_value(&sheet)?,
    );
    s.put(&copy)?;
    let view = View {
        id: copy.id.clone(),
        object: copy.id,
        version: 1,
        sheet,
    };
    s.put_view(&view)?;
    Ok(view)
}
pub fn fork(s: Store<'_>, kind: &str, local: &str) -> Result<String> {
    let view = if kind == "canvas" {
        copy_canvas(s, local)?
    } else {
        let mut data: Draft = serde_json::from_value(draft(s, kind, local)?)?;
        data.title = conflict_title(&data.title);
        let view = s.new_canvas(&data.title)?;
        s.save(&view.id, view.version, data)?;
        view
    };
    if kind == "canvas" {
        if let Some(doc) = s.document_parts(local, false)? {
            s.set_document(&view.id, doc, false)?;
        }
    }
    s.db.execute(
        "INSERT INTO sync_copies(local,source,reason) VALUES(?,?,'conflict')",
        [&view.id, local],
    )?;
    Ok(view.id)
}
pub fn local_for(db: &Connection, remote: &str, preferred: Option<&str>) -> Result<String> {
    if let Some(local) = db
        .query_row(
            "SELECT local FROM sync_bindings WHERE remote=?",
            [remote],
            |r| r.get::<_, String>(0),
        )
        .optional()?
    {
        return Ok(local);
    }
    let mut local = preferred.unwrap_or(remote).to_owned();
    let busy: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM sync_bindings WHERE local=?) OR
        (? AND EXISTS(SELECT 1 FROM objects WHERE space='personal' AND id=?))",
        params![local, preferred.is_none(), local],
        |r| r.get(0),
    )?;
    if busy {
        local = id();
    }
    db.execute(
        "INSERT INTO sync_bindings(remote,local) VALUES(?,?)",
        [remote, &local],
    )?;
    Ok(local)
}
