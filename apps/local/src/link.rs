//! Human-confirmed changes of sharing scope. Preview binds every candidate
//! version and location. A concurrent edit invalidates the whole operation.
use crate::{db::Store, model::*, projection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LinkRequest {
    pub object: Id,
    pub mode: String,
    #[serde(default)]
    pub view: Id,
    #[serde(default)]
    pub placement: Id,
    #[serde(default)]
    pub base: Id,
    #[serde(default)]
    pub include: Vec<Id>,
}
pub fn digest(value: &Value) -> String {
    format!("{:x}", Sha256::digest(value.to_string()))
}

impl Store<'_> {
    pub fn link(&self, req: &LinkRequest, confirm: Option<&str>) -> Result<Value> {
        let mut original = self.get(&req.object)?;
        let mut rows = vec![original.clone()];
        let linking = req.mode == "link";
        let rejoin = req.mode == "rejoin";
        let single = req.mode == "one" || rejoin;
        if single && (req.view.is_empty() || req.placement.is_empty()) {
            return Err(Error::Invalid);
        }
        if !linking && (!req.base.is_empty() || !req.include.is_empty()) {
            return Err(Error::Invalid);
        }
        if rejoin {
            let id = original.split_from.as_ref().ok_or(Error::Invalid)?;
            let parent = self.get(id)?;
            if original.linked
                || !parent.linked
                || parent.kind != original.kind
                || parent.id == original.id
            {
                return Err(Error::Rule("来源已关闭同步或不可用。当前副本会保留。"));
            }
            rows.push(parent);
        } else if linking {
            let mut list=self.db.prepare("SELECT snapshot FROM current_objects WHERE space=?1 AND parent=?2 AND archived=0
                AND redirect IS NULL AND reason IN ('closed','variant','one','history') ORDER BY created,id")?;
            let mut variants = list.query([self.space, &original.id])?;
            while let Some(r) = variants.next()? {
                rows.push(self.decode_object(&r.get::<_, String>(0)?)?);
            }
        } else if req.mode != "one" && req.mode != "all" {
            return Err(Error::Invalid);
        }
        let base = if rejoin {
            rows[1].clone()
        } else if req.base.is_empty() {
            original.clone()
        } else {
            rows.iter()
                .find(|o| o.id == req.base)
                .ok_or(Error::Invalid)?
                .clone()
        };
        let mut choices = vec![];
        let mut work = vec![];
        let mut count = 0;
        for o in &rows {
            let selected = o.id == original.id
                || (linking && (o.reason == "closed" || req.include.contains(&o.id)));
            let mut positions = self.positions(&o.id)?;
            if single && selected {
                positions.retain(|p| p["canvasId"] == req.view && p["placement"] == req.placement);
            }
            let summary = match o.kind.as_str() {
                "graph" => {
                    let g = o.graph()?;
                    format!("{} 个节点，{} 条结构线", g.nodes.len(), g.edges.len())
                }
                "canvas" => {
                    let c = o.sheet()?;
                    format!(
                        "{} 个节点，{} 条连线，{} 个图形",
                        c.pins.len(),
                        c.edges.len(),
                        c.drawings.len()
                    )
                }
                _ => o.content().chars().take(600).collect(),
            };
            let mut delta = vec![];
            if o.title != base.title {
                delta.push("标题不同".into());
            }
            if o.kind == "card" && !same_body("card", &o.body, &base.body) {
                for (key, label) in [
                    ("content", "正文不同"),
                    ("comment", "批注不同"),
                    ("media", "附件不同"),
                ] {
                    if o.body[key] != base.body[key] {
                        delta.push(label.into());
                    }
                }
                if ["sourceTerm", "subtitle", "type"]
                    .iter()
                    .any(|key| o.body[*key] != base.body[*key])
                {
                    delta.push("来源或类型不同".into());
                }
            } else if o.kind == "canvas" {
                for (key, label) in [
                    ("pins", "放置或位置不同"),
                    ("edges", "连线不同"),
                    ("drawings", "图形不同"),
                ] {
                    if o.body[key] != base.body[key] {
                        delta.push(label.into());
                    }
                }
            } else if o.kind == "graph" {
                let a = o.graph()?;
                let b = base.graph()?;
                for (id, member) in &a.nodes {
                    if !b.nodes.contains_key(id) {
                        delta.push(format!("移出 {}", self.get(&member.card)?.title))
                    } else if b.nodes[id] != *member {
                        delta.push(format!("调整 {}", self.get(&member.card)?.title))
                    }
                }
                for (id, m) in &b.nodes {
                    if !a.nodes.contains_key(id) {
                        delta.push(format!("加入 {}", self.get(&m.card)?.title));
                    }
                }
                if a.edges != b.edges {
                    delta.push("结构连线有变化".into())
                }
            }
            if selected {
                count += positions.len();
                work.push((o.clone(), positions.clone()));
            }
            choices.push(json!({"id":o.id,"version":o.version,"title":o.title,"reason":o.reason,
                "positions":positions,"selected":selected,"different":!same_body(&o.kind,&o.body,&base.body)||o.title!=base.title,
                "summary":summary,"changes":delta}));
        }
        if single && count != 1 {
            return Err(Error::Missing);
        }
        let token = digest(&json!([self.space, req, choices]));
        let Some(check) = confirm else {
            return Ok(
                json!({"token":token,"choices":choices,"count":count,"base":base.id,"space":self.space}),
            );
        };
        if token != check {
            return Err(Error::Conflict);
        }
        if linking {
            original.title = base.title.clone();
            original.body = base.body.clone();
            original.linked = true;
            original.version += 1;
            self.put(&original)?;
        } else if req.mode == "all" {
            original.linked = false;
            original.version += 1;
            self.put(&original)?;
        }
        let mut changed = Index::new();
        let mut copies = vec![];
        for (o, positions) in work {
            for at in positions {
                let vid = at["canvasId"].as_str().ok_or(Error::Invalid)?;
                let placement = at["placement"].as_str().ok_or(Error::Invalid)?;
                if !changed.contains_key(vid) {
                    changed.insert(vid.to_owned(), self.view(vid)?);
                }
                let v = changed.get_mut(vid).ok_or(Error::Invalid)?;
                let target = if rejoin {
                    base.clone()
                } else if linking {
                    original.clone()
                } else {
                    let mut fork = o.fork(if req.mode == "one" { "one" } else { "closed" });
                    if o.kind == "canvas" {
                        fork.body = json!(v.sheet);
                    }
                    self.put(&fork)?;
                    copies.push(json!({"view":vid,"placement":placement,"id":fork.id}));
                    fork
                };
                if single {
                    crate::sync::scopes::record(*self, v, placement, &at, &req.mode, &o, &target)?;
                }
                match o.kind.as_str() {
                    "card" => {
                        let p = v.sheet.pins.get_mut(placement).ok_or(Error::Missing)?;
                        if p.card != o.id {
                            return Err(Error::Conflict);
                        }
                        p.card = target.id;
                    }
                    "graph" => {
                        let keys = v.sheet.uses().remove(placement).ok_or(Error::Missing)?;
                        let graph = o.graph()?;
                        let anchor = keys
                            .iter()
                            .find_map(|key| {
                                let p = &v.sheet.pins[key];
                                let g = p.group.as_ref()?;
                                (g.graph == o.id && g.member == graph.anchor).then_some((p.x, p.y))
                            })
                            .ok_or(Error::Missing)?;
                        self.insert_graph(
                            &mut v.sheet,
                            &target,
                            placement,
                            anchor.0,
                            anchor.1,
                            keys,
                        )?;
                    }
                    "canvas" => {
                        if v.object != o.id {
                            return Err(Error::Conflict);
                        }
                        if linking || rejoin {
                            let mut next =
                                projection::organization(&o.sheet()?, &target.sheet()?, &v.sheet);
                            self.assign_defaults(&mut next, &v.sheet)?;
                            v.sheet = next;
                        }
                        v.object = target.id;
                    }
                    _ => return Err(Error::Invalid),
                }
            }
        }
        for (_, mut v) in changed {
            v.version += 1;
            self.put_view(&v)?;
        }
        Ok(json!({"count":count,"copies":copies,"object":original.id}))
    }
}
