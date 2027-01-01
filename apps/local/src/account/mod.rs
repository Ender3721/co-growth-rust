//! The session, local library and device credential switch together. Already
//! dispatched operations hold the old library. No request chooses a database.
pub mod cloud;
pub(crate) mod model_vault;
mod routes;
mod sign_in;
mod vault;
use crate::{db, model::*};
pub use routes::routes;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex, RwLock},
};

#[derive(Clone, Deserialize, Serialize)]
pub struct Device {
    pub id: String,
    pub account: String,
    name: String,
    until: u64,
    pub personal: bool,
    #[serde(default)]
    pub online: bool,
    pub token: String,
    #[serde(default)]
    offline: bool,
}
impl Device {
    pub fn valid(&self) -> bool {
        self.until > now()
            && cloud::scoped(&self.token)
            && uuid::Uuid::parse_str(&self.account).is_ok()
            && self.id.len() == 32
            && self.id.bytes().all(|c| c.is_ascii_hexdigit())
    }
    fn visible(&self) -> Value {
        json!({"id":self.id,"account":self.account,"name":self.name,"until":self.until,
            "personal":self.personal, "online":self.online, "manualOffline":self.offline, "resumable":cfg!(windows)})
    }
}
#[derive(Clone)]
pub struct Active {
    #[cfg(all(feature = "native", target_os = "macos"))]
    pub(crate) room_choice: Arc<crate::room::Choice>,
    pub(crate) models: Arc<model_vault::ModelVault>,
    pub(crate) owner: Arc<crate::online::Owner>,
    #[cfg(windows)]
    pub(crate) directories: Arc<crate::file_tree::Hub>,
    pub(crate) progress: crate::sync::Progress,
    pub db: Arc<Mutex<Connection>>,
    pub device: Option<Device>,
    pub key: String,
    offline: tokio::sync::watch::Sender<bool>,
}
impl Active {
    fn open(dir: &Path, device: Option<Device>) -> Result<Self> {
        let db = if let Some(d) = device.as_ref().filter(|d| d.personal) {
            if !d.valid() {
                return Err(Error::Revoked);
            }
            let id = uuid::Uuid::parse_str(&d.account).map_err(|_| Error::Invalid)?;
            let folder = dir.join("accounts").join(id.to_string());
            std::fs::create_dir_all(&folder).map_err(|_| Error::Storage)?;
            let db = db::open(&folder.join("library.sqlite3"))?;
            crate::sync::initialize(&db)?;
            db
        } else {
            let db = db::open(&dir.join("library.sqlite3"))?;
            let store = db::Store::authorized(&db, "personal")?;
            if db.query_row(
                "SELECT COUNT(*) FROM objects WHERE space='personal'",
                [],
                |row| row.get::<_, usize>(0),
            )? == 0
            {
                let tx = db.unchecked_transaction()?;
                // New native libraries use a language-neutral starter title.
                // Once stored, all canvas titles remain user content.
                store.new_canvas(if cfg!(feature = "native") {
                    "Co-Growth"
                } else {
                    "第一幅画布"
                })?;
                tx.commit()?;
            }
            db
        };
        crate::runtime::attach(&db, dir)?;
        crate::cgraph::attach(&db, &dir.join("cgraph-files.sqlite3"))?;
        Ok(Self {
            #[cfg(all(feature = "native", target_os = "macos"))]
            room_choice: Default::default(),
            progress: Default::default(),
            owner: Default::default(),
            models: Arc::new(model_vault::ModelVault::new(dir, device.as_ref())),
            #[cfg(windows)]
            directories: Arc::new(crate::file_tree::Hub::new(
                dir,
                device.as_ref().map(|d| (d.account.as_str(), d.until)),
            )?),
            offline: tokio::sync::watch::channel(device.as_ref().is_some_and(|d| d.offline)).0,
            db: Arc::new(Mutex::new(db)),
            device,
            key: format!("{}{}", id(), id()),
        })
    }
    // This guard covers the whole operation, including an in-flight download.
    // A staged upload remains replayable if the connection is interrupted.
    pub(crate) async fn connected<T>(
        &self,
        work: impl std::future::Future<Output = Result<T>>,
    ) -> Result<T> {
        let mut state = self.offline.subscribe();
        if *state.borrow() {
            return Err(Error::Offline);
        }
        tokio::select! {
            biased;
            _ = state.changed() => Err(Error::Offline),
            value = work => value,
        }
    }
    pub fn audience(&self) -> crate::runtime::Audience {
        use crate::runtime::Audience;
        match self.device.as_ref().filter(|d| d.valid()) {
            None => Audience::Guest,
            Some(d) if d.personal => Audience::Personal,
            Some(_) => Audience::Account,
        }
    }
    pub fn identity(&self) -> Value {
        let mut visible = self.device.as_ref().map(Device::visible);
        if self.device.as_ref().is_some_and(|d| d.personal) {
            if let (Some(view), Ok(db)) = (visible.as_mut(), self.db.try_lock()) {
                if let Ok((workspace, name)) = db.query_row(
                    "SELECT json_extract(data,'$.spaceName'),json_extract(data,'$.accountName')
                     FROM sync_card_library WHERE singleton=1",
                    [],
                    |row| {
                        Ok((
                            row.get::<_, Option<String>>(0)?,
                            row.get::<_, Option<String>>(1)?,
                        ))
                    },
                ) {
                    if let Some(value) = workspace {
                        view["spaceName"] = json!(value);
                    }
                    if let Some(value) = name {
                        view["name"] = json!(value);
                    }
                }
            }
        }
        json!({"device":visible,"localRooms":cfg!(any(not(feature = "native"),target_os = "macos"))})
    }
}
struct Pending {
    id: String,
    code: String,
    expected: Option<String>,
    owner: Option<Arc<crate::online::Owner>>,
    proof: String,
    expires: u64,
    next: u64,
    interval: u64,
}
pub struct Accounts {
    dir: PathBuf,
    active: RwLock<Active>,
    pending: tokio::sync::Mutex<Option<Pending>>,
    // Serialize cloud transitions. Network IO must never hold the database.
    pub transfers: tokio::sync::Mutex<()>,
}
impl Accounts {
    #[cfg(any(not(feature = "native"), target_os = "macos"))]
    pub(crate) fn with_current<T>(
        &self,
        run: impl FnOnce(&Active, &Path) -> Result<T>,
    ) -> Result<T> {
        let active = self.active.read().map_err(|_| Error::Storage)?;
        if active.device.as_ref().is_some_and(|device| !device.valid()) {
            return Err(Error::Revoked);
        }
        run(&active, &self.dir)
    }

    pub fn open(dir: PathBuf) -> Result<(Arc<Self>, String)> {
        let device = match vault::restore(&dir) {
            Ok(Some(d)) if d.valid() => Some(d),
            Ok(Some(_)) => {
                vault::clear(&dir)?;
                None
            }
            Ok(None) => None,
            Err(_) => {
                eprintln!("无法恢复设备授权，请重新登录。个人库已保留。");
                None
            }
        };
        let active = Active::open(&dir, device)?;
        let key = active.key.clone();
        Ok((
            Arc::new(Self {
                dir,
                active: RwLock::new(active),
                pending: tokio::sync::Mutex::new(None),
                transfers: tokio::sync::Mutex::new(()),
            }),
            key,
        ))
    }
    #[cfg(any(all(windows, feature = "embedded"), feature = "native"))]
    pub fn launch_key(&self) -> Option<String> {
        self.active.read().ok().map(|profile| profile.key.clone())
    }
    pub fn authorized(&self, auth: &[u8], session: bool) -> Result<Active> {
        let current = self.active.read().map_err(|_| Error::Storage)?;
        if auth != format!("Bearer {}", current.key).as_bytes() {
            return Err(Error::Forbidden);
        }
        if !session && current.device.as_ref().is_some_and(|d| !d.valid()) {
            return Err(Error::Revoked);
        }
        Ok(current.clone())
    }
    pub fn unchanged(&self, previous: &Active) -> Result<()> {
        if self.active.read().map_err(|_| Error::Storage)?.key == previous.key {
            Ok(())
        } else {
            Err(Error::Forbidden)
        }
    }
    fn set_offline(&self, previous: &Active, offline: bool) -> Result<Value> {
        let mut active = self.active.write().map_err(|_| Error::Storage)?;
        if active.key != previous.key {
            return Err(Error::Forbidden);
        }
        let device = active
            .device
            .as_ref()
            .filter(|d| d.valid())
            .ok_or(Error::Revoked)?;
        if device.offline != offline {
            let mut next = device.clone();
            next.offline = offline;
            vault::save(&self.dir, &next)?;
            active.device = Some(next);
            active.owner.clear();
            active.offline.send_replace(offline);
        }
        Ok(active.identity())
    }
    pub fn switch(&self, previous: &Active, device: Option<Device>) -> Result<Value> {
        self.switch_with_owner(previous, device, None)
    }
    fn switch_with_owner(
        &self,
        previous: &Active,
        device: Option<Device>,
        owner: Option<Arc<crate::online::Owner>>,
    ) -> Result<Value> {
        let mut next = Active::open(&self.dir, device)?;
        if let Some(owner) = owner {
            next.owner = owner;
        }
        let mut current = self.active.write().map_err(|_| Error::Storage)?;
        if previous.key != current.key {
            return Err(Error::Forbidden);
        }
        if let Some(ref d) = next.device {
            vault::save(&self.dir, d)?;
        } else {
            vault::clear(&self.dir)?;
        }
        let mut result = next.identity();
        result["session"] = json!(next.key);
        current.owner.clear();
        current.models.close();
        #[cfg(windows)]
        current.directories.close();
        *current = next;
        Ok(result)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stale_tabs_cannot_follow_a_switch() {
        let folder = tempfile::tempdir().unwrap();
        let (owner, key) = Accounts::open(folder.path().to_path_buf()).unwrap();
        let bearer = format!("Bearer {key}");
        let guest = owner.authorized(bearer.as_bytes(), false).unwrap();
        let account = Device {
            id: "b".repeat(32),
            account: id(),
            token: format!("dv1.{}", "a".repeat(43)),
            until: now() + 60000,
            personal: true,
            online: false,
            offline: false,
            name: "离线".into(),
        };
        let result = owner.switch(&guest, Some(account)).unwrap();
        assert!(owner.authorized(bearer.as_bytes(), false).is_err());
        assert!(owner.switch(&guest, None).is_err());
        let active = owner
            .authorized(
                format!("Bearer {}", result["session"].as_str().unwrap()).as_bytes(),
                false,
            )
            .unwrap();
        assert_ne!(
            active.db.lock().unwrap().path(),
            guest.db.lock().unwrap().path()
        );
        assert!(!result.to_string().contains("dv1."));
        owner.switch(&active, None).unwrap();
        assert!(vault::restore(folder.path()).unwrap().is_none());
    }
}

#[cfg(test)]
#[tokio::test]
async fn manual_offline_interrupts_waiting_cloud_operations_and_skips_new_ones() {
    let dir = tempfile::tempdir().unwrap();
    let active = Active::open(dir.path(), None).unwrap();
    let change = active.offline.clone();
    let blocked = active.connected(async {
        std::future::pending::<()>().await;
        Ok(())
    });
    let pause = async move {
        tokio::task::yield_now().await;
        change.send_replace(true);
    };
    let (out, _) = tokio::join!(blocked, pause);
    assert!(matches!(out, Err(Error::Offline)));
    assert!(matches!(
        active
            .connected(async {
                panic!("offline work was polled");
                #[allow(unreachable_code)]
                Ok(())
            })
            .await,
        Err(Error::Offline)
    ));
    active.offline.send_replace(false);
    assert_eq!(active.connected(async { Ok(5) }).await.unwrap(), 5);
}
