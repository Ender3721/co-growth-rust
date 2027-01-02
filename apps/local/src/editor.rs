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
    pub fn new_card(&self, name: &str, content: &str) -> Result<Value> {
        if name.trim().is_empty() || content.chars().count() > 100_000 {
            return Err(Error::Invalid);
        }
        let card = note(name, content);
        self.put(&card)?;
        Ok(json!({"object":card.id,"version":1}))
    }

    /// Editing from the library follows the same revision and placement rules
    /// as editing inside a canvas. Only these two fields come from the form.
    pub fn edit_card(&self, key: &str, version: u64, name: &str, content: &str) -> Result<Value> {
        if name.trim().is_empty()
            || name.trim().chars().count() > 240
            || content.chars().count() > 100_000
        {
            return Err(Error::Invalid);
        }
        let mut card = self.get(key)?;
        if card.kind != "card" || !card.body.is_object() {
            return Err(Error::Invalid);
        }
        if card.version != version {
            return Err(Error::Conflict);
        }
        if self.space=="personal" && self.db.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='sync_items')",[],|row|row.get::<_,bool>(0)
        )? && self.db.query_row(
            "SELECT EXISTS(SELECT 1 FROM sync_items WHERE kind='card' AND local=?1 AND stamp LIKE 'protected:%')",
            [key], |row|row.get::<_,bool>(0)
        )? { return Err(Error::Invalid); }
        let mut body = card.body.clone();
        body["title"] = json!(name.trim());
        body["content"] = json!(content);
        if self.update(&mut card, body, name.trim())? {
            for view in self.related(key)? {
                self.bump(&view)?;
            }
        }
        Ok(json!({"object":key,"version":card.version}))
    }

    pub fn save(&self, view: &str, version: u64, draft: Draft) -> Result<Value> {
        let old = self.check_version(view, version)?;
        let objects = self.load(view)?;
        let mut next = Sheet::default();
        let mut edits: Index<Value> = Index::new();
        let created = now();
        let mut dirty = Keys::new();
        let mut titles = Index::new();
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
            titles.insert(pin.card.clone(), card_title(&body));
            if let Some(card) = objects.get(&pin.card) {
                if !same_body("card", &card.body, &body) {
                    if edits
                        .get(&pin.card)
                        .is_some_and(|earlier| !same_body("card", earlier, &body))
                    {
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
        let content_changed = !dirty.is_empty();
        let changes =
            structure::structure(*self, &objects, &old.sheet, &mut next, draft.edges, &titles)?;
        if !content_changed
            && old.sheet == next
            && changes.source.is_empty()
            && objects[&old.object].title == title(&draft.title, "未命名画布")
        {
            return Ok(json!({"view":view,"version":version,"removed":0}));
        }
        self.apply_sheet(
            old,
            next,
            &title(&draft.title, "未命名画布"),
            changes,
            dirty,
        )
    }

    pub(crate) fn apply_sheet(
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
        removed += changes.propagate(&current.sheet, &edited, &mut next, &exclude, &mut id)?;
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
                removed += changes.propagate(
                    &current.sheet,
                    &edited,
                    &mut v.sheet,
                    &Keys::new(),
                    &mut id,
                )?;
                if before != v.sheet && updated.insert(v.object.clone()) {
                    let mut obj = self.get(&v.object)?;
                    let mut base = obj.sheet()?;
                    changes.propagate(&current.sheet, &edited, &mut base, &Keys::new(), &mut id)?;
                    let keep = obj.title.clone();
                    self.update(&mut obj, json!(base), &keep)?;
                }
            }
            self.assign_defaults(&mut v.sheet, &before)?;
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
        Ok(json!({"view":target,"version":current.version,"removed":removed}))
    }
    pub fn bump(&self, id: &str) -> Result<()> {
        self.db.execute(
            "UPDATE views SET revision=revision+1 WHERE space=?1 AND id=?2",
            [self.space, id],
        )?;
        Ok(())
    }
}
