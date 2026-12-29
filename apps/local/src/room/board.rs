//! Append inside the same transaction as a normal canvas edit. No separate chat
//! body, shadow copy of the library or client-side read/modify/write loop.
use crate::{
    db::Store,
    link::digest,
    model::*,
    projection::{Changes, Edge, Keys, Wire},
};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Clone, Deserialize, Serialize, Debug)]
#[serde(deny_unknown_fields)]
pub struct Message {
    pub event_id: String,
    pub sender: String,
    pub to: Option<String>,
    pub kind: Kind,
    pub reply_to: Option<Id>,
    pub text: String,
}

#[derive(Clone, Deserialize, Serialize, Debug)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Progress,
    Question,
    Answer,
    Decision,
    Blocked,
    Done,
}
impl Kind {
    fn label(&self) -> &'static str {
        match self {
            Self::Progress => "进展",
            Self::Question => "提问",
            Self::Answer => "回复",
            Self::Decision => "决定",
            Self::Blocked => "待协助",
            Self::Done => "已完成",
        }
    }
}

fn label(s: &str) -> bool {
    !s.trim().is_empty()
        && s.trim() == s
        && s.chars().count() <= 32
        && !s.chars().any(|c| {
            c.is_control() || matches!(c, '→' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
}

pub fn check(s: Store, view: &str) -> Result<u64> {
    s.require("canvas.library")?.require("canvas.workspace")?;
    let version = s.db.query_row(
        "SELECT revision FROM views WHERE space=?1 AND id=?2",
        [s.space, view],
        |r| r.get(0),
    )?;
    let locked = crate::sync::privacy::cards(s)?;
    if !locked.is_empty() {
        let mut cards =
            s.db.prepare("SELECT object FROM refs WHERE space=? AND view=?")?;
        for row in cards.query_map([s.space, view], |r| r.get::<_, String>(0))? {
            if locked.contains(&row?) {
                return Err(Error::Forbidden);
            }
        }
    }
    Ok(version)
}

pub(super) fn one_view(s: Store, v: &View) -> Result<()> {
    if s.related(&v.object)?.len() != 1 {
        return Err(Error::Rule(
            "此画布还有其他联动位置。请先在本地版创建独立副本。",
        ));
    }
    Ok(())
}

pub fn info(s: Store, view: &str) -> Result<Value> {
    let version = check(s, view)?;
    let (name, uses):(String,u64) = s.db.query_row(
        "SELECT o.title,(SELECT count(*) FROM views v2 WHERE v2.space=v.space AND v2.object=v.object)
         FROM views v JOIN objects o ON o.space=v.space AND o.id=v.object WHERE v.space=? AND v.id=?",
        [s.space,view], |row|Ok((row.get(0)?,row.get(1)?)))?;
    Ok(json!({"space":s.space,"view":view,"title":name,"version":version,"linked_views":uses}))
}

fn size(p: &Pin, key: &str, fallback: f64) -> f64 {
    p.attributes
        .get(key)
        .and_then(Value::as_f64)
        .filter(|n| *n > 0.)
        .unwrap_or(fallback)
}

// Keep topics in one column. A reply starts just to the right of its source.
// Sweep existing rectangles once, including drawings and manually moved cards.
pub(super) fn position(
    sheet: &Sheet,
    parent: Option<&Pin>,
    width: f64,
    height: f64,
) -> Result<(f64, f64)> {
    let (x, mut y) = parent
        .map(|p| (p.x + size(p, "width", 380.) + 96., p.y))
        .unwrap_or((100., 100.));
    let mut blocked = Vec::new();
    let mut occupy = |a: f64, b: f64, w: f64, h: f64| {
        if a < x + width + 48. && x < a + w + 48. {
            blocked.push((b, b + h + 54.));
        }
    };
    for p in sheet.pins.values() {
        occupy(p.x, p.y, size(p, "width", 380.), size(p, "height", 240.));
    }
    for d in sheet.drawings.values() {
        occupy(
            d["x"].as_f64().unwrap_or_default(),
            d["y"].as_f64().unwrap_or_default(),
            d["width"].as_f64().unwrap_or(380.),
            d["height"].as_f64().unwrap_or(240.),
        );
    }
    blocked.sort_by(|a, b| a.0.total_cmp(&b.0));
    for (start, end) in blocked {
        if start >= y + height + 54. {
            break;
        }
        y = y.max(end);
    }
    if !x.is_finite() || !y.is_finite() || x.abs() > 1e7 || y.abs() > 1e7 {
        return Err(Error::Invalid);
    }
    Ok((x, y))
}

pub fn post(s: Store, view: &str, msg: Message, owner: bool) -> Result<Value> {
    check(s, view)?;
    s.require("card.content")?;
    // The UI identifies the owner's messages separately from display names
    // chosen by plugin sessions. Plugin names are not authenticated identities.
    let sender = msg.sender.to_ascii_lowercase();
    if matches!(sender.as_str(), "我" | "me") != owner
        || matches!(sender.as_str(), "用户" | "系统" | "user" | "system" | "you")
    {
        return Err(Error::Invalid);
    }
    if !valid(&msg.event_id)
        || msg.event_id.trim().is_empty()
        || !label(&msg.sender)
        || msg.to.as_ref().is_some_and(|v| !label(v))
        || msg.text.trim().is_empty()
        || msg.text.chars().count() > 2000
        || msg.text.contains('\0')
    {
        return Err(Error::Invalid);
    }
    let key = digest(&json!(["room.post", view, msg.sender, msg.event_id]));
    let hash = digest(&json!([view, msg]));
    if let Some(receipt) = s.receipt(&key, &hash)? {
        return Ok(receipt);
    }
    let current = s.view(view)?;
    one_view(s, &current)?;
    let mut next = current.sheet.clone();
    let parent = msg
        .reply_to
        .as_ref()
        .map(|k| next.pins.get(k).ok_or(Error::Missing))
        .transpose()?;
    let title = match &msg.to {
        Some(to) => format!("{} → {} · {}", msg.sender, to, msg.kind.label()),
        None => format!("{} · {}", msg.sender, msg.kind.label()),
    };
    let mut card = note(&title, msg.text.trim());
    let lines = msg
        .text
        .lines()
        .map(|line| {
            line.chars()
                .map(|c| if c.is_ascii() { 1 } else { 2 })
                .sum::<usize>()
                .max(1)
                .div_ceil(46)
        })
        .sum::<usize>();
    // The normal editor reserves space for the header, title and controls.
    // The compact reader keeps the same body height when it hides them.
    let (width, height) = (396., (154. + lines as f64 * 23.).clamp(194., 438.));
    let (x, y) = position(&next, parent, width, height)?;
    let node = id();
    let sent = now();
    card.created = sent;
    s.put(&card)?;
    let mut attributes = Fields::new();
    attributes.insert("width".into(), json!(width));
    attributes.insert("height".into(), json!(height));
    attributes.insert("createdAt".into(), json!(sent));
    next.pins.insert(
        node.clone(),
        Pin {
            card: card.id.clone(),
            added: sent,
            x,
            y,
            group: None,
            attributes,
        },
    );
    if let Some(source) = msg.reply_to.clone() {
        next.edges.insert(
            id(),
            Wire {
                member: None,
                edge: Edge {
                    source,
                    target: node.clone(),
                    label: "回复".into(),
                    description: None,
                    directed: true,
                },
            },
        );
    }
    let name = s.get(&current.object)?.title;
    let seq = current.version + 1;
    let mut receipt = s.apply_sheet(current, next, &name, Changes::default(), Keys::new())?;
    s.db.execute(
        "INSERT INTO canvas_messages(space,view,seq,node,card,sender,recipient,kind,parent,sent)
                  VALUES(?,?,?,?,?,?,?,?,?,?)",
        params![
            s.space,
            view,
            seq,
            node,
            card.id,
            msg.sender,
            msg.to,
            serde_json::to_value(&msg.kind)?.as_str(),
            msg.reply_to,
            sent
        ],
    )?;
    receipt["node"] = json!(node);
    receipt["seq"] = json!(seq);
    receipt["sent"] = json!(sent);
    s.remember(&key, &hash, &receipt)?;
    Ok(receipt)
}

pub fn messages(
    s: Store,
    view: &str,
    after: u64,
    before: Option<u64>,
    limit: u32,
    recent: bool,
) -> Result<Value> {
    let before = before.unwrap_or(i64::MAX as u64);
    if !(1..=50).contains(&limit) || after > i64::MAX as u64 || before > i64::MAX as u64 {
        return Err(Error::Invalid);
    }
    let version = check(s, view)?;
    let order = if recent { "DESC" } else { "ASC" };
    // Match the current card AND placement. Removing or replacing a card
    // immediately removes its contents from the feed, even on a stale cursor.
    let sql = format!(
        "SELECT m.seq,m.node,m.sender,m.recipient,m.kind,
          CASE WHEN EXISTS (SELECT 1 FROM refs p WHERE p.space=m.space AND p.view=m.view
            AND p.placement=m.parent AND p.node=m.parent) THEN m.parent END,m.sent,m.card
        FROM canvas_messages m WHERE m.space=?1 AND m.view=?2 AND m.seq>?3 AND m.seq<?4
        AND EXISTS (SELECT 1 FROM refs r WHERE r.space=m.space AND r.view=m.view
          AND r.object=m.card AND r.node=m.node)
        ORDER BY m.seq {order} LIMIT ?5"
    );
    let mut stmt = s.db.prepare(&sql)?;
    let mut rows = stmt.query(params![s.space, view, after, before, limit + 1])?;
    let mut items = Vec::new();
    while let Some(row) = rows.next()? {
        let card = s.get(&row.get::<_, String>(7)?)?;
        let text = card.content();
        let excerpt = text.chars().take(2000).collect::<String>();
        items.push(
            json!({"seq":row.get::<_,u64>(0)?,"node":row.get::<_,String>(1)?,
            "sender":row.get::<_,String>(2)?,"to":row.get::<_,Option<String>>(3)?,
            "kind":row.get::<_,String>(4)?,"reply_to":row.get::<_,Option<String>>(5)?,
            "sent":row.get::<_,u64>(6)?,"text":excerpt,"truncated":text.len()>excerpt.len()}),
        );
    }
    let more = items.len() > limit as usize;
    items.truncate(limit as usize);
    if recent {
        items.reverse();
    }
    let cursor = items
        .last()
        .and_then(|v| v["seq"].as_u64())
        .unwrap_or(after);
    Ok(
        json!({"view":view,"version":version,"messages":items,"cursor":cursor,
              "more":more&&!recent,"earlier":more&&recent}),
    )
}
