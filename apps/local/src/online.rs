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
    let result = a.connected(cloud::permissions(&cloud::client()?, d)).await;
    app.accounts.unchanged(&a)?;
    let (online, workspace) = result?;
    Ok(Json(
        json!({"online":online,"workspace":workspace,"url":format!("{}/#connect-device/{}/online",cloud::site(),d.id)}),
    ))
}

// Store one revocable choice per pairing. It never contains questions, pictures or credentials.
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Consent {
    model: Option<String>,
}

async fn consent(Extension(a): Extension<Active>) -> Reply {
    question_consent(a, None).await
}

async fn change_consent(Extension(a): Extension<Active>, Json(change): Json<Consent>) -> Reply {
    question_consent(a, Some(change)).await
}

async fn question_consent(a: Active, change: Option<Consent>) -> Reply {
    let d = permit(&a, "knowledge.qa").await?;
    let key = format!("{}:{}", d.account, d.id);
    a.run(move|db|{
        if let Some(value)=change {
            match value.model {
                Some(model) if !model.trim().is_empty()&&model.encode_utf16().count()<=120=>{
                    db.execute("INSERT INTO progress(space,kind,id,version,data)
                      VALUES ('personal','qa_consent',?1,1,?2)
                      ON CONFLICT(space,kind,id) DO UPDATE SET version=version+1,data=excluded.data",
                      [&key,&model])?;
                }
                None=>{
                    db.execute("DELETE FROM progress WHERE space='personal' AND kind='qa_consent' AND id=?1",[&key])?;
                }
                _=>return Err(Error::Invalid)
            }
        }
        let model:Option<String>=db.query_row("SELECT MAX(data) FROM progress WHERE space='personal'
            AND kind='qa_consent' AND id=?1",[key],|r|r.get(0))?;
        Ok(json!({"model":model}))
    }).await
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
        let limit = if call.path.starts_with("/knowledge-qa/history/") {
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
        "chat_image_model_unsupported" => Error::Rule("当前模型不支持图片，请更换模型或移除图片。"),
        "chat_image_ai_unavailable" => Error::Rule("当前图片模型不可用，已保留附件。"),
        "device_workspace_required" => Error::Rule("请先在官网允许这台设备操作个人空间。"),
        "plan_version_conflict" | "plan_not_found" => Error::Conflict,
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
        .route("/api/runtime/windows-release", get(release))
        .route("/api/session/online", get(access))
        .route("/api/runtime/qa-consent", get(consent).post(change_consent))
        .route("/api/online", post(perform))
}
