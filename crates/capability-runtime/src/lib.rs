//! Capability contracts have no UI, storage or transport dependencies.
//! Each consumer decides which inputs are essential to its own minimum task.
//! Resolution is pure. Hosts authorize requests, persist revisions and own undo.
pub mod architecture;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

pub type Id = String;
pub type Set = BTreeSet<String>;
pub type Map<T> = BTreeMap<String, T>;
pub type Result<T> = std::result::Result<T, &'static str>;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Layer {
    Core,
    Base,
    Extension,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Protocol {
    pub capability: Id,
    pub version: u16,
    pub input: String,
    pub output: String,
}
impl Protocol {
    pub fn new(capability: &str, version: u16, input: &str, output: &str) -> Self {
        Self {
            capability: capability.into(),
            version,
            input: input.into(),
            output: output.into(),
        }
    }
    fn valid(&self) -> bool {
        !self.capability.is_empty()
            && self.version > 0
            && !self.input.is_empty()
            && !self.output.is_empty()
    }
}

/// A slot belongs to exactly one consumer. Several consumers can use the
/// same offer with different minimum cardinalities and different policies.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Slot {
    pub id: Id,
    pub consumer: Id,
    pub name: String,
    pub protocol: Protocol,
    pub min: usize,
    pub max: usize,
    pub defaults: Vec<Id>,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Module {
    pub id: Id,
    pub name: String,
    pub scope: String,
    pub task: String,
    pub layer: Layer,
    pub entry: String,
    pub owns: String,
    pub fallback: String,
    pub verify: String,
    pub location: String,
    pub outbound: Vec<String>,
    pub areas: Vec<String>,
    pub space_option: bool,
    pub start: bool,
    pub offers: Vec<Protocol>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct Catalog {
    pub modules: Map<Module>,
    pub slots: Map<Slot>,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub installed: Map<bool>,
    pub links: Map<Vec<Id>>,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Space {
    pub disabled: Set,
}
#[derive(Clone, Copy, Default)]
pub struct Authority {
    pub device: bool,
    pub administrator: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
pub enum Change {
    Install { id: Id },
    Uninstall { id: Id },
    Enable { id: Id },
    Disable { id: Id },
    Connect { slot: Id, id: Id },
    Disconnect { slot: Id, id: Id },
    Feature { id: Id, enabled: bool },
    Defaults,
}
impl Change {
    pub fn local(&self) -> bool {
        !matches!(self, Self::Feature { .. })
    }
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Gap {
    pub slot: Id,
    pub consumer: Id,
    pub required: bool,
    pub needed: usize,
    pub alternatives: Vec<Id>,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct Resolution {
    pub active: Set,
    pub bound: Map<Vec<Id>>,
    pub gaps: Vec<Gap>,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct Impact {
    pub stopped: Set,
    pub resumed: Set,
    pub changed: Set,
}
impl Resolution {
    pub fn delta(&self, next: &Self) -> Impact {
        Impact {
            stopped: self.active.difference(&next.active).cloned().collect(),
            resumed: next.active.difference(&self.active).cloned().collect(),
            changed: self
                .bound
                .keys()
                .chain(next.bound.keys())
                .filter(|k| self.bound.get(*k) != next.bound.get(*k))
                .cloned()
                .collect(),
        }
    }
    pub fn provider(&self, slot: &str) -> Option<&str> {
        self.bound.get(slot)?.first().map(String::as_str)
    }
}
impl Catalog {
    pub fn register(&mut self, module: Module) -> Result<()> {
        if module.id.is_empty() || self.modules.contains_key(&module.id) {
            return Err("模块标识为空或重复");
        }
        if module.layer == Layer::Core && (!module.start || module.space_option) {
            return Err("常驻规则不能停用");
        }
        if module.offers.iter().any(|p| !p.valid()) {
            return Err("无效的能力声明");
        }
        self.modules.insert(module.id.clone(), module);
        Ok(())
    }
    pub fn require(&mut self, slot: Slot) -> Result<()> {
        if slot.id.is_empty()
            || self.slots.contains_key(&slot.id)
            || slot.max == 0
            || slot.min > slot.max
            || !slot.protocol.valid()
        {
            return Err("输入端声明无效或重复");
        }
        let owner = self.modules.get(&slot.consumer).ok_or("输入端没有使用方")?;
        if owner.layer == Layer::Core && slot.min > 0 {
            return Err("常驻恢复入口不能依赖可拆卸实现");
        }
        self.slots.insert(slot.id.clone(), slot);
        Ok(())
    }
    pub fn defaults(&self) -> Config {
        Config {
            installed: self
                .modules
                .values()
                .map(|m| (m.id.clone(), m.start))
                .collect(),
            links: self
                .slots
                .values()
                .filter(|s| !s.defaults.is_empty())
                .map(|s| (s.id.clone(), s.defaults.clone()))
                .collect(),
        }
    }
    pub fn compatible(&self, slot: &Slot, id: &str) -> bool {
        slot.consumer != id
            && self
                .modules
                .get(id)
                .is_some_and(|m| m.offers.contains(&slot.protocol))
    }
    pub fn validate(&self, config: &Config, scope: &Space) -> Result<()> {
        for id in config.installed.keys() {
            if !self.modules.contains_key(id) {
                return Err("实现未登记");
            }
        }
        for id in &scope.disabled {
            if !self.modules.get(id).is_some_and(|m| m.space_option) {
                return Err("该能力不允许按空间调整");
            }
        }
        for m in self.modules.values().filter(|m| m.layer == Layer::Core) {
            if config.installed.get(&m.id) != Some(&true) {
                return Err("不能移除常驻规则");
            }
        }
        let mut required: Map<Vec<Id>> = Map::new();
        for (key, ids) in &config.links {
            let slot = self.slots.get(key).ok_or("没有此输入端")?;
            if ids.len() > slot.max || ids.iter().collect::<BTreeSet<_>>().len() != ids.len() {
                return Err("接线数量超出限制或重复");
            }
            for id in ids {
                if !config.installed.contains_key(id) || !self.compatible(slot, id) {
                    return Err("端口不兼容或实现尚未加入");
                }
                if slot.min > 0 {
                    required
                        .entry(slot.consumer.clone())
                        .or_default()
                        .push(id.clone());
                }
            }
        }
        fn visit<'a>(
            node: &'a str,
            edges: &'a Map<Vec<Id>>,
            open: &mut BTreeSet<&'a str>,
            done: &mut BTreeSet<&'a str>,
        ) -> Result<()> {
            if done.contains(node) {
                return Ok(());
            }
            if !open.insert(node) {
                return Err("不能形成必需依赖环");
            }
            if let Some(list) = edges.get(node) {
                for id in list {
                    visit(id, edges, open, done)?;
                }
            }
            open.remove(node);
            done.insert(node);
            Ok(())
        }
        let (mut open, mut done) = (BTreeSet::new(), BTreeSet::new());
        for id in required.keys() {
            visit(id, &required, &mut open, &mut done)?;
        }
        Ok(())
    }
    pub fn resolve(&self, c: &Config, s: &Space) -> Result<Resolution> {
        self.validate(c, s)?;
        let mut active: Set = c
            .installed
            .iter()
            .filter(|(id, on)| **on && !s.disabled.contains(*id))
            .map(|(k, _)| k.clone())
            .collect();
        loop {
            let n = active.len();
            for slot in self.slots.values().filter(|x| x.min > 0) {
                let count = c
                    .links
                    .get(&slot.id)
                    .into_iter()
                    .flatten()
                    .filter(|id| active.contains(*id))
                    .count();
                if count < slot.min {
                    active.remove(&slot.consumer);
                }
            }
            if n == active.len() {
                break;
            }
        }
        let mut result = Resolution {
            active,
            ..Resolution::default()
        };
        for slot in self.slots.values() {
            let selected: Vec<_> = c
                .links
                .get(&slot.id)
                .into_iter()
                .flatten()
                .filter(|id| result.active.contains(*id))
                .cloned()
                .collect();
            if selected.len() < slot.min.max(1) {
                let mut alternatives = vec![];
                for id in &result.active {
                    if !self.compatible(slot, id) || selected.contains(id) {
                        continue;
                    }
                    let mut candidate = c.clone();
                    let links = candidate.links.entry(slot.id.clone()).or_default();
                    links.retain(|k| result.active.contains(k));
                    links.push(id.clone());
                    if self.validate(&candidate, s).is_ok() {
                        alternatives.push(id.clone())
                    }
                }
                result.gaps.push(Gap {
                    slot: slot.id.clone(),
                    consumer: slot.consumer.clone(),
                    required: slot.min > 0,
                    needed: slot.min.saturating_sub(selected.len()),
                    alternatives,
                });
            }
            result.bound.insert(slot.id.clone(), selected);
        }
        Ok(result)
    }
    pub fn edit(
        &self,
        c: &Config,
        s: &Space,
        auth: Authority,
        op: &Change,
    ) -> Result<(Config, Space)> {
        self.validate(c, s)?;
        let mut c = c.clone();
        let mut s = s.clone();
        if op.local() && !auth.device {
            return Err("需要本机维护权限");
        }
        let changeable = |id: &str| -> Result<()> {
            if self.modules.get(id).ok_or("实现未登记")?.layer == Layer::Core {
                return Err("常驻规则不能关闭或卸载");
            }
            Ok(())
        };
        match op {
            Change::Defaults => c = self.defaults(),
            Change::Feature { id, enabled } => {
                if !auth.administrator {
                    return Err("需要当前空间管理权限");
                }
                if !self.modules.get(id).is_some_and(|m| m.space_option) {
                    return Err("该能力不允许按空间调整");
                }
                if *enabled {
                    s.disabled.remove(id);
                } else {
                    s.disabled.insert(id.clone());
                }
            }
            Change::Install { id } => {
                changeable(id)?;
                if c.installed.insert(id.clone(), true).is_some() {
                    return Err("实现已加入");
                }
            }
            Change::Uninstall { id } => {
                changeable(id)?;
                c.installed.remove(id).ok_or("实现尚未加入")?;
                for (key, ids) in &mut c.links {
                    if self.slots[key].consumer == *id {
                        ids.clear();
                    } else {
                        ids.retain(|x| x != id);
                    }
                }
                c.links.retain(|_, ids| !ids.is_empty());
            }
            Change::Enable { id } | Change::Disable { id } => {
                changeable(id)?;
                *c.installed.get_mut(id).ok_or("请先加入实现")? =
                    matches!(op, Change::Enable { .. });
            }
            Change::Connect { slot, id } => {
                let port = self.slots.get(slot).ok_or("没有此输入端")?;
                if c.installed.get(id) != Some(&true) || !c.installed.contains_key(&port.consumer) {
                    return Err("请先加入并启用实现");
                }
                if !self.compatible(port, id) {
                    return Err("端口不兼容");
                }
                let links = c.links.entry(slot.clone()).or_default();
                if port.max == 1 {
                    links.clear();
                }
                if links.contains(id) {
                    return Err("该连接已存在");
                }
                links.push(id.clone());
            }
            Change::Disconnect { slot, id } => {
                let ids = c.links.get_mut(slot).ok_or("输入端没有接线")?;
                if !ids.contains(id) {
                    return Err("此连接不存在");
                }
                ids.retain(|v| v != id);
                if ids.is_empty() {
                    c.links.remove(slot);
                }
            }
        }
        self.validate(&c, &s)?;
        Ok((c, s))
    }
}

#[cfg(test)]
mod tests;
