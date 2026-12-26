//! Intent -> structural change. Editors retain the original edge and node
//! objects so opaque media and future fields survive an edit.
use crate::graph::{Graph, Id};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

pub const MAX_LINKED_NODES: usize = 100;
pub const MAX_LINKED_EDGES: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Rejection {
    MissingNode,
    #[serde(rename = "self")]
    SelfLink,
    Descendant,
    EdgeLimit,
    NodeLimit,
    LastNode,
    Duplicate,
    MissingEdge,
}

#[derive(Deserialize, Debug)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Edit {
    Connect { source: Id, target: Id },
    Reparent { node: Id, parent: Option<Id> },
    AddChild { parent: Id, child: Id },
    RemoveNode { node: Id },
    Disconnect { edge: Id },
}

#[derive(Default, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub remove_edges: Vec<usize>,
    pub remove_node: Option<Id>,
    pub add_edge: Option<(Id, Id)>,
    pub reason: Option<Rejection>,
}
impl Change {
    fn reject(reason: Rejection) -> Self {
        Self {
            reason: Some(reason),
            ..Self::default()
        }
    }
}

struct Directed {
    children: HashMap<Id, Vec<Id>>,
    parents: HashMap<Id, Vec<Id>>,
}

impl Directed {
    fn new(graph: &Graph) -> Self {
        let mut children: HashMap<_, _> = graph.nodes.iter().map(|&id| (id, Vec::new())).collect();
        let mut parents = children.clone();
        for edge in &graph.edges {
            if edge.undirected {
                continue;
            }
            if let (Some(from), Some(to)) = (
                children.get_mut(&edge.source),
                parents.get_mut(&edge.target),
            ) {
                from.push(edge.target);
                to.push(edge.source);
            }
        }
        Self { children, parents }
    }

    fn reachable(map: &HashMap<Id, Vec<Id>>, start: Id) -> HashSet<Id> {
        let mut seen = HashSet::from([start]);
        let mut pending = vec![start];
        while let Some(node) = pending.pop() {
            if let Some(neighbors) = map.get(&node) {
                for &next in neighbors {
                    if seen.insert(next) {
                        pending.push(next);
                    }
                }
            }
        }
        seen
    }
}

/// Move a node with the part of its branch it exclusively owns. A shared or
/// cyclic descendant stays put. Counting remaining parents keeps this linear.
pub fn branch(graph: &Graph, node: Id) -> Vec<Id> {
    if !graph.nodes.contains(&node) {
        return vec![];
    }
    let directed = Directed::new(graph);
    let ancestors = Directed::reachable(&directed.parents, node);
    let mut remaining: HashMap<_, _> = directed
        .parents
        .iter()
        .map(|(&id, p)| (id, p.len()))
        .collect();
    let mut moving = HashSet::from([node]);
    let mut pending = vec![node];
    while let Some(id) = pending.pop() {
        for &child in &directed.children[&id] {
            if ancestors.contains(&child) {
                continue;
            }
            let count = remaining.get_mut(&child).unwrap();
            *count -= 1;
            if *count == 0 && moving.insert(child) {
                pending.push(child);
            }
        }
    }
    graph
        .nodes
        .iter()
        .copied()
        .filter(|id| moving.contains(id))
        .collect()
}

/// Compute eligibility once per drag instead of running a graph walk per hit.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Parents {
    pub eligible: Vec<Id>,
    pub automatic_detach: Option<Id>,
}

struct Attachment {
    incoming: Vec<usize>,
    linked: HashSet<Id>,
    descendants: HashSet<Id>,
    ordinary: Option<usize>,
}

impl Attachment {
    fn new(graph: &Graph, node: Id) -> Self {
        let mut incoming = Vec::new();
        let mut linked = HashSet::new();
        for (index, e) in graph.edges.iter().enumerate() {
            if e.target == node {
                linked.insert(e.source);
                if !e.undirected {
                    incoming.push(index);
                }
            } else if e.undirected && e.source == node {
                linked.insert(e.target);
            }
        }
        let ordinary =
            (incoming.len() == 1 && !graph.edges[incoming[0]].named).then(|| incoming[0]);
        let descendants = Directed::reachable(&Directed::new(graph).children, node);
        Self {
            incoming,
            linked,
            descendants,
            ordinary,
        }
    }

    fn full(&self, graph: &Graph) -> bool {
        graph.edges.len() - usize::from(self.ordinary.is_some()) >= MAX_LINKED_EDGES
    }
}

pub fn parents(graph: &Graph, node: Id) -> Parents {
    if !graph.nodes.contains(&node) {
        return Parents {
            eligible: vec![],
            automatic_detach: None,
        };
    }
    let plan = Attachment::new(graph, node);
    let eligible = graph
        .nodes
        .iter()
        .copied()
        .filter(|id| {
            !plan.descendants.contains(id) && (plan.linked.contains(id) || !plan.full(graph))
        })
        .collect();
    Parents {
        eligible,
        automatic_detach: plan.ordinary.map(|i| graph.edges[i].source),
    }
}

pub fn edit(graph: &Graph, intent: Edit) -> Change {
    let mut change = Change::default();
    match intent {
        Edit::Connect { source, target } => {
            if !graph.nodes.contains(&source) || !graph.nodes.contains(&target) {
                return Change::reject(Rejection::MissingNode);
            }
            if source == target {
                return Change::reject(Rejection::SelfLink);
            }
            if graph.edges.iter().any(|e| {
                (e.source == source && e.target == target)
                    || (e.source == target && e.target == source)
            }) {
                return Change::reject(Rejection::Duplicate);
            }
            change.add_edge = Some((source, target));
        }
        Edit::Reparent { node, parent } => {
            if !graph.nodes.contains(&node) || parent.is_some_and(|p| !graph.nodes.contains(&p)) {
                return Change::reject(Rejection::MissingNode);
            }
            let plan = Attachment::new(graph, node);
            let Some(parent) = parent else {
                change.remove_edges = plan.incoming;
                return change;
            };
            if node == parent {
                return Change::reject(Rejection::SelfLink);
            }
            if plan.linked.contains(&parent) {
                return change;
            }
            if plan.descendants.contains(&parent) {
                return Change::reject(Rejection::Descendant);
            }
            change.remove_edges.extend(plan.ordinary);
            change.add_edge = Some((parent, node));
        }
        Edit::AddChild { parent, child } => {
            if !graph.nodes.contains(&parent) {
                return Change::reject(Rejection::MissingNode);
            }
            if graph.nodes.contains(&child) {
                return Change::reject(Rejection::Duplicate);
            }
            if graph.nodes.len() >= MAX_LINKED_NODES {
                return Change::reject(Rejection::NodeLimit);
            }
            change.add_edge = Some((parent, child));
        }
        Edit::RemoveNode { node } => {
            if !graph.nodes.contains(&node) {
                return Change::reject(Rejection::MissingNode);
            }
            if graph.nodes.len() <= 1 {
                return Change::reject(Rejection::LastNode);
            }
            change.remove_node = Some(node);
            change.remove_edges = graph
                .edges
                .iter()
                .enumerate()
                .filter_map(|(i, e)| (e.source == node || e.target == node).then_some(i))
                .collect();
        }
        Edit::Disconnect { edge } => {
            let Some(i) = graph.edges.iter().position(|e| e.id == Some(edge)) else {
                return Change::reject(Rejection::MissingEdge);
            };
            change.remove_edges.push(i);
        }
    }
    if change.add_edge.is_some()
        && graph.edges.len() - change.remove_edges.len() >= MAX_LINKED_EDGES
    {
        return Change::reject(Rejection::EdgeLimit);
    }
    change
}
