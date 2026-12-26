use crate::{
    db::Store,
    model::*,
    projection::{self, Changes, Keys},
};
use serde_json::{json, Value};
impl Store<'_> {
    // Reusing a container must not turn sharing back on for its children.
    // Keep the placement keys so subsequent layout updates retain the variant.
    pub(crate) fn assign_defaults(&self, next: &mut Sheet, prior: &Sheet) -> Result<()> {
        let old = prior.uses();
        let mut graphs = Index::new();
        let mut linked = Keys::new();
        for (node, pin) in &mut next.pins {
            if let Some(g) = &mut pin.group {
                if !old.contains_key(&g.placement) {
                    if !graphs.contains_key(&g.placement) {
                        let mut graph = self.resolve(&g.graph)?;
                        if !graph.linked {
                            graph = graph.fork("variant");
                            self.put(&graph)?;
                        }
                        graphs.insert(g.placement.clone(), graph.id);
                    }
                    g.graph = graphs[&g.placement].clone();
                }
            }
            if prior.pins.contains_key(node) || linked.contains(&pin.card) {
                continue;
            }
            let card = self.get(&pin.card)?;
            if card.linked {
                linked.insert(pin.card.clone());
            } else {
                let copy = card.fork("variant");
                self.put(&copy)?;
                pin.card = copy.id;
            }
        }
        Ok(())
    }
    pub fn place(&self, oid: &str, view: &str, revision: u64, independent: bool) -> Result<Value> {
        let mut object = self.resolve(oid)?;
        if independent || !object.linked {
            object = object.fork("variant");
            // Explicitly placed independent copies are eligible for their own future links.
            self.put(&object)?;
        }
        if object.kind == "canvas" {
            let mut v = View {
                id: id(),
                object: object.id.clone(),
                version: 1,
                sheet: object.sheet()?,
            };
            self.assign_defaults(&mut v.sheet, &Sheet::default())?;
            self.put_view(&v)?;
            return Ok(json!({"view":v.id,"object":object.id,"version":v.version}));
        }
        let prev = self.check_version(view, revision)?;
        let mut next = prev.sheet.clone();
        let (x, y) = next.translate();
        let node = if object.kind == "card" {
            let node = id();
            next.pins.insert(
                node.clone(),
                Pin {
                    card: object.id.clone(),
                    added: now(),
                    x,
                    y,
                    group: None,
                    attributes: Fields::new(),
                },
            );
            node
        } else {
            let graph = object.graph()?;
            let min = graph
                .nodes
                .values()
                .map(|m| m.x)
                .reduce(f64::min)
                .ok_or(Error::Invalid)?;
            self.insert_graph(&mut next, &object, &id(), x - min, y, vec![])?
        };
        let name = self.get(&prev.object)?.title;
        let mut result = self.apply_sheet(prev, next, &name, Changes::default(), Keys::new())?;
        result["node"] = node.into();
        result["object"] = object.id.into();
        Ok(result)
    }
    pub fn insert_graph(
        &self,
        sheet: &mut Sheet,
        obj: &Object,
        placement: &str,
        x: f64,
        y: f64,
        old: Vec<Id>,
    ) -> Result<Id> {
        let mut graph = obj.graph()?;
        let existing: Keys = old
            .iter()
            .filter_map(|node| {
                sheet
                    .pins
                    .get(node)?
                    .group
                    .as_ref()
                    .map(|g| g.member.clone())
            })
            .collect();
        for (member, m) in graph.nodes.iter_mut() {
            if existing.contains(member) {
                continue;
            }
            let card = self.get(&m.card)?;
            if !card.linked {
                let fork = card.fork("variant");
                self.put(&fork)?;
                m.card = fork.id;
            }
        }
        Ok(projection::mount(
            &mut id, sheet, &obj.id, graph, placement, x, y, old,
        )?)
    }
}
