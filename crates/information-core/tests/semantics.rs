use information_core::{
    actions::{branch, edit, parents, Edit, Rejection},
    graph::{canvas, partition, repair_conversation, Edge, Graph, Id, Invalid},
    objects::{
        check_revision, project, reference, Address, Kind, Placement, Reference, Relation,
        Revision, Snapshot, WriteError,
    },
};

fn e(source: Id, target: Id) -> Edge {
    Edge {
        id: None,
        source,
        target,
        undirected: false,
        named: false,
    }
}

#[test]
fn partition_and_fold_are_distinct() {
    let graph = Graph {
        nodes: (0..6).collect(),
        edges: vec![e(0, 1), e(3, 2), e(5, 2)],
    };
    let result = canvas(&graph, &[5], &[e(1, 5)]);
    assert_eq!(result.content.components, [vec![0, 1], vec![2, 3], vec![4]]);
    assert_eq!(
        result.visual.unwrap().components,
        [vec![0, 1, 5, 2, 3], vec![4]]
    );
    assert_eq!(result.visual_edges, [2]);
    assert_eq!(result.attachments, [0]);
    let mut merged = graph.clone();
    merged.edges.push(e(2, 1));
    assert_eq!(canvas(&merged, &[5], &[]).content.components.len(), 2);
    merged.edges.remove(0);
    assert_eq!(canvas(&merged, &[5], &[]).content.components.len(), 3);
}

#[test]
fn strict_save_and_permissive_draft() {
    assert_eq!(partition(&[], &[]).invalid, Some(Invalid::Empty));
    assert!(partition(&[9], &[]).connected);
    assert_eq!(
        partition(&[1, 1], &[]).invalid,
        Some(Invalid::DuplicateNode)
    );
    assert_eq!(
        partition(&[1, 2], &[e(2, 3)]).invalid,
        Some(Invalid::EdgeEndpointMissing)
    );
    assert_eq!(
        partition(&[1, 2], &[e(1, 1)]).invalid,
        Some(Invalid::SelfEdge)
    );
    let invalid = partition(&[1, 2], &[e(1, 2), e(2, 1)]);
    assert!(invalid.connected);
    assert_eq!(invalid.invalid, Some(Invalid::DuplicateEdge));
    assert_eq!(
        partition(
            &[1, 2, 3],
            &[
                Edge {
                    id: Some(0),
                    ..e(1, 2)
                },
                Edge {
                    id: Some(0),
                    ..e(1, 3)
                }
            ]
        )
        .invalid,
        Some(Invalid::DuplicateEdge)
    );
}

#[test]
fn branch_preserves_references_and_cycles() {
    let graph = Graph {
        nodes: (0..7).collect(),
        edges: vec![
            e(0, 1),
            e(0, 2),
            e(1, 3),
            e(2, 3),
            e(3, 4),
            e(5, 4),
            e(4, 6),
        ],
    };
    assert_eq!(branch(&graph, 0), [0, 1, 2, 3]);
    assert_eq!(
        edit(
            &graph,
            Edit::Reparent {
                node: 0,
                parent: Some(4)
            }
        )
        .reason,
        Some(Rejection::Descendant)
    );
    let mut cycle = graph.clone();
    cycle.edges.push(e(1, 0));
    assert_eq!(branch(&cycle, 0), [0, 2]);
    assert_eq!(parents(&graph, 3).automatic_detach, None);
    assert_eq!(parents(&graph, 1).automatic_detach, Some(0));
    assert_eq!(
        edit(
            &graph,
            Edit::Reparent {
                node: 1,
                parent: Some(5)
            }
        )
        .remove_edges,
        [0]
    );
    let named = Graph {
        nodes: vec![0, 1, 2],
        edges: vec![Edge {
            named: true,
            ..e(0, 1)
        }],
    };
    assert!(edit(
        &named,
        Edit::Reparent {
            node: 1,
            parent: Some(2)
        }
    )
    .remove_edges
    .is_empty());
    assert_eq!(parents(&named, 1).automatic_detach, None);
}

#[test]
fn edits_keep_original_indices() {
    let g = Graph {
        nodes: vec![1, 2, 3],
        edges: vec![e(1, 2), e(2, 3), e(3, 1)],
    };
    let r = edit(&g, Edit::RemoveNode { node: 2 });
    assert_eq!(r.remove_edges, [0, 1]);
    assert_eq!(r.remove_node, Some(2));
    assert_eq!(
        edit(
            &g,
            Edit::Connect {
                source: 3,
                target: 2
            }
        )
        .reason,
        Some(Rejection::Duplicate)
    );
    assert_eq!(
        edit(
            &g,
            Edit::AddChild {
                parent: 3,
                child: 4
            }
        )
        .add_edge,
        Some((3, 4))
    );
    assert_eq!(
        edit(
            &Graph {
                nodes: vec![1],
                edges: vec![]
            },
            Edit::RemoveNode { node: 1 }
        )
        .reason,
        Some(Rejection::LastNode)
    );
}

#[test]
fn repair_only_adds_minimum_bridges_in_source_order() {
    let graph = Graph {
        nodes: vec![1, 2, 3, 4, 5],
        edges: vec![e(1, 3), e(3, 1), e(2, 4), e(5, 5), e(1, 99)],
    };
    let r = repair_conversation(&graph);
    assert_eq!(r.retained, [0, 2]);
    assert_eq!(r.bridges, [(1, 2), (4, 5)]);
}

fn owner() -> Address {
    Address {
        kind: Kind::Canvas,
        id: "canvas".into(),
        team_id: Some("a".into()),
    }
}

#[test]
fn placement_and_saved_identity_do_not_alias() {
    let placement = |id: &str| Placement {
        node: id.into(),
        source: Some("source".into()),
        collection: None,
        personal: Some("private".into()),
    };
    let link = Reference {
        node: Some("left".into()),
        target: reference("#graph/doc", None).unwrap(),
    };
    let state = project(Snapshot {
        owner: owner(),
        placements: vec![placement("left"), placement("right")],
        groups: vec![vec!["left".into(), "right".into()]],
        references: vec![link.clone(), link],
    });
    assert_eq!((state.unique_sources, state.collected), (1, 2));
    assert_eq!(state.relations.len(), 7);
    assert!(matches!(&state.relations[1], Relation::Source{card,..} if card=="source"));
    assert!(matches!(&state.relations[2], Relation::CollectedAs{card,..} if card=="private"));
    assert!(reference("#canvas/../test", None).is_none());
    assert!(reference("#card/a/b", None).is_none());
}

#[test]
fn edits_respect_workspace_role_and_revision() {
    let mut r = Revision {
        workspace: "a".into(),
        object: owner(),
        version: 2,
        current_version: 2,
        editable: true,
    };
    assert_eq!(check_revision(&r), None);
    r.current_version = 3;
    assert_eq!(check_revision(&r), Some(WriteError::VersionConflict));
    r.editable = false;
    assert_eq!(check_revision(&r), Some(WriteError::ReadOnly));
    r.workspace = "b".into();
    assert_eq!(check_revision(&r), Some(WriteError::WrongSpace));
}
