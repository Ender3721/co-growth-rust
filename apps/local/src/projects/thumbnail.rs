//! Use the same 20 × 10 grid, rounded 4096-unit bounds and link budget as
//! graphThumbnail. Query titles only for the chosen representatives.
use super::*;
use std::collections::{HashMap, HashSet};

struct Face<'a> {
    id: &'a str,
    card: Option<&'a str>,
    row: Option<&'a Value>,
    drawing: Option<&'a Value>,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

fn picture(shape: &Value) -> Value {
    let mut out = json!({});
    for key in [
        "version",
        "kind",
        "color",
        "fill",
        "strokeWidth",
        "colorOpacity",
        "fillOpacity",
        "lineStyle",
        "arrowHead",
        "rotation",
        "viewWidth",
        "viewHeight",
    ] {
        if let Some(value) = shape.get(key) {
            out[key] = value.clone();
        }
    }
    if let Some(points) = shape["points"].as_array() {
        out["points"] = if points.len() <= 48 {
            Value::Array(points.clone())
        } else {
            Value::Array(
                (0..48)
                    .map(|i| points[(i * (points.len() - 1) + 23) / 47].clone())
                    .collect(),
            )
        };
    }
    out
}
impl Store<'_> {
    pub(super) fn preview(&self, kind: &str, body: &str, item: &mut Value) -> Result<()> {
        let mut cards = Vec::new();
        let edges: Vec<&Edge>;
        let graph: Graph;
        let sheet: Sheet;
        if kind == "graph" {
            graph = serde_json::from_str(body)?;
            for (id, pin) in &graph.nodes {
                cards.push(Face {
                    id,
                    card: Some(&pin.card),
                    row: None,
                    drawing: None,
                    x: pin.x,
                    y: pin.y,
                    w: 320.,
                    h: 210.,
                });
            }
            edges = graph.edges.values().collect();
        } else {
            sheet = self.decode_layout(body)?;
            for (id, pin) in &sheet.pins {
                cards.push(Face {
                    id,
                    card: Some(&pin.card),
                    row: None,
                    drawing: None,
                    x: pin.x,
                    y: pin.y,
                    w: extent(pin.attributes.get("width"), 320.),
                    h: extent(pin.attributes.get("height"), 210.),
                });
            }
            for (id, row) in &sheet.drawings {
                let drawing = row["media"]
                    .as_array()
                    .and_then(|items| items.iter().find_map(|m| m.get("canvasObject")));
                if drawing.is_some_and(|d| {
                    d["kind"] == "envelope"
                        && d["envelope"]["memberIds"]
                            .as_array()
                            .is_some_and(|m| !m.is_empty())
                }) {
                    continue;
                }
                cards.push(Face {
                    id,
                    card: None,
                    row: Some(row),
                    drawing,
                    x: row["x"].as_f64().unwrap_or_default(),
                    y: row["y"].as_f64().unwrap_or_default(),
                    w: extent(row.get("width"), 320.),
                    h: extent(row.get("height"), 210.),
                });
            }
            edges = sheet.edges.values().map(|w| &w.edge).collect();
        }
        item["count"] = json!(cards.len());
        item["lines"] = json!(edges.len());
        let dense = cards.len() > 200;
        {
            cards.sort_by(|a, b| {
                a.x.total_cmp(&b.x)
                    .then(a.y.total_cmp(&b.y))
                    .then(a.w.total_cmp(&b.w))
                    .then(a.h.total_cmp(&b.h))
            });
        }
        let left = cards.iter().map(|c| c.x).fold(f64::INFINITY, f64::min);
        let top = cards.iter().map(|c| c.y).fold(f64::INFINITY, f64::min);
        let width = cards.iter().map(|c| c.x + c.w - left).fold(1., f64::max);
        let height = cards.iter().map(|c| c.y + c.h - top).fold(1., f64::max);
        let scale = 4096. / width.max(height);
        let mut nodes = Vec::new();
        let mut cells = HashMap::new();
        let mut index = HashMap::new();
        let mut titles = self.db.prepare_cached(
            "SELECT title FROM objects WHERE space=?1 AND id=?2 AND kind='card' AND archived=0",
        )?;
        for face in cards {
            let (x, y) = (face.x - left, face.y - top);
            if dense {
                let grid = (
                    ((x + face.w / 2.) * 20. / width) as usize,
                    ((y + face.h / 2.) * 10. / height) as usize,
                );
                if let Some(id) = cells.get(&grid) {
                    index.insert(face.id, *id);
                    continue;
                }
                cells.insert(grid, face.id);
            }
            index.insert(face.id, face.id);
            let label: String = match face.card {
                Some(card) => titles.query_row([self.space, card], |r| r.get(0))?,
                None => face
                    .row
                    .and_then(|v| v["title"].as_str())
                    .unwrap_or_default()
                    .to_owned(),
            };
            let name = label
                .replace(char::is_control, " ")
                .trim()
                .chars()
                .take(64)
                .collect::<String>();
            let mut n = json!({"id":face.id,"title":name,"x":(x*scale).round() as u16,"y":(y*scale).round() as u16,
                "width":(face.w*scale).round().max(1.) as u16,"height":(face.h*scale).round().max(1.) as u16});
            if let Some(drawing) = face.drawing {
                n["drawing"] = picture(drawing);
            }
            nodes.push(n);
        }
        let rank: HashMap<_, _> = nodes
            .iter()
            .enumerate()
            .map(|(i, n)| (n["id"].as_str().unwrap_or_default(), i))
            .collect();
        let mut ordered = Vec::with_capacity(edges.len());
        for edge in edges {
            let (Some(a), Some(b)) = (
                index.get(edge.source.as_str()),
                index.get(edge.target.as_str()),
            ) else {
                continue;
            };
            if a == b && edge.source != edge.target {
                continue;
            }
            ordered.push((rank[a], rank[b], !edge.directed));
        }
        if dense || ordered.len() > 512 {
            ordered.sort_unstable();
        }
        let mut lines = Vec::new();
        let mut seen = HashSet::new();
        for (a, b, undirected) in ordered {
            if dense && !seen.insert((a, b)) {
                continue;
            }
            lines.push(
                json!({"source":nodes[a]["id"],"target":nodes[b]["id"],"directed":!undirected}),
            );
            if lines.len() == 512 {
                break;
            }
        }
        item["preview_nodes"] = Value::Array(nodes);
        item["preview_edges"] = Value::Array(lines);
        Ok(())
    }
}
