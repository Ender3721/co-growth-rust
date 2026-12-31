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
    let mut v = s.view(key)?;
    if !same_bindings(s, &v, canvas, sheet, false)? {
        return Ok(false);
    }
    compare_nodes(s, &mut v, draft, false).map(|result| result.is_some())
}

// This path is only for a clean, already-bound canvas with an unchanged
// server stamp. Never apply its defaults when resolving a local edit.
pub(super) fn restore_display(
    s: Store<'_>,
    view: &mut View,
    canvas: &str,
    sheet: &Sheet,
    draft: &Draft,
) -> Result<bool> {
    if !same_bindings(s, view, canvas, sheet, true)? {
        return Err(Error::Rule(
            "画布的卡片、联图或连线与云端不匹配，已保留本机内容",
        ));
    }
    compare_nodes(s, view, draft, true)?.ok_or(Error::Rule(
        "画布内容或布局与云端不一致，已保留本机内容，请核对两端版本",
    ))
}

fn coordinate(a: f64, b: f64, upgrade: bool) -> bool {
    a == b || (upgrade && (a - b).abs() <= 1e-9)
}

fn same_bindings(
    s: Store<'_>,
    v: &View,
    canvas: &str,
    sheet: &Sheet,
    upgrade: bool,
) -> Result<bool> {
    let mut mapped = s
        .db
        .prepare_cached("SELECT EXISTS(SELECT 1 FROM sync_bindings WHERE remote=? AND local=?)")?;
    let mut same = |remote: &str, local: &str| -> Result<bool> {
        Ok(mapped.query_row([remote, local], |r| r.get(0))?)
    };
    if !same(canvas, &v.object)?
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
        if !same(&p.card, &here.card)?
            || !coordinate(p.x, here.x, upgrade)
            || !coordinate(p.y, here.y, upgrade)
        {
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
    Ok(true)
}

// None denotes a mismatch. Some(true) means the saved layout needs display
// preferences from the cloud, even when no wire id changed.
fn compare_nodes(s: Store<'_>, v: &mut View, draft: &Draft, upgrade: bool) -> Result<Option<bool>> {
    let local = queue::draft(s, "canvas", &v.id)?;
    if local["title"].as_str() != Some(draft.title.as_str()) {
        return Ok(None);
    }
    let mut restored = false;
    let mut rows = local["nodes"]
        .as_array()
        .ok_or(Error::Invalid)?
        .iter()
        .map(|r| (r["id"].as_str().unwrap_or_default(), r))
        .collect::<BTreeMap<_, _>>();
    for n in &draft.nodes {
        let Some(node) = n["id"].as_str() else {
            return Ok(None);
        };
        let Some(here) = rows.remove(node) else {
            return Ok(None);
        };
        if !same_fields(here, n, upgrade) {
            return Ok(None);
        }
        if upgrade {
            if let Some(p) = v.sheet.pins.get_mut(node) {
                for name in DISPLAY {
                    if p.attributes.contains_key(name) {
                        continue;
                    }
                    let Some(value) = n.get(name).filter(|v| !v.is_null()) else {
                        continue;
                    };
                    let valid = match name {
                        "collapsed" | "maximized" => value.is_boolean(),
                        _ => value.as_f64().is_some_and(|v| v > 0. && v <= 5000.),
                    };
                    if !valid {
                        return Err(Error::Invalid);
                    }
                    p.attributes.insert(name.into(), value.clone());
                    restored |= value.as_bool() != Some(false);
                }
            }
        }
    }
    Ok(rows.is_empty().then_some(restored))
}

// Decimal layout coordinates can differ in the last place after a JSON
// round-trip. Restrict this tolerance to geometry, not text or media payloads.
fn geometry(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) if x.is_f64() || y.is_f64() => x
            .as_f64()
            .zip(y.as_f64())
            .is_some_and(|(a, b)| a.abs() <= 1e8 && b.abs() <= 1e8 && coordinate(a, b, true)),
        (Value::Array(xs), Value::Array(ys)) => {
            xs.len() == ys.len() && xs.iter().zip(ys).all(|(x, y)| geometry(x, y))
        }
        (Value::Object(xs), Value::Object(ys)) => {
            xs.len() == ys.len()
                && xs
                    .iter()
                    .all(|(k, x)| ys.get(k).is_some_and(|y| geometry(x, y)))
        }
        _ => a == b,
    }
}
fn same_media(a: &Value, b: &Value, upgrade: bool) -> bool {
    let xs = a.as_array().map(Vec::as_slice).unwrap_or_default();
    let ys = b.as_array().map(Vec::as_slice).unwrap_or_default();
    xs.len() == ys.len()
        && xs.iter().zip(ys).all(|(x, y)| {
            if !upgrade {
                return x == y;
            }
            let (Some(m), Some(n)) = (x.as_object(), y.as_object()) else {
                return false;
            };
            m.len() == n.len()
                && m.iter().all(|(k, u)| {
                    n.get(k).is_some_and(|v| match k.as_str() {
                        "canvasPresentation" | "canvasObject" => geometry(u, v),
                        _ => u == v,
                    })
                })
        })
}
const DISPLAY: [&str; 4] = ["collapsed", "maximized", "restoreWidth", "restoreHeight"];
fn same_fields(a: &Value, b: &Value, upgrade: bool) -> bool {
    if ["type", "title", "content"].iter().any(|k| a[*k] != b[*k])
        || ["subtitle", "sourceTerm", "comment", "parentNodeId"]
            .iter()
            .any(|k| a[*k].as_str().unwrap_or("") != b[*k].as_str().unwrap_or(""))
        || a["locked"].as_bool().unwrap_or(false) != b["locked"].as_bool().unwrap_or(false)
        || a["directoryExpanded"].as_bool() != b["directoryExpanded"].as_bool()
    {
        return false;
    }
    for field in ["x", "y", "width", "height"].into_iter().chain(DISPLAY) {
        let (l, r) = (&a[field], &b[field]);
        // Missing preferences on either side aren't an instruction to reset a
        // known setting. Explicit, incompatible preferences still need review.
        if upgrade && DISPLAY.contains(&field) && (l.is_null() || r.is_null()) {
            continue;
        }
        let same = match field {
            "collapsed" | "maximized" => {
                l.as_bool().unwrap_or(false) == r.as_bool().unwrap_or(false)
            }
            "width" => coordinate(
                l.as_f64().unwrap_or(300.),
                r.as_f64().unwrap_or(300.),
                upgrade,
            ),
            _ => match (l.as_f64(), r.as_f64()) {
                (Some(x), Some(y)) => coordinate(x, y, upgrade),
                (None, None) => true,
                _ => false,
            },
        };
        if !same {
            return false;
        }
    }
    same_media(&a["media"], &b["media"], upgrade)
}

#[cfg(test)]
mod legacy_fields {
    use super::*;
    #[test]
    fn only_old_display_geometry_allows_rounding() {
        let a = json!({"title":"a","content":"b","x":5,"y":7,
            "media":[{"url":"data:,abc","canvasObject":{"points":[[0.1,300.01]]},"canvasPresentation":{"scale":2.5}}]});
        let mut b = a.clone();
        b["media"][0]["canvasObject"]["points"][0][1] = json!(300.0100000000001);
        b["media"][0]["canvasPresentation"]["scale"] = json!(2.5000000000001);
        assert!(same_fields(&a, &b, true));
        assert!(!same_fields(&a, &b, false));
        b["media"][0]["url"] = json!("data:,abd");
        assert!(!same_fields(&a, &b, true));
        b["media"][0]["url"] = a["media"][0]["url"].clone();
        b["media"][0]["canvasPresentation"]["scale"] = json!(2.51);
        assert!(!same_fields(&a, &b, true));
        b = a.clone();
        b["collapsed"] = json!(true);
        assert!(same_fields(&a, &b, true) && same_fields(&b, &a, true));
        assert!(!same_fields(&a, &b, false));
        let mut c = a;
        c["collapsed"] = json!(false);
        assert!(!same_fields(&c, &b, true));
    }
}
