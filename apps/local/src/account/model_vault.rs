//! Only the active account (or the independent local library) can use this
//! entry. It is never attached to an object store, a graph file or a sync job.
use super::Device;
use crate::model::{id, Error, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{path::Path, sync::Mutex};
use tokio::sync::watch;
use zeroize::{Zeroize, Zeroizing};

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Profile {
    owner: String,
    pub(crate) endpoint: String,
    pub(crate) model: String,
    revision: String,
    pub(crate) secret: String,
}
impl Drop for Profile {
    fn drop(&mut self) {
        self.secret.zeroize();
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, tag = "op", rename_all = "camelCase")]
pub(crate) enum Change {
    Save {
        previous: Option<String>,
        endpoint: String,
        model: String,
        secret: String,
    },
    Forget {
        previous: String,
    },
}

struct Session {
    closed: bool,
    db: Option<Connection>,
}

pub(crate) struct ModelVault {
    owner: String,
    #[cfg(windows)]
    path: std::path::PathBuf,
    data: Mutex<Session>,
    changed: watch::Sender<()>,
}

impl ModelVault {
    pub(super) fn new(_dir: &Path, device: Option<&Device>) -> Self {
        Self {
            owner: device
                .map(|d| format!("account:{}", d.account))
                .unwrap_or_else(|| "local".into()),
            #[cfg(windows)]
            path: _dir.join("model-access.sqlite3"),
            data: Mutex::new(Session {
                closed: false,
                db: None,
            }),
            changed: watch::channel(()).0,
        }
    }

    pub(super) fn close(&self) {
        let mut entry = self.data.lock().unwrap_or_else(|e| e.into_inner());
        entry.closed = true;
        entry.db.take();
        self.changed.send_replace(());
    }

    fn access<T>(&self, action: impl FnOnce(&mut Connection) -> Result<T>) -> Result<T> {
        let mut entry = self.data.lock().map_err(|_| Error::Storage)?;
        if entry.closed {
            return Err(Error::Forbidden);
        }
        if entry.db.is_none() {
            // A damaged provider store must not prevent local library startup.
            #[cfg(windows)]
            let db = Connection::open(&self.path)?;
            #[cfg(not(windows))]
            let db = Connection::open_in_memory()?;
            db.execute_batch("PRAGMA secure_delete=ON;
              CREATE TABLE IF NOT EXISTS models (owner TEXT PRIMARY KEY, revision TEXT NOT NULL, value BLOB NOT NULL)")?;
            entry.db = Some(db);
        }
        action(entry.db.as_mut().ok_or(Error::Storage)?)
    }

    fn read(&self, db: &Connection) -> Result<Option<(String, Profile)>> {
        let row = db
            .query_row(
                "SELECT revision,value FROM models WHERE owner=?1",
                [&self.owner],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, Vec<u8>>(1)?)),
            )
            .optional()?;
        let Some((revision, bytes)) = row else {
            return Ok(None);
        };
        let mut raw = Zeroizing::new(bytes);
        #[cfg(windows)]
        {
            raw = Zeroizing::new(super::vault::transform(&mut raw, false)?);
        }
        let profile: Profile = serde_json::from_slice(&raw).map_err(|_| Error::Storage)?;
        if profile.owner != self.owner || profile.revision != revision {
            return Err(Error::Storage);
        }
        Ok(Some((revision, profile)))
    }

    fn summary(&self, db: &Connection) -> Result<Value> {
        let record = match self.read(db) {
            Ok(Some((revision, p))) => {
                json!({"revision":revision,"endpoint":p.endpoint,"model":p.model})
            }
            Ok(None) => Value::Null,
            // The Windows user can remove an unreadable entry without sending it.
            Err(_) => {
                let revision: String = db.query_row(
                    "SELECT revision FROM models WHERE owner=?1",
                    [&self.owner],
                    |r| r.get(0),
                )?;
                json!({"revision":revision,"unreadable":true})
            }
        };
        Ok(json!({"profile":record,"persistent":cfg!(windows),"account":self.owner!="local"}))
    }

    pub(crate) fn status(&self) -> Result<Value> {
        self.access(|db| self.summary(db))
    }

    pub(crate) fn change(&self, input: Change) -> Result<Value> {
        self.access(|db| {
            let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            let existing = tx
                .query_row(
                    "SELECT revision FROM models WHERE owner=?1",
                    [&self.owner],
                    |r| r.get::<_, String>(0),
                )
                .optional()?;
            match input {
                Change::Forget { previous } => {
                    if existing.as_ref() != Some(&previous) {
                        return Err(Error::ModelChanged);
                    }
                    tx.execute("DELETE FROM models WHERE owner=?1", [&self.owner])?;
                }
                Change::Save {
                    previous,
                    endpoint,
                    model,
                    secret,
                } => {
                    let mut p = Profile {
                        owner: self.owner.clone(),
                        endpoint,
                        model,
                        secret,
                        revision: id(),
                    };
                    if existing != previous {
                        return Err(Error::ModelChanged);
                    }
                    p.endpoint = crate::explain::personal::endpoint(&p.endpoint)?;
                    if p.model.is_empty()
                        || p.model.len() > 160
                        || !p
                            .model
                            .bytes()
                            .all(|c| c.is_ascii_alphanumeric() || b"-_./:@+".contains(&c))
                    {
                        return Err(Error::Rule("请填写服务商提供的模型标识。"));
                    }
                    if !(1..=2048).contains(&p.secret.len())
                        || !p.secret.bytes().all(|b| b.is_ascii_graphic())
                    {
                        return Err(Error::Rule("请填写完整的 API 密钥，不能包含空格或换行。"));
                    }
                    if p.endpoint.contains(&p.secret) || p.model.contains(&p.secret) {
                        return Err(Error::Rule("密钥只能填在密钥栏。"));
                    }
                    let raw = Zeroizing::new(serde_json::to_vec(&p)?);
                    #[cfg(windows)]
                    let raw = {
                        let mut plain = raw;
                        Zeroizing::new(super::vault::transform(&mut plain, true)?)
                    };
                    tx.execute(
                        "INSERT OR REPLACE INTO models(owner,revision,value) VALUES(?1,?2,?3)",
                        params![self.owner, p.revision, raw.as_slice()],
                    )?;
                }
            }
            let saved = self.summary(&tx)?;
            if saved["profile"]["unreadable"] == true {
                return Err(Error::Storage);
            }
            tx.commit()?;
            self.changed.send_replace(());
            Ok(saved)
        })
    }

    pub(crate) fn approved(&self, revision: &str) -> Result<(Profile, watch::Receiver<()>)> {
        self.access(|db| {
            let (_, profile) = self.read(db)?.ok_or(Error::ModelChanged)?;
            if revision != profile.revision {
                return Err(Error::ModelChanged);
            }
            Ok((profile, self.changed.subscribe()))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn save(previous: Option<String>, endpoint: &str) -> Change {
        Change::Save {
            previous,
            endpoint: endpoint.into(),
            model: "sample-v1".into(),
            secret: "unit-test-no-real-key".into(),
        }
    }
    fn device() -> Device {
        serde_json::from_value(json!({
          "account":id(),"id":"ab".repeat(16),"until":crate::model::now()+600000,"name":"test",
          "personal":false,"online":false,"token":format!("dv1.{}","0".repeat(43))
        }))
        .unwrap()
    }
    #[test]
    fn newer_profile_or_deletion_invalidates_outstanding_permission() {
        let root = tempfile::tempdir().unwrap();
        let vault = ModelVault::new(root.path(), None);
        let first = vault
            .change(save(None, "https://a.example.com/v1"))
            .unwrap();
        assert!(!first.to_string().contains("unit-test-no-real-key"));
        assert_eq!(
            first["profile"]["endpoint"],
            "https://a.example.com/v1/chat/completions"
        );
        let v = first["profile"]["revision"].as_str().unwrap();
        let (_, watch) = vault.approved(v).unwrap();
        assert!(vault
            .change(save(None, "https://other.example.com"))
            .is_err());
        assert!(!watch.has_changed().unwrap());
        let next = vault
            .change(save(Some(v.into()), "https://b.example.com"))
            .unwrap();
        assert!(watch.has_changed().unwrap());
        assert!(vault.approved(v).is_err());
        let now = next["profile"]["revision"].as_str().unwrap();
        assert_ne!(v, now);
        let (_, watch) = vault.approved(now).unwrap();
        assert!(vault.change(Change::Forget { previous: v.into() }).is_err());
        assert!(!watch.has_changed().unwrap());
        let state = vault
            .change(Change::Forget {
                previous: now.into(),
            })
            .unwrap();
        assert!(state["profile"].is_null());
        assert!(watch.has_changed().unwrap() && vault.approved(now).is_err());
        assert!(serde_json::from_value::<Change>(
            json!({"op":"save","model":"m","endpoint":"https://b.example.com"})
        )
        .is_err());
    }
    #[test]
    fn no_plaintext_or_scope_reuse_across_guest_and_accounts() {
        let root = tempfile::tempdir().unwrap();
        let a = device();
        let b = device();
        let one = ModelVault::new(root.path(), Some(&a));
        let initial = one.change(save(None, "https://one.example.com")).unwrap();
        let rev = initial["profile"]["revision"].as_str().unwrap();
        let (_, watch) = one.approved(rev).unwrap();
        assert_eq!(initial["account"], true);
        one.close();
        assert!(watch.has_changed().unwrap());
        assert!(one.status().is_err());
        for scope in [None, Some(&b)] {
            let other = ModelVault::new(root.path(), scope);
            assert!(other.status().unwrap()["profile"].is_null());
            assert!(other.approved(rev).is_err());
        }
        let again = ModelVault::new(root.path(), Some(&a));
        #[cfg(windows)]
        {
            assert_eq!(again.status().unwrap(), initial);
            assert_eq!(
                again.approved(rev).unwrap().0.secret,
                "unit-test-no-real-key"
            );
            let path = root.path().join("model-access.sqlite3");
            let data = std::fs::read(&path).unwrap();
            for text in ["unit-test-no-real-key", "one.example.com", "sample-v1"] {
                assert!(!data.windows(text.len()).any(|part| part == text.as_bytes()));
            }
            let db = Connection::open(path).unwrap();
            db.execute("UPDATE models SET value=x'01'", []).unwrap();
            let stale = again.status().unwrap();
            assert_eq!(stale["profile"]["unreadable"], true);
            assert!(again.approved(rev).is_err());
            again
                .change(Change::Forget {
                    previous: rev.into(),
                })
                .unwrap();
        }
        #[cfg(not(windows))]
        {
            assert!(again.status().unwrap()["profile"].is_null());
            assert!(!root.path().join("model-access.sqlite3").exists());
        }
    }
    #[test]
    fn secret_must_be_fresh_and_never_appears_in_summary() {
        let root = tempfile::tempdir().unwrap();
        let vault = ModelVault::new(root.path(), None);
        for secret in ["", "key with spaces", "not-a-key\n", "my-model-1"] {
            let request = Change::Save {
                previous: None,
                endpoint: "https://api.example.com".into(),
                model: "my-model-1".into(),
                secret: secret.into(),
            };
            assert!(vault.change(request).is_err());
            assert!(vault.status().unwrap()["profile"].is_null());
        }
    }
}
