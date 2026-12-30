//! Cloud operations are authorized twice. The local graph must have a live
//! path to the account, then the service checks the owner grant on each call.
mod command;
use crate::account::{cloud, Active, Device};
use crate::db::Store;
use crate::http::App;
use crate::model::{Error, Result};
use axum::{
    extract::State,
    routing::{get, post},
    Extension, Json, Router,
};
use command::{Call, Command};
use serde_json::{json, Value};
use std::time::Duration;

type Reply = Result<Json<Value>>;

async fn permit<'a>(a: &'a Active, module: &'static str) -> Result<&'a Device> {
    let d = a
        .device
        .as_ref()
        .filter(|device| device.valid())
        .ok_or(Error::Revoked)?;
    let audience = a.audience();
    let _ = a
        .run(move |db| {
            let store = Store::authorized(db, "personal")?.for_session(audience);
            store.require("online.gateway")?.require(module)?;
            Ok(Value::Null)
        })
        .await?;
    Ok(d)
}

async fn access(State(app): State<App>, Extension(a): Extension<Active>) -> Reply {
    let d = permit(&a, "device.login").await?;
    app.accounts.unchanged(&a)?;
    let result = a.connected(cloud::current(&cloud::client()?, d)).await;
    app.accounts.unchanged(&a)?;
    Ok(Json(
        json!({"online":result?,"url":format!("{}/#connect-device/{}/online",cloud::site(),d.id)}),
    ))
}

async fn send(d: &Device, call: Call) -> Result<Value> {
    let client = cloud::client()?;
    let mut request = client
        .request(call.method, format!("{}/api{}", cloud::site(), call.path))
        .query(&call.query)
        .bearer_auth(&d.token);
    if let Some(body) = call.body {
        request = request.json(&body);
    }
    let timeout = if call.path == "/knowledge-qa" {
        240
    } else if call.path.ends_with("/import") {
        90
    } else {
        25
    };
    let reply = request
        .timeout(Duration::from_secs(timeout))
        .send()
        .await
        .map_err(|_| Error::Unavailable)?;
    let status = reply.status().as_u16();
    if matches!(status, 200 | 201) {
        return cloud::read(reply, 8 * 1024 * 1024).await;
    }
    if status == 401 {
        return Err(Error::Revoked);
    }
    let body = cloud::read(reply, 16384).await.unwrap_or_default();
    Err(match body["error"].as_str().unwrap_or("") {
        "device_online_required" => Error::OnlineConsent,
        "friend_code_not_found" => Error::Rule("没有找到这个好友码，请检查后重试。"),
        "friend_self" => Error::Rule("不能添加自己为好友。"),
        "friend_request_cooldown" => Error::Rule("最近已发送过申请，请稍后再试。"),
        "friend_incoming_request" => Error::Rule("对方已发来好友申请，请刷新后查看。"),
        "recycle_restore_conflict" => Error::Rule("同名记录已存在，请在网页端检查。"),
        "storage_quota_exceeded" => Error::Rule("云端剩余空间不足。"),
        "trace_import_changed" => Error::Rule("分享已更新，请刷新广场后重新保存。"),
        "trace_import_deleted" => Error::Rule("副本已删除，请到个人空间的回收空间查看。"),
        "trace_personal_required" => Error::Rule("请开启个人空间同步后再保存。"),
        "canvas_limit_exceeded" => Error::Rule("个人画布数量已达上限，未保存副本。"),
        "monthly_linked_graphs_limit_exceeded" => {
            Error::Rule("本月联图创建额度已用完，未保存副本。")
        }
        "monthly_cards_limit_exceeded" => Error::Rule("本月卡片创建额度已用完，未保存副本。"),
        code if code.contains("daily_quota") => Error::Rule("今天的问答额度已用完。"),
        _ => match status {
            403 => Error::Rule("当前账号没有这项操作的权限。"),
            404 => Error::Rule("此内容已失效，请刷新后重试。"),
            409 => Error::Rule("内容已更新，请刷新后重试。"),
            429 => Error::Limited,
            400..=499 => Error::Rule("未能完成操作，请检查输入。"),
            _ => Error::Rule("云端服务暂时无法处理，请稍后再试。"),
        },
    })
}
async fn perform(
    State(app): State<App>,
    Extension(a): Extension<Active>,
    Json(input): Json<Command>,
) -> Reply {
    let call = input.call()?;
    let d = permit(&a, call.module).await?;
    if call.path.ends_with("/import") && !d.personal {
        return Err(Error::Rule("请开启个人空间同步后再保存。"));
    }
    app.accounts.unchanged(&a)?;
    let result = a.connected(send(d, call)).await;
    app.accounts.unchanged(&a)?;
    Ok(Json(result?))
}
pub fn routes() -> Router<App> {
    Router::new()
        .route("/api/session/online", get(access))
        .route("/api/online", post(perform))
}
