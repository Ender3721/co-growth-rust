//! SQLite persistence of graph revisions. Identity and propagation decisions
//! are shared with hosted storage through the Rust placement module.
use crate::{db::Store, model::*};
use information_core::placement::{self, Changes, Edge, Revision};
use serde_json::{json, Value};

pub fn structure(
    store: Store,
    objects: &Index<Object>,
    old: &Sheet,
    next: &mut Sheet,
    edges: Vec<InputEdge>,
    titles: &Index<String>,
) -> Result<Changes> {
    let mut graphs = Index::new();
    for o in objects.values().filter(|o| o.kind == "graph") {
        graphs.insert(
            o.id.clone(),
            Revision {
                id: o.id.clone(),
                version: o.version,
                created: o.created,
                title: o.title.clone(),
                graph: o.graph()?,
                origins: o.origins.clone(),
            },
        );
    }
    let mut changes = placement::update(&mut id, now(), &graphs, titles, old, next, edges)?;
    for revision in changes.revisions.drain(..) {
        let mut o = objects
            .get(&revision.id)
            .cloned()
            .unwrap_or_else(|| Object::new("graph", &revision.title, serde_json::Value::Null));
        o.id = revision.id;
        o.version = revision.version;
        o.created = revision.created;
        o.origins = revision.origins;
        o.body = serde_json::to_value(revision.graph)?;
        store.put(&o)?;
    }
    Ok(changes)
}

impl Store<'_> {
    // Use the same structure/anchor decisions as a canvas save, without creating a canvas.
    pub fn new_graph(&self, name: &str, members: Vec<String>) -> Result<Value> {
        if !(2..=80).contains(&members.len())
            || members
                .iter()
                .any(|n| n.trim().is_empty() || n.chars().count() > 240)
        {
            return Err(Error::Invalid);
        }
        let mut sheet = Sheet::default();
        let mut edges = Vec::new();
        let mut titles = Index::new();
        let mut previous = None;
        let created = now();
        for (index, label) in members.iter().enumerate() {
            let key = id();
            let node = note(label, "");
            self.put(&node)?;
            titles.insert(node.id.clone(), title(name, "未命名联图"));
            sheet.pins.insert(
                key.clone(),
                Pin {
                    card: node.id,
                    added: created + index as u64,
                    x: index as f64 * 310.,
                    y: 0.,
                    group: None,
                    attributes: Fields::new(),
                },
            );
            if let Some(source) = previous {
                edges.push(InputEdge {
                    id: id(),
                    edge: Edge {
                        source,
                        target: key.clone(),
                        label: String::new(),
                        description: None,
                        directed: true,
                    },
                    role: Some("structure".into()),
                    merge_target: None,
                });
            }
            previous = Some(key);
        }
        structure(
            *self,
            &Index::new(),
            &Sheet::default(),
            &mut sheet,
            edges,
            &titles,
        )?;
        let group = sheet
            .pins
            .values()
            .next()
            .and_then(|p| p.group.as_ref())
            .ok_or(Error::Invalid)?;
        Ok(json!({"object":group.graph,"version":1}))
    }
}
