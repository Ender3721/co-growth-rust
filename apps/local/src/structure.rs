//! SQLite persistence of graph revisions. Identity and propagation decisions
//! are shared with hosted storage through the Rust placement module.
use crate::{db::Store, model::*};
use information_core::placement::{self, Changes, Revision};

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
