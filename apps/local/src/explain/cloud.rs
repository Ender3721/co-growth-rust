use super::*;
use crate::account::{cloud, Device};

pub(super) async fn run(device: Option<&Device>, input: Input, key: &str) -> Result<Value> {
    let device = device.filter(|d| d.valid()).ok_or(Error::Rule(
        "请在基础设置里登录本地版后再使用云端解词，或切换到本机模型。输入已保留。",
    ))?;
    let response = cloud::client()?
        .post(format!("{}/api/v1/explain", cloud::site()))
        .bearer_auth(&device.token)
        .header("Idempotency-Key", key)
        .json(&input)
        .send()
        .await
        .map_err(|_| Error::Unavailable)?;
    match response.status().as_u16() {
        200 => {}
        401 => return Err(Error::Revoked),
        403 => return Err(Error::Rule("当前账号无权使用云端解词。")),
        429 => return Err(Error::Rule("云端请求过多或额度不足，稍后可重试。")),
        _ => return Err(Error::Unavailable),
    }
    let data = reply(response).await?;
    card(
        data["title"].as_str().unwrap_or(input.title()),
        data["content"].as_str().ok_or(Error::Unavailable)?,
    )
}
