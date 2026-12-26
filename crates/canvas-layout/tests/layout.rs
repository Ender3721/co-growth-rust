use canvas_layout::*;
use std::{
    io::Write,
    process::{Command, Stdio},
    time::Instant,
};

#[test]
fn r01() {
    let input = Command::new("node")
        .args(["tests/r01.mjs", "generate"])
        .output()
        .unwrap();
    assert!(
        input.status.success(),
        "{}",
        String::from_utf8_lossy(&input.stderr)
    );
    let mut data = std::str::from_utf8(&input.stdout)
        .unwrap()
        .split_whitespace();
    let mut results = String::new();
    while let Some(key) = data.next() {
        let count: usize = data.next().unwrap().parse().unwrap();
        let edge_count: usize = data.next().unwrap().parse().unwrap();
        let nodes: Vec<_> = (0..count)
            .map(|_| {
                let id = data.next().unwrap();
                let parent = data.next().filter(|&s| s != "-");
                let mut number = || data.next().unwrap().parse::<f64>().unwrap();
                Node {
                    id,
                    parent,
                    x: number(),
                    y: number(),
                    width: Some(number()),
                    height: Some(number()),
                    ..Node::default()
                }
            })
            .collect();
        let edges: Vec<_> = (0..edge_count)
            .map(|_| Edge {
                source: data.next().unwrap(),
                target: data.next().unwrap(),
            })
            .collect();
        let start = Instant::now();
        let first = compact(&nodes, &edges).unwrap();
        let cold = start.elapsed();
        assert_eq!(first.len(), count);
        let mut times = Vec::new();
        for run in 0..31 {
            let start = Instant::now();
            let next = compact(&nodes, &edges).unwrap();
            let elapsed = start.elapsed();
            assert_eq!(first, next);
            if run > 0 {
                times.push(elapsed);
            }
        }
        times.sort();
        println!(
            "{key} first={cold:?} median={:?} p95={:?}",
            (times[14] + times[15]) / 2,
            times[28]
        );
        results.push('[');
        for (i, p) in first.iter().enumerate() {
            assert_eq!(p.id, nodes[i].id);
            assert!(p.x.is_finite() && p.y.is_finite());
            if i > 0 {
                results.push(',');
            }
            results.push_str(&format!("[{:?},{},{}]", p.id, p.x, p.y));
        }
        results.push_str("]\n");
    }
    let mut check = Command::new("node")
        .arg("tests/r01.mjs")
        .stdin(Stdio::piped())
        .spawn()
        .unwrap();
    check
        .stdin
        .take()
        .unwrap()
        .write_all(results.as_bytes())
        .unwrap();
    assert!(check.wait().unwrap().success());
}

fn card(id: &str) -> Node<'_> {
    Node {
        id,
        ..Node::default()
    }
}

#[test]
fn reversed_deep_chain() {
    let ids: Vec<_> = (0..50000).map(|i| i.to_string()).collect();
    let nodes: Vec<_> = ids
        .iter()
        .enumerate()
        .rev()
        .map(|(i, id)| Node {
            parent: i.checked_sub(1).map(|p| ids[p].as_str()),
            ..card(id)
        })
        .collect();
    let out = compact(&nodes, &[]).unwrap();
    assert_eq!(out[0].x, 80. + 49999. * 406.);
    assert_eq!(out.last().unwrap().x, 80.);
}

#[test]
fn conflicts_and_cycles() {
    let nodes = [
        card("z"),
        Node {
            parent: Some("z"),
            ..card("a")
        },
        Node {
            parent: Some("a"),
            ..card("b")
        },
        card("c"),
    ];
    let edges = [
        ("z", "z"),
        ("missing", "z"),
        ("b", "z"),
        ("c", "a"),
        ("a", "c"),
        ("b", "c"),
        ("z", "missing"),
    ]
    .map(|(source, target)| Edge { source, target });
    // z -> a -> b -> z. Explicit a parent wins before the cycle is broken.
    let out = compact(&nodes, &edges).unwrap();
    assert_eq!(
        out.iter().map(|p| p.x).collect::<Vec<_>>(),
        [892., 80., 486., 486.]
    );
    assert_eq!(out[2].y, 90.);
    assert_eq!(out[3].y, 354.);
}

#[test]
fn directory_slots_and_height() {
    let mut nodes = [
        Node {
            kind: Kind::File,
            y: 10.,
            ..card("last")
        },
        card("middle"),
        Node {
            kind: Kind::Folder { expanded: true },
            collapsed: true,
            width: Some(200.),
            ..card("first")
        },
        Node {
            kind: Kind::File,
            parent: Some("first"),
            ..card("child")
        },
    ];
    let out = compact(&nodes, &[]).unwrap();
    assert_eq!((out[2].y, out[1].y, out[0].y), (90., 286., 550.));
    assert_eq!((out[3].x, out[3].y), (496., 90.));
    nodes[2].kind = Kind::Folder { expanded: false };
    assert_eq!(compact(&nodes, &[]).unwrap()[1].y, 152.);
}

#[test]
fn invalid_inputs() {
    assert!(compact(&[], &[]).unwrap().is_empty());
    assert_eq!(
        compact(&[card("a"), card("a")], &[]),
        Err(LayoutError::DuplicateId)
    );
    assert_eq!(
        compact(
            &[Node {
                x: f64::NAN,
                ..card("a")
            }],
            &[]
        ),
        Err(LayoutError::NonFinite)
    );
}
