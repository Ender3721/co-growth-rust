//! Single-view edits. Never accept an arbitrary save, object id, attachment
//! path or other view from a plugin. Keep linked objects and drawings intact.
use super::board;
use crate::{
    db::Store,
    link::digest,
    model::*,
    projection::{Changes, Edge, Keys, Wire},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Clone, Deserialize, Serialize)]
#[serde(tag = "action", deny_unknown_fields)]
pub enum Edit {
    #[serde(rename = "newCard")]
    Card {
        title: String,
        content: String,
        x: Option<f64>,
        y: Option<f64>,
    },
    #[serde(rename = "updateNode")]
    Node { node: Id, changes: Fields },
    #[serde(rename = "connect")]
    Connect {
        source: Id,
        target: Id,
        #[serde(default)]
        label: String,
    },
}

pub fn snapshot(s: Store, view: &str) -> Result<Value> {
    let meta = board::info(s, view)?;
    let v = s.view(view)?;
    let mut nodes = vec![];
    for (node, pin) in &v.sheet.pins {
        let card = s.get(&pin.card)?;
        let text = card.content();
        let excerpt = text.chars().take(4000).collect::<String>();
        nodes.push(json!({"id":node,"title":card.title,"content":excerpt,"truncated":excerpt.len()<text.len(),
            "x":pin.x,"y":pin.y,"width":pin.attributes.get("width"),"height":pin.attributes.get("height"),
            "grouped":pin.group.is_some(),"locked":pin.attributes.get("locked")==Some(&Value::Bool(true))}));
    }
    let edges=v.sheet.edges.iter().filter(|(_,w)|v.sheet.pins.contains_key(&w.edge.source)
        &&v.sheet.pins.contains_key(&w.edge.target)).map(|(id,w)|json!({"id":id,"source":w.edge.source,
            "target":w.edge.target,"label":w.edge.label,"directed":w.edge.directed,"structure":w.member.is_some()})).collect::<Vec<_>>();
    Ok(json!({"canvas":meta,"nodes":nodes,"edges":edges,"drawings":v.sheet.drawings.len()}))
}

fn coordinate(value: f64) -> Result<f64> {
    if !value.is_finite() || value.abs() > 1e7 {
        Err(Error::Invalid)
    } else {
        Ok(value)
    }
}
fn title_ok(text: &str) -> bool {
    !text.trim().is_empty() && text.chars().count() <= 240 && !text.chars().any(char::is_control)
}

pub fn apply(s: Store, view: &str, request_id: &str, version: u64, change: Edit) -> Result<Value> {
    board::check(s, view)?;
    if uuid::Uuid::parse_str(request_id).is_err() {
        return Err(Error::Invalid);
    }
    let key = digest(&json!(["room.edit", view, request_id]));
    let hash = digest(&json!([view, version, change]));
    if let Some(receipt) = s.receipt(&key, &hash)? {
        return Ok(receipt);
    }
    let current = s.check_version(view, version)?;
    board::one_view(s, &current)?;
    let name = s.get(&current.object)?.title;
    let mut next = current.sheet.clone();
    let mut extra = None;
    match change {
        Edit::Card {
            title,
            content,
            x,
            y,
        } => {
            s.require("card.content")?;
            if !title_ok(&title) || content.chars().count() > 20000 {
                return Err(Error::Invalid);
            }
            let (x, y) = match (x, y) {
                (None, None) => board::position(&next, None, 380., 240.)?,
                (Some(x), Some(y)) => (coordinate(x)?, coordinate(y)?),
                _ => return Err(Error::Invalid),
            };
            let card = note(&title, &content);
            s.put(&card)?;
            let node = id();
            next.pins.insert(
                node.clone(),
                Pin {
                    card: card.id,
                    added: now(),
                    x,
                    y,
                    group: None,
                    attributes: Fields::new(),
                },
            );
            extra = Some(("node", node));
        }
        Edit::Node { node, changes } => {
            let p = next.pins.get_mut(&node).ok_or(Error::Missing)?;
            if p.group.is_some() || p.attributes.get("locked") == Some(&Value::Bool(true)) {
                return Err(Error::Forbidden);
            }
            if changes.is_empty() {
                return Err(Error::Invalid);
            }
            let text = changes.contains_key("title") || changes.contains_key("content");
            let mut card = s.get(&p.card)?;
            let mut body = card.body.clone();
            if text {
                s.require("card.content")?;
                if s.db.query_row("SELECT EXISTS(SELECT 1 FROM canvas_messages WHERE space=? AND view=? AND card=?)",
                    [s.space,view,&p.card],|r|r.get::<_,bool>(0))? {
                    return Err(Error::Rule("请用回复补充消息。原文只能在本地版编辑。"))
                }
                let locations: u64 = s.db.query_row(
                    "SELECT count(*) FROM refs WHERE space=? AND object=?",
                    [s.space, &p.card],
                    |r| r.get(0),
                )?;
                if locations != 1 {
                    return Err(Error::Rule(
                        "这张卡片还有其他位置。请在本地版核对联动范围。",
                    ));
                }
            }
            for (k, v) in changes {
                match k.as_str() {
                    "x" => p.x = coordinate(v.as_f64().ok_or(Error::Invalid)?)?,
                    "y" => p.y = coordinate(v.as_f64().ok_or(Error::Invalid)?)?,
                    "width" | "height"
                        if v.as_f64().is_some_and(|n| (1.0..=10000.0).contains(&n)) =>
                    {
                        p.attributes.insert(k, v);
                    }
                    "title" if v.as_str().is_some_and(title_ok) => {
                        body["title"] = v;
                    }
                    "content" if v.as_str().is_some_and(|v| v.chars().count() <= 20000) => {
                        body["content"] = v;
                    }
                    _ => return Err(Error::Invalid),
                }
            }
            if text {
                let title = body["title"].as_str().unwrap_or(&card.title).to_owned();
                s.update(&mut card, body, &title)?;
            }
        }
        Edit::Connect {
            source,
            target,
            label,
        } => {
            if source == target
                || !next.pins.contains_key(&source)
                || !next.pins.contains_key(&target)
                || label.chars().count() > 120
                || label.chars().any(char::is_control)
            {
                return Err(Error::Invalid);
            }
            let edge = id();
            next.edges.insert(
                edge.clone(),
                Wire {
                    edge: Edge {
                        source,
                        target,
                        label,
                        directed: true,
                        description: None,
                    },
                    member: None,
                },
            );
            extra = Some(("edge", edge));
        }
    }
    let mut result = s.apply_sheet(current, next, &name, Changes::default(), Keys::new())?;
    if let Some((field, value)) = extra {
        result[field] = json!(value)
    }
    s.remember(&key, &hash, &result)?;
    Ok(result)
}
