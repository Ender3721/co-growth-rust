//! Single fixed origin. Redirects never receive an account token.
use super::Device;
use crate::model::{Error, Result};
use reqwest::{Client, Method, Response};
use serde_json::Value;
use std::time::Duration;
const WEBSITE: &str = "https://co-growth.cn";

pub fn site() -> String {
    #[cfg(debug_assertions)]
    if let Some(port) = std::env::var("CO_GROWTH_TEST_PORT")
        .ok()
        .and_then(|v| v.parse::<u16>().ok())
    {
        return format!("http://127.0.0.1:{port}");
    }
    WEBSITE.into()
}
// Only a device confirmation or an explicitly supported web tool may leave
// the local window. All native platforms use the exact same URL allow-list.
#[cfg(any(test, feature = "native", all(windows, feature = "desktop")))]
pub fn allows_external(url: &str) -> bool {
    let site = site();
    if [
        "model-reviews",
        "information",
        "file-reverse-rag",
        "vision",
        "team",
        "settings",
        "developer",
        "cards-background",
    ]
    .iter()
    .any(|tool| url == format!("{site}/#{tool}"))
    {
        return true;
    }
    if url == format!("{site}/downloads/local-windows") {
        return true;
    }
    if let Some(section) = url.strip_prefix(&format!("{site}/#settings/")) {
        return matches!(
            section,
            "account"
                | "profile"
                | "appearance"
                | "guide"
                | "feedback"
                | "api"
                | "sources"
                | "collaboration"
                | "platform"
                | "usage"
                | "contact"
                | "management"
        );
    }
    if let Some(id) = url
        .strip_prefix(&format!("{site}/#team/"))
        .or_else(|| url.strip_prefix(&format!("{site}/#card/")))
    {
        return uuid::Uuid::parse_str(id).is_ok_and(|v| v.to_string() == id);
    }
    let prefix = format!("{site}/#connect-device/");
    url.strip_prefix(&prefix)
        .map(|id| id.strip_suffix("/online").unwrap_or(id))
        .is_some_and(|id| id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit()))
}

pub fn client() -> Result<Client> {
    Client::builder()
        .https_only(site() == WEBSITE)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(65))
        .connect_timeout(Duration::from_secs(5))
        .build()
        .map_err(|_| Error::Unavailable)
}
pub fn scoped(value: &str) -> bool {
    value.strip_prefix("dv1.").is_some_and(|s| {
        s.len() == 43
            && s.bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
    })
}
pub async fn read(mut reply: Response, max: usize) -> Result<Value> {
    let mut bytes = Vec::new();
    while let Some(chunk) = reply.chunk().await.map_err(|_| Error::Unavailable)? {
        if bytes.len() + chunk.len() > max {
            return Err(Error::Rule("这项内容过大，请在网页端查看。"));
        }
        bytes.extend(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| Error::Unavailable)
}
pub async fn current(client: &Client, d: &Device) -> Result<bool> {
    Ok(permissions(client, d).await?.0)
}

pub async fn permissions(client: &Client, d: &Device) -> Result<(bool, bool)> {
    let identity = request(client, Some(d), Method::GET, "/current", None).await?;
    if identity["account"] != d.account
        || identity["id"] != d.id
        || identity["personal"] != d.personal
    {
        return Err(Error::Revoked);
    }
    Ok((
        identity["online"] == true,
        d.personal && identity["online"] == true && identity["workspace"] == true,
    ))
}

pub async fn request(
    client: &Client,
    device: Option<&Device>,
    method: Method,
    endpoint: &str,
    data: Option<&Value>,
) -> Result<Value> {
    let mut req = client.request(method, format!("{}/api/v1/devices{endpoint}", site()));
    if let Some(account) = device {
        if !scoped(&account.token) {
            return Err(Error::Revoked);
        }
        req = req.bearer_auth(&account.token);
    }
    if let Some(input) = data {
        req = req.json(input);
    }
    if !endpoint.starts_with("/sync") {
        req = req.timeout(Duration::from_secs(12));
    }
    let reply = req.send().await.map_err(|_| Error::Unavailable)?;
    match reply.status().as_u16() {
        200 | 201 => {
            read(
                reply,
                if endpoint.starts_with("/sync") {
                    64 * 1024 * 1024
                } else {
                    32768
                },
            )
            .await
        }
        401 => Err(Error::Revoked),
        403 => Err(Error::Rule("云端未允许读取或写入这项内容。")),
        404 => Err(Error::Missing),
        409 => Err(Error::Conflict),
        410 => Err(Error::Rule("登录已取消或过期，请重新发起。")),
        429 => Err(Error::Limited),
        400 | 413 | 422 => Err(Error::Rule("这项内容无法同步，已保留本机版本。")),
        _ => Err(Error::Unavailable),
    }
}
#[test]
fn only_device_credentials() {
    let opaque = "A".repeat(43);
    assert!(scoped(&format!("dv1.{opaque}")));
    for bad in ["pw1.", "ex1.", "ag1.", "sk-"] {
        assert!(!scoped(&format!("{bad}{opaque}")));
    }
}
