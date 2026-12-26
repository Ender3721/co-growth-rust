use super::*;
// Only the Co-Growth credential goes to the hosted gateway. Provider keys
// never belong to the local client or this repository.
const ENDPOINT: &str = "https://co-growth.cn/api/v1/explain";
#[test]
fn cannot_forward_account_login_or_provider_key() {
    let opaque = "a".repeat(43);
    assert!(scoped(&format!("ex1.{opaque}")));
    assert!(!scoped(&format!("pw1.{opaque}")));
    assert!(!scoped(&format!("sk-{opaque}")));
    assert!(!scoped("ex1.short"));
}
fn scoped(value: &str) -> bool {
    value.strip_prefix("ex1.").is_some_and(|s| {
        s.len() == 43
            && s.bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
    })
}
pub(super) async fn run(input: Input, key: &str) -> Result<Value> {
    let token = std::env::var("CO_GROWTH_CLOUD_TOKEN")
        .ok()
        .filter(|s|scoped(s))
        .ok_or(Error::Rule(
            "请在 Co-Growth 账号的基础设置中创建解词凭据，再设置 CO_GROWTH_CLOUD_TOKEN。输入已保留。",
        ))?;
    let response = client()
        .https_only(true)
        .build()
        .map_err(|_| Error::Unavailable)?
        .post(ENDPOINT)
        .bearer_auth(token)
        .header("Idempotency-Key", key)
        .json(&input)
        .send()
        .await
        .map_err(|_| Error::Unavailable)?;
    match response.status().as_u16() {
        200 => {}
        401 | 403 => return Err(Error::Rule("云端凭据无效或缺少解词权限。")),
        429 => return Err(Error::Rule("云端请求过多或额度不足，稍后可重试。")),
        _ => return Err(Error::Unavailable),
    }
    let data = reply(response).await?;
    card(
        data["title"].as_str().unwrap_or(&input.term),
        data["content"].as_str().ok_or(Error::Unavailable)?,
    )
}
