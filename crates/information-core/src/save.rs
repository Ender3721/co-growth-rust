//! Resolve the final topology of a structural edit. This never allocates a
//! persistent ID. Only a successful storage transaction may do that.
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedGraph {
    pub id: String,
    pub created: u64,
    pub anchor: String,
    pub nodes: Vec<String>,
}

#[derive(Deserialize)]
pub struct Node {
    pub id: String,
    pub added: u64,
}

#[derive(Deserialize, PartialEq, Eq, PartialOrd, Ord, Default, Copy, Clone)]
#[serde(rename_all = "camelCase")]
pub enum Role {
    // Explicit merges take precedence over automatic attachment of new nodes.
    Structure,
    #[default]
    Auto,
    Relation,
}

#[derive(Deserialize)]
pub struct Link {
    pub id: String,
    pub source: String,
    pub target: String,
    #[serde(default)]
    pub role: Role,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Save {
    pub previous: Vec<SavedGraph>,
    pub nodes: Vec<Node>,
    pub edges: Vec<Link>,
    #[serde(default)]
    pub targets: Vec<String>,
}

#[derive(Serialize, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum Problem {
    InvalidHistory,
    DuplicateNode,
    DuplicateEdge,
    MissingEndpoint,
    InvalidMergeTarget,
}

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    pub retained: Option<String>,
    pub anchor: String,
    pub nodes: Vec<String>,
    pub edges: Vec<String>,
    pub merged: Vec<String>,
    /// Prior graphs contributing nodes. Their versions come from the locked snapshot.
    pub sources: Vec<String>,
    pub branch: Option<usize>,
}

#[derive(Default, Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub graphs: Vec<Group>,
    pub standalone: Vec<String>,
    pub relations: Vec<String>,
    /// No surviving occurrence. Removal of the placement needs confirmation.
    pub emptied: Vec<String>,
}

// Propagate ownership through previously standalone nodes. Testing just the
// two endpoints would accidentally merge A -> new node -> B.
struct Sets {
    parent: Vec<usize>,
    size: Vec<usize>,
    owner: Vec<Option<usize>>,
}

impl Sets {
    fn root(&mut self, mut i: usize) -> usize {
        while self.parent[i] != i {
            self.parent[i] = self.parent[self.parent[i]];
            i = self.parent[i];
        }
        i
    }

    fn join(&mut self, a: usize, b: usize, explicit: bool) -> bool {
        let (mut a, mut b) = (self.root(a), self.root(b));
        if a == b {
            return true;
        }
        if !explicit
            && self.owner[a].is_some()
            && self.owner[b].is_some()
            && self.owner[a] != self.owner[b]
        {
            return false;
        }
        if self.size[a] < self.size[b] {
            std::mem::swap(&mut a, &mut b);
        }
        self.parent[b] = a;
        self.size[a] += self.size[b];
        self.owner[a] = self.owner[a].or(self.owner[b]);
        true
    }
}

pub fn plan(mut input: Save) -> Result<Plan, Problem> {
    input
        .nodes
        .sort_unstable_by(|a, b| (a.added, &a.id).cmp(&(b.added, &b.id)));
    input
        .previous
        .sort_unstable_by(|a, b| (a.created, &a.id).cmp(&(b.created, &b.id)));
    let Save {
        nodes,
        previous,
        edges,
        targets,
    } = input;
    let mut indices = HashMap::with_capacity(nodes.len());
    for (i, node) in nodes.iter().enumerate() {
        if node.id.is_empty() || indices.insert(node.id.as_str(), i).is_some() {
            return Err(Problem::DuplicateNode);
        }
    }
    let mut result = Plan::default();
    let mut owners = vec![None; nodes.len()];
    let mut old_ids = HashSet::new();
    let mut old_nodes = HashSet::new();
    let mut anchors = Vec::new();
    for (i, g) in previous.iter().enumerate() {
        if g.id.is_empty() || !old_ids.insert(&g.id) || !g.nodes.contains(&g.anchor) {
            return Err(Problem::InvalidHistory);
        }
        let mut earliest = None;
        for id in &g.nodes {
            if id.is_empty() || !old_nodes.insert(id) {
                return Err(Problem::InvalidHistory);
            }
            if let Some(&index) = indices.get(id.as_str()) {
                owners[index] = Some(i);
                earliest = Some(earliest.unwrap_or(index).min(index));
            }
        }
        if let Some(index) = indices.get(g.anchor.as_str()).copied().or(earliest) {
            anchors.push((i, index));
        } else {
            result.emptied.push(g.id.clone());
        }
    }
    let mut sets = Sets {
        parent: (0..nodes.len()).collect(),
        size: vec![1; nodes.len()],
        owner: owners.clone(),
    };
    let mut ids = HashSet::with_capacity(edges.len());
    let mut links = Vec::with_capacity(edges.len());
    for e in &edges {
        if e.id.is_empty() || !ids.insert(&e.id) {
            return Err(Problem::DuplicateEdge);
        }
        let endpoint = |id: &str| indices.get(id).copied().ok_or(Problem::MissingEndpoint);
        let (s, t) = (endpoint(&e.source)?, endpoint(&e.target)?);
        // Old canvas documents can have parallel lines and self-loops.
        // Preserve the lines, but a loop cannot create a graph on its own.
        if e.role == Role::Relation || s == t {
            result.relations.push(e.id.clone());
        } else {
            links.push((e, s, t));
        }
    }
    // Auto joins run first inside old graphs, then inside unowned regions,
    // then at their boundaries. Use an edge ID tie-break independent of order.
    links.sort_unstable_by_key(|(e, s, t)| {
        let phase = if owners[*s] == owners[*t] {
            0
        } else if e.role == Role::Structure {
            1
        } else {
            2
        };
        (phase, &e.id)
    });
    let mut joined = Vec::new();
    for (e, s, t) in links {
        if sets.join(s, t, e.role == Role::Structure) {
            joined.push((s, e));
        } else {
            result.relations.push(e.id.clone());
        }
    }
    let mut groups = HashMap::new();
    let mut roots = Vec::new();
    let mut origins: HashMap<usize, HashSet<usize>> = HashMap::new();
    for (i, node) in nodes.iter().enumerate() {
        let root = sets.root(i);
        if sets.size[root] == 1 && owners[i].is_none() {
            result.standalone.push(node.id.clone());
            continue;
        }
        let group = *groups.entry(root).or_insert_with(|| {
            roots.push(root);
            result.graphs.push(Group {
                retained: None,
                anchor: node.id.clone(),
                nodes: vec![],
                edges: vec![],
                merged: vec![],
                sources: vec![],
                branch: None,
            });
            result.graphs.len() - 1
        });
        result.graphs[group].nodes.push(node.id.clone());
        if let Some(owner) = owners[i] {
            origins.entry(root).or_default().insert(owner);
        }
    }
    for (s, e) in joined {
        result.graphs[groups[&sets.root(s)]]
            .edges
            .push(e.id.clone());
    }
    let mut heirs: HashMap<usize, Vec<(usize, usize)>> = HashMap::new();
    for (g, anchor) in anchors {
        heirs
            .entry(sets.root(anchor))
            .or_default()
            .push((g, anchor));
    }
    let mut requested: HashSet<_> = targets.iter().collect();
    let mut branches = HashMap::new();
    for (root, group) in roots.into_iter().zip(&mut result.graphs) {
        if let Some(set) = origins.remove(&root) {
            let mut sources: Vec<_> = set.into_iter().collect();
            sources.sort_unstable();
            group.sources = sources.iter().map(|&i| previous[i].id.clone()).collect();
        }
        if let Some(candidates) = heirs.get(&root) {
            let selected = candidates
                .iter()
                .find(|(i, _)| requested.contains(&previous[*i].id));
            let &(keep, anchor) = selected.unwrap_or(&candidates[0]);
            if group.sources.len() > 1 {
                requested.remove(&previous[keep].id);
            }
            group.retained = Some(previous[keep].id.clone());
            group.anchor = nodes[anchor].id.clone();
            group.merged = candidates
                .iter()
                .filter(|(i, _)| *i != keep)
                .map(|(i, _)| previous[*i].id.clone())
                .collect();
        } else if let Some(origin) = group.sources.first() {
            let next = branches.entry(origin.clone()).or_insert(0);
            *next += 1;
            group.branch = Some(*next);
        }
    }
    if !requested.is_empty() {
        return Err(Problem::InvalidMergeTarget);
    }
    Ok(result)
}
