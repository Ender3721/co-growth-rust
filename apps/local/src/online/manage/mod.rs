//! Temporary account management for a paired client. No web cookie, bearer or
//! password is written to SQLite, sent back to the webview, or put on a queue.
mod operations;
use super::{
    cloud, get, json, permit, post, Active, App, Device, Error, Extension, Json, Reply, Result,
    Router, State, Value,
};
use axum::extract::DefaultBodyLimit;
use operations::{Operation, Request};
use reqwest::{Client, Method};
use serde::Deserialize;
use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use zeroize::{Zeroize, Zeroizing};

struct Session {
    token: Zeroizing<String>,
    expires: Instant,
}
#[derive(Default)]
struct StateData {
    epoch: u64,
    session: Option<Arc<Session>>,
}
#[derive(Default)]
pub(crate) struct Owner(Mutex<StateData>);
impl Owner {
    fn current(&self) -> Result<(u64, Option<Arc<Session>>)> {
        let mut data = self.0.lock().map_err(|_| Error::Storage)?;
        if data
            .session
            .as_ref()
            .is_some_and(|s| s.expires <= Instant::now())
        {
            data.session = None;
        }
        Ok((data.epoch, data.session.clone()))
    }
    fn replace(&self, epoch: u64, session: Option<Arc<Session>>) -> Result<()> {
        let mut data = self.0.lock().map_err(|_| Error::Storage)?;
        if data.epoch != epoch {
            return Err(Error::Forbidden);
        }
        data.epoch = data.epoch.wrapping_add(1);
        data.session = session;
        Ok(())
    }
    fn install(self: &Arc<Self>, epoch: u64, session: Arc<Session>) -> Result<()> {
        let expires = session.expires;
        let weak = Arc::downgrade(self);
        self.replace(epoch, Some(session))?;
        // Also clear the secret if the application stays idle and no
        // subsequent status check arrives.
        tokio::spawn(async move {
            tokio::time::sleep(expires.saturating_duration_since(Instant::now())).await;
            if let Some(owner) = weak.upgrade() {
                let _ = owner.current();
            }
        });
        Ok(())
    }
    pub(crate) fn temporary(token: Zeroizing<String>, start: Instant) -> Result<Arc<Self>> {
        let owner = Arc::new(Self::default());
        owner.install(
            0,
            Arc::new(Session {
                token,
                expires: start + Duration::from_secs(1795),
            }),
        )?;
        Ok(owner)
    }
    pub(crate) fn clear(&self) {
        if let Ok(mut data) = self.0.lock() {
            data.epoch = data.epoch.wrapping_add(1);
            data.session = None;
        }
    }
    fn describe(&self) -> Reply {
        let (_, current) = self.current()?;
        Ok(Json(
            json!({"seconds":current.map_or(0,|s|s.expires.saturating_duration_since(Instant::now()).as_secs())}),
        ))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Password {
    password: String,
}
impl Drop for Password {
    fn drop(&mut self) {
        self.password.zeroize();
    }
}

async fn status(Extension(a): Extension<Active>) -> Reply {
    permit(&a, "device.login").await?;
    a.owner.describe()
}

async fn login(
    State(app): State<App>,
    Extension(a): Extension<Active>,
    Json(input): Json<Password>,
) -> Reply {
    let d = permit(&a, "device.login").await?;
    if input.password.is_empty() || input.password.encode_utf16().count() > 128 {
        return Err(Error::Invalid);
    }
    let (epoch, _) = a.owner.current()?;
    let start = Instant::now();
    let client = cloud::client()?;
    app.accounts.unchanged(&a)?;
    let session = a
        .connected(async {
            let reply = client
                .post(format!("{}/api/v1/devices/owner", cloud::site()))
                .bearer_auth(&d.token)
                .json(&json!({"password":input.password}))
                .timeout(Duration::from_secs(20))
                .send()
                .await
                .map_err(|_| Error::Unavailable)?;
            let status = reply.status().as_u16();
            let mut body = cloud::read(reply, 4096).await?;
            match status {
                401 if body["error"] == "invalid_credentials" => {
                    return Err(Error::Rule("账号密码不正确，请重试。"))
                }
                401 => return Err(Error::Revoked),
                429 => return Err(Error::Limited),
                200 if body["device"] == d.id
                    && body["account"] == d.account
                    && body["validForSeconds"] == 1800 => {}
                _ => return Err(Error::Unavailable),
            }
            let Some(Value::String(secret)) = body.get_mut("token").map(Value::take) else {
                return Err(Error::Unavailable);
            };
            let token = Zeroizing::new(secret);
            if !token.strip_prefix("pw1.").is_some_and(|s| {
                s.len() == 43
                    && s.bytes()
                        .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
            }) {
                return Err(Error::Unavailable);
            }
            Ok(Arc::new(Session {
                token,
                expires: start + Duration::from_secs(1795),
            }))
        })
        .await?;
    app.accounts.unchanged(&a)?;
    a.owner.install(epoch, session)?;
    a.owner.describe()
}

async fn revoke(client: &Client, token: &str) {
    let _ = client
        .post(format!("{}/api/auth/logout", cloud::site()))
        .bearer_auth(token)
        .timeout(Duration::from_secs(4))
        .send()
        .await;
}

async fn lock(Extension(a): Extension<Active>) -> Reply {
    let (epoch, old) = a.owner.current()?;
    a.owner.replace(epoch, None)?;
    if let Some(s) = old {
        let _ = a
            .connected(async {
                revoke(&cloud::client()?, &s.token).await;
                Ok(())
            })
            .await;
    }
    Ok(Json(json!({"seconds":0})))
}

// Surface only error identifiers. Do not relay arbitrary upstream payloads or
// headers into the local webview.
fn problem(code: &str) -> Value {
    json!({"ok":false,"code":code})
}
async fn dispatch(a: &Active, d: &Device, operation: Operation) -> Result<Value> {
    let (epoch, current) = a.owner.current()?;
    let Some(session) = current else {
        return Ok(problem("verify_owner"));
    };
    let client = cloud::client()?;
    let (online, workspace) = match cloud::permissions(&client, d).await {
        Ok(x) => x,
        Err(error) => {
            if matches!(error, Error::Revoked) {
                a.owner.clear();
            }
            return Err(error);
        }
    };
    if !operation.permissions && (!online || operation.personal && !workspace) {
        return Ok(problem("workspace_required"));
    }
    if let Some((ref id, version)) = operation.shield {
        if !crate::sync::privacy::shield(a, id.clone(), version, false).await? {
            return Ok(problem("card_privacy_conflict"));
        }
    }
    // A logout, lock, identity change or manual offline transition during
    // the live permissions check cancels the pending write.
    let (active, current) = a.owner.current()?;
    if active != epoch || current.is_none() {
        return Ok(problem("verify_owner"));
    }
    let mut req = client
        .request(
            operation.method,
            format!("{}/api{}", cloud::site(), operation.path),
        )
        .bearer_auth(session.token.as_str())
        .query(&operation.query);
    if let Some(body) = operation.body {
        let encoded = serde_json::to_vec(&body).map_err(|_| Error::Invalid)?;
        if !operation.feedback && encoded.len() > 16 * 1024 * 1024 {
            return Err(Error::Invalid);
        }
        req = req.header("Content-Type", "application/json").body(encoded);
    }
    let reply = req
        .timeout(Duration::from_secs(operation.seconds))
        .send()
        .await
        .map_err(|_| Error::Unavailable)?;
    let status = reply.status().as_u16();
    if !matches!(status, 200 | 201 | 202 | 204) {
        let error = cloud::read(reply, 16384).await.unwrap_or_default();
        let code = error["error"].as_str().unwrap_or("");
        if status == 401 && code != "invalid_credentials" {
            let _ = a.owner.replace(epoch, None);
            return Ok(problem("verify_owner"));
        }
        let fallback = match status {
            403 => "forbidden",
            404 => "not_found",
            409 => "conflict",
            429 => "rate_limited",
            400 | 422 => "invalid_request",
            413 => "too_large",
            _ => "service_unavailable",
        };
        return Ok(problem(
            if !code.is_empty()
                && code.len() <= 80
                && code.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
            {
                code
            } else {
                fallback
            },
        ));
    }
    let mut value = if operation.attachment {
        use base64::{engine::general_purpose::STANDARD, Engine as _};
        if !reply.headers().contains_key("content-disposition") {
            return Ok(problem("not_found"));
        }
        let mut reply = reply;
        const LIMIT: usize = 32 * 1024 * 1024;
        if reply.content_length().is_some_and(|n| n > LIMIT as u64) {
            return Ok(problem("friend_file_large"));
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = reply.chunk().await.map_err(|_| Error::Unavailable)? {
            if bytes.len() + chunk.len() > LIMIT {
                return Ok(problem("friend_file_large"));
            }
            bytes.extend_from_slice(&chunk);
        }
        json!({"bytes":STANDARD.encode(bytes)})
    } else if status == 204 {
        json!({})
    } else {
        cloud::read(
            reply,
            if operation.feedback {
                64 * 1024 * 1024
            } else {
                16 * 1024 * 1024
            },
        )
        .await?
    };
    if let Some((id, version)) = operation.shield {
        if value["locked"] != true || !crate::sync::privacy::shield(a, id, version, true).await? {
            return Ok(problem("card_local_changed"));
        }
    }
    if operation.ends_session {
        // A password reset can return a replacement browser credential.
        // Retire it and ask for a new pairing instead of exposing it.
        if let Some(Value::String(mut token)) = value.get_mut("token").map(Value::take) {
            if token.starts_with("pw1.") {
                revoke(&client, &token).await;
            }
            token.zeroize();
        }
        a.owner.clear();
        return Ok(json!({"ok":true,"data":{"signedOut":true}}));
    }
    if a.owner.current()?.0 != epoch {
        return Ok(problem("verify_owner"));
    }
    // Only an explicitly requested platform API key may be displayed once.
    if !operation.one_time_key {
        if let Some(obj) = value.as_object_mut() {
            obj.remove("token");
        }
    }
    Ok(json!({"ok":true,"data":value}))
}

async fn manage(
    State(app): State<App>,
    Extension(a): Extension<Active>,
    Json(input): Json<Request>,
) -> Reply {
    let d = permit(&a, "device.login").await?;
    let operation = input.resolve(d)?;
    app.accounts.unchanged(&a)?;
    let result = a.connected(dispatch(&a, d, operation)).await;
    app.accounts.unchanged(&a)?;
    Ok(Json(result?))
}

async fn policies(Extension(a): Extension<Active>) -> Reply {
    let result = a
        .connected(async {
            let reply = cloud::client()?
                .request(Method::GET, format!("{}/api/auth/policies", cloud::site()))
                .timeout(Duration::from_secs(15))
                .send()
                .await
                .map_err(|_| Error::Unavailable)?;
            if !reply.status().is_success() {
                return Err(Error::Unavailable);
            }
            cloud::read(reply, 1024 * 1024).await
        })
        .await?;
    Ok(Json(result))
}

pub(super) fn routes() -> Router<App> {
    Router::new()
        .route(
            "/api/online/owner",
            get(status)
                .post(login)
                .delete(lock)
                .layer(DefaultBodyLimit::max(2048)),
        )
        .route(
            "/api/online/manage",
            post(manage).layer(DefaultBodyLimit::max(49 * 1024 * 1024)),
        )
        .route("/api/runtime/policies", get(policies))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_late_login_cannot_unlock_a_closed_session() {
        let owner = Owner::default();
        let (epoch, _) = owner.current().unwrap();
        let grant = Arc::new(Session {
            token: Zeroizing::new(String::new()),
            expires: Instant::now() + Duration::from_secs(4),
        });
        owner.clear();
        assert!(owner.replace(epoch, Some(grant.clone())).is_err());
        owner
            .replace(owner.current().unwrap().0, Some(grant))
            .unwrap();
        assert!(owner.current().unwrap().1.is_some());
        owner.clear();
        assert!(owner.current().unwrap().1.is_none());
        owner
            .replace(
                owner.current().unwrap().0,
                Some(Arc::new(Session {
                    token: Zeroizing::new(String::new()),
                    expires: Instant::now(),
                })),
            )
            .unwrap();
        assert!(owner.current().unwrap().1.is_none());
    }
}
