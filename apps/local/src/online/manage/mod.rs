//! Manage an account through its approved, revocable device login. The
//! renderer only sends named operations and never sees the credential.
mod operations;
use super::{
    cloud, get, json, permit, post, Active, App, Device, Error, Extension, Json, Reply, Result,
    Router, State, Value,
};
use axum::extract::DefaultBodyLimit;
use operations::{Operation, Request};
use reqwest::{Client, Method};
use std::time::Duration;
use zeroize::Zeroize;

async fn revoke(client: &Client, token: &str) {
    let _ = client
        .post(format!("{}/api/auth/logout", cloud::site()))
        .bearer_auth(token)
        .timeout(Duration::from_secs(4))
        .send()
        .await;
}

// Surface only error identifiers. Do not relay arbitrary upstream payloads or
// headers into the local webview.
fn problem(code: &str) -> Value {
    json!({"ok":false,"code":code})
}
async fn dispatch(a: &Active, d: &Device, operation: Operation) -> Result<Value> {
    let grant = operation
        .path
        .strip_prefix("/settings/modules/")
        .map(|role| a.panels.clear().map(|id| (role, id)))
        .transpose()?;
    let client = cloud::client()?;
    let (online, workspace) = cloud::permissions(&client, d).await?;
    if !operation.permissions && (!online || operation.personal && !workspace) {
        return Ok(problem("workspace_required"));
    }
    if let Some((ref id, version)) = operation.shield {
        if !crate::sync::privacy::shield(a, id.clone(), version, false).await? {
            return Ok(problem("card_privacy_conflict"));
        }
    }
    // Account changes and offline transitions cancel this future through
    // Active::connected. The server independently checks the device at use.
    let mut req = client
        .request(
            operation.method,
            format!("{}/api{}", cloud::site(), operation.path),
        )
        .bearer_auth(&d.token)
        .header("X-CoGrowth-Account", "1")
        .query(&operation.query);
    #[cfg(feature = "embedded")]
    if grant.is_some() {
        req = req.header("X-CoGrowth-Panels", env!("CARGO_PKG_VERSION"));
    }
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
            return Err(Error::Revoked);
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
            if operation.path == "/trace-bundles/preview" {
                104 * 1024 * 1024
            } else if operation.feedback
                || operation.path == "/traces/preview"
                || (operation.path.starts_with("/trace-bundles/")
                    && operation.path.contains("/items/")
                    && !operation.path.ends_with("/import"))
            {
                64 * 1024 * 1024
            } else {
                16 * 1024 * 1024
            },
        )
        .await?
    };
    if let Some((role, id)) = grant {
        if !a.panels.allow(id, role, &mut value)? {
            return Ok(problem("desktop_panels_unavailable"));
        }
    }
    if operation.path.starts_with("/v1/devices/online/") && value["online"] == false {
        a.panels.clear()?;
    }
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
        return Ok(json!({"ok":true,"data":{"signedOut":true}}));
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
            "/api/online/manage",
            post(manage).layer(DefaultBodyLimit::max(49 * 1024 * 1024)),
        )
        .route("/api/runtime/policies", get(policies))
}
