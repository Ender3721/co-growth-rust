//! Storage-neutral values used by the local object operations.
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;

pub type Id = String;
pub type Fields = Map<String, Value>;
pub type Index<T> = BTreeMap<Id, T>;
pub type Result<T> = std::result::Result<T, Error>;
#[derive(Debug)]
pub enum Error {
    Missing,
    Invalid,
    Conflict,
    Forbidden,
    InUse,
    Stopped,
    Storage,
    Unavailable,
    Rule(&'static str),
}
impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        if let rusqlite::Error::QueryReturnedNoRows = e {
            return Self::Missing;
        }
        eprintln!("Local store error: {e}");
        Self::Storage
    }
}
impl From<serde_json::Error> for Error {
    fn from(_: serde_json::Error) -> Self {
        Self::Invalid
    }
}
pub fn id() -> Id {
    uuid::Uuid::new_v4().to_string()
}
pub fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
pub fn valid(s: &str) -> bool {
    !s.is_empty() && s.len() <= 64 && !s.chars().any(char::is_control)
}
pub fn title(text: &str, fallback: &str) -> String {
    if text.trim().is_empty() {
        fallback.into()
    } else {
        text.trim().chars().take(240).collect()
    }
}
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
pub struct Reference {
    pub id: Id,
    pub version: u64,
}
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Object {
    pub id: Id,
    pub kind: String,
    pub title: String,
    pub version: u64,
    pub created: u64,
    pub linked: bool,
    pub origins: Vec<Reference>,
    pub split_from: Option<Id>,
    pub reason: String,
    pub body: Value,
}
impl Object {
    pub fn new(kind: &str, title: &str, body: Value) -> Self {
        Self {
            id: id(),
            kind: kind.into(),
            title: title.into(),
            version: 1,
            created: now(),
            linked: true,
            origins: vec![],
            split_from: None,
            reason: String::new(),
            body,
        }
    }
    pub fn reference(&self) -> Reference {
        Reference {
            id: self.id.clone(),
            version: self.version,
        }
    }
    pub fn fork(&self, reason: &str) -> Self {
        let mut other = Self::new(&self.kind, &self.title, self.body.clone());
        other.origins = vec![self.reference()];
        other.split_from = Some(self.id.clone());
        other.reason = reason.into();
        other.linked = false;
        other
    }
    pub fn graph(&self) -> Result<Graph> {
        Ok(serde_json::from_value(self.body.clone())?)
    }
    pub fn sheet(&self) -> Result<Sheet> {
        Ok(serde_json::from_value(self.body.clone())?)
    }
    pub fn content(&self) -> &str {
        self.body["content"].as_str().unwrap_or_default()
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Member {
    pub card: Id,
    pub added: u64,
    pub x: f64,
    pub y: f64,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Edge {
    pub source: Id,
    pub target: Id,
    #[serde(default)]
    pub label: String,
    #[serde(default = "yes")]
    pub directed: bool,
}
fn yes() -> bool {
    true
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Graph {
    pub anchor: Id,
    pub nodes: Index<Member>,
    pub edges: Index<Edge>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Use {
    pub graph: Id,
    pub placement: Id,
    pub member: Id,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Pin {
    pub card: Id,
    pub added: u64,
    pub x: f64,
    pub y: f64,
    pub group: Option<Use>,
    #[serde(default)]
    pub attributes: Fields,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Wire {
    #[serde(flatten)]
    pub edge: Edge,
    /// A wire with no graph edge belongs to the canvas.
    pub member: Option<Id>,
}
#[derive(Clone, Default, Debug, Serialize, Deserialize, PartialEq)]
pub struct Sheet {
    pub pins: Index<Pin>,
    pub edges: Index<Wire>,
    pub drawings: Index<Value>,
}
impl Sheet {
    pub fn uses(&self) -> Index<Vec<Id>> {
        let mut items: Index<Vec<Id>> = Index::new();
        for (node, pin) in &self.pins {
            if let Some(g) = &pin.group {
                items
                    .entry(g.placement.clone())
                    .or_default()
                    .push(node.clone());
            }
        }
        items
    }
    pub fn translate(&self) -> (f64, f64) {
        (
            self.pins
                .values()
                .map(|p| {
                    p.x + p
                        .attributes
                        .get("width")
                        .and_then(Value::as_f64)
                        .unwrap_or(360.0)
                })
                .reduce(f64::max)
                .map(|x| x + 110.0)
                .unwrap_or(120.0),
            self.pins
                .values()
                .map(|p| p.y)
                .reduce(f64::min)
                .unwrap_or(100.0),
        )
    }
    pub fn draw(&self, node: &str) -> bool {
        self.pins.contains_key(node) || self.drawings.contains_key(node)
    }
    pub fn check(&self) -> Result<()> {
        if self.pins.len() + self.drawings.len() > 50000 || self.edges.len() > 75000 {
            return Err(Error::Invalid);
        }
        for w in self.edges.values() {
            if !self.draw(&w.edge.source) || !self.draw(&w.edge.target) {
                return Err(Error::Invalid);
            }
        }
        Ok(())
    }
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct View {
    pub id: Id,
    pub object: Id,
    pub version: u64,
    pub sheet: Sheet,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    pub title: String,
    pub nodes: Vec<Value>,
    pub edges: Vec<InputEdge>,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InputEdge {
    pub id: Id,
    #[serde(flatten)]
    pub edge: Edge,
    #[serde(default)]
    pub role: Option<String>,
    #[serde(default)]
    pub merge_target: Option<Id>,
}
pub fn parse_node(mut raw: Value, old: Option<&Pin>, added: u64) -> Result<(Pin, Value)> {
    let fields = raw.as_object_mut().ok_or(Error::Invalid)?;
    let number = |key: &str| {
        fields
            .get(key)
            .and_then(Value::as_f64)
            .filter(|v| v.is_finite() && v.abs() <= 1e8)
            .ok_or(Error::Invalid)
    };
    let x = number("x")?;
    let y = number("y")?;
    let mut content = Fields::new();
    for k in [
        "type",
        "title",
        "content",
        "subtitle",
        "comment",
        "media",
        "sourceTerm",
    ] {
        if let Some(v) = fields.remove(k) {
            content.insert(k.into(), v);
        }
    }
    if !["title", "content", "type"]
        .iter()
        .all(|k| content.get(*k).is_some_and(Value::is_string))
    {
        return Err(Error::Invalid);
    }
    let mut attributes = Fields::new();
    for k in [
        "parentNodeId",
        "locked",
        "width",
        "height",
        "directoryExpanded",
        "createdAt",
        "updatedAt",
    ] {
        if let Some(v) = fields.remove(k) {
            attributes.insert(k.into(), v);
        }
    }
    let mut pin = old.cloned().unwrap_or_else(|| Pin {
        card: id(),
        added,
        x,
        y,
        group: None,
        attributes: Fields::new(),
    });
    pin.x = x;
    pin.y = y;
    pin.attributes = attributes;
    Ok((pin, Value::Object(content)))
}
pub fn is_drawing(raw: &Value) -> bool {
    raw["media"].as_array().is_some_and(|a| {
        a.iter().any(|m| {
            let d = &m["canvasObject"];
            d["version"] == 1
                && d["points"].is_array()
                && matches!(
                    d["kind"].as_str(),
                    Some(
                        "pen"
                            | "line"
                            | "arrow"
                            | "text"
                            | "ellipse"
                            | "triangle"
                            | "diamond"
                            | "rectangle"
                    )
                )
        })
    })
}
pub fn render(view: &View, objects: &Index<Object>) -> Result<Value> {
    let obj = objects.get(&view.object).ok_or(Error::Missing)?;
    let mut nodes = vec![];
    let mut edges = vec![];
    for (node, p) in &view.sheet.pins {
        let card = objects.get(&p.card).ok_or(Error::Missing)?;
        let mut row = card.body.clone();
        row.as_object_mut()
            .ok_or(Error::Invalid)?
            .extend(p.attributes.clone());
        row["id"] = json!(node);
        row["x"] = json!(p.x);
        row["y"] = json!(p.y);
        row["identity"] = json!({"card":card.reference()});
        if let Some(g) = &p.group {
            let graph = objects.get(&g.graph).ok_or(Error::Missing)?;
            row["identity"]["graph"] = json!({"id":graph.id,"version":graph.version,"title":graph.title,
                "anchor":graph.body["anchor"],"placement":g.placement});
        }
        nodes.push(row);
    }
    nodes.extend(view.sheet.drawings.values().cloned());
    for (eid, wire) in &view.sheet.edges {
        let mut row = serde_json::to_value(&wire.edge)?;
        row["id"] = json!(eid);
        row["role"] = json!(if wire.member.is_some() {
            "structure"
        } else {
            "relation"
        });
        edges.push(row);
    }
    Ok(
        json!({"canvas":{"id":view.id,"objectId":obj.id,"title":obj.title,
        "version":view.version,"canvas_type":"knowledge_discovery","display_category":"general","kernel_type":"unified"},
        "nodes":nodes,"edges":edges}),
    )
}
