//! Resolve final structural changes once, inside the same transaction as the
//! version check. Card content, drawing and viewport updates bypass partitioning.
use super::*;
use crate::save::{self, Link, Role, Save, SavedGraph};

fn connect(
    id: &mut impl FnMut() -> Id,
    old: &Sheet,
    next: &mut Sheet,
    edges: Vec<InputEdge>,
) -> Result<(Keys, Index<Role>, Keys)> {
    let mut affected = Keys::new();
    let mut roles = Index::new();
    let mut targets = Keys::new();
    for key in old.pins.keys().chain(next.pins.keys()) {
        if old.pins.contains_key(key) != next.pins.contains_key(key) {
            affected.insert(key.clone());
        }
    }
    for input in edges {
        let InputEdge {
            id: key,
            edge,
            role,
            merge_target,
        } = input;
        let a = &edge.source;
        let b = &edge.target;
        if !valid(&key)
            || next.edges.contains_key(&key)
            || !next.draw(a)
            || !next.draw(b)
            || edge.label.chars().count() > 255
        {
            return Err(Error::Invalid);
        }
        let old_line = old.edges.get(&key);
        let same = old_line.filter(|prev| {
            (&prev.edge.source == a && &prev.edge.target == b)
                || (&prev.edge.source == b && &prev.edge.target == a)
        });
        let role = if !next.pins.contains_key(a) || !next.pins.contains_key(b) || a == b {
            Role::Relation
        } else {
            match role.as_deref() {
                Some("structure") => Role::Structure,
                Some("relation") => Role::Relation,
                None if same.is_some_and(|w| w.member.is_none()) => Role::Relation,
                None => Role::Auto,
                _ => return Err(Error::Invalid),
            }
        };
        if let Some(target) = merge_target {
            if role != Role::Structure {
                return Err(Error::Invalid);
            }
            let matching = [a, b].iter().find_map(|k| {
                old.pins
                    .get(*k)?
                    .group
                    .as_ref()
                    .filter(|g| g.graph == target)
            });
            targets.insert(matching.ok_or(Error::Invalid)?.placement.clone());
        }
        if same.is_none() || same.is_some_and(|w| w.member.is_none() != (role == Role::Relation)) {
            if role != Role::Relation {
                affected.extend([a.clone(), b.clone()]);
            }
            if let Some(prior) = old_line.filter(|w| w.member.is_some()) {
                affected.extend([prior.edge.source.clone(), prior.edge.target.clone()]);
            }
        }
        let member = if role == Role::Relation {
            None
        } else {
            Some(
                old_line
                    .and_then(|w| w.member.clone())
                    .unwrap_or_else(&mut *id),
            )
        };
        roles.insert(key.clone(), role);
        next.edges.insert(key, Wire { edge, member });
    }
    for (key, wire) in &old.edges {
        if !next.edges.contains_key(key) && wire.member.is_some() {
            affected.extend([wire.edge.source.clone(), wire.edge.target.clone()]);
        }
    }
    Ok((affected, roles, targets))
}
#[allow(clippy::too_many_arguments)]
pub fn update(
    id: &mut impl FnMut() -> Id,
    now: u64,
    objects: &Index<Revision>,
    titles: &Index<String>,
    old: &Sheet,
    next: &mut Sheet,
    edges: Vec<InputEdge>,
) -> Result<Changes> {
    let (mut affected, roles, targets) = connect(id, old, next, edges)?;
    let uses = old.uses();
    let mut previous = vec![];
    let mut history = Index::new();
    let mut groups: Vec<save::Group> = vec![];
    let mut untouched = Index::new();
    let mut changes = Changes::default();
    old.check()?;
    next.check()?;
    let mut originals = Index::new();
    for (placement, keys) in &uses {
        let graph = &old.pins[&keys[0]]
            .group
            .as_ref()
            .ok_or(Error::Invalid)?
            .graph;
        let o = objects.get(graph).ok_or(Error::Missing)?;
        let anchor = keys
            .iter()
            .find(|k| {
                old.pins[*k]
                    .group
                    .as_ref()
                    .is_some_and(|g| g.member == o.graph.anchor)
            })
            .ok_or(Error::Invalid)?;
        history.insert(placement.clone(), o);
        if keys.iter().any(|k| affected.contains(k)) {
            affected.extend(keys.clone());
            previous.push(SavedGraph {
                id: placement.clone(),
                created: o.created,
                anchor: anchor.clone(),
                nodes: keys.clone(),
            });
        } else {
            untouched.insert(placement.clone(), groups.len());
            groups.push(save::Group {
                retained: Some(placement.clone()),
                anchor: anchor.clone(),
                nodes: keys.clone(),
                edges: vec![],
                merged: vec![],
                sources: vec![placement.clone()],
                branch: None,
            });
        }
    }
    let mut links = vec![];
    for (key, w) in &next.edges {
        if w.member.is_none() {
            continue;
        }
        if affected.contains(&w.edge.source) || affected.contains(&w.edge.target) {
            links.push(Link {
                id: key.clone(),
                source: w.edge.source.clone(),
                target: w.edge.target.clone(),
                role: roles[key],
            });
        } else {
            let g = next.pins[&w.edge.source]
                .group
                .as_ref()
                .ok_or(Error::Invalid)?;
            groups[*untouched.get(&g.placement).ok_or(Error::Invalid)?]
                .edges
                .push(key.clone());
        }
    }
    if !affected.is_empty() {
        let nodes = affected
            .iter()
            .filter_map(|k| {
                next.pins.get(k).map(|p| save::Node {
                    id: k.clone(),
                    added: p.added,
                })
            })
            .collect();
        let plan = save::plan(Save {
            nodes,
            previous,
            edges: links,
            targets: targets.into_iter().collect(),
        })
        .map_err(|_| Error::Invalid)?;
        for eid in plan.relations {
            next.edges.get_mut(&eid).ok_or(Error::Invalid)?.member = None;
        }
        for key in plan.standalone {
            next.pins.get_mut(&key).ok_or(Error::Invalid)?.group = None;
        }
        groups.extend(plan.graphs);
    }
    for (key, p) in &old.pins {
        if let Some(g) = &p.group {
            originals.insert(key.clone(), g);
        }
    }
    for group in groups {
        let retained = group.retained.as_ref().map(|k| history[k]);
        let placement = group.retained.clone().unwrap_or_else(&mut *id);
        let origin = group.sources.first().map(|k| history[k]);
        let mut o = if let Some(obj) = retained {
            obj.clone()
        } else {
            let name = if let (Some(src), Some(b)) = (origin, group.branch) {
                format!("{} · 分支 {}", src.title, b)
            } else {
                titles
                    .get(&next.pins[&group.anchor].card)
                    .cloned()
                    .unwrap_or_default()
            };
            let mut fresh = Revision {
                id: id(),
                title: if name.trim().is_empty() {
                    "未命名联图".into()
                } else {
                    name.trim().chars().take(240).collect()
                },
                created: now,
                version: 1,
                origins: vec![],
                graph: Graph {
                    anchor: String::new(),
                    nodes: Index::new(),
                    edges: Index::new(),
                },
            };
            fresh.origins = group
                .sources
                .iter()
                .map(|p| history[p].reference())
                .collect();
            fresh
        };
        let (x, y) = (next.pins[&group.anchor].x, next.pins[&group.anchor].y);
        let mut nodes = Index::new();
        let mut edges = Index::new();
        for key in &group.nodes {
            let p = next.pins.get_mut(key).ok_or(Error::Invalid)?;
            let prev = originals.get(key);
            let mut member = prev
                .map(|g| g.member.clone())
                .unwrap_or_else(|| key.clone());
            if nodes.contains_key(&member) {
                member = id();
            }
            // A node variant at this placement is not the graph's default card.
            let default = prev
                .and_then(|g| {
                    Some(
                        objects
                            .get(&g.graph)?
                            .graph
                            .nodes
                            .get(&g.member)?
                            .card
                            .as_str(),
                    )
                })
                .unwrap_or(&p.card);
            nodes.insert(
                member.clone(),
                Member {
                    card: default.into(),
                    added: p.added,
                    x: p.x - x,
                    y: p.y - y,
                },
            );
            p.group = Some(Use {
                graph: o.id.clone(),
                placement: placement.clone(),
                member,
            });
        }
        let to_member = |key: &str| -> Result<Id> {
            Ok(next
                .pins
                .get(key)
                .and_then(|p| p.group.as_ref())
                .ok_or(Error::Invalid)?
                .member
                .clone())
        };
        for key in &group.edges {
            let w = next.edges.get_mut(key).ok_or(Error::Invalid)?;
            let member = w.member.as_mut().ok_or(Error::Invalid)?;
            if edges.contains_key(member) {
                *member = id()
            }
            let mut e = w.edge.clone();
            e.source = to_member(&e.source)?;
            e.target = to_member(&e.target)?;
            edges.insert(member.clone(), e);
        }
        let snapshot = Graph {
            anchor: to_member(&group.anchor)?,
            nodes,
            edges,
        };
        if retained.is_some() && o.graph == snapshot && group.merged.is_empty() {
            continue;
        }
        let mut sources = Keys::new();
        for placement in &group.sources {
            let src = &history[placement].id;
            if changes.source.get(src).is_some_and(|p| p != placement) {
                return Err(Error::Conflict);
            }
            changes.source.insert(src.clone(), placement.clone());
            sources.insert(src.clone());
        }
        if retained.is_some() {
            o.version += 1;
        }
        o.graph = snapshot;
        changes.revisions.push(o.clone());
        for key in group.merged {
            changes
                .aliases
                .push((history[&key].id.clone(), o.id.clone()));
        }
        changes.groups.push(Change {
            graph: o.id,
            anchor: group.anchor,
            nodes: group.nodes,
            edges: group.edges,
            sources,
        });
    }
    Ok(changes)
}
