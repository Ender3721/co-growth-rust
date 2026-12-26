//! Topology uses request-local IDs. The host interns strings once per call and
//! keeps potentially large text, attachments and display geometry out of the ABI.
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

pub type Id = u32;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Edge {
    pub id: Option<Id>,
    pub source: Id,
    pub target: Id,
    #[serde(default)]
    pub undirected: bool,
    #[serde(default)]
    pub named: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Graph {
    pub nodes: Vec<Id>,
    pub edges: Vec<Edge>,
}

#[derive(Debug, Copy, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Invalid {
    DuplicateNode,
    Empty,
    DuplicateEdge,
    EdgeEndpointMissing,
    SelfEdge,
    Disconnected,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Partition {
    pub components: Vec<Vec<Id>>,
    pub connected: bool,
    pub invalid: Option<Invalid>,
    pub incoming: Vec<Id>,
}

// Duplicate endpoints have the same meaning regardless of the arrow direction.
// In an unfinished edit we still need the components of the usable edges.
pub fn partition(nodes: &[Id], edges: &[Edge]) -> Partition {
    let mut adjacent: HashMap<Id, Vec<Id>> = nodes.iter().map(|id| (*id, Vec::new())).collect();
    let duplicate = adjacent.len() != nodes.len();
    let mut invalid = if duplicate {
        Some(Invalid::DuplicateNode)
    } else if nodes.is_empty() {
        Some(Invalid::Empty)
    } else {
        None
    };
    let mut ids = HashSet::with_capacity(edges.len());
    let mut pairs = HashSet::with_capacity(edges.len());
    let mut incoming = Vec::new();
    for edge in edges {
        let (a, b) = (edge.source, edge.target);
        if edge.id.is_some_and(|id| !ids.insert(id)) {
            invalid.get_or_insert(Invalid::DuplicateEdge);
        }
        if !adjacent.contains_key(&a) || !adjacent.contains_key(&b) {
            invalid.get_or_insert(Invalid::EdgeEndpointMissing);
            continue;
        }
        if a == b {
            invalid.get_or_insert(Invalid::SelfEdge);
            continue;
        }
        incoming.push(b);
        if !pairs.insert((a.min(b), a.max(b))) {
            invalid.get_or_insert(Invalid::DuplicateEdge);
            continue;
        }
        adjacent.get_mut(&a).unwrap().push(b);
        adjacent.get_mut(&b).unwrap().push(a);
    }
    let mut components = Vec::new();
    let mut seen = HashSet::with_capacity(nodes.len());
    // Always walk the original order. Hash iteration must not determine which
    // card is selected or the ordering of user-visible groups.
    for &start in nodes {
        if !seen.insert(start) {
            continue;
        }
        let mut group = vec![start];
        let mut i = 0;
        while i < group.len() {
            for &next in &adjacent[&group[i]] {
                if seen.insert(next) {
                    group.push(next);
                }
            }
            i += 1;
        }
        components.push(group);
    }
    let connected = !duplicate && components.len() == 1;
    if !connected {
        invalid.get_or_insert(Invalid::Disconnected);
    }
    Partition {
        components,
        connected,
        invalid,
        incoming,
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Canvas {
    pub content: Partition,
    pub visual: Option<Partition>,
    pub card_edges: Vec<usize>,
    pub visual_edges: Vec<usize>,
    pub attachments: Vec<usize>,
}

/// Content and presentation have different grouping rules. A shape can bind
/// cards for folding but can never turn two separate graphs into a single one.
pub fn canvas(graph: &Graph, drawings: &[Id], attachments: &[Edge]) -> Canvas {
    let drawings: HashSet<_> = drawings.iter().copied().collect();
    let nodes: HashSet<_> = graph.nodes.iter().copied().collect();
    let cards: Vec<_> = graph
        .nodes
        .iter()
        .copied()
        .filter(|id| !drawings.contains(id))
        .collect();
    let present = |e: &Edge| nodes.contains(&e.source) && nodes.contains(&e.target);
    let mut card_edges = Vec::new();
    let mut visual_edges = Vec::new();
    let mut links = Vec::new();
    for (index, edge) in graph.edges.iter().enumerate() {
        if !present(edge) || edge.source == edge.target {
            continue;
        }
        if drawings.contains(&edge.source) || drawings.contains(&edge.target) {
            visual_edges.push(index);
        } else {
            card_edges.push(index);
            links.push(*edge);
        }
    }
    let content = partition(&cards, &links);
    let mut attached = Vec::new();
    let visual = if drawings.is_empty() {
        None
    } else {
        let mut all = graph.edges.clone();
        for (index, edge) in attachments.iter().enumerate() {
            if present(edge) && drawings.contains(&edge.target) {
                attached.push(index);
                all.push(*edge);
            }
        }
        let mut folds = partition(&graph.nodes, &all);
        // Synthetic attachments should not influence the representative card.
        folds.incoming = graph
            .edges
            .iter()
            .filter(|e| present(e) && e.source != e.target)
            .map(|e| e.target)
            .collect();
        Some(folds)
    };
    Canvas {
        content,
        visual,
        card_edges,
        visual_edges,
        attachments: attached,
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Repair {
    pub retained: Vec<usize>,
    pub bridges: Vec<(Id, Id)>,
}

/// Only for importing legacy conversations. Explicit disconnections made
/// subsequently in an editor must remain visible for the author to resolve.
pub fn repair_conversation(graph: &Graph) -> Repair {
    let nodes: HashSet<_> = graph.nodes.iter().copied().collect();
    let mut pairs = HashSet::new();
    let mut ids = HashSet::new();
    let mut kept = Vec::new();
    let mut retained = Vec::new();
    for (i, edge) in graph.edges.iter().enumerate() {
        let (a, b) = (edge.source, edge.target);
        if !nodes.contains(&a)
            || !nodes.contains(&b)
            || a == b
            || edge.id.is_some_and(|id| ids.contains(&id))
        {
            continue;
        }
        if !pairs.insert((a.min(b), a.max(b))) {
            continue;
        }
        ids.extend(edge.id);
        kept.push(*edge);
        retained.push(i);
    }
    let mut membership = HashMap::new();
    for (i, group) in partition(&graph.nodes, &kept).components.iter().enumerate() {
        for &id in group {
            membership.insert(id, i);
        }
    }
    // The visited prefix always forms one component. Exactly one bridge is
    // needed the first time a new component occurs in source order.
    let mut bridges = Vec::new();
    let mut visited = HashSet::new();
    for (i, id) in graph.nodes.iter().enumerate() {
        if visited.insert(membership[id]) && i > 0 {
            bridges.push((graph.nodes[i - 1], *id));
        }
    }
    Repair { retained, bridges }
}
