use std::collections::HashMap;

#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub enum Kind {
    #[default]
    Card,
    File,
    Folder {
        expanded: bool,
    },
}

#[derive(Clone, Copy, Default)]
pub struct Node<'a> {
    pub id: &'a str,
    pub parent: Option<&'a str>,
    pub kind: Kind,
    pub collapsed: bool,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub x: f64,
    pub y: f64,
}

impl Node<'_> {
    fn directory(&self) -> bool {
        self.kind != Kind::Card
    }
    fn width(&self) -> f64 {
        let w = self.width.filter(|v| *v > 0.).unwrap_or(330.);
        if self.collapsed && self.directory() {
            w.max(340.)
        } else {
            w
        }
    }
    fn height(&self) -> f64 {
        if self.collapsed {
            return 46.;
        }
        self.height
            .filter(|v| *v > 0.)
            .map(|v| v.max(160.))
            .unwrap_or(if self.directory() { 180. } else { 240. })
    }
}

pub struct Edge<'a> {
    pub source: &'a str,
    pub target: &'a str,
}

#[derive(Debug, PartialEq, Clone, Copy)]
pub struct Position<'a> {
    pub id: &'a str,
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, PartialEq)]
pub enum LayoutError {
    DuplicateId,
    NonFinite,
}

// Each node has at most one parent. A visiting node belongs to the current path.
fn break_cycles(nodes: &[Node], parents: &mut [Option<usize>]) {
    let mut state = vec![0; nodes.len()];
    let mut path = Vec::new();
    for start in 0..nodes.len() {
        let mut next = Some(start);
        while let Some(i) = next {
            if state[i] == 2 {
                break;
            }
            if state[i] == 1 {
                let mut root = i;
                let mut j = parents[i].unwrap();
                while j != i {
                    if nodes[j].id < nodes[root].id {
                        root = j;
                    }
                    j = parents[j].unwrap();
                }
                parents[root] = None;
                break;
            }
            state[i] = 1;
            path.push(i);
            next = parents[i];
        }
        for i in path.drain(..) {
            state[i] = 2;
        }
    }
}

fn sort_siblings(nodes: &[Node], group: &mut [usize]) {
    let mut dirs: Vec<_> = group
        .iter()
        .copied()
        .filter(|&i| nodes[i].directory())
        .collect();
    dirs.sort_by(|&a, &b| {
        let (a, b) = (nodes[a], nodes[b]);
        a.y.partial_cmp(&b.y)
            .unwrap()
            .then_with(|| a.x.partial_cmp(&b.x).unwrap())
    });
    let mut sorted = dirs.into_iter();
    for i in group {
        if nodes[*i].directory() {
            *i = sorted.next().unwrap();
        }
    }
}

/// Returns one position per input node, in input order. Edges are read in priority order.
pub fn compact<'a>(nodes: &[Node<'a>], edges: &[Edge]) -> Result<Vec<Position<'a>>, LayoutError> {
    let n = nodes.len();
    let mut ids = HashMap::with_capacity(n);
    for (i, node) in nodes.iter().enumerate() {
        if ids.insert(node.id, i).is_some() {
            return Err(LayoutError::DuplicateId);
        }
        if ![
            node.x,
            node.y,
            node.width.unwrap_or_default(),
            node.height.unwrap_or_default(),
        ]
        .into_iter()
        .all(f64::is_finite)
        {
            return Err(LayoutError::NonFinite);
        }
    }
    let mut parents: Vec<_> = nodes
        .iter()
        .enumerate()
        .map(|(i, node)| {
            node.parent
                .filter(|id| !id.is_empty())
                .and_then(|id| ids.get(id).copied())
                .filter(|&p| p != i)
        })
        .collect();
    for edge in edges {
        if let (Some(&p), Some(&i)) = (ids.get(edge.source), ids.get(edge.target)) {
            if p != i && parents[i].is_none() {
                parents[i] = Some(p);
            }
        }
    }
    break_cycles(nodes, &mut parents);
    // The extra bucket holds roots.
    let mut children = vec![Vec::new(); n + 1];
    for (i, p) in parents.iter().enumerate() {
        children[p.unwrap_or(n)].push(i);
    }
    for group in &mut children {
        if group.len() > 1 {
            sort_siblings(nodes, group);
        }
    }

    let mut stack: Vec<_> = children[n].iter().rev().map(|&i| (i, 0usize)).collect();
    let mut levels: Vec<Vec<usize>> = Vec::new();
    while let Some((i, d)) = stack.pop() {
        if d == levels.len() {
            levels.push(Vec::new());
        }
        levels[d].push(i);
        stack.extend(children[i].iter().rev().map(|&j| (j, d + 1)));
    }
    // Compute subtree heights bottom-up, including hidden branches only when expanded.
    let mut heights = vec![0_f64; n];
    for &i in levels.iter().rev().flatten() {
        heights[i] = nodes[i].height();
        if nodes[i].kind != (Kind::Folder { expanded: false }) {
            let h = children[i]
                .iter()
                .fold(-16., |sum, &j| sum + heights[j] + 16.);
            heights[i] = heights[i].max(h);
        }
    }
    let mut out: Vec<_> = nodes
        .iter()
        .map(|node| Position {
            id: node.id,
            x: 0.,
            y: 0.,
        })
        .collect();
    let mut column = 80.;
    for level in levels {
        let mut width = 260_f64;
        let mut y = 90_f64;
        for i in level {
            let node = nodes[i];
            width = width.max(node.width());
            let mut x = column;
            if let Some(p) = parents[i]
                .filter(|&p| node.directory() && matches!(nodes[p].kind, Kind::Folder { .. }))
            {
                x = out[p].x + nodes[p].width() + 76.;
                y = y.max(out[p].y);
            }
            if !x.is_finite() || !y.is_finite() {
                return Err(LayoutError::NonFinite);
            }
            out[i] = Position { id: node.id, x, y };
            y += if node.directory() {
                heights[i] + 16.
            } else {
                node.height() + 24.
            };
        }
        column += width + 76.;
    }
    Ok(out)
}
