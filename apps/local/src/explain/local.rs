use super::*;
pub(super) async fn run(input: Input) -> Result<Value> {
    let (port, model) = settings()?;
    infer(input, port, &model).await
}
fn settings() -> Result<(u16, String)> {
    let port = std::env::var("CO_GROWTH_MODEL_PORT")
        .unwrap_or_else(|_| "11434".into())
        .parse::<u16>()
        .map_err(|_| Error::Rule("请检查本机模型端口 CO_GROWTH_MODEL_PORT。"))?;
    let model = std::env::var("CO_GROWTH_MODEL")
        .ok()
        .filter(|s| !s.trim().is_empty() && !s.contains(":cloud") && !s.ends_with("-cloud"))
        .ok_or(Error::Rule(
            "未设置本机模型。请将 CO_GROWTH_MODEL 设为本机已安装的离线模型并重启。",
        ))?;
    Ok((port, model))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CanvasRequest {
    question: String,
    guide: bool,
}

pub async fn canvas(a: &crate::account::Active, request: CanvasRequest) -> Result<Value> {
    {
        let db = a.db.lock().map_err(|_| Error::Storage)?;
        let store = Store::authorized(&db, "personal")?.for_session(a.audience());
        store.require("canvas.workspace")?.require("ai.local")?;
        if request.guide {
            store.require("guide.tasks")?;
        }
    }
    let title = request.question.trim();
    if title.is_empty() || title.chars().count() > 4000 {
        return Err(Error::Invalid);
    }
    let (port, model) = settings()?;
    let instruction = if request.guide {
        "将用户的学习目标拆成三到五个可执行步骤，每行一步，按顺序书写，不要输出其他内容。"
    } else {
        "用用户的语言简明直接地回答当前问题。不使用检索，缺少信息时说明不确定之处。"
    };
    complete(title, port, &model, instruction, title).await
}
async fn infer(input: Input, port: u16, model: &str) -> Result<Value> {
    complete(
        input.title(),
        port,
        model,
        input.instruction(),
        &serde_json::to_string(&input)?,
    )
    .await
}
async fn complete(
    title: &str,
    port: u16,
    model: &str,
    instruction: &str,
    content: &str,
) -> Result<Value> {
    let payload = json!({"model":model,"stream":false,"messages":[
        {"role":"system","content":instruction},
        {"role":"user","content":content}
    ]});
    let url = format!("http://127.0.0.1:{port}/api/chat");
    let response = client()
        .no_proxy()
        .build()
        .map_err(|_| Error::Unavailable)?
        .post(url)
        .json(&payload)
        .send()
        .await
        .map_err(|_| Error::Rule("未能连接本机模型。请检查模型服务与端口，输入已保留。"))?;
    if !response.status().is_success() {
        return Err(Error::Rule(
            "本机模型没有返回内容，请检查模型名称与服务状态。",
        ));
    }
    let result = reply(response).await?;
    card(
        title,
        result["message"]["content"]
            .as_str()
            .ok_or(Error::Unavailable)?,
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    use axum::{routing::post, Json, Router};
    #[tokio::test]
    async fn local_draft_from_loopback_only() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let service = Router::new().route(
            "/api/chat",
            post(|Json(body): Json<Value>| async move {
                assert_eq!(body["model"], "test");
                let v: Value =
                    serde_json::from_str(body["messages"][1]["content"].as_str().unwrap()).unwrap();
                assert_eq!(v, json!({"term":"花瓣","hint":"简单"}));
                Json(json!({"message":{"content":"一朵花中的一瓣。"}}))
            }),
        );
        let server = tokio::spawn(async move { axum::serve(listener, service).await.unwrap() });
        let input = Input {
            intent: None,
            question: None,
            term: "花瓣".into(),
            hint: Some("简单".into()),
            context: None,
        };
        let actual = infer(input, port, "test").await.unwrap();
        assert_eq!(actual, json!({"title":"花瓣","content":"一朵花中的一瓣。"}));
        server.abort();
    }
}
