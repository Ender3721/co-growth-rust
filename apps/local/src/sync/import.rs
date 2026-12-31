use super::*;
use std::collections::BTreeMap;

#[derive(Deserialize)]
struct PlacedGraph {
    id: String,
    title: String,
    body: Graph,
}
#[derive(Deserialize)]
struct Placement {
    sheet: Sheet,
    graphs: Vec<PlacedGraph>,
    #[serde(default)]
    settings: BTreeMap<String, Sharing>,
    #[serde(default)]
    revisions: BTreeMap<String, u64>,
}
#[derive(Deserialize)]
struct Sharing {
    linked: bool,
    parent: Option<String>,
    reason: Option<String>,
    // Absent on older servers. Never erase provenance just because a
    // previous version of the protocol did not return it.
    origins: Option<Vec<Reference>>,
}
impl Sharing {
    fn apply(&self, db: &Connection, o: &mut Object) -> Result<bool> {
        let mut changed = o.linked != self.linked;
        o.linked = self.linked;
        if let Some(refs) = &self.origins {
            let mut mapped = Vec::with_capacity(refs.len());
            for source in refs {
                if !valid(&source.id) || source.version == 0 {
                    return Err(Error::Invalid);
                }
                let local = queue::local_for(db, &source.id, None)?;
                if local == o.id {
                    return Err(Error::Invalid);
                }
                mapped.push(Reference {
                    id: local,
                    version: source.version,
                });
            }
            changed |= o.origins != mapped;
            o.origins = mapped;
        }
        if let Some(parent) = &self.parent {
            if !valid(parent) {
                return Err(Error::Invalid);
            }
            let origin = queue::local_for(db, parent, None)?;
            if origin == o.id {
                return Err(Error::Invalid);
            }
            let reason = self.reason.as_deref().unwrap_or("variant");
            changed |= o.split_from.as_ref() != Some(&origin) || o.reason != reason;
            o.split_from = Some(origin);
            o.reason = reason.into();
        } else if self.origins.is_some() {
            changed |= o.split_from.is_some() || !o.reason.is_empty();
            o.split_from = None;
            o.reason.clear();
        }
        Ok(changed)
    }
}
#[derive(Deserialize)]
pub struct Incoming {
    #[serde(flatten)]
    pub entry: Entry,
    draft: Draft,
    object: Option<String>,
    placement: Option<Placement>,
    document: Option<crate::graph_document::Archive>,
}
/// Bind only the placements from this exact acknowledgement. An edit
/// made since staging must remain dirty even if this is a replay.
pub(super) fn acknowledge_copies(
    db: &Connection,
    sent: &queue::Delivery,
    ack: &Entry,
    received: &Incoming,
) -> Result<bool> {
    if received.entry.stamp != ack.stamp || received.entry.id != ack.id {
        return Ok(false);
    }
    let (Some(object), Some(p)) = (&received.object, &received.placement) else {
        return Ok(false);
    };
    let parents = p
        .settings
        .iter()
        .filter_map(|(id, s)| s.parent.as_deref().map(|parent| (id.as_str(), parent)))
        .collect();
    super::scopes::bind_copies(db, sent, object, &p.sheet, &parents)?;
    super::scopes::remember_all(db, &p.revisions)?;
    let s = Store::authorized(db, "personal")?;
    Ok(queue::revision(s, &sent.kind, &sent.local)? != sent.revision)
}

fn put(
    s: Store<'_>,
    key: &str,
    kind: &str,
    title: &str,
    body: Value,
    settings: Option<&Sharing>,
) -> Result<Object> {
    let mut obj = match s.get(key) {
        Ok(existing) if existing.kind == kind => existing,
        Err(Error::Missing) => {
            let mut obj = Object::new(kind, title, body);
            obj.id = key.to_string();
            if let Some(option) = settings {
                option.apply(s.db, &mut obj)?;
            }
            s.put(&obj)?;
            return Ok(obj);
        }
        _ => return Err(Error::Conflict),
    };
    let settings_changed = settings
        .map(|option| option.apply(s.db, &mut obj))
        .transpose()?
        .unwrap_or(false);
    let changed = s.update(&mut obj, body, title)?;
    if !changed && settings_changed {
        obj.version += 1;
        s.put(&obj)?;
    }
    if changed && kind == "card" {
        for v in s.related(key)? {
            let mut visible = s.view(&v)?;
            // Never silently mark a locally edited view as synchronized.
            s.db.execute("UPDATE sync_items SET clean=clean+1 WHERE local=? AND clean=? AND kind IN ('graph','canvas')",
              rusqlite::params![v,visible.version])?;
            visible.version += 1;
            s.put_view(&visible)?;
        }
    }
    Ok(obj)
}
fn canvas(
    s: Store<'_>,
    old: Option<View>,
    remote: &str,
    object: &str,
    mut p: Placement,
    draft: Draft,
) -> Result<View> {
    super::scopes::remember_all(s.db, &p.revisions)?;
    // New manifests include a revision for every registered object. A
    // missing settings entry there means the ordinary linked default. Old
    // servers omit revisions, so never infer a reset from them.
    for id in p.revisions.keys() {
        if !p.settings.contains_key(id) {
            p.settings.insert(
                id.clone(),
                Sharing {
                    linked: true,
                    parent: None,
                    reason: None,
                    origins: Some(Vec::new()),
                },
            );
        }
    }
    let canvas = queue::local_for(s.db, object, old.as_ref().map(|v| v.object.as_str()))?;
    let view = old
        .as_ref()
        .map(|v| v.id.clone())
        .unwrap_or_else(|| remote.to_string());
    let mut cards = BTreeMap::new();
    let mut graphs = BTreeMap::new();
    let rows = draft
        .nodes
        .into_iter()
        .map(|n| Ok((n["id"].as_str().ok_or(Error::Invalid)?.to_string(), n)))
        .collect::<Result<BTreeMap<_, _>>>()?;
    if rows.len() != p.sheet.pins.len() + p.sheet.drawings.len() {
        return Err(Error::Invalid);
    }
    for (node, pin) in &mut p.sheet.pins {
        let raw = rows.get(node).ok_or(Error::Invalid)?;
        let previous = old.as_ref().and_then(|v| v.sheet.pins.get(node));
        let key = queue::local_for(s.db, &pin.card, previous.map(|p| p.card.as_str()))?;
        let (local, content) = parse_node(raw.clone(), Some(pin), pin.added)?;
        let title = title(raw["title"].as_str().unwrap_or_default(), "未命名卡片");
        put(s, &key, "card", &title, content, p.settings.get(&pin.card))?;
        cards.insert(pin.card.clone(), key.clone());
        *pin = local;
        pin.card = key;
        if let Some(g) = &mut pin.group {
            let prior = previous
                .and_then(|p| p.group.as_ref())
                .map(|h| h.graph.as_str());
            let key = queue::local_for(s.db, &g.graph, prior)?;
            graphs.insert(g.graph.clone(), key.clone());
            g.graph = key;
        }
    }
    for mut g in p.graphs {
        for n in g.body.nodes.values_mut() {
            n.card = if let Some(local) = cards.get(&n.card) {
                local.clone()
            } else {
                // The default can differ from the independent card used at
                // this location. Keep its identity for later reuse.
                queue::local_for(s.db, &n.card, None)?
            };
        }
        let key = graphs.remove(&g.id).ok_or(Error::Invalid)?;
        put(
            s,
            &key,
            "graph",
            &g.title,
            serde_json::to_value(g.body)?,
            p.settings.get(&g.id),
        )?;
    }
    if !graphs.is_empty() {
        return Err(Error::Invalid);
    }
    for (key, shape) in &mut p.sheet.drawings {
        *shape = rows.get(key).ok_or(Error::Invalid)?.clone();
    }
    p.sheet.check()?;
    put(
        s,
        &canvas,
        "canvas",
        &draft.title,
        serde_json::to_value(&p.sheet)?,
        p.settings.get(object),
    )?;
    let version = if old.is_some() {
        s.view(&view)?.version + 1
    } else {
        1
    };
    let next = View {
        id: view,
        object: canvas,
        version,
        sheet: p.sheet,
    };
    s.put_view(&next)?;
    Ok(next)
}

/// Import an unplaced library object without manufacturing an empty canvas.
/// Existing views (including unsynchronized local placements) take precedence.
pub fn stored(db: &Connection, entry: Entry, data: Value) -> Result<bool> {
    if data["kind"] != "stored" || data["id"] != entry.id || data["stamp"] != entry.stamp {
        return Err(Error::Conflict);
    }
    let s = Store::authorized(db, "personal")?;
    let local = queue::local_for(db, &entry.id, None)?;
    let kind = data["objectKind"].as_str().ok_or(Error::Invalid)?;
    let name = data["title"].as_str().ok_or(Error::Invalid)?;
    let body = match kind {
        "card" => {
            let mut raw = data["body"].clone();
            if !raw.is_object() {
                return Err(Error::Invalid);
            }
            raw["x"] = json!(0);
            raw["y"] = json!(0);
            parse_node(raw, None, now())?.1
        }
        "graph" => {
            let mut graph: Graph = serde_json::from_value(data["body"].clone())?;
            for pin in graph.nodes.values_mut() {
                pin.card = queue::local_for(db, &pin.card, None)?;
                if s.get(&pin.card)?.kind != "card" {
                    return Err(Error::Missing);
                }
            }
            serde_json::to_value(graph)?
        }
        _ => return Err(Error::Invalid),
    };
    let metadata = Sharing::deserialize(&data)?;
    super::scopes::remember(db, &entry.id, entry.version)?;
    let before = match s.get(&local) {
        Ok(mut obj) => {
            if obj.kind != kind {
                return Err(Error::Conflict);
            }
            let settings_changed = metadata.apply(db, &mut obj)?;
            if same_body(kind, &obj.body, &body) && obj.title == name && !settings_changed {
                queue::note(db, &entry, &local, obj.version, false)?;
                return Ok(false);
            }
            if !s.related(&local)?.is_empty()
                || queue::lookup(db, &entry)?.is_some_and(|r| r.clean != obj.version)
            {
                return Err(Error::Conflict);
            }
            Some(obj)
        }
        Err(Error::Missing) => None,
        Err(e) => return Err(e),
    };
    let mut obj = before.unwrap_or_else(|| Object::new(kind, name, Value::Null));
    obj.id = local;
    if !obj.body.is_null() {
        obj.version += 1;
    } else {
        metadata.apply(db, &mut obj)?;
    }
    obj.body = body;
    obj.title = name.to_string();
    s.put(&obj)?;
    queue::note(db, &entry, &obj.id, obj.version, false)?;
    Ok(true)
}

pub enum Imported {
    Applied,
    Unchanged,
    Copy(String),
    Deferred,
}
pub fn apply(db: &Connection, incoming: Incoming, conflict: bool) -> Result<Imported> {
    let Incoming {
        entry: e,
        object,
        placement,
        mut document,
        mut draft,
    } = incoming;
    if let Some(archive) = &mut document {
        archive.restore(&mut draft.nodes)?;
    }
    let store = Store::authorized(db, "personal")?;
    let row = queue::lookup(db, &e)?;
    let mut backup = None;
    if let Some(old) = &row {
        if e.version < old.version {
            return Err(Error::Rule("云端版本早于上次同步，已保留本机内容"));
        }
        if old.stamp == e.stamp && !old.refresh {
            return Ok(Imported::Unchanged);
        }
        let changed = queue::revision(store, &e.kind, &old.local)? != old.clean;
        // Acknowledging our own unchanged draft only needs the identities
        // assigned by the service. Rewriting that draft here would invalidate
        // the revision under an editor and trigger a false conflict.
        if !changed && old.refresh && old.stamp == e.stamp && e.kind == "canvas" {
            let mut current = store.view(&old.local)?;
            let mut restored = false;
            if old.verify_wires {
                // A pre-migration cloud snapshot can keep the project stamp
                // while changing all object identities. Never bind it by title.
                let (Some(remote), Some(p)) = (&object, &placement) else {
                    return Err(Error::Rule("无法核对原同步关系，已保留本机内容"));
                };
                let pending: bool = db.query_row(
                    "SELECT EXISTS(SELECT 1 FROM sync_writes WHERE kind='canvas' AND local=?1)
                        OR EXISTS(SELECT 1 FROM sync_scope_changes WHERE view=?1)",
                    [&old.local],
                    |r| r.get(0),
                )?;
                if pending {
                    return Ok(Imported::Deferred);
                }
                restored =
                    placements::restore_display(store, &mut current, remote, &p.sheet, &draft)?;
            } else if let Some(object) = &object {
                queue::local_for(db, object, Some(&current.object))?;
            }
            if let Some(p) = &placement {
                if !old.verify_wires {
                    super::scopes::remember_all(db, &p.revisions)?;
                }
                let mut assigned = BTreeMap::new();
                for (id, pin) in &p.sheet.pins {
                    let local = current.sheet.pins.get(id).ok_or(Error::Conflict)?;
                    queue::local_for(db, &pin.card, Some(&local.card))?;
                    if let (Some(group), Some(g)) = (&pin.group, &local.group) {
                        let bound = queue::local_for(db, &group.graph, Some(&g.graph))?;
                        if bound == g.graph && group.member == g.member {
                            assigned.insert(id, &group.graph);
                        }
                    }
                }
                // Both sides independently allocate structural member ids on
                // first upload. A later edit in a second placement must reuse
                // the same physical wires instead of inventing a conflict.
                let mut updates = Vec::new();
                for (id, wire) in &p.sheet.edges {
                    let Some(here) = current.sheet.edges.get(id) else {
                        continue;
                    };
                    let (Some(new), Some(old)) = (&wire.member, &here.member) else {
                        continue;
                    };
                    let graph = assigned.get(&wire.edge.source);
                    if new != old
                        && wire.edge == here.edge
                        && graph.is_some()
                        && graph == assigned.get(&wire.edge.target)
                    {
                        updates.push((id.as_str(), new.as_str()));
                    }
                }
                let revision = store.confirm_layout(current, updates, restored)?;
                if old.verify_wires {
                    queue::note(db, &e, &old.local, revision, false)?;
                    return Ok(if restored {
                        Imported::Applied
                    } else {
                        Imported::Unchanged
                    });
                }
                // An upgrade can fetch previously unavailable provenance with
                // exactly the same document stamp. Keep the editor's revision.
                for (remote, metadata) in &p.settings {
                    if metadata.origins.is_none() || !p.revisions.contains_key(remote) {
                        continue;
                    }
                    let key = queue::local_for(db, remote, None)?;
                    let mut object = store.get(&key)?;
                    if metadata.apply(db, &mut object)? {
                        object.version += 1;
                        store.put(&object)?;
                    }
                }
            }
            queue::note(db, &e, &old.local, old.clean, false)?;
            return Ok(Imported::Unchanged);
        }
        if changed {
            // A save that raced the download has priority. Only a confirmed
            // server conflict is allowed to split it into a separate copy.
            let stale_scope = conflict
                && e.kind == "canvas"
                && old.refresh
                && db.query_row(
                    "SELECT EXISTS(SELECT 1 FROM sync_scope_changes WHERE view=?)",
                    [&old.local],
                    |r| r.get::<_, bool>(0),
                )?;
            if !conflict || old.stamp == e.stamp && !stale_scope {
                return Ok(Imported::Deferred);
            }
            if let ("canvas", Some(remote), Some(p)) =
                (e.kind.as_str(), object.as_deref(), placement.as_ref())
            {
                if !stale_scope
                    && store.document_matches(&old.local, document.as_ref())?
                    && placements::reflected(store, &old.local, remote, &p.sheet, &draft)?
                {
                    let version = queue::revision(store, &e.kind, &old.local)?;
                    queue::note(db, &e, &old.local, version, false)?;
                    queue::clear(db, &e.kind, &old.local)?;
                    return Ok(Imported::Unchanged);
                }
            }
            backup = Some(queue::fork(store, &e.kind, &old.local)?);
        }
    }
    // Do not change another locally edited occurrence while installing this
    // remote snapshot. It will be reconsidered on the next sync pass.
    if let Some(p) = &placement {
        for pin in p.sheet.pins.values() {
            let found:bool=db.query_row("SELECT EXISTS(SELECT 1 FROM sync_bindings b
              JOIN refs r ON r.object=b.local AND r.space='personal' JOIN views v ON v.id=r.view AND v.space=r.space
              LEFT JOIN sync_items i ON i.local=v.id AND i.kind IN ('canvas','graph')
              WHERE b.remote=? AND v.id<>? AND (i.local IS NULL OR i.clean<>v.revision))",
              rusqlite::params![pin.card,row.as_ref().map(|r|r.local.as_str()).unwrap_or("")],|r|r.get(0))?;
            if found {
                return Err(Error::Conflict);
            }
        }
    }
    let local = row.as_ref().map(|r| r.local.as_str());
    // A newly received standalone graph belongs in the graph library. Earlier
    // releases bound some graphs to real views. Keep those views and edits.
    let (key, version) = if e.kind == "graph"
        && local
            .map(|k| projects::is_graph(db, k))
            .transpose()?
            .unwrap_or(true)
    {
        projects::receive(store, local, draft)?
    } else if e.kind == "card" {
        let raw = draft.nodes.into_iter().next().ok_or(Error::Invalid)?;
        let (_, content) = parse_node(raw, None, now())?;
        let obj = put(
            store,
            local.unwrap_or(&e.id),
            "card",
            &draft.title,
            content,
            None,
        )?;
        (obj.id, obj.version)
    } else {
        let old = local.map(|key| store.view(key)).transpose()?;
        let view = match (placement, object.as_deref()) {
            (Some(p), Some(object)) => canvas(store, old, &e.id, object, p, draft)?,
            _ => {
                let v = match old {
                    Some(v) => v,
                    None => store.new_canvas(&draft.title)?,
                };
                if let Some(remote) = object.as_ref() {
                    queue::local_for(db, remote, Some(&v.object))?;
                }
                store.save(&v.id, v.version, draft)?;
                store.view(&v.id)?
            }
        };
        (view.id, view.version)
    };
    if e.kind == "canvas" {
        if let Some(doc) = document {
            store.set_document(&key, doc, true)?;
        } else if !store.document_hashes(&key)?.is_empty() {
            return Err(Error::Rule("云端缺少原图文档，已保留本机版本。"));
        }
        super::media::remember(store, &key, &e.stamp)?;
    }
    queue::note(db, &e, &key, version, false)?;
    queue::clear(db, &e.kind, &key)?;
    Ok(backup.map_or(Imported::Applied, Imported::Copy))
}
pub fn favorites(
    db: &Connection,
    remote: &[String],
    direction: Direction,
) -> Result<Vec<(String, bool)>> {
    let stars: std::collections::BTreeSet<_> = remote.iter().collect();
    let mut query = db.prepare(
        "SELECT b.remote,b.local,b.star,EXISTS(SELECT 1 FROM favorites f
        WHERE f.space='personal' AND f.id=b.local) FROM sync_bindings b JOIN objects o
        ON o.space='personal' AND o.id=b.local WHERE o.redirect IS NULL AND o.archived=0",
    )?;
    let data = query
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<bool>>(2)?,
                r.get::<_, bool>(3)?,
            ))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let s = Store::authorized(db, "personal")?;
    let mut push = Vec::new();
    for (id, key, prior, here) in data {
        let there = stars.contains(&id);
        if here != there && here != prior.unwrap_or(false) {
            if direction != Direction::Download {
                push.push((id, here));
            }
            continue;
        }
        if direction == Direction::Upload && here != there {
            continue;
        }
        if here != there {
            s.favorite(&key, there)?;
        }
        if prior != Some(there) {
            ack(db, &id, there)?;
        }
    }
    Ok(push)
}
pub fn ack(db: &Connection, id: &str, on: bool) -> Result<()> {
    db.execute(
        "UPDATE sync_bindings SET star=? WHERE remote=?",
        rusqlite::params![on, id],
    )?;
    Ok(())
}
pub fn copies(db: &Connection) -> Result<Vec<Value>> {
    let mut q = db.prepare(
        "SELECT v.id,o.title FROM sync_copies b JOIN views v ON v.id=b.local AND v.space='personal'
      JOIN objects o ON o.id=v.object AND o.space=v.space ORDER BY b.rowid DESC",
    )?;
    let rows = q
        .query_map([], |r| {
            Ok(json!({"id":r.get::<_,String>(0)?,"title":r.get::<_,String>(1)?}))
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(rows)
}
