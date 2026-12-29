//! A live desktop grants a single workspace one view, until revoked, logout
//! or process exit. The plugin cannot use the desktop's owner API.
mod board;
mod edit;
mod grant;
#[cfg(all(feature = "native", target_os = "macos"))]
pub(crate) use grant::Choice;
#[cfg(test)]
mod tests;
use crate::{
    account::{Accounts, Active},
    db::Store,
    model::*,
};
use axum::{
    extract::{DefaultBodyLimit, Query, State},
    http::{header, HeaderMap},
    routing::{get, post},
    Extension, Json, Router,
};
use grant::Grant;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    env,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::sync::watch;

type Reply = Result<Json<Value>>;
struct Bridge {
    accounts: Arc<Accounts>,
    root: Option<PathBuf>,
    port: u16,
    current: Mutex<Option<Grant>>,
    revision: watch::Sender<u64>,
}
type Shared = Arc<Bridge>;

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
struct Watch {
    since: Option<u64>,
    #[serde(default)]
    wait: u8,
    #[serde(default)]
    requests: bool,
}
#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
enum Control {
    Connect {
        key: Id,
        binding_id: Id,
        space: Id,
        view: Id,
        write: bool,
    },
    Disconnect {
        binding_id: Id,
    },
    Read {
        binding_id: Id,
        before: Option<u64>,
    },
    Reply {
        binding_id: Id,
        message: board::Message,
    },
}
#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
enum Operation {
    Status {},
    Leave {},
    Canvas {},
    Messages {
        after: u64,
        #[serde(skip)]
        before: Option<u64>,
        limit: u32,
        #[serde(default)]
        recent: bool,
        #[serde(default)]
        wait: u8,
    },
    Post {
        message: board::Message,
    },
    Edit {
        request_id: Id,
        expected_version: u64,
        change: edit::Edit,
    },
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Call {
    binding_id: Id,
    operation: Operation,
}

impl Bridge {
    fn signal(&self) {
        self.revision.send_modify(|n| *n = n.wrapping_add(1));
    }

    fn owner(&self, active: &Active, op: Option<Control>, requests: bool) -> Result<Value> {
        let mut current = self.current.lock().map_err(|_| Error::Storage)?;
        self.accounts.with_current(|a, _| {
            if a.key != active.key {
                return Err(Error::Forbidden);
            }
            if current.as_ref().is_some_and(|g| !g.owns(a)) {
                *current = None;
                self.signal();
            }
            let offers = grant::Offers::for_session(self.root.as_deref(), a)?;
            match op {
                Some(Control::Connect {
                    key,
                    binding_id,
                    space,
                    view,
                    write,
                }) => {
                    if current.is_some() {
                        return Err(Error::Conflict);
                    }
                    *current = Some(Grant::connect(
                        &offers,
                        self.port,
                        a,
                        &key,
                        &binding_id,
                        space,
                        view,
                        write,
                    )?);
                    self.signal();
                }
                Some(Control::Disconnect { binding_id }) => {
                    require(&current, &binding_id)?;
                    *current = None;
                    self.signal();
                }
                Some(Control::Read { binding_id, before }) => {
                    let read = Operation::Messages {
                        after: 0,
                        before,
                        limit: 30,
                        recent: true,
                        wait: 0,
                    };
                    return self.perform(a, require(&current, &binding_id)?, &read, true);
                }
                Some(Control::Reply {
                    binding_id,
                    message,
                }) => {
                    return self.perform(
                        a,
                        require(&current, &binding_id)?,
                        &Operation::Post { message },
                        true,
                    );
                }
                None => {}
            }
            let pending = if requests && current.is_none() {
                offers.pending()?
            } else {
                vec![]
            };
            Ok(json!({
                "current":current.as_ref().map(Grant::public),
                "revision":*self.revision.borrow(),"pending":pending
            }))
        })
    }

    fn agent(&self, token: &str, call: &Call) -> Result<Value> {
        let mut current = self.current.lock().map_err(|_| Error::Storage)?;
        self.accounts.with_current(|active, _| {
            let grant = require(&current, &call.binding_id)?;
            if !grant.accepts(token) || !grant.owns(active) {
                return Err(Error::Forbidden);
            }
            if matches!(call.operation, Operation::Leave {}) {
                *current = None;
                self.signal();
                return Ok(json!({"disconnected":true}));
            }
            self.perform(active, grant, &call.operation, false)
        })
    }

    fn perform(&self, a: &Active, g: &Grant, op: &Operation, owner: bool) -> Result<Value> {
        let mut db = a.db.lock().map_err(|_| Error::Storage)?;
        let write = matches!(op, Operation::Post { .. } | Operation::Edit { .. });
        if write && !owner && !g.write {
            return Err(Error::Forbidden);
        }
        let before = db.total_changes();
        let tx = db.transaction()?;
        let store = Store::authorized(&tx, &g.space)?.for_session(a.audience());
        let view = &g.view;
        let value = match op {
            Operation::Leave {} => return Err(Error::Invalid),
            Operation::Status {} => {
                let mut meta = board::info(store, view)?;
                meta["binding_id"] = json!(g.binding());
                meta["dedicated"] = json!(g.is_dedicated());
                meta["write"] = json!(g.write && meta["linked_views"] == 1);
                meta
            }
            Operation::Canvas {} => edit::snapshot(store, view)?,
            Operation::Messages {
                after,
                before,
                limit,
                recent,
                ..
            } => board::messages(store, view, *after, *before, *limit, *recent)?,
            Operation::Post { message } => board::post(store, view, message.clone(), owner)?,
            Operation::Edit {
                request_id,
                expected_version,
                change,
            } => edit::apply(store, view, request_id, *expected_version, change.clone())?,
        };
        tx.commit()?;
        if write && db.total_changes() != before {
            self.signal();
        }
        Ok(value)
    }
}

fn require<'a>(current: &'a Option<Grant>, binding: &str) -> Result<&'a Grant> {
    current
        .as_ref()
        .filter(|g| g.binding() == binding)
        .ok_or(Error::Forbidden)
}
async fn blocking(op: impl FnOnce() -> Result<Value> + Send + 'static) -> Reply {
    tokio::task::spawn_blocking(op)
        .await
        .map_err(|_| Error::Storage)?
        .map(Json)
}

async fn status(
    State(b): State<Shared>,
    Extension(a): Extension<Active>,
    Query(watch): Query<Watch>,
) -> Reply {
    let mut rev = b.revision.subscribe();
    if watch.wait > 0 && watch.since == Some(*rev.borrow_and_update()) {
        let _ = tokio::time::timeout(
            Duration::from_secs(watch.wait.min(25) as u64),
            rev.changed(),
        )
        .await;
    }
    blocking(move || b.owner(&a, None, watch.requests)).await
}
async fn control(
    State(b): State<Shared>,
    Extension(a): Extension<Active>,
    Json(op): Json<Control>,
) -> Reply {
    blocking(move || b.owner(&a, Some(op), false)).await
}
async fn dispatch(State(b): State<Shared>, headers: HeaderMap, Json(call): Json<Call>) -> Reply {
    let token = headers
        .get(header::AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        .and_then(|s| s.strip_prefix("Room "))
        .ok_or(Error::Forbidden)?
        .to_owned();
    let mut rev = b.revision.subscribe();
    let wait = match call.operation {
        Operation::Messages { wait, .. } => wait.min(25),
        _ => 0,
    };
    let call = Arc::new((call, token));
    let run = || {
        let call = call.clone();
        let bridge = b.clone();
        blocking(move || bridge.agent(&call.1, &call.0))
    };
    let initial = run().await?;
    if wait > 0 && initial.0["messages"].as_array().is_some_and(Vec::is_empty) {
        let _ = tokio::time::timeout(Duration::from_secs(wait as u64), rev.changed()).await;
        return run().await;
    }
    Ok(initial)
}

pub fn routes(accounts: Arc<Accounts>, host: &str) -> Router<crate::http::App> {
    // A sandboxed Mac can use only the folder chosen in the app. It must
    // never discover requests from HOME or honor a dedicated-room launch.
    let root = if cfg!(feature = "native") {
        None
    } else {
        grant::root()
    };
    let port = host
        .parse::<std::net::SocketAddr>()
        .map(|s| s.port())
        .unwrap_or_default();
    let current = root.as_ref().and_then(|dir| {
        let key = env::var("CO_GROWTH_ROOM").ok()?;
        accounts
            .with_current(|a, data| Grant::dedicated(dir, port, a, data, &key))
            .ok()
    });
    let bridge = Arc::new(Bridge {
        accounts,
        root,
        port,
        current: Mutex::new(current),
        revision: watch::channel(1).0,
    });
    Router::new()
        .route("/api/room", get(status).post(control))
        .route("/room", post(dispatch))
        .layer(DefaultBodyLimit::max(128 * 1024))
        .with_state(bridge)
}
