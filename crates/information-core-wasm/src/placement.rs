//! Serialization only. The host supplies a fresh ID namespace per operation.
//! No global sequence, clock, storage or network access inside the engine.
use information_core::placement::{self, *};
use serde::Deserialize;
use serde_json::{to_value, Value};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Command {
    seed: Id,
    operation: Operation,
}

#[allow(clippy::large_enum_variant)]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Operation {
    Update {
        now: u64,
        history: Index<Revision>,
        titles: Index<String>,
        before: Sheet,
        next: Sheet,
        edges: Vec<InputEdge>,
    },
    Apply {
        before: Sheet,
        edited: Sheet,
        other: Sheet,
        changes: Changes,
        current: bool,
    },
    Organize {
        before: Sheet,
        edited: Sheet,
        other: Sheet,
    },
    Mount {
        sheet: Sheet,
        object: Id,
        graph: Graph,
        placement: Id,
        x: f64,
        y: f64,
        old: Vec<Id>,
    },
}
pub fn execute(command: Command) -> Result<Value> {
    let seed = command.seed;
    if seed.is_empty()
        || seed.len() > 48
        || !seed.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
    {
        return Err(Error::Invalid);
    }
    let mut counter = 0u64;
    let mut id = || {
        counter += 1;
        format!("{seed}-{counter:x}")
    };
    match command.operation {
        Operation::Update {
            now,
            history,
            titles,
            before,
            mut next,
            edges,
        } => {
            let changes =
                placement::update(&mut id, now, &history, &titles, &before, &mut next, edges)?;
            to_value((next, changes))
        }
        Operation::Apply {
            before,
            edited,
            mut other,
            changes,
            current,
        } => {
            let exclude = if current {
                changes.exclude(&edited)
            } else {
                Keys::new()
            };
            changes.propagate(&before, &edited, &mut other, &exclude, &mut id)?;
            to_value(other)
        }
        Operation::Organize {
            before,
            edited,
            other,
        } => {
            let sheet = organization(&before, &edited, &other);
            sheet.check()?;
            to_value(sheet)
        }
        Operation::Mount {
            mut sheet,
            object,
            graph,
            placement,
            x,
            y,
            old,
        } => {
            let anchor =
                placement::mount(&mut id, &mut sheet, &object, graph, &placement, x, y, old)?;
            to_value((sheet, anchor))
        }
    }
    .map_err(|_| Error::Invalid)
}
