//! Model providers yield text only. Persisting a card is a separate user action.
mod cloud;
mod local;
pub(crate) mod personal;
use crate::{db::Store, model::*};
pub use local::{canvas, CanvasRequest};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::Duration;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Input {
    term: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    context: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    hint: Option<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Request {
    provider: String,
    key: String,
    revision: Option<String>,
    #[serde(default)]
    allow_outbound: bool,
    input: Input,
}

fn allowed(s: &Store, request: &Request) -> Result<()> {
    s.require("ai.explain")?;
    let report = s.resolution()?;
    if report.provider("model") != Some(&request.provider) {
        return Err(Error::Conflict);
    }
    if (request.provider == "ai.personal") != request.revision.is_some() {
        return Err(Error::Invalid);
    }
    if matches!(request.provider.as_str(), "ai.hosted" | "ai.personal") && !request.allow_outbound {
        return Err(Error::Rule("请确认只发送这次选中的内容。"));
    }
    let i = &request.input;
    if uuid::Uuid::parse_str(&request.key).is_err()
        || i.term.trim().is_empty()
        || i.term.encode_utf16().count() > 500
        || i.context
            .as_deref()
            .is_some_and(|v| v.encode_utf16().count() > 4000)
        || i.hint
            .as_deref()
            .is_some_and(|v| v.encode_utf16().count() > 500)
    {
        return Err(Error::Invalid);
    }
    Ok(())
}
async fn reply(mut response: reqwest::Response) -> Result<Value> {
    let mut bytes = vec![];
    while let Some(chunk) = response.chunk().await.map_err(|_| Error::Unavailable)? {
        if bytes.len() + chunk.len() > 131072 {
            return Err(Error::Unavailable);
        }
        bytes.extend(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| Error::Unavailable)
}
fn client() -> reqwest::ClientBuilder {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(70))
        .connect_timeout(Duration::from_secs(6))
}
fn card(title: &str, content: &str) -> Result<Value> {
    let text = content.trim();
    if text.is_empty() || text.encode_utf16().count() > 12000 {
        return Err(Error::Unavailable);
    }
    let mut size = 0;
    let title: String = title
        .trim()
        .chars()
        .take_while(|c| {
            size += c.len_utf16();
            size <= 120
        })
        .collect();
    Ok(json!({"title":title,"content":text}))
}
pub async fn execute(a: &crate::account::Active, space: Id, request: Request) -> Result<Value> {
    // Never retain a lock over a model call or execute a provider supplied by the browser.
    {
        let db = a.db.lock().map_err(|_| Error::Storage)?;
        allowed(
            &Store::authorized(&db, &space)?.for_session(a.audience()),
            &request,
        )?;
    }
    match request.provider.as_str() {
        "ai.local" => local::run(request.input).await,
        "ai.personal" => {
            a.connected(personal::run(
                a,
                request.revision.as_deref().ok_or(Error::Invalid)?,
                request.input,
            ))
            .await
        }
        "ai.hosted" => {
            a.connected(cloud::run(a.device.as_ref(), request.input, &request.key))
                .await
        }
        _ => Err(Error::Invalid),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn enabling_hosted_provider_does_not_approve_individual_requests() {
        use crate::runtime::{control, Audience};
        let mut db = crate::db::open(":memory:".as_ref()).unwrap();
        let mut change =
            json!({"revision":0, "operation":{"op":"connect","slot":"model","id":"ai.hosted"}});
        let preview = control(
            &mut db,
            Audience::Personal,
            serde_json::from_value(change.clone()).unwrap(),
        )
        .unwrap();
        change["confirm"] = preview["token"].clone();
        change["outbound"] = json!(true);
        control(
            &mut db,
            Audience::Personal,
            serde_json::from_value(change).unwrap(),
        )
        .unwrap();
        let store = Store::authorized(&db, "personal")
            .unwrap()
            .for_session(Audience::Personal);
        let mut payload = json!({"provider":"ai.hosted","key":uuid::Uuid::new_v4().to_string(),"input":{"term":"example"}});
        let check = |value| allowed(&store, &serde_json::from_value(value).unwrap());
        assert!(matches!(check(payload.clone()), Err(Error::Rule(_))));
        payload["allowOutbound"] = json!(true);
        check(payload.clone()).unwrap();
        payload["allowOutbound"] = json!(false);
        assert!(matches!(check(payload), Err(Error::Rule(_))));
    }

    #[test]
    fn outbound_is_minimal() {
        let i: Input = serde_json::from_value(json!({"term":"细胞"})).unwrap();
        assert_eq!(serde_json::to_value(i).unwrap(), json!({"term":"细胞"}));
        assert!(
            serde_json::from_value::<Input>(json!({"term":"细胞","canvas":"private"})).is_err()
        );
        assert!(serde_json::from_value::<Request>(
            json!({"provider":"ai.hosted","input":{"term":"x"},"url":"elsewhere"})
        )
        .is_err());
        assert!(card("a", "  ").is_err());
    }
}
