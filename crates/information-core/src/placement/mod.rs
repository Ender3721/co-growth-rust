//! Storage-neutral layout and sharing rules. Callers supply a clock reading,
//! an identity allocator and only the referenced graphs. A sheet owns physical
//! placements. A graph owns member offsets, default cards and structural wires.
mod mount;
mod projection;
mod update;
pub use mount::mount;
pub use projection::{organization, Change, Changes, Keys};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;
pub use update::update;

pub type Id = String;
pub type Fields = Map<String, Value>;
pub type Index<T> = BTreeMap<Id, T>;
pub type Result<T> = std::result::Result<T, Error>;
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Error {
    Invalid,
    Missing,
    Conflict,
}

pub fn valid(s: &str) -> bool {
    !s.is_empty() && s.len() <= 64 && !s.chars().any(char::is_control)
}
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
pub struct Reference {
    pub id: Id,
    pub version: u64,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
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

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Revision {
    pub id: Id,
    pub version: u64,
    pub created: u64,
    pub title: String,
    pub graph: Graph,
    #[serde(default)]
    pub origins: Vec<Reference>,
}
impl Revision {
    fn reference(&self) -> Reference {
        Reference {
            id: self.id.clone(),
            version: self.version,
        }
    }
}
impl Sheet {
    pub fn clear_missing_parents(&mut self) {
        let missing: Vec<_> = self
            .pins
            .iter()
            .filter_map(|(key, pin)| {
                let parent = pin.attributes.get("parentNodeId")?.as_str()?;
                (!self.draw(parent)).then(|| key.clone())
            })
            .collect();
        for key in missing {
            if let Some(pin) = self.pins.get_mut(&key) {
                pin.attributes.remove("parentNodeId");
            }
        }
    }
}
