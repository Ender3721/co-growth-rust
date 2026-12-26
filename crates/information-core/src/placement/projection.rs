//! Reproject only graph placements touched by a save. The stable join key is
//! (old graph, logical member), never the title or a canvas node coordinate.
use super::*;
use std::collections::{BTreeMap, BTreeSet};

pub type Keys = BTreeSet<Id>;
#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct Change {
    pub graph: Id,
    pub anchor: Id,
    pub nodes: Vec<Id>,
    pub edges: Vec<Id>,
    pub sources: Keys,
}
#[derive(Default, Serialize, Deserialize, Debug)]
pub struct Changes {
    /// Map old graph identities to the placement edited on the source canvas.
    pub source: Index<Id>,
    #[serde(default)]
    pub revisions: Vec<Revision>,
    pub groups: Vec<Change>,
    pub aliases: Vec<(Id, Id)>,
}
type Address = (Id, Id);

impl Changes {
    pub fn exclude(&self, after: &Sheet) -> Keys {
        self.groups
            .iter()
            .filter_map(|c| {
                after
                    .pins
                    .get(&c.anchor)?
                    .group
                    .as_ref()
                    .map(|g| g.placement.clone())
            })
            .collect()
    }
    pub fn propagate(
        &self,
        before: &Sheet,
        after: &Sheet,
        other: &mut Sheet,
        exclude: &Keys,
        id: &mut impl FnMut() -> Id,
    ) -> Result<usize> {
        if self.groups.is_empty() {
            return Ok(0);
        }
        let mut queues: Index<Vec<(Id, Vec<Id>)>> = Index::new();
        for (placement, nodes) in other.uses() {
            if exclude.contains(&placement) {
                continue;
            }
            let g = other.pins[&nodes[0]].group.as_ref().ok_or(Error::Invalid)?;
            if self.source.contains_key(&g.graph) {
                queues
                    .entry(g.graph.clone())
                    .or_default()
                    .push((placement, nodes));
            }
        }
        let repetitions = queues.values().map(Vec::len).max().unwrap_or(0);
        let mut removed = 0;
        for i in 0..repetitions {
            let batch: Index<_> = queues
                .iter()
                .filter_map(|(g, list)| list.get(i).map(|entry| (g.clone(), entry)))
                .collect();
            removed += self.replace(before, after, other, &batch, id)?;
        }
        other.clear_missing_parents();
        other.check()?;
        Ok(removed)
    }
    fn replace(
        &self,
        before: &Sheet,
        after: &Sheet,
        other: &mut Sheet,
        batch: &Index<&(Id, Vec<Id>)>,
        id: &mut impl FnMut() -> Id,
    ) -> Result<usize> {
        let mut old: BTreeMap<Address, (Id, Pin)> = BTreeMap::new();
        let mut occupied = Keys::new();
        for (graph, (_, nodes)) in batch {
            for key in nodes {
                let p = other.pins.remove(key).ok_or(Error::Invalid)?;
                let g = p.group.as_ref().ok_or(Error::Invalid)?;
                occupied.insert(key.clone());
                old.insert((graph.clone(), g.member.clone()), (key.clone(), p));
            }
        }
        let mut prior_edges = Index::new();
        other.edges.retain(|k, w| {
            if let Some(edge) = &w.member {
                if occupied.contains(&w.edge.source) {
                    prior_edges.insert(edge.clone(), k.clone());
                    return false;
                }
            }
            true
        });
        let locate = |key: &str| -> Option<&(Id, Pin)> {
            let g = before.pins.get(key)?.group.as_ref()?;
            old.get(&(g.graph.clone(), g.member.clone()))
        };
        let mut retained = Keys::new();
        for change in &self.groups {
            if !change.sources.iter().any(|src| batch.contains_key(src)) {
                continue;
            }
            let placement = batch
                .get(&change.graph)
                .map(|entry| entry.0.clone())
                .unwrap_or_else(&mut *id);
            // Each branch takes the translation of a surviving member. A split
            // must not stack all its new anchors at the old anchor position.
            let align = std::iter::once(&change.anchor)
                .chain(&change.nodes)
                .find_map(|k| {
                    let (_, p) = locate(k)?;
                    let prior = after.pins.get(k)?;
                    Some((p.x - prior.x, p.y - prior.y))
                })
                .ok_or(Error::Invalid)?;
            let mut mapping = Index::new();
            for source in &change.nodes {
                let mut pin = after.pins.get(source).ok_or(Error::Invalid)?.clone();
                pin.x += align.0;
                pin.y += align.1;
                pin.group.as_mut().ok_or(Error::Invalid)?.placement = placement.clone();
                let physical = if let Some((node, existing)) = locate(source) {
                    pin.card = existing.card.clone();
                    pin.attributes = existing.attributes.clone();
                    retained.insert(node.clone());
                    node.clone()
                } else {
                    id()
                };
                mapping.insert(source.clone(), physical.clone());
                other.pins.insert(physical, pin);
            }
            for source in &change.nodes {
                let key = &mapping[source];
                if retained.contains(key) {
                    continue;
                }
                let p = other.pins.get_mut(key).ok_or(Error::Invalid)?;
                if let Some(parent) = p.attributes.remove("parentNodeId") {
                    if let Some(target) = parent.as_str().and_then(|k| mapping.get(k)) {
                        p.attributes
                            .insert("parentNodeId".into(), target.clone().into());
                    }
                }
            }
            for eid in &change.edges {
                let mut edge = after.edges.get(eid).ok_or(Error::Invalid)?.clone();
                edge.edge.source = mapping
                    .get(&edge.edge.source)
                    .ok_or(Error::Invalid)?
                    .clone();
                edge.edge.target = mapping
                    .get(&edge.edge.target)
                    .ok_or(Error::Invalid)?
                    .clone();
                let physical = edge
                    .member
                    .as_ref()
                    .and_then(|k| prior_edges.remove(k))
                    .unwrap_or_else(&mut *id);
                other.edges.insert(physical, edge);
            }
        }
        other.edges.retain(|_, w| {
            (!occupied.contains(&w.edge.source) || retained.contains(&w.edge.source))
                && (!occupied.contains(&w.edge.target) || retained.contains(&w.edge.target))
        });
        Ok(occupied.difference(&retained).count())
    }
}

/// A second occurrence of a canvas shares organization only. Independent
/// graph and card choices live on that occurrence and survive layout updates.
pub fn organization(before: &Sheet, after: &Sheet, other: &Sheet) -> Sheet {
    let mut out = after.clone();
    let mut independent = Keys::new();
    let mut skip = Keys::new();
    for (key, p) in &before.pins {
        let Some(local) = other.pins.get(key) else {
            continue;
        };
        if let (Some(a), Some(b)) = (&p.group, &local.group) {
            if a.graph != b.graph {
                independent.insert(b.placement.clone());
                if let Some(g) = after.pins.get(key).and_then(|p| p.group.as_ref()) {
                    skip.insert(g.placement.clone());
                }
            }
        }
        if let Some(next) = out.pins.get_mut(key) {
            next.card = local.card.clone();
        }
    }
    let mut offsets = Index::new();
    for (key, p) in &other.pins {
        let Some(g) = &p.group else { continue };
        if independent.contains(&g.placement) {
            if let (Some(src), Some(dst)) = (before.pins.get(key), after.pins.get(key)) {
                offsets
                    .entry(g.placement.clone())
                    .or_insert((dst.x - src.x, dst.y - src.y));
            }
        }
    }
    out.pins.retain(|_, p| {
        !p.group
            .as_ref()
            .is_some_and(|g| skip.contains(&g.placement))
    });
    out.edges.retain(|_, w| {
        w.member.is_none()
            || out.pins.contains_key(&w.edge.source) && out.pins.contains_key(&w.edge.target)
    });
    let mut preserved = Keys::new();
    for (key, p) in &other.pins {
        if let Some(delta) = p.group.as_ref().and_then(|g| offsets.get(&g.placement)) {
            let mut pin = p.clone();
            pin.x += delta.0;
            pin.y += delta.1;
            preserved.insert(key.clone());
            out.pins.insert(key.clone(), pin);
        }
    }
    for (key, w) in &other.edges {
        if w.member.is_some() && preserved.contains(&w.edge.source) {
            out.edges.insert(key.clone(), w.clone());
        }
    }
    out.edges.retain(|_, w| {
        [&w.edge.source, &w.edge.target]
            .iter()
            .all(|n| out.pins.contains_key(*n) || out.drawings.contains_key(*n))
    });
    out.clear_missing_parents();
    out
}
