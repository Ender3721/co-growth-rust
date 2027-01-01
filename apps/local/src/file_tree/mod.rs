//! Read-only, Windows-local directory access. A grant belongs to one local
//! profile, space and view, independent of the portable or synchronized graph.
mod catalog;
mod picker;
pub(crate) use picker::picker_mode;
mod platform;
#[cfg(test)]
mod tests;
mod watch;
mod worker;

use crate::{account::Active, db::Store, http::App, model::*};
use axum::{
    extract::{DefaultBodyLimit, Path, State},
    routing::post,
    Extension, Json, Router,
};
use platform::Root;
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    path::{Path as FsPath, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc, Mutex,
    },
};
use tokio::sync::oneshot;
use watch::Signal;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
enum Request {
    Connect {
        english: bool,
    },
    State {
        folder: Option<i64>,
        after: Option<i64>,
        query: Option<String>,
    },
    Wait {
        token: String,
        since: u64,
    },
    Pin {
        token: String,
        item: i64,
        node: String,
    },
    Rebind {
        token: String,
        item: i64,
        node: String,
    },
    Unlink {
        token: String,
        node: String,
    },
    Locate {
        token: String,
        node: String,
    },
    Refresh {
        token: String,
    },
    Build {
        token: String,
    },
    Pause {
        token: String,
    },
    Clear {
        token: String,
    },
    Disconnect {
        token: String,
    },
}
impl Request {
    fn token(&self) -> Option<&str> {
        match self {
            Self::Connect { .. } | Self::State { .. } => None,
            Self::Wait { token, .. }
            | Self::Pin { token, .. }
            | Self::Rebind { token, .. }
            | Self::Unlink { token, .. }
            | Self::Locate { token, .. }
            | Self::Refresh { token }
            | Self::Build { token }
            | Self::Pause { token }
            | Self::Clear { token }
            | Self::Disconnect { token } => Some(token),
        }
    }
}
type Reply = oneshot::Sender<Result<Value>>;
struct Call {
    req: Request,
    reply: Reply,
}
struct Control {
    stopped: AtomicBool,
    signal: Signal,
}
struct Slot {
    tx: mpsc::SyncSender<Call>,
    control: Arc<Control>,
}
impl Slot {
    fn stop(&self) {
        self.control.stopped.store(true, Ordering::Release);
        self.control.signal.wake();
    }
}
impl Drop for Slot {
    fn drop(&mut self) {
        self.stop()
    }
}
pub(crate) struct Hub {
    private: PathBuf,
    owner: String,
    expiry: u64,
    slots: Mutex<HashMap<String, Slot>>,
    closed: AtomicBool,
    choosing: AtomicBool,
    picker: picker::Picker,
}
impl Hub {
    pub fn new(dir: &FsPath, device: Option<(&str, u64)>) -> Result<Self> {
        let (owner, expiry) = device.unwrap_or(("guest", u64::MAX));
        Ok(Self {
            private: fs::canonicalize(dir).map_err(|_| Error::Storage)?,
            owner: owner.into(),
            expiry,
            slots: Mutex::default(),
            closed: AtomicBool::new(false),
            choosing: AtomicBool::new(false),
            picker: picker::Picker::default(),
        })
    }
    pub fn stop(&self) {
        self.picker.cancel();
        if let Ok(mut map) = self.slots.lock() {
            map.clear()
        }
    }
    pub fn close(&self) {
        self.closed.store(true, Ordering::Release);
        self.stop();
    }
    fn scope(&self, space: &str, view: &str) -> String {
        format!(
            "{:x}",
            Sha256::digest(format!("{}\0{space}\0{view}", self.owner))
        )
    }
    fn dispatch(&self, scope: String, chosen: Option<Root>, call: Call) -> Result<()> {
        let mut map = self.slots.lock().map_err(|_| Error::Storage)?;
        if self.closed.load(Ordering::Acquire) || self.expiry <= now() {
            return Err(Error::Revoked);
        }
        map.retain(|_, s| !s.control.stopped.load(Ordering::Acquire));
        if let Some(s) = map.get(&scope) {
            if chosen.is_some() {
                return Err(Error::Conflict);
            }
            s.tx.try_send(call).map_err(|_| Error::Limited)?;
            s.control.signal.wake();
            return Ok(());
        }
        let folder = self.private.join("folder-cache").join(&scope);
        if chosen.is_none() && !folder.join("binding.sqlite3").is_file() {
            let _ = call.reply.send(Ok(json!({"connected":false})));
            return Ok(());
        }
        if map.len() >= 6 {
            return Err(Error::Limited);
        }
        let (tx, rx) = mpsc::sync_channel(16);
        tx.try_send(call).map_err(|_| Error::Storage)?;
        let control = Arc::new(Control {
            stopped: AtomicBool::new(false),
            signal: Signal::new().map_err(|_| Error::Storage)?,
        });
        let c = control.clone();
        let private = self.private.clone();
        let expiry = self.expiry;
        std::thread::Builder::new()
            .name("directory".into())
            .spawn(move || {
                worker::run(&c, rx, folder, private, chosen, expiry);
                c.stopped.store(true, Ordering::Release);
            })
            .map_err(|_| Error::Storage)?;
        map.insert(scope, Slot { tx, control });
        Ok(())
    }
    async fn call(
        self: &Arc<Self>,
        scope: String,
        chosen: Option<Root>,
        req: Request,
    ) -> Result<Value> {
        let (reply, rx) = oneshot::channel();
        let hub = self.clone();
        tokio::task::spawn_blocking(move || hub.dispatch(scope, chosen, Call { req, reply }))
            .await
            .map_err(|_| Error::Storage)??;
        rx.await.map_err(|_| Error::Unavailable)?
    }
    async fn pick(self: &Arc<Self>, english: bool) -> Result<Option<Root>> {
        if self.choosing.swap(true, Ordering::AcqRel) {
            return Err(Error::Limited);
        }
        let hub = self.clone();
        let (tx, rx) = oneshot::channel();
        let started = std::thread::Builder::new()
            .name("directory-picker".into())
            .spawn(move || {
                let result = hub
                    .picker
                    .show(english, &hub.closed)
                    .and_then(|path| path.map(|p| Root::choose(&p, &hub.private)).transpose());
                hub.choosing.store(false, Ordering::Release);
                let _ = tx.send(result);
            });
        if started.is_err() {
            self.choosing.store(false, Ordering::Release);
            return Err(Error::Unavailable);
        }
        rx.await.map_err(|_| Error::Unavailable)?.map_err(|_| {
            Error::Rule("请选择有读取权限的本机目录，跳过链接、网络位置和应用数据目录。")
        })
    }
}

async fn authorize(a: &Active, space: String, view: String) -> Result<()> {
    let audience = a.audience();
    let _ = a
        .run(move |db| {
            Store::authorized(db, &space)?
                .for_session(audience)
                .require("canvas.engineering")?;
            db.query_row(
                "SELECT 1 FROM view_layouts WHERE space=?1 AND id=?2",
                [space, view],
                |_| Ok(()),
            )?;
            Ok(Value::Null)
        })
        .await?;
    Ok(())
}
async fn directory(
    State(app): State<App>,
    Extension(a): Extension<Active>,
    Path((space, view)): Path<(Id, Id)>,
    Json(req): Json<Request>,
) -> Result<Json<Value>> {
    if !valid(&space) || !valid(&view) {
        return Err(Error::Invalid);
    }
    let hub = &a.directories;
    let scope = hub.scope(&space, &view);
    authorize(&a, space.clone(), view.clone()).await?;
    let chosen = if let Request::Connect { english } = &req {
        let Some(root) = hub.pick(*english).await? else {
            return Ok(Json(json!({"connected":false,"cancelled":true})));
        };
        app.accounts.unchanged(&a)?;
        authorize(&a, space, view).await?;
        Some(root)
    } else {
        None
    };
    let result = hub.call(scope, chosen, req).await?;
    app.accounts.unchanged(&a)?;
    if a.device.as_ref().is_some_and(|d| !d.valid()) {
        return Err(Error::Revoked);
    }
    Ok(Json(result))
}
pub(crate) fn routes() -> Router<App> {
    Router::new().route(
        "/api/spaces/{space}/views/{view}/directory",
        post(directory).layer(DefaultBodyLimit::max(4096)),
    )
}
