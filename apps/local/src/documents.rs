//! One snapshot of the actual library object. No canvas is created or written
//! by a read. The desktop reader and the sync queue share this projection.
use crate::{db::Store, model::*};
use serde_json::{json, Value};

impl Store<'_> {
    pub(crate) fn project_draft(&self, object: &Object) -> Result<Value> {
        let mut nodes = Vec::new();
        let mut edges = Vec::new();
        let node = |card: &Object, key: &str, x: f64, y: f64| -> Result<Value> {
            if card.kind != "card" || !card.body.is_object() {
                return Err(Error::Invalid);
            }
            let mut n = card.body.clone();
            n["id"] = json!(key);
            n["title"] = json!(card.title);
            n["x"] = json!(x);
            n["y"] = json!(y);
            Ok(n)
        };
        match object.kind.as_str() {
            "card" => nodes.push(node(object, &object.id, 0., 0.)?),
            "graph" => {
                let graph = object.graph()?;
                for (id, pin) in &graph.nodes {
                    let card = self.get(&pin.card)?;
                    nodes.push(node(&card, id, pin.x, pin.y)?);
                }
                for (id, edge) in graph.edges {
                    if !graph.nodes.contains_key(&edge.source)
                        || !graph.nodes.contains_key(&edge.target)
                    {
                        return Err(Error::Invalid);
                    }
                    let mut row = serde_json::to_value(edge)?;
                    row["id"] = json!(id);
                    edges.push(row);
                }
            }
            _ => return Err(Error::Invalid),
        }
        Ok(json!({"title":object.title,"nodes":nodes,"edges":edges}))
    }
    pub(crate) fn document(&self, id: &str) -> Result<Value> {
        self.require("object.operations")?
            .require("projects.index")?;
        let object = self.get(id)?;
        let mut doc = self.project_draft(&object)?;
        doc["kind"] = json!(object.kind);
        doc["id"] = json!(id);
        doc["space"] = json!(self.space);
        doc["version"] = json!(object.version);
        doc["canInclude"] = json!(crate::sync::projects::offer(*self, &object)?);
        if object.kind == "card" && crate::sync::privacy::cards(*self)?.contains(id) {
            doc["privacyLocked"] = json!(true);
        }
        Ok(doc)
    }
}
