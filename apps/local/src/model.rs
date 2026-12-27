//! SQLite adapter and wire conversion for the shared placement model.
pub use information_core::placement::{
    valid, Fields, Graph, Id, Index, InputEdge, Pin, Reference, Sheet,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
impl From<information_core::placement::Error> for Error {
    fn from(error: information_core::placement::Error) -> Self {
        use information_core::placement::Error as Problem;
        match error {
            Problem::Invalid => Error::Invalid,
            Problem::Missing => Error::Missing,
            Problem::Conflict => Error::Conflict,
        }
    }
}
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
    Limited,
    Revoked,
    OnlineConsent,
    ModelChanged,
    Offline,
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
pub fn title(text: &str, fallback: &str) -> String {
    if text.trim().is_empty() {
        fallback.into()
    } else {
        text.trim().chars().take(240).collect()
    }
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
/// Treat only absent, null and empty optional values as equivalent. In
/// particular a real change that clears an existing note must be saved.
pub fn same_body(kind: &str, a: &Value, b: &Value) -> bool {
    if a == b {
        return true;
    }
    if kind != "card" {
        return false;
    }
    let (Some(a), Some(b)) = (a.as_object(), b.as_object()) else {
        return false;
    };
    let empty = |k: &str, v: &Value| match k {
        "comment" | "sourceTerm" | "subtitle" => v.is_null() || v == "",
        "media" => v.is_null() || v.as_array().is_some_and(Vec::is_empty),
        _ => false,
    };
    a.keys().chain(b.keys()).all(|k| {
        let x = a.get(k);
        let y = b.get(k);
        x == y || (empty(k, x.unwrap_or(&Value::Null)) && empty(k, y.unwrap_or(&Value::Null)))
    })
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
        "collapsed",
        "maximized",
        "restoreWidth",
        "restoreHeight",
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
                            | "envelope"
                    )
                )
        })
    })
}
pub fn render(view: &View, objects: &Index<Object>) -> Result<Value> {
    let obj = objects.get(&view.object).ok_or(Error::Missing)?;
    let mut nodes = vec![];
    let mut edges = vec![];
    // A graph member ID is stable across views. The UI must locate the
    // anchor by its node ID in this specific placement of the graph.
    let mut anchors = Index::new();
    for (node, p) in &view.sheet.pins {
        if let Some(g) = &p.group {
            let graph = objects.get(&g.graph).ok_or(Error::Missing)?;
            if graph.body["anchor"] == g.member {
                anchors.insert(g.placement.clone(), node);
            }
        }
    }
    for (node, p) in &view.sheet.pins {
        let card = objects.get(&p.card).ok_or(Error::Missing)?;
        let mut row = card.body.clone();
        row.as_object_mut()
            .ok_or(Error::Invalid)?
            .extend(p.attributes.clone());
        row["id"] = json!(node);
        row["x"] = json!(p.x);
        row["y"] = json!(p.y);
        row["identity"] =
            json!({"card":{"id":card.id,"version":card.version,"linked":card.linked}});
        if let Some(g) = &p.group {
            let graph = objects.get(&g.graph).ok_or(Error::Missing)?;
            row["identity"]["graph"] = json!({"id":graph.id,"version":graph.version,"title":graph.title,
                "linked":graph.linked,"anchor":anchors.get(&g.placement).ok_or(Error::Invalid)?,"placement":g.placement});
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
        json!({"canvas":{"id":view.id,"objectId":obj.id,"objectLinked":obj.linked,"title":obj.title,
        "version":view.version,"canvas_type":"knowledge_discovery","display_category":"general","kernel_type":"unified"},
        "nodes":nodes,"edges":edges}),
    )
}

pub fn note(name: &str, content: &str) -> Object {
    let label = title(name, "未命名卡片");
    Object::new(
        "card",
        &label,
        json!({"type":"note","title":label,"content":content}),
    )
}
