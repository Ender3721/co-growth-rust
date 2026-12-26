//! Devices can expose a feature directly, through one or more consumers, or
//! both. An optional input grants access to its own consumer only. Following
//! selected inputs from actual entry points also keeps unused providers idle.
use super::{Catalog, Config, Id, Layer, Map, Resolution, Result, Set};
use serde::Serialize;

#[derive(Copy, Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    Absent,
    Disabled,
    Blocked,
    Standby,
    Running,
}

pub struct Activation {
    pub live: Resolution,
    pub phases: Map<Phase>,
}

impl Catalog {
    /// Every host declares its independent entry points. An installation
    /// may remove or disable these. Core rules are always entry points.
    pub fn activate(&self, state: &Config, entries: &Set) -> Result<Activation> {
        if entries.iter().any(|id| !self.modules.contains_key(id)) {
            return Err("入口引用了未登记的模块");
        }
        let mut resolved = self.resolve(state)?;
        let mut inputs = Map::<Vec<Id>>::new();
        for slot in self.slots.values() {
            inputs
                .entry(slot.consumer.clone())
                .or_default()
                .extend(resolved.bound[&slot.id].iter().cloned());
        }
        let mut pending: Vec<_> = resolved
            .active
            .iter()
            .filter(|id| self.modules[*id].layer == Layer::Core || entries.contains(*id))
            .cloned()
            .collect();
        let mut running = Set::new();
        while let Some(id) = pending.pop() {
            if running.insert(id.clone()) {
                pending.extend(inputs.remove(&id).unwrap_or_default());
            }
        }
        let phases = self
            .modules
            .keys()
            .map(|id| {
                let phase = match state.installed.get(id) {
                    None => Phase::Absent,
                    Some(false) => Phase::Disabled,
                    Some(true) if !resolved.active.contains(id) => Phase::Blocked,
                    Some(true) if !running.contains(id) => Phase::Standby,
                    Some(true) => Phase::Running,
                };
                (id.clone(), phase)
            })
            .collect();
        // Keep saved wiring in Config. Expose only executable bindings to
        // callers. A disabled consumer must never dispatch to a live service.
        for (key, providers) in &mut resolved.bound {
            if !running.contains(&self.slots[key].consumer) {
                providers.clear();
            }
        }
        resolved.active = running;
        Ok(Activation {
            live: resolved,
            phases,
        })
    }
}
