use super::*;
use crate::http::App;
use axum::{
    extract::State,
    routing::{get, post},
    Extension, Json, Router,
};
use reqwest::Method;
type Reply = Result<Json<Value>>;
pub(super) async fn allow_login(a: &Active) -> Result<()> {
    let _ = a
        .run(|db| {
            db::Store::authorized(db, "personal")?.require("device.login")?;
            Ok(Value::Null)
        })
        .await?;
    Ok(())
}

async fn status(State(app): State<App>, Extension(a): Extension<Active>) -> Reply {
    if a.device.as_ref().is_some_and(|d| !d.valid()) {
        let _guard = app.accounts.transfers.lock().await;
        return app.accounts.switch(&a, None).map(Json);
    }
    Ok(Json(a.identity()))
}
async fn start(State(app): State<App>, Extension(a): Extension<Active>) -> Reply {
    let mut pending = app.accounts.pending.lock().await;
    app.accounts.unchanged(&a)?;
    if a.device.is_some() {
        return Err(Error::Rule("请先退出当前账号。"));
    }
    allow_login(&a).await?;
    let platform = if cfg!(windows) {
        "Windows"
    } else if cfg!(target_os = "android") {
        "Android"
    } else if cfg!(target_os = "ios") {
        "iOS"
    } else if cfg!(target_os = "macos") {
        "macOS"
    } else {
        "Linux"
    };
    let body = json!({"platform":platform,"online":true});
    let value =
        cloud::request(&cloud::client()?, None, Method::POST, "/start", Some(&body)).await?;
    let text = |k: &str| {
        value[k]
            .as_str()
            .map(String::from)
            .ok_or(Error::Unavailable)
    };
    let id = text("id")?;
    let proof = text("proof")?;
    let code = text("code")?;
    if id.len() != 32
        || !id.bytes().all(|c| c.is_ascii_hexdigit())
        || proof.len() != 43
        || code.len() != 9
    {
        return Err(Error::Unavailable);
    }
    let interval = value["interval"].as_u64().unwrap_or(5).clamp(2, 60);
    let expires = value["expires"]
        .as_u64()
        .unwrap_or(now() + 300000)
        .min(now() + 300000);
    let url = format!("{}/#connect-device/{id}", cloud::site());
    *pending = Some(Pending {
        id,
        code: code.clone(),
        expected: None,
        owner: None,
        proof,
        expires,
        next: now() + interval * 1000,
        interval,
    });
    Ok(Json(
        json!({"url":url,"code":code,"expires":expires,"interval":interval}),
    ))
}
async fn cancel(State(app): State<App>, Extension(a): Extension<Active>) -> Reply {
    let mut p = app.accounts.pending.lock().await;
    app.accounts.unchanged(&a)?;
    *p = None;
    Ok(Json(json!({"cancelled":true})))
}
async fn poll(State(app): State<App>, Extension(a): Extension<Active>) -> Reply {
    let mut slot = app.accounts.pending.lock().await;
    app.accounts.unchanged(&a)?;
    allow_login(&a).await?;
    let p = slot
        .as_mut()
        .filter(|p| p.expires > now())
        .ok_or(Error::Rule("登录已过期，请重新发起。"))?;
    let waiting = |n| Ok(Json(json!({"pending":true,"interval":n})));
    if p.next > now() {
        return waiting((p.next.saturating_sub(now())).div_ceil(1000).max(1));
    }
    p.next = now() + p.interval * 1000;
    let body = json!({"id":p.id,"proof":p.proof});
    let result = match cloud::request(
        &cloud::client()?,
        None,
        Method::POST,
        "/exchange",
        Some(&body),
    )
    .await
    {
        Ok(r) => r,
        Err(Error::Limited) => {
            p.interval = (p.interval + 5).min(60);
            p.next = now() + p.interval * 1000;
            return waiting(p.interval);
        }
        Err(e) => return Err(e),
    };
    if result["pending"] == true {
        return waiting(p.interval);
    }
    let device: Device = serde_json::from_value(result)?;
    if device.id != p.id || !device.valid() {
        return Err(Error::Invalid);
    }
    if p.expected.as_ref().is_some_and(|id| id != &device.account) {
        *slot = None;
        return Err(Error::Forbidden);
    }
    let owner = p.owner.take();
    *slot = None;
    let _transfer = app.accounts.transfers.lock().await;
    app.accounts
        .switch_with_owner(&a, Some(device), owner)
        .map(Json)
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NetworkMode {
    offline: bool,
}
async fn network(
    State(app): State<App>,
    Extension(a): Extension<Active>,
    Json(mode): Json<NetworkMode>,
) -> Reply {
    app.accounts.set_offline(&a, mode.offline).map(Json)
}
async fn logout(State(app): State<App>, Extension(a): Extension<Active>) -> Reply {
    let _transfer = app.accounts.transfers.lock().await;
    app.accounts.unchanged(&a)?;
    let mut state = app.accounts.switch(&a, None)?;
    let revoked = if let Some(d) = &a.device {
        matches!(
            a.connected(cloud::request(
                &cloud::client()?,
                Some(d),
                Method::DELETE,
                "/current",
                None
            ))
            .await,
            Ok(_) | Err(Error::Revoked)
        )
    } else {
        true
    };
    state["revoked"] = json!(revoked);
    Ok(Json(state))
}
pub fn routes() -> Router<App> {
    Router::new()
        .route("/api/session", get(status))
        .route("/api/session/login", post(start))
        .route(
            "/api/session/confirm",
            post(sign_in::confirm).layer(axum::extract::DefaultBodyLimit::max(8192)),
        )
        .route("/api/session/cancel", post(cancel))
        .route("/api/session/poll", post(poll))
        .route("/api/session/network", post(network))
        .route("/api/session/logout", post(logout))
        .route("/api/session/sync", post(crate::sync::synchronize))
        .route(
            "/api/session/sync/target",
            get(crate::sync::projects::target),
        )
        .route(
            "/api/session/sync/progress",
            get(crate::sync::progress_snapshot),
        )
}
