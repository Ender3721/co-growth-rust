//! Role panels are optional code. Grants and script bytes live only in the
//! current account, and are discarded on logout, expiry or manual offline.
use super::{Accounts, Error, Result, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Mutex;
#[cfg(feature = "embedded")]
const EXPECTED: &[(&str, &str, &str)] = include!(concat!(env!("OUT_DIR"), "/role_assets.rs"));

type Scripts = BTreeMap<String, String>;
#[derive(Default)]
pub(crate) struct Panels {
    // Serial number prevents an older grant from replacing a newer decision.
    state: Mutex<(u64, Scripts)>,
}
fn names(role: &str, data: &Value) -> Option<BTreeSet<&'static str>> {
    if data["version"] != 1 || data["role"] != role {
        return None;
    }
    let mut set = BTreeSet::from(["Roles"]);
    for panel in data["panels"].as_array()? {
        set.insert(
            match (role, panel["kind"].as_str()?, panel["writable"].as_bool()?) {
                ("developer", "metrics", false) => "Statistics",
                ("developer", "feedback", false) | ("management", "feedback", true) => "Inbox",
                ("management", "queue", true) => "Review",
                ("management", "staff" | "credentials", true) => "Staff",
                _ => return None,
            },
        );
    }
    (set.len() > 1).then_some(set)
}

#[cfg(any(test, feature = "embedded"))]
fn verified(
    names: BTreeSet<&str>,
    assets: &Value,
    expected: &[(&str, &str, &str)],
) -> Option<Scripts> {
    use sha2::{Digest, Sha256};
    let mut scripts = Scripts::new();
    let assets = assets.as_object()?;
    if assets.len() != names.len() {
        return None;
    }
    for name in names {
        let &(_, path, hash) = expected.iter().find(|e| e.0 == name)?;
        let body = assets.get(path)?.as_str()?;
        if body.is_empty()
            || body.len() > 256 * 1024
            || format!("{:x}", Sha256::digest(body.as_bytes())) != hash
        {
            return None;
        }
        scripts.insert(path.to_owned(), body.to_owned());
    }
    Some(scripts)
}

impl Panels {
    pub(crate) fn clear(&self) -> Result<u64> {
        let mut current = self.state.lock().map_err(|_| Error::Storage)?;
        current.0 = current.0.wrapping_add(1);
        current.1.clear();
        Ok(current.0)
    }
    pub(crate) fn allow(&self, id: u64, role: &str, data: &mut Value) -> Result<bool> {
        let Some(names) = names(role, data) else {
            return Ok(false);
        };
        let assets = data.as_object_mut().and_then(|v| v.remove("assets"));
        #[cfg(feature = "embedded")]
        let Some(scripts) = assets.as_ref().and_then(|a| verified(names, a, EXPECTED)) else {
            return Ok(false);
        };
        #[cfg(not(feature = "embedded"))]
        let scripts = {
            // Unpackaged development reads the matching chunks from the local
            // build only. A server can never supply unpinned JavaScript here.
            if assets.is_some() {
                return Ok(false);
            }
            names
                .into_iter()
                .map(|k| (k.to_owned(), String::new()))
                .collect()
        };
        let mut current = self.state.lock().map_err(|_| Error::Storage)?;
        if id != current.0 {
            return Ok(false);
        }
        current.1 = scripts;
        Ok(true)
    }
}

impl Accounts {
    pub(crate) fn panel(&self, key: &str) -> Result<String> {
        let active = self.active.read().map_err(|_| Error::Storage)?;
        if *active.offline.borrow()
            || !active
                .device
                .as_ref()
                .is_some_and(|d| d.valid() && !d.offline)
        {
            return Err(Error::Missing);
        }
        let state = active.panels.state.lock().map_err(|_| Error::Storage)?;
        state.1.get(key).cloned().ok_or(Error::Missing)
    }
    #[cfg(not(feature = "embedded"))]
    pub(crate) fn check_panel(&self, key: &str) -> Result<()> {
        for kind in ["Roles", "Review", "Staff", "Inbox", "Statistics"] {
            if key.starts_with(&format!("assets/{kind}-")) && key.ends_with(".js") {
                self.panel(kind)?;
            }
        }
        Ok(())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use sha2::{Digest, Sha256};
    #[test]
    fn role_files_must_match_the_grant_and_the_embedded_fingerprints() {
        let reply =
            json!({"version":1,"role":"developer","panels":[{"kind":"metrics","writable":false}]});
        let allowed = names("developer", &reply).unwrap();
        assert!(names("management", &reply).is_none());
        assert!(names(
            "developer",
            &json!({"version":1,"role":"developer","panels":[{"kind":"staff","writable":true}]})
        )
        .is_none());
        let h = format!("{:x}", Sha256::digest(b"code"));
        let expected = [
            ("Roles", "assets/Roles-a.js", h.as_str()),
            ("Statistics", "assets/Statistics-b.js", h.as_str()),
        ];
        let mut assets = json!({"assets/Roles-a.js":"code","assets/Statistics-b.js":"code"});
        assert_eq!(
            verified(allowed.clone(), &assets, &expected).unwrap().len(),
            2
        );
        assets["assets/Staff-c.js"] = json!("code");
        assert!(verified(allowed.clone(), &assets, &expected).is_none());
        assets.as_object_mut().unwrap().remove("assets/Staff-c.js");
        assets["assets/Statistics-b.js"] = json!("changed");
        assert!(verified(allowed, &assets, &expected).is_none());
    }
    #[cfg(not(feature = "embedded"))]
    #[test]
    fn offline_and_newer_checks_invalidate_pending_results() {
        let p = Panels::default();
        let stale = p.clear().unwrap();
        let now = p.clear().unwrap();
        let mut response =
            json!({"version":1,"role":"management","panels":[{"kind":"queue","writable":true}]});
        assert!(!p.allow(stale, "management", &mut response).unwrap());
        assert!(p.allow(now, "management", &mut response).unwrap());
        assert!(p.state.lock().unwrap().1.contains_key("Review"));
        assert!(!p.state.lock().unwrap().1.contains_key("Staff"));
        p.clear().unwrap();
        assert!(p.state.lock().unwrap().1.is_empty());
    }
}
