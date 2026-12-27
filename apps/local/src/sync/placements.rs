//! Carry object references separately from the editable fields. When a position
//! represents an independent copy its parent is provenance, not its identity.
use super::*;
use rusqlite::OptionalExtension;
use std::collections::BTreeMap;

pub(super) fn describe(s: Store<'_>, view: &str) -> Result<Value> {
    let mut stmt = s.db.prepare(
        "SELECT DISTINCT o.id,b.remote,origin.remote
         FROM refs r JOIN objects o ON o.space=r.space AND o.id=r.object
         LEFT JOIN sync_bindings b ON b.local=o.id
         LEFT JOIN sync_bindings origin ON origin.local=o.parent AND o.kind='card'
         WHERE r.space='personal' AND r.view=? AND o.redirect IS NULL AND o.archived=0",
    )?;
    let mut rows = stmt.query([view])?;
    let (mut linked, mut parent) = (BTreeMap::new(), BTreeMap::new());
    while let Some(row) = rows.next()? {
        let id = row.get::<_, String>(0)?;
        if let Some(remote) = row.get::<_, Option<String>>(1)? {
            linked.insert(id, remote);
        } else if let Some(origin) = row.get::<_, Option<String>>(2)? {
            parent.insert(id, origin);
        }
    }
    let v = s.view(view)?;
    let mut first = BTreeMap::new();
    let mut result = vec![];
    for (node, pin) in &v.sheet.pins {
        let mut r = json!({"node":node});
        if let Some(card) = linked.get(&pin.card) {
            r["card"] = json!(card);
        } else if let Some(from) = parent.get(&pin.card) {
            r["copyOf"] = json!(from);
        } else if let Some(original) = first.get(&pin.card) {
            r["sameAs"] = json!(original);
        } else {
            first.insert(&pin.card, node);
        }
        if let Some(usage) = &pin.group {
            if let Some(graph) = linked.get(&usage.graph) {
                r["graph"] = json!(graph);
                r["member"] = json!(usage.member);
            }
        }
        if r.as_object().is_some_and(|row| row.len() > 1) {
            result.push(r);
        }
    }
    Ok(Value::Array(result))
}

// The server owns project ids. A new occurrence of an existing canvas is
// mounted from its authorized source before applying local draft edits.
pub(super) fn source(db: &Connection, view: &str) -> Result<Option<Value>> {
    let row = db
        .query_row(
            "SELECT i.remote,b.remote,i.stamp,b.local<>o.id
         FROM views v JOIN objects o ON o.id=v.object AND o.space=v.space
         JOIN sync_bindings b ON b.local IN (o.id,o.parent)
         JOIN views prior ON prior.space=v.space AND prior.object=b.local AND prior.id<>v.id
         JOIN sync_items i ON i.kind='canvas' AND i.local=prior.id
         WHERE v.id=? AND v.space='personal' AND o.redirect IS NULL AND o.archived=0
         ORDER BY b.local=o.id DESC, i.clean=prior.revision DESC, i.remote LIMIT 1",
            [view],
            |r| {
                Ok(
                    json!({"view":r.get::<_,String>(0)?,"object":r.get::<_,String>(1)?,
                    "stamp":r.get::<_,String>(2)?,"independent":r.get::<_,bool>(3)?}),
                )
            },
        )
        .optional()?;
    Ok(row)
}

// Retrieve assigned ids before a second local view can upload the same newly
// created card as a separate object. Normal single-view edits use the regular pull.
pub(super) fn shared(db: &Connection, view: &str) -> Result<bool> {
    Ok(db.query_row("SELECT EXISTS(
        SELECT 1 FROM refs r LEFT JOIN sync_bindings b ON b.local=r.object
        WHERE r.view=? AND r.space='personal' AND b.remote IS NULL AND (
          EXISTS(SELECT 1 FROM refs other WHERE other.object=r.object AND other.space=r.space AND other.view<>r.view)
          OR EXISTS(SELECT 1 FROM objects child WHERE child.space=r.space AND child.parent=r.object)
        )
    )",[view],|r|r.get(0))?)
}

// Saving a linked card also advances the versions of its other canvases on
// both sides. If those views now match exactly, acknowledge the new version
// without inventing a conflict or replacing the editor's current document.
pub(super) fn reflected(
    s: Store<'_>,
    key: &str,
    canvas: &str,
    sheet: &Sheet,
    draft: &Draft,
) -> Result<bool> {
    let v = s.view(key)?;
    let mut mapped = s
        .db
        .prepare_cached("SELECT EXISTS(SELECT 1 FROM sync_bindings WHERE remote=? AND local=?)")?;
    let mut same = |remote: &str, local: &str| -> Result<bool> {
        Ok(mapped.query_row([remote, local], |r| r.get(0))?)
    };
    if !same(canvas, &v.object)?
        || s.get(&v.object)?.title != draft.title
        || sheet.pins.len() != v.sheet.pins.len()
        || sheet.edges.len() != v.sheet.edges.len()
        || sheet.drawings.len() != v.sheet.drawings.len()
    {
        return Ok(false);
    }
    for (node, p) in &sheet.pins {
        let Some(here) = v.sheet.pins.get(node) else {
            return Ok(false);
        };
        if !same(&p.card, &here.card)? || p.x != here.x || p.y != here.y {
            return Ok(false);
        }
        match (&p.group, &here.group) {
            (None, None) => (),
            (Some(a), Some(b)) if same(&a.graph, &b.graph)? && a.member == b.member => (),
            _ => return Ok(false),
        }
    }
    for (id, w) in &sheet.edges {
        if !v
            .sheet
            .edges
            .get(id)
            .is_some_and(|old| old.edge == w.edge && old.member.is_some() == w.member.is_some())
        {
            return Ok(false);
        }
    }
    let local = queue::draft(s, "canvas", key)?;
    let mut rows = local["nodes"]
        .as_array()
        .ok_or(Error::Invalid)?
        .iter()
        .map(|r| (r["id"].as_str().unwrap_or_default(), r))
        .collect::<BTreeMap<_, _>>();
    for n in &draft.nodes {
        let Some(here) = rows.remove(n["id"].as_str().unwrap_or_default()) else {
            return Ok(false);
        };
        if fields(here) != fields(n) {
            return Ok(false);
        }
    }
    Ok(rows.is_empty())
}

fn fields(n: &Value) -> Value {
    let string = |k: &str| n[k].as_str().unwrap_or("");
    let flag = |k: &str| n[k].as_bool().unwrap_or(false);
    let size = |k: &str| n[k].as_f64();
    json!([
        n["type"],
        n["title"],
        n["content"],
        string("subtitle"),
        string("sourceTerm"),
        string("comment"),
        n["media"].as_array().map(Vec::as_slice).unwrap_or_default(),
        size("x"),
        size("y"),
        size("width").unwrap_or(300.),
        size("height"),
        string("parentNodeId"),
        flag("locked"),
        flag("collapsed"),
        flag("maximized"),
        size("restoreWidth"),
        size("restoreHeight"),
        n["directoryExpanded"].as_bool()
    ])
}
