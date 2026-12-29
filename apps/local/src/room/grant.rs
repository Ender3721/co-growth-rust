//! One-use rendezvous in the user's configuration folder, never in a checkout.
//! A request carries a digest, not a login token. The desktop publishes only
//! the loopback port and a public binding id. No port discovery or redirect.
use crate::{account::Active, db::Store, link::digest, model::*};
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    env, fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, Weak},
};

pub fn root() -> Option<PathBuf> {
    let path = env::var_os("CO_GROWTH_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| {
            env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
                .map(|p| PathBuf::from(p).join(".config").join("co-growth"))
        })?;
    path.is_absolute().then(|| path.join("rooms"))
}

fn hex(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|c| c.is_ascii_hexdigit())
}

#[derive(Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub workspace: String,
    pub binding_id: String,
    pub proof: String,
    expires: u64,
    pub dedicated: bool,
}

fn load(root: &Path, key: &str) -> Result<Request> {
    if !hex(key) {
        return Err(Error::Invalid);
    }
    read_request(&root.join(key).join("request.json"))
}

fn read_request(path: &Path) -> Result<Request> {
    let meta = path.symlink_metadata().map_err(|_| Error::Missing)?;
    if !meta.is_file() || meta.len() > 8192 {
        return Err(Error::Invalid);
    }
    let mut bytes = Vec::new();
    let file = fs::File::open(path).map_err(|_| Error::Missing)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let opened = file.metadata().map_err(|_| Error::Missing)?;
        if opened.nlink() != 1 || (opened.dev(), opened.ino()) != (meta.dev(), meta.ino()) {
            return Err(Error::Invalid);
        }
    }
    file.take(8193)
        .read_to_end(&mut bytes)
        .map_err(|_| Error::Missing)?;
    if bytes.len() > 8192 {
        return Err(Error::Invalid);
    }
    let request: Request = serde_json::from_slice(&bytes)?;
    let clock = now();
    if !hex(&request.proof)
        || uuid::Uuid::parse_str(&request.binding_id).is_err()
        || request.expires < clock
        || request.expires > clock + 610_000
        || !Path::new(&request.workspace).is_absolute()
        || request
            .workspace
            .chars()
            .any(|c| c.is_control() || matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))
    {
        return Err(Error::Invalid);
    }
    Ok(request)
}

pub fn pending(root: &Path) -> Vec<Value> {
    let Ok(entries) = fs::read_dir(root) else {
        return vec![];
    };
    entries.flatten().filter_map(|entry| {
        let key=entry.file_name().into_string().ok()?;
        let req=load(root,&key).ok()?;
        (!req.dedicated).then(||json!({"key":key,"workspace":req.workspace,"binding_id":req.binding_id,"expires":req.expires}))
    }).take(32).collect()
}

#[cfg(any(test, all(feature = "native", target_os = "macos")))]
mod selected;
#[cfg(all(feature = "native", target_os = "macos"))]
pub(crate) use selected::Choice;

pub(super) enum Offers<'a> {
    Directory(&'a Path),
    #[cfg(any(test, all(feature = "native", target_os = "macos")))]
    Selected(&'a selected::Choice),
}

impl<'a> Offers<'a> {
    pub(super) fn for_session(root: Option<&'a Path>, _active: &'a Active) -> Result<Self> {
        #[cfg(all(feature = "native", target_os = "macos"))]
        if root.is_none() {
            return Ok(Self::Selected(&_active.room_choice));
        }
        root.map(Self::Directory).ok_or(Error::Unavailable)
    }

    pub(super) fn pending(&self) -> Result<Vec<Value>> {
        match self {
            Self::Directory(root) => Ok(pending(root)),
            #[cfg(any(test, all(feature = "native", target_os = "macos")))]
            Self::Selected(choice) => choice.pending(),
        }
    }
}

pub struct Grant {
    #[cfg(any(test, all(feature = "native", target_os = "macos")))]
    window: Option<selected::WindowLease>,
    directory: PathBuf,
    owner: Weak<Mutex<Connection>>,
    request: Request,
    pub view: Id,
    pub space: Id,
    pub write: bool,
}

impl Grant {
    pub fn is_dedicated(&self) -> bool {
        self.request.dedicated
    }
    pub fn binding(&self) -> &str {
        &self.request.binding_id
    }
    pub fn owns(&self, active: &Active) -> bool {
        #[cfg(any(test, all(feature = "native", target_os = "macos")))]
        if self.window.as_ref().is_some_and(|lease| !lease.current()) {
            return false;
        }
        self.owner.ptr_eq(&Arc::downgrade(&active.db))
    }
    pub fn accepts(&self, bearer: &str) -> bool {
        hex(bearer) && format!("{:x}", Sha256::digest(bearer.as_bytes())) == self.request.proof
    }
    pub fn public(&self) -> Value {
        json!({"binding_id":self.binding(),"space":self.space,"view":self.view,"write":self.write,
               "workspace":self.request.workspace,"dedicated":self.request.dedicated})
    }

    fn announce(&self, port: u16) -> Result<()> {
        let mut temp =
            tempfile::NamedTempFile::new_in(&self.directory).map_err(|_| Error::Storage)?;
        let endpoint = json!({"binding_id":self.binding(),"port":port});
        temp.write_all(endpoint.to_string().as_bytes())
            .map_err(|_| Error::Storage)?;
        // Only one process can claim this exact request. A fresh request gets a fresh ID.
        let claim = self.directory.join(format!("{}.claim", self.binding()));
        fs::rename(self.directory.join("request.json"), &claim).map_err(|_| Error::Conflict)?;
        let same = read_request(&claim).is_ok_and(|r| r == self.request);
        if !same {
            if !self.directory.join("request.json").exists() {
                let _ = fs::rename(&claim, self.directory.join("request.json"));
            }
            return Err(Error::Conflict);
        }
        let _ = fs::remove_file(claim);
        temp.persist(self.directory.join("ready.json"))
            .map_err(|_| Error::Storage)?;
        Ok(())
    }

    pub(super) fn connect(
        offers: &Offers<'_>,
        port: u16,
        a: &Active,
        key: &str,
        binding: &str,
        space: Id,
        view: Id,
        write: bool,
    ) -> Result<Self> {
        #[cfg(any(test, all(feature = "native", target_os = "macos")))]
        let window = match offers {
            Offers::Selected(choice) => Some(choice.lease()),
            Offers::Directory(_) => None,
        };
        let (directory, request) = match offers {
            Offers::Directory(root) => (root.join(key), load(root, key)?),
            #[cfg(any(test, all(feature = "native", target_os = "macos")))]
            Offers::Selected(choice) => choice.consume(key, binding, &space, &view)?,
        };
        if request.dedicated || request.binding_id != binding {
            return Err(Error::Conflict);
        }
        {
            let db = a.db.lock().map_err(|_| Error::Storage)?;
            let store = Store::authorized(&db, &space)?.for_session(a.audience());
            let meta = super::board::info(store, &view)?;
            if write && meta["linked_views"] != 1 {
                return Err(Error::Rule("联动画布请只读连接，或先创建独立副本。"));
            }
        }
        let g = Self {
            directory,
            owner: Arc::downgrade(&a.db),
            request,
            view,
            space,
            #[cfg(any(test, all(feature = "native", target_os = "macos")))]
            window,
            write,
        };
        g.announce(port)?;
        Ok(g)
    }

    pub fn dedicated(root: &Path, port: u16, a: &Active, data: &Path, key: &str) -> Result<Self> {
        let request = load(root, key)?;
        let directory = root.join(key);
        // No existing desktop profile, logged-in account or arbitrary --data
        // can be attached through the automatic scratch-board path.
        if !request.dedicated
            || a.device.is_some()
            || data != directory.join("library")
            || data.canonicalize().map_err(|_| Error::Invalid)?.parent()
                != Some(
                    directory
                        .canonicalize()
                        .map_err(|_| Error::Invalid)?
                        .as_path(),
                )
        {
            return Err(Error::Forbidden);
        }
        let space = "personal".to_string();
        let view = {
            let mut db = a.db.lock().map_err(|_| Error::Storage)?;
            let tx = db.transaction()?;
            let s = Store::authorized(&tx, &space)?
                .require("canvas.library")?
                .require("canvas.workspace")?;
            let receipt = digest(&json!(["room.home", key]));
            let view = if let Some(found) = s.receipt(&receipt, &receipt)? {
                let view = found["view"].as_str().ok_or(Error::Conflict)?;
                super::board::check(s, view)?;
                view.to_string()
            } else {
                let name = Path::new(&request.workspace)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("本地项目");
                let created = s.new_canvas(&format!("{name} · 会话协作"))?;
                s.remember(&receipt, &receipt, &json!({"view":created.id}))?;
                created.id
            };
            tx.commit()?;
            view
        };
        let g = Self {
            directory,
            owner: Arc::downgrade(&a.db),
            request,
            view,
            space,
            #[cfg(any(test, all(feature = "native", target_os = "macos")))]
            window: None,
            write: true,
        };
        g.announce(port)?;
        Ok(g)
    }
}
