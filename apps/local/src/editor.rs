//! User operations. All affected occurrences are written or none are written.
use crate::{
    db::Store,
    model::*,
    projection::{self, Changes, Keys},
    structure,
};
use serde_json::{json, Value};

fn card_title(body: &Value) -> String {
    let first = body["content"]
        .as_str()
        .unwrap_or_default()
        .lines()
        .find(|s| !s.trim().is_empty())
        .unwrap_or("未命名卡片")
        .trim()
        .chars()
        .take(42)
        .collect::<String>();
    title(body["title"].as_str().unwrap_or_default(), &first)
}

impl Store<'_> {
    pub fn save(&self, view: &str, version: u64, draft: Draft) -> Result<Value> {
        let old = self.check_version(view, version)?;
        let objects = self.load(view)?;
        let mut next = Sheet::default();
        let mut edits: Index<Value> = Index::new();
        let created = now();
        let mut dirty = Keys::new();
        for raw in draft.nodes {
            let key = raw["id"]
                .as_str()
                .filter(|k| valid(k))
                .ok_or(Error::Invalid)?
                .to_string();
            if next.draw(&key) {
                return Err(Error::Invalid);
            }
            if is_drawing(&raw) {
                let mut shape = raw;
                if let Some(map) = shape.as_object_mut() {
                    map.remove("identity");
                }
                next.drawings.insert(key, shape);
                continue;
            }
            let (pin, body) = parse_node(raw, old.sheet.pins.get(&key), created)?;
            if let Some(card) = objects.get(&pin.card) {
                if card.body != body {
                    if edits.get(&pin.card).is_some_and(|earlier| earlier != &body) {
                        return Err(Error::Conflict);
                    }
                    edits.insert(pin.card.clone(), body);
                }
            } else {
                let name = card_title(&body);
                let mut card = Object::new("card", &name, body);
                card.id = pin.card.clone();
                self.put(&card)?;
            }
            next.pins.insert(key, pin);
        }
        for (key, body) in edits {
            let mut card = objects[&key].clone();
            let name = card_title(&body);
            if self.update(&mut card, body, &name)? {
                dirty.extend(self.related(&key)?);
            }
        }
        let changes = structure::structure(*self, &objects, &old.sheet, &mut next, draft.edges)?;
        self.apply_sheet(
            old,
            next,
            &title(&draft.title, "未命名画布"),
            changes,
            dirty,
        )
    }

    fn apply_sheet(
        &self,
        mut current: View,
        mut next: Sheet,
        name: &str,
        changes: Changes,
        mut dirty: Keys,
    ) -> Result<Value> {
        let target = current.id.clone();
        let mut canvas = self.get(&current.object)?;
        let mut removed = 0;
        let exclude = changes.exclude(&next);
        let edited = next.clone();
        removed += changes.propagate(&current.sheet, &edited, &mut next, &exclude)?;
        let siblings: Keys = self.related(&current.object)?.into_iter().collect();
        let layout = next != current.sheet;
        let mut other = Keys::new();
        if layout || name != canvas.title {
            other.extend(siblings.clone());
        }
        for source in changes.source.keys() {
            other.extend(self.related(source)?);
        }
        other.remove(&target);
        dirty.remove(&target);
        let canonical = if layout {
            projection::organization(&current.sheet, &next, &canvas.sheet()?)
        } else {
            canvas.sheet()?
        };
        self.update(&mut canvas, json!(canonical), name)?;
        let mut updated = Keys::new();
        for vid in other {
            let mut v = self.view(&vid)?;
            let before = v.sheet.clone();
            if siblings.contains(&vid) {
                v.sheet = projection::organization(&current.sheet, &next, &before);
            } else {
                removed +=
                    changes.propagate(&current.sheet, &edited, &mut v.sheet, &Keys::new())?;
                if before != v.sheet && updated.insert(v.object.clone()) {
                    let mut obj = self.get(&v.object)?;
                    let mut base = obj.sheet()?;
                    changes.propagate(&current.sheet, &edited, &mut base, &Keys::new())?;
                    let keep = obj.title.clone();
                    self.update(&mut obj, json!(base), &keep)?;
                }
            }
            v.version += 1;
            self.put_view(&v)?;
            dirty.remove(&vid);
        }
        for vid in dirty {
            self.bump(&vid)?;
        }
        current.version += 1;
        current.sheet = next;
        self.put_view(&current)?;
        for (from, to) in &changes.aliases {
            self.alias(from, to)?;
        }
        Ok(json!({"view":target,"version":current.version,"removed":removed}))
    }
    pub fn bump(&self, id: &str) -> Result<()> {
        self.db.execute(
            "UPDATE views SET revision=revision+1 WHERE space=?1 AND id=?2",
            [self.space, id],
        )?;
        Ok(())
    }

    pub fn place(&self, oid: &str, view: &str, revision: u64, independent: bool) -> Result<Value> {
        let mut object = self.resolve(oid)?;
        if independent || !object.linked {
            object = object.fork("variant");
            // Explicitly placed independent copies are eligible for their own future links.
            self.put(&object)?;
        }
        if object.kind == "canvas" {
            let v = View {
                id: id(),
                object: object.id.clone(),
                version: 1,
                sheet: object.sheet()?,
            };
            self.put_view(&v)?;
            return Ok(json!({"view":v.id,"object":object.id,"version":v.version}));
        }
        let prev = self.check_version(view, revision)?;
        let mut next = prev.sheet.clone();
        let (x, y) = next.translate();
        let node = if object.kind == "card" {
            let node = id();
            next.pins.insert(
                node.clone(),
                Pin {
                    card: object.id.clone(),
                    added: now(),
                    x,
                    y,
                    group: None,
                    attributes: Fields::new(),
                },
            );
            node
        } else {
            let graph = object.graph()?;
            let min = graph
                .nodes
                .values()
                .map(|m| m.x)
                .reduce(f64::min)
                .ok_or(Error::Invalid)?;
            self.insert_graph(&mut next, &object, &id(), x - min, y, vec![])?
        };
        let name = self.get(&prev.object)?.title;
        let mut result = self.apply_sheet(prev, next, &name, Changes::default(), Keys::new())?;
        result["node"] = node.into();
        result["object"] = object.id.into();
        Ok(result)
    }
    pub fn insert_graph(
        &self,
        sheet: &mut Sheet,
        obj: &Object,
        placement: &str,
        x: f64,
        y: f64,
        old: Vec<Id>,
    ) -> Result<Id> {
        let graph = obj.graph()?;
        let mut map = Index::new();
        let mut existing = Index::new();
        let mut prior_edges = Index::new();
        let keys: Keys = old.into_iter().collect();
        for key in &keys {
            let p = sheet.pins.remove(key).ok_or(Error::Invalid)?;
            existing.insert(
                p.group.as_ref().ok_or(Error::Invalid)?.member.clone(),
                (key.clone(), p),
            );
        }
        sheet.edges.retain(|key, w| {
            if let Some(edge) = &w.member {
                if keys.contains(&w.edge.source) {
                    prior_edges.insert(edge.clone(), key.clone());
                    return false;
                }
            }
            true
        });
        for (member, m) in graph.nodes {
            let (node, mut pin) = if let Some((key, pin)) = existing.remove(&member) {
                (key, pin)
            } else {
                let mut card = self.get(&m.card)?;
                if !card.linked {
                    card = card.fork("variant");
                    self.put(&card)?;
                }
                (
                    id(),
                    Pin {
                        card: card.id,
                        added: m.added,
                        x,
                        y,
                        group: None,
                        attributes: Fields::new(),
                    },
                )
            };
            pin.group = Some(Use {
                placement: placement.into(),
                graph: obj.id.clone(),
                member: member.clone(),
            });
            pin.x = x + m.x;
            pin.y = y + m.y;
            map.insert(member, node.clone());
            sheet.pins.insert(node, pin);
        }
        sheet.edges.retain(|_, w| {
            [&w.edge.source, &w.edge.target]
                .iter()
                .all(|k| sheet.pins.contains_key(*k) || sheet.drawings.contains_key(*k))
        });
        for (member, mut e) in graph.edges {
            e.source = map.get(&e.source).ok_or(Error::Invalid)?.clone();
            e.target = map.get(&e.target).ok_or(Error::Invalid)?.clone();
            sheet.edges.insert(
                prior_edges.remove(&member).unwrap_or_else(id),
                Wire {
                    edge: e,
                    member: Some(member),
                },
            );
        }
        map.remove(&graph.anchor).ok_or(Error::Invalid)
    }
}
