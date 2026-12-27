//! A session can use only the modules covered by its device authorization.
//! Project from the saved installation. Signing in and out never edits it.
use super::{Activation, Catalog, Config, Error, Manifest, OnceLock, Resolution, Result, Set};
use serde::Deserialize;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "camelCase")]
pub enum Audience {
    Guest,
    Account,
    Personal,
}

pub(super) struct Host {
    pub graph: Catalog,
    entries: Set,
    network: Set,
}

impl Audience {
    pub(super) fn host(self) -> &'static Host {
        static LOCAL: OnceLock<Host> = OnceLock::new();
        static ACCOUNT: OnceLock<Host> = OnceLock::new();
        static PERSONAL: OnceLock<Host> = OnceLock::new();
        match self {
            Self::Guest => &LOCAL,
            Self::Account => &ACCOUNT,
            Self::Personal => &PERSONAL,
        }
        .get_or_init(|| Host::new(self))
    }
}

impl Host {
    fn new(audience: Audience) -> Self {
        let manifest: Manifest = serde_json::from_str(include_str!("../../capabilities.json"))
            .expect("local capability manifest");
        let mut graph = Catalog::default();
        let mut network = Set::new();
        for m in manifest.modules {
            let access = manifest.network.get(&m.id);
            assert!(
                m.location != "cloud" || access.is_some(),
                "cloud module needs an access rule"
            );
            if let Some(minimum) = access {
                assert!(*minimum != Audience::Guest);
                if *minimum > audience {
                    continue;
                }
                network.insert(m.id.clone());
            }
            graph.register(m).expect("invalid module")
        }
        for mut slot in manifest.slots {
            if !graph.modules.contains_key(&slot.consumer) {
                continue;
            }
            slot.defaults.retain(|id| graph.modules.contains_key(id));
            graph.require(slot).expect("invalid input")
        }
        let entries = manifest
            .entries
            .into_iter()
            .filter(|id| graph.modules.contains_key(id))
            .collect();
        let status = graph
            .activate(&graph.defaults(), &entries)
            .expect("invalid defaults");
        assert!(status.live.gaps.iter().all(|g| !g.required));
        Host {
            graph,
            entries,
            network,
        }
    }

    pub fn activate(&self, state: &Config) -> Result<Activation> {
        self.graph
            .activate(state, &self.entries)
            .map_err(Error::Rule)
    }

    pub fn visible(&self, mut state: Config) -> Config {
        state
            .installed
            .retain(|id, _| self.graph.modules.contains_key(id));
        state.links.retain(|id, providers| {
            providers.retain(|p| state.installed.contains_key(p));
            self.graph.slots.contains_key(id) && !providers.is_empty()
        });
        state
    }

    // Only commit the visible delta. Restoring defaults or undoing an edit in
    // guest mode cannot reset a private sync setting or select a cloud model.
    pub fn merge(&self, mut saved: Config, before: &Config, after: &Config) -> Result<Config> {
        for id in self.graph.modules.keys() {
            if let Some(on) = after.installed.get(id) {
                saved.installed.insert(id.clone(), *on);
            } else {
                saved.installed.remove(id);
            }
        }
        for slot in self.graph.slots.keys() {
            if before.links.get(slot) != after.links.get(slot) {
                if let Some(providers) = after.links.get(slot) {
                    saved.links.insert(slot.clone(), providers.clone());
                } else {
                    saved.links.remove(slot);
                }
            }
        }
        saved.links.retain(|id, providers| {
            providers.retain(|p| saved.installed.contains_key(p));
            !providers.is_empty()
                && saved
                    .installed
                    .contains_key(&super::catalog().slots[id].consumer)
        });
        super::catalog().validate(&saved).map_err(Error::Rule)?;
        Ok(saved)
    }

    // An optional extension going offline must not take the workbench down.
    // For required inputs count the remaining *bound* providers, transitively.
    pub fn internet(&self, report: &Resolution) -> Set {
        let mut needed = self.network.clone();
        // Independent of account authorization. No network modules load for
        // a fresh local library. Only an explicit binding needs the internet.
        if report.provider("model") == Some("ai.personal") {
            needed.insert("ai.personal".to_owned());
        }
        loop {
            let count = needed.len();
            for port in self
                .graph
                .slots
                .values()
                .filter(|s| s.min > 0 && report.active.contains(&s.consumer))
            {
                if report.bound[&port.id]
                    .iter()
                    .filter(|id| !needed.contains(*id))
                    .count()
                    < port.min
                {
                    needed.insert(port.consumer.clone());
                }
            }
            if needed.len() == count {
                return needed;
            }
        }
    }
}
