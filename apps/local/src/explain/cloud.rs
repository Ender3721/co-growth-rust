use super::*;
// Only the Co-Growth credential goes to the hosted gateway. Provider keys
// never belong to the local client or this repository.
const ENDPOINT: &str = "https://co-growth.cn/api/v1/explain";
pub(super) async fn run(input: Input) -> Result<Value> {
    let token = std::env::var("CO_GROWTH_CLOUD_TOKEN")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .ok_or(Error::Rule(
            "尚未设置 Co-Growth 云端凭据。可切回本机模型，输入会保留。",
        ))?;
    let response = client()
        .https_only(true)
        .build()
        .map_err(|_| Error::Unavailable)?
        .post(ENDPOINT)
        .bearer_auth(token)
        .header("Idempotency-Key", uuid::Uuid::new_v4().to_string())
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
