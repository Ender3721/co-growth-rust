//! Projection of a single authorized snapshot. IDs are scoped to their owner.
//! There is deliberately no process-wide object store or mutable user session.
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Canvas,
    Graph,
    Card,
}

/// Only persisted records can be a target across documents. A component
/// inferred from the current edges has no permanent graph ID.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Address {
    pub kind: Kind,
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub team_id: Option<String>,
}

/// URL resolution and same-origin checks belong to the host. The three record
/// formats and their allowed identifiers are shared across every presentation.
pub fn reference(hash: &str, team_id: Option<String>) -> Option<Address> {
    let (tag, id) = hash.strip_prefix('#')?.split_once('/')?;
    if id.is_empty() || id.len() > 64 || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        return None;
    }
    let kind = match tag {
        "card" => Kind::Card,
        "graph" => Kind::Graph,
        "canvas" => Kind::Canvas,
        _ => return None,
    };
    Some(Address {
        kind,
        id: id.to_owned(),
        team_id: team_id.filter(|id| !id.is_empty()),
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Placement {
    pub node: String,
    pub source: Option<String>,
    pub collection: Option<String>,
    pub personal: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u32)]
pub enum Binding {
    None = 0,
    Source = 1,
    Collection = 2,
    Personal = 3,
}

/// A personal overlay can affect the collection badge, never the foreign key
/// sent when a graph is exported. Legacy nodes may only have a collection ID.
pub fn binding(source: bool, collection: bool, personal: bool, exporting: bool) -> Binding {
    if !exporting && personal {
        Binding::Personal
    } else if exporting && source {
        Binding::Source
    } else if collection {
        Binding::Collection
    } else if source {
        Binding::Source
    } else {
        Binding::None
    }
}

impl Placement {
    fn link(&self, exporting: bool) -> Option<&str> {
        let present = |s: &Option<String>| s.as_ref().is_some_and(|id| !id.is_empty());
        let value = match binding(
            present(&self.source),
            present(&self.collection),
            present(&self.personal),
            exporting,
        ) {
            Binding::Source => &self.source,
            Binding::Collection => &self.collection,
            Binding::Personal => &self.personal,
            Binding::None => return None,
        };
        value.as_deref()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct Reference {
    /// None denotes text in the owner itself.
    pub node: Option<String>,
    pub target: Address,
}

#[derive(Debug, Deserialize)]
pub struct Snapshot {
    pub owner: Address,
    pub placements: Vec<Placement>,
    pub groups: Vec<Vec<String>>,
    pub references: Vec<Reference>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Relation {
    Contains {
        node: String,
        component: Option<usize>,
    },
    Source {
        node: String,
        card: String,
    },
    CollectedAs {
        node: String,
        card: String,
    },
    Reference {
        node: Option<String>,
        target: Address,
        index: usize,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Projection {
    pub owner: Address,
    pub relations: Vec<Relation>,
    pub collected: usize,
    pub unique_sources: usize,
}

/// Repeated occurrences keep separate location IDs even if they point at the
/// exact same card. Text hyperlinks never enter the topology algorithm.
pub fn project(snapshot: Snapshot) -> Projection {
    let mut members = HashMap::new();
    for (component, group) in snapshot.groups.iter().enumerate() {
        for id in group {
            members.entry(id.as_str()).or_insert(component);
        }
    }
    let mut relations = Vec::new();
    let mut nodes = HashSet::new();
    let mut sources = HashSet::new();
    let mut collected = 0;
    for placement in &snapshot.placements {
        let node = &placement.node;
        if !nodes.insert(node.as_str()) {
            continue;
        }
        relations.push(Relation::Contains {
            node: node.clone(),
            component: members.get(node.as_str()).copied(),
        });
        if let Some(card) = placement.link(true) {
            sources.insert(card);
            relations.push(Relation::Source {
                node: node.clone(),
                card: card.to_owned(),
            });
        }
        if let Some(card) = placement.link(false) {
            collected += 1;
            relations.push(Relation::CollectedAs {
                node: node.clone(),
                card: card.to_owned(),
            });
        }
    }
    let mut seen = HashSet::new();
    for (index, link) in snapshot.references.into_iter().enumerate() {
        if link
            .node
            .as_deref()
            .is_some_and(|node| !nodes.contains(node))
            || !seen.insert(link.clone())
        {
            continue;
        }
        relations.push(Relation::Reference {
            node: link.node,
            target: link.target,
            index,
        });
    }
    Projection {
        owner: snapshot.owner,
        relations,
        collected,
        unique_sources: sources.len(),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Revision {
    pub workspace: String,
    pub object: Address,
    pub version: u64,
    pub current_version: u64,
    pub editable: bool,
}

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum WriteError {
    WrongSpace,
    ReadOnly,
    VersionConflict,
}

/// A stale edit may never be silently rebased onto a newer object. Checking
/// a snapshot is advisory in clients. The server still locks and authenticates.
pub fn check_revision(input: &Revision) -> Option<WriteError> {
    if input.workspace.is_empty()
        || input
            .object
            .team_id
            .as_ref()
            .is_some_and(|team| *team != input.workspace)
    {
        return Some(WriteError::WrongSpace);
    }
    if !input.editable {
        return Some(WriteError::ReadOnly);
    }
    if input.version != input.current_version {
        return Some(WriteError::VersionConflict);
    }
    None
}
