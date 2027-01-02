//! Cloud operations are authorized twice. The local graph must have a live
//! path to the account, then the service checks the login and its scope on each call.
mod command;
mod manage;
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
    let result = a.connected(cloud::permissions(&cloud::client()?, d)).await;
    app.accounts.unchanged(&a)?;
    let (online, workspace) = result?;
    Ok(Json(json!({"online":online,"workspace":workspace})))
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
        let limit = if call.path.starts_with("/friends/") && call.path.ends_with("/items/0") {
            // The largest card or graph snapshot plus its response envelope.
            17
        } else if call.path.starts_with("/traces/") && !call.path.ends_with("/import") {
            // Full moderated snapshots may include up to 60 MiB of canvas media.
            64
        } else if call.path.starts_with("/knowledge-qa/history/") {
            10
        } else {
            8
        };
        return cloud::read(reply, limit * 1024 * 1024).await;
    }
    if status == 401 {
        return Err(Error::Revoked);
    }
    let body = cloud::read(reply, 16384).await.unwrap_or_default();
    Err(match body["error"].as_str().unwrap_or("") {
        "所选材料包含已删除、隐私锁定或不可用于私人提问的卡片，请重新选择"
        | "所选卡牌包已删除或无权访问" => {
            Error::Rule("所选资料已锁定、删除或不可访问。请移除相关卡片或卡片包后再提问。")
        }
        "请至少选择一张材料卡片，或选择非空卡牌包" => {
            Error::Rule("请选择至少一张可用卡片或非空卡片包。")
        }
        "材料超过100张，请缩小所选卡片或卡牌包范围" => {
            Error::Rule("所选资料超过 100 张，请减少选择。")
        }
        "所选背景和资料正文超过12万字符，请减少选择"
        | "材料正文超过12万字符，请减少选择或拆分提问；本次未截断材料" => {
            Error::Rule("所选资料超过 12 万字符，请减少选择。")
        }
        "所选搜索 API 已删除或无权访问" => {
            Error::Rule("所选搜索 API 已删除或无权访问。")
        }
        "qa_consent_revoked" => Error::Rule("账号已撤回发送同意，请重新选择。"),
        "chat_image_model_unsupported" => Error::Rule("当前模型不支持图片，请更换模型或移除图片。"),
        "chat_image_ai_unavailable" => Error::Rule("当前图片模型不可用，已保留附件。"),
        "device_workspace_required" => Error::Rule("请在本机联网权限中允许操作个人空间。"),
        "plan_version_conflict" | "plan_not_found" => Error::Conflict,
        "device_online_required" => Error::OnlineConsent,
        "friend_code_not_found" => Error::Rule("没有找到这个好友码，请检查后重试。"),
        "friend_item_invalid" => Error::Rule("这项内容无法发送，请移除后重新选择。"),
        "friend_file_invalid" => Error::Rule("文件无效或过大，请重新选择。"),
        "friend_not_accepted" | "friend_changed" => Error::Rule("好友关系已变化，请刷新后重试。"),
        "trace_source_unavailable" => Error::Rule("原内容已删除、上锁或不属于你的个人空间。"),
        "trace_no_public_content" => Error::Rule("画布中没有可分享的节点。"),
        "trace_attachment_unavailable" => Error::Rule("部分附件无法读取，请在原内容中检查后重试。"),
        "trace_canvas_too_large" => Error::Rule("画布内容及附件超过 60 MB，请精简后分享。"),
        "trace_post_too_large" => Error::Rule("内容及附件超过 16 MB，请精简后分享。"),
        "friend_self" => Error::Rule("不能添加自己为好友。"),
        "friend_request_cooldown" => Error::Rule("最近已发送过申请，请稍后再试。"),
        "friend_incoming_request" => Error::Rule("对方已发来好友申请，请刷新后查看。"),
        "recycle_restore_conflict" => Error::Rule("同名记录已存在，请核对当前空间的内容。"),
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
// A manual public update check. No device token, account information or machine identifier is sent.
async fn release(Extension(a): Extension<Active>) -> Reply {
    let current = a
        .connected(async {
            let reply = cloud::client()?
                .get(format!("{}/api/local-windows/release", cloud::site()))
                .send()
                .await
                .map_err(|_| Error::Unavailable)?;
            if !reply.status().is_success() {
                return Err(Error::Unavailable);
            }
            cloud::read(reply, 1024).await
        })
        .await?;
    Ok(Json(current))
}

pub fn routes() -> Router<App> {
    Router::new()
        .merge(manage::routes())
        .route("/api/runtime/windows-release", get(release))
        .route("/api/session/online", get(access))
        .route("/api/online", post(perform))
}
