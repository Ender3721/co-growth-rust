#![cfg(target_arch = "wasm32")]

use canvas_layout::{compact, Edge, Kind, Node};
use std::cell::RefCell;

#[derive(Default)]
struct Buffers {
    strings: Vec<u8>,
    fields: Vec<f64>,
    positions: Vec<f64>,
}

thread_local! {
    static BUFFERS: RefCell<Buffers> = RefCell::default();
}

#[link(wasm_import_module = "clock")]
extern "C" {
    fn mark(stage: u32);
}

#[no_mangle]
pub extern "C" fn reserve(bytes: u32, fields: u32) -> *mut u8 {
    BUFFERS.with_borrow_mut(|b| {
        b.strings.resize(bytes as usize, 0);
        b.fields.resize(fields as usize, 0.);
        b.strings.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn fields() -> *mut f64 {
    BUFFERS.with_borrow_mut(|b| b.fields.as_mut_ptr())
}

// Input: UTF-8 string table plus numeric rows. Output pairs follow input order.
fn run(b: &mut Buffers, count: usize) -> Option<*const f64> {
    let strings = std::str::from_utf8(&b.strings).ok()?;
    let read = |pair: &[f64]| strings.get(pair[0] as usize..pair[1] as usize);
    let (rows, links) = b.fields.split_at_checked(count.checked_mul(9)?)?;
    if links.len() % 4 != 0 {
        return None;
    }
    let mut nodes = Vec::with_capacity(count);
    for row in rows.as_chunks::<9>().0 {
        let flags = row[8] as u32;
        nodes.push(Node {
            id: read(row)?,
            parent: Some(read(&row[2..])?),
            x: row[4],
            y: row[5],
            width: Some(row[6]),
            height: Some(row[7]),
            kind: match flags & 3 {
                1 => Kind::File,
                2 => Kind::Folder { expanded: true },
                3 => Kind::Folder { expanded: false },
                _ => Kind::Card,
            },
            collapsed: flags & 4 != 0,
        });
    }
    let mut edges = Vec::with_capacity(links.len() / 4);
    for row in links.as_chunks::<4>().0 {
        edges.push(Edge {
            source: read(row)?,
            target: read(&row[2..])?,
        });
    }
    // The isolated host supplies a synchronous clock callback without reentry.
    unsafe {
        mark(1);
    }
    let result = compact(&nodes, &edges).ok()?;
    unsafe {
        mark(2);
    }
    b.positions.clear();
    for p in result {
        b.positions.extend([p.x, p.y]);
    }
    Some(b.positions.as_ptr())
}

#[no_mangle]
pub extern "C" fn layout(count: u32) -> *const f64 {
    BUFFERS.with_borrow_mut(|b| run(b, count as usize).unwrap_or(std::ptr::null()))
}
