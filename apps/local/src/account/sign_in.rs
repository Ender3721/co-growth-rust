//! Optional in-window confirmation of the same pending device request.
//! Account credentials never cross back into the local application page.
//! A browser confirmation continues to work on the existing exchange path.
use super::*;
use crate::http::App;
use axum::{extract::State, Extension, Json};
use reqwest::Client;
use std::time::{Duration, Instant};
use zeroize::{Zeroize, Zeroizing};

#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
enum Action {
    Login,
    Register,
    Verify,
    Resend,
    ResetCode,
    Reset,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Input {
    action: Action,
    pair: String,
    email: String,
    #[serde(default)]
    password: String,
    #[serde(default)]
    code: String,
    name: Option<String>,
    referral: Option<String>,
    terms: Option<String>,
    privacy: Option<String>,
    #[serde(default)]
    cross_border: bool,
    #[serde(default)]
    offline: bool,
    #[serde(default)]
    personal: bool,
    #[serde(default)]
    online: bool,
    #[serde(default)]
    workspace: bool,
    #[serde(default)]
    manage: bool,
}
impl Drop for Input {
    fn drop(&mut self) {
        self.password.zeroize();
        self.code.zeroize();
    }
}

fn error(code: &str) -> &'static str {
    match code {
        "invalid_credentials" => "invalid_credentials",
        "email_verification_required" => "email_verification_required",
        "email_unavailable" => "email_unavailable",
        "password_reset_invalid" => "password_reset_invalid",
        "password_reset_unavailable" => "password_reset_unavailable",
        "email_verification_invalid" => "email_verification_invalid",
        "policy_consent_outdated" | "policy_consent_required" => "policy_consent_outdated",
        "slow_down" | "rate_limited" => "rate_limited",
        _ => "invalid_request",
    }
}
async fn send(
    client: &Client,
    route: &str,
    auth: Option<&str>,
    value: &Value,
) -> Result<(u16, Value)> {
    let mut req = client
        .post(format!("{}/api/{}", cloud::site(), route))
        .timeout(Duration::from_secs(22))
        .json(value);
    if let Some(token) = auth {
        req = req.bearer_auth(token);
    }
    let reply = req.send().await.map_err(|_| Error::Unavailable)?;
    let status = reply.status().as_u16();
    if status == 429 {
        return Err(Error::Limited);
    }
    Ok((status, cloud::read(reply, 65536).await?))
}
fn take_secret(v: &mut Value) -> Result<Zeroizing<String>> {
    let Some(Value::String(token)) = v.get_mut("token").map(Value::take) else {
        return Err(Error::Unavailable);
    };
    let token = Zeroizing::new(token);
    if !token.strip_prefix("pw1.").is_some_and(|x| {
        x.len() == 43
            && x.bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
    }) {
        return Err(Error::Unavailable);
    }
    Ok(token)
}
async fn temporary(client: &Client, parent: &str, id: &str) -> Result<Arc<crate::online::Owner>> {
    let start = Instant::now();
    let (status, mut value) = send(
        client,
        "auth/client-session",
        Some(parent),
        &json!({"temporary":true}),
    )
    .await?;
    if status != 200 {
        return Err(Error::Unavailable);
    }
    let token = take_secret(&mut value)?;
    if value["user"]["id"] != id || value["validForSeconds"] != 1800 {
        let _ = send(client, "auth/logout", Some(&token), &json!({})).await;
        return Err(Error::Unavailable);
    }
    crate::online::Owner::temporary(token, start)
}
fn request(input: &Input) -> Result<(&'static str, Value)> {
    let mut body = json!({"email":input.email.trim()});
    if input.email.trim().is_empty() || input.email.len() > 254 {
        return Err(Error::Invalid);
    }
    if matches!(
        input.action,
        Action::Login | Action::Register | Action::Reset
    ) {
        if input.password.is_empty() || input.password.encode_utf16().count() > 128 {
            return Err(Error::Invalid);
        }
        body["password"] = json!(input.password);
    }
    if matches!(input.action, Action::Verify | Action::Reset) {
        if input.code.len() != 6 || !input.code.bytes().all(|b| b.is_ascii_digit()) {
            return Err(Error::Invalid);
        }
        body["code"] = json!(input.code);
    }
    if matches!(input.action, Action::Login | Action::Register) {
        if !input.offline
            || input.workspace && (!input.online || !input.personal)
            || input.manage && !input.online
        {
            return Err(Error::Invalid);
        }
        let terms = input
            .terms
            .as_deref()
            .filter(|v| !v.is_empty())
            .ok_or(Error::Invalid)?;
        let privacy = input
            .privacy
            .as_deref()
            .filter(|v| !v.is_empty())
            .ok_or(Error::Invalid)?;
        body["accepted_terms"] = json!(true);
        body["accepted_privacy"] = json!(true);
        body["terms_version"] = json!(terms);
        body["privacy_version"] = json!(privacy);
        if input.cross_border {
            body["accepted_cross_border"] = json!(true);
            body["cross_border_version"] = json!(privacy);
        }
    }
    let path = match input.action {
        Action::Login => "auth/login",
        Action::Register => {
            if let Some(name) = input.name.as_deref().filter(|v| !v.trim().is_empty()) {
                body["display_name"] = json!(name.trim())
            }
            if let Some(code) = input.referral.as_deref().filter(|v| !v.trim().is_empty()) {
                body["referral_code"] = json!(code.trim())
            }
            "auth/register"
        }
        Action::Resend => "auth/email-verification/request",
        Action::Verify => "auth/email-verification/confirm",
        Action::ResetCode => "auth/password-reset/request",
        Action::Reset => "auth/password-reset/confirm",
    };
    Ok((path, body))
}

pub(super) async fn confirm(
    State(app): State<App>,
    Extension(a): Extension<Active>,
    Json(input): Json<Input>,
) -> Result<Json<Value>> {
    let mut slot = app.accounts.pending.lock().await;
    app.accounts.unchanged(&a)?;
    if a.device.is_some() {
        return Err(Error::Forbidden);
    }
    routes::allow_login(&a).await?;
    let pending = slot
        .as_mut()
        .filter(|p| p.code == input.pair && p.expires > now() && p.expected.is_none())
        .ok_or(Error::Rule("登录已过期，请重新发起。"))?;
    let client = cloud::client()?;
    let (path, mut payload) = request(&input)?;
    let response = send(&client, path, None, &payload).await;
    for k in ["password", "code"] {
        if let Some(Value::String(s)) = payload.get_mut(k) {
            s.zeroize();
        }
    }
    let (status, mut value) = response?;
    if !matches!(status, 200..=202) {
        let code = error(value["error"].as_str().unwrap_or(""));
        return Ok(Json(json!({"ok":false,"code":code})));
    }
    if !matches!(input.action, Action::Login | Action::Register) {
        return Ok(Json(json!({"ok":true})));
    }
    if value["email_verification_required"] == true {
        return Ok(Json(json!({"ok":true,"verify":true})));
    }
    let token = take_secret(&mut value)?;
    let account = value["user"]["id"]
        .as_str()
        .filter(|id| uuid::Uuid::parse_str(id).is_ok())
        .ok_or(Error::Unavailable)?;
    app.accounts.unchanged(&a)?;
    // Only this process supplies the server's pending device id and code.
    // Never let the form authorize a different machine or pass its own path.
    let decision = json!({"id":pending.id,"code":pending.code,"allow":true,"offline":true,
      "personal":input.personal,"online":input.online,"workspace":input.workspace});
    let (status, answer) = send(&client, "v1/devices/decision", Some(&token), &decision).await?;
    if status != 200 || answer["approved"] != true {
        let _ = send(&client, "auth/logout", Some(&token), &json!({})).await;
        return Err(Error::Rule("确认码已失效或已使用，请重新登录。"));
    }
    pending.expected = Some(account.to_owned());
    if input.manage {
        // The grant is optional. A missing grant must not invalidate the
        // approved device. The user can always confirm again in settings.
        pending.owner = temporary(&client, &token, account).await.ok();
    }
    Ok(Json(json!({"ok":true,"approved":true})))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn approval_requires_the_current_terms_and_consistent_scope() {
        let mut body = json!({"action":"login","pair":"ABCD-1234","email":"test@example.invalid","password":"test","terms":"t","privacy":"p"});
        let parse = |v: &Value| {
            serde_json::from_value::<Input>(v.clone())
                .ok()
                .and_then(|i| request(&i).ok())
        };
        assert!(parse(&body).is_none());
        body["offline"] = json!(true);
        assert_eq!(parse(&body).unwrap().0, "auth/login");
        body["workspace"] = json!(true);
        assert!(parse(&body).is_none());
        body["personal"] = json!(true);
        body["online"] = json!(true);
        assert_eq!(parse(&body).unwrap().1["privacy_version"], "p");
        body["id"] = json!("some-other-device");
        assert!(parse(&body).is_none());
        assert!(take_secret(&mut json!([])).is_err());
    }
}
