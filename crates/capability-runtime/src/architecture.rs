//! A single read model. The runtime owns mutable links. Static references
//! explain a link but never reconnect a detached or replaced implementation.
use crate::{Authority, Catalog, Change, Config, Layer, Map, Resolution, Set};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Declaration {
    pub id: String,
    pub name: String,
    pub task: String,
    pub entry: String,
    pub layer: Layer,
    pub role: String,
    #[serde(default)]
    pub scope: String,
    #[serde(default)]
    pub actions: Vec<String>,
}
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Origin {
    Code,
    Build,
    Composition,
    Display,
    Access,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Reference {
    /// As written in the program: consumer uses provider.
    pub from: String,
    pub to: String,
    pub kind: Origin,
    pub file: String,
    #[serde(default)]
    pub line: usize,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub test: bool,
}
#[derive(Default, Deserialize)]
pub struct Evidence {
    #[serde(default)]
    pub declarations: Vec<Declaration>,
    #[serde(default)]
    pub references: Vec<Reference>,
}
#[derive(Serialize)]
pub struct Item {
    #[serde(flatten)]
    pub detail: Declaration,
    pub managed: bool,
    pub enabled: bool,
    pub active: bool,
    pub x: i32,
    pub y: i32,
}
#[derive(Serialize)]
pub struct Port {
    pub id: String,
    pub name: String,
    pub consumer: String,
    pub required: bool,
    pub providers: Vec<String>,
    pub connectable: Vec<String>,
    pub needed: usize,
    pub max: usize,
    pub installed: bool,
    pub connected: Vec<String>,
}
#[derive(Serialize)]
pub struct Connection {
    pub provider: String,
    pub consumer: String,
    pub port: Option<String>,
    pub label: String,
    pub required: bool,
    pub active: bool,
    pub evidence: Vec<Reference>,
}
#[derive(Serialize)]
pub struct Diagram {
    pub nodes: Vec<Item>,
    pub ports: Vec<Port>,
    pub links: Vec<Connection>,
    pub unmatched: usize,
}

fn order(i: &Item) -> (u8, usize, &str) {
    let d = &i.detail;
    let band = match d.layer {
        Layer::Core => 0,
        Layer::Base => 1,
        Layer::Extension => 2,
    };
    // Keep the content chain together on the first base row. The concrete
    // identifiers vary across hosts. Unregistered ids never create nodes.
    let keys: &[&str] = match d.layer {
        Layer::Core => &[
            "identity",
            "space.access",
            "information.core",
            "runtime",
            "runtime.capabilities",
            "workbench",
        ],
        Layer::Base => &[
            "storage.sqlite",
            "objects.cards",
            "card.content",
            "cards.library",
            "linked.workspace",
            "graph.structure",
            "canvas.library",
            "canvas.workspace",
            "object.operations",
            "space.objects",
            "canvas.interaction",
            "canvas.selection",
            "canvas.drag",
            "ui.basic",
            "ui.presentation",
            "workbench.ui",
            "study.ui",
            "linked.editor",
            "linked.data",
            "linked.actions",
            "cards.editor",
        ],
        Layer::Extension => &[
            "guide.tasks",
            "guide.ai",
            "canvas.layout",
            "ai.explain",
            "study.session",
            "graph.generate",
            "ui.custom",
            "ui.focus",
            "linked.outline",
        ],
    };
    let pos = match d.id.as_str() {
        "graph.structure" if !i.managed => 28,
        "canvas.workspace" if d.scope == "交互" => 14,
        _ => keys
            .iter()
            .position(|k| *k == d.id)
            .unwrap_or(keys.len() + if i.managed { 0 } else { 1 }),
    };
    (band, pos, &d.id)
}

// Mirror each tier above and below the kernel. Keep one task row together
// (including the card, graph and canvas) and leave room for its group header.
// The canvas owns subsequent movement, grouping, zoom and saved positions.
fn arrange(nodes: &mut [Item]) {
    const COLUMNS: usize = 5;
    let mut top = 0;
    let mut bottom = 0;
    for layer in [Layer::Core, Layer::Base, Layer::Extension] {
        let rows = nodes
            .iter_mut()
            .filter(|n| n.detail.layer == layer)
            .collect::<Vec<_>>();
        if rows.is_empty() {
            continue;
        }
        let count = rows.len();
        let core = layer == Layer::Core;
        let row_count = count.div_ceil(COLUMNS);
        let mut y = 0;
        for (i, n) in rows.into_iter().enumerate() {
            let row = i / COLUMNS;
            if i % COLUMNS == 0 {
                // Balance the final partial tier without shifting the kernel.
                let above = row % 2 == 0 && (row + 1 < row_count || -top <= bottom);
                let step = if row < 2 { 224 } else { 184 };
                y = if core {
                    bottom = (row as i32) * 184;
                    bottom
                } else if above {
                    top -= step;
                    top
                } else {
                    bottom += step;
                    bottom
                };
            }
            let size = (count - row * COLUMNS).min(COLUMNS);
            n.x = 26 + ((i % COLUMNS) * 286 + (COLUMNS - size) * 143) as i32;
            n.y = y;
        }
    }
    for node in nodes {
        node.y += 76 - top;
    }
}

/// Fold coincident relationships into one visual link. Parallel input
/// sockets are intentionally independent even when the provider is shared.
pub fn project(
    catalog: &Catalog,
    state: &Config,
    resolved: &Resolution,
    evidence: Evidence,
) -> Diagram {
    let mut declared: Map<Declaration> = evidence
        .declarations
        .into_iter()
        .map(|d| (d.id.clone(), d))
        .collect();
    for (id, m) in &catalog.modules {
        let e = declared.entry(id.clone()).or_insert_with(|| Declaration {
            id: id.clone(),
            name: m.name.clone(),
            task: m.task.clone(),
            entry: m.entry.clone(),
            scope: m.scope.clone(),
            role: m.scope.clone(),
            layer: m.layer.clone(),
            actions: vec![],
        });
        e.layer = m.layer.clone();
        if e.task.is_empty() {
            e.task = m.task.clone();
        }
        if e.entry.is_empty() {
            e.entry = m.entry.clone();
        }
    }
    let ids = declared.keys().cloned().collect::<Set>();
    let mut nodes = declared
        .into_values()
        .map(|detail| {
            let managed = catalog.modules.contains_key(&detail.id);
            let active = managed && resolved.active.contains(&detail.id);
            let enabled = managed && state.installed.get(&detail.id) == Some(&true);
            Item {
                detail,
                managed,
                active,
                enabled,
                x: 0,
                y: 0,
            }
        })
        .collect::<Vec<_>>();
    nodes.sort_by(|a, b| order(a).cmp(&order(b)));
    arrange(&mut nodes);
    let mut extra = Map::<Map<Vec<Reference>>>::new();
    let mut unmatched = 0;
    for r in evidence.references {
        if r.from == r.to {
            continue;
        }
        if !ids.contains(&r.from) || !ids.contains(&r.to) {
            unmatched += 1;
            continue;
        }
        extra
            .entry(r.from.clone())
            .or_default()
            .entry(r.to.clone())
            .or_default()
            .push(r);
    }
    let mut links = vec![];
    let mut ports = vec![];
    for (id, s) in &catalog.slots {
        let providers: Vec<_> = catalog
            .modules
            .keys()
            .filter(|p| catalog.compatible(s, p))
            .cloned()
            .collect();
        let connected = state.links.get(id).cloned().unwrap_or_default();
        // Compute valid proposals against a copy. No state or host permission
        // is granted here. The host still authorizes and previews every edit.
        let connectable = providers
            .iter()
            .filter(|provider| {
                !connected.contains(provider)
                    && catalog
                        .edit(
                            state,
                            Authority { device: true },
                            &Change::Connect {
                                slot: id.clone(),
                                id: (*provider).clone(),
                            },
                        )
                        .is_ok()
            })
            .cloned()
            .collect();
        let needed = resolved
            .gaps
            .iter()
            .find(|gap| gap.slot == *id)
            .map_or(0, |gap| gap.needed);
        let required = s.min > 0;
        for provider in &connected {
            let refs = extra
                .get_mut(&s.consumer)
                .and_then(|g| g.remove(provider))
                .unwrap_or_default();
            let active = resolved.active.contains(&s.consumer)
                && resolved.bound.get(id).is_some_and(|v| v.contains(provider));
            links.push(Connection {
                provider: provider.clone(),
                consumer: s.consumer.clone(),
                port: Some(id.clone()),
                label: s.name.clone(),
                required,
                active,
                evidence: refs,
            });
        }
        ports.push(Port {
            id: id.clone(),
            name: s.name.clone(),
            consumer: s.consumer.clone(),
            required,
            providers,
            connectable,
            needed,
            max: s.max,
            installed: state.installed.contains_key(&s.consumer),
            connected,
        });
    }
    for (consumer, deps) in extra {
        for (provider, mut evidence) in deps {
            evidence.sort_by_key(|r| {
                (
                    r.test,
                    match r.kind {
                        Origin::Composition => 0,
                        Origin::Access => 1,
                        Origin::Display => 2,
                        Origin::Build => 3,
                        Origin::Code => 4,
                    },
                )
            });
            let r = &evidence[0];
            let label = if r.label.is_empty() {
                match r.kind {
                    Origin::Composition => "对象组成",
                    Origin::Access => "授权",
                    Origin::Display => "展示",
                    Origin::Build => "构建依赖",
                    Origin::Code => {
                        if r.test {
                            "测试引用"
                        } else {
                            "源码引用"
                        }
                    }
                }
                .to_owned()
            } else {
                r.label.clone()
            };
            links.push(Connection {
                provider,
                consumer: consumer.clone(),
                port: None,
                label,
                required: false,
                active: false,
                evidence,
            });
        }
    }
    Diagram {
        nodes,
        ports,
        links,
        unmatched,
    }
}
