//! Synchronous, stateless adapter. One copied request in, one copied result out.
//! No imports from the filesystem, network, clock, JavaScript, or a user session.
#![deny(unsafe_op_in_unsafe_fn)]

use information_core::{
    actions::{branch, edit, parents, Edit},
    graph::{canvas, partition, repair_conversation, Edge, Graph, Id},
    objects::{binding, check_revision, project, reference, Revision, Snapshot},
    save::{plan, Save},
};
use serde::Deserialize;
use serde_json::to_vec;
use std::cell::RefCell;
mod placement;

const MAX_BYTES: usize = 32 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Request {
    Partition(Graph),
    Canvas {
        graph: Graph,
        drawings: Vec<Id>,
        attachments: Vec<Edge>,
    },
    Repair(Graph),
    Branch {
        graph: Graph,
        node: Id,
    },
    Parents {
        graph: Graph,
        node: Id,
    },
    Edit {
        graph: Graph,
        intent: Edit,
    },
    Reference {
        hash: String,
        team: Option<String>,
    },
    Project(Snapshot),
    CheckRevision(Revision),
    PlanSave(Save),
    Placement(Box<placement::Command>),
}

fn execute(bytes: &[u8]) -> serde_json::Result<Vec<u8>> {
    match serde_json::from_slice(bytes)? {
        Request::Partition(graph) => to_vec(&partition(&graph.nodes, &graph.edges)),
        Request::Canvas {
            graph,
            drawings,
            attachments,
        } => to_vec(&canvas(&graph, &drawings, &attachments)),
        Request::Repair(graph) => to_vec(&repair_conversation(&graph)),
        Request::Branch { graph, node } => to_vec(&branch(&graph, node)),
        Request::Parents { graph, node } => to_vec(&parents(&graph, node)),
        Request::Edit { graph, intent } => to_vec(&edit(&graph, intent)),
        Request::Reference { hash, team } => to_vec(&reference(&hash, team)),
        Request::Project(snapshot) => to_vec(&project(snapshot)),
        Request::CheckRevision(revision) => to_vec(&check_revision(&revision)),
        Request::PlanSave(input) => to_vec(&plan(input)),
        Request::Placement(input) => to_vec(&placement::execute(*input)),
    }
}

thread_local! {
    static BUFFER: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[no_mangle]
pub extern "C" fn abi() -> u32 {
    1
}

#[no_mangle]
pub extern "C" fn card_binding(
    source: bool,
    collection: bool,
    personal: bool,
    exporting: bool,
) -> u32 {
    binding(source, collection, personal, exporting) as u32
}

#[no_mangle]
pub extern "C" fn reserve(bytes: usize) -> *mut u8 {
    if bytes == 0 || bytes > MAX_BYTES {
        return std::ptr::null_mut();
    }
    BUFFER.with(|buffer| {
        let mut buffer = buffer.borrow_mut();
        buffer.resize(bytes, 0);
        buffer.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn invoke() -> usize {
    BUFFER.with(|buffer| {
        let mut buffer = buffer.borrow_mut();
        let result = execute(&buffer);
        buffer.fill(0);
        buffer.clear();
        if let Ok(output) = result {
            *buffer = output;
        }
        buffer.len()
    })
}

#[no_mangle]
pub extern "C" fn result() -> *const u8 {
    BUFFER.with(|buffer| buffer.borrow().as_ptr())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_malformed_commands_and_recovers() {
        assert!(reserve(MAX_BYTES + 1).is_null());
        assert!(reserve(0).is_null());
        assert!(execute(br#"{"edit":false}"#).is_err());
        assert!(execute(br#"{"deleteEverything":{}}"#).is_err());
        let input = br##"{"reference":{"hash":"#graph/ab-c"}}"##;
        assert!(!reserve(input.len()).is_null());
        BUFFER.with(|b| b.borrow_mut().copy_from_slice(input));
        assert_ne!(invoke(), 0);
        BUFFER.with(|b| assert_eq!(&*b.borrow(), br#"{"kind":"graph","id":"ab-c"}"#));
    }
}
