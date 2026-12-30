//! A webview can submit a named operation, never a URL or HTTP headers.
use crate::model::{Error, Result};
use reqwest::Method;
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
pub(super) enum Command {
    Friends {},
    RequestFriend {
        code: String,
    },
    Respond {
        id: String,
        decision: String,
        version: u32,
    },
    Messages {
        id: String,
        before: Option<String>,
        after: Option<String>,
    },
    Send {
        id: String,
        client: String,
        body: String,
    },
    Read {
        id: String,
        through: String,
    },
    Ask {
        question: String,
        #[serde(default, rename = "allowOutbound")]
        allow_outbound: bool,
    },
    History {
        cursor: Option<String>,
    },
    Answer {
        id: String,
    },
    Traces {
        tab: String,
        kind: String,
        q: String,
        before: Option<String>,
    },
    Trace {
        id: String,
    },
    SaveTrace {
        id: String,
        version: u32,
    },
    Recycle {},
    Restore {
        id: String,
    },
}

pub(super) struct Call {
    pub module: &'static str,
    pub method: Method,
    pub path: String,
    pub body: Option<Value>,
    pub query: Vec<(&'static str, String)>,
}

fn uuid(value: &str) -> Result<String> {
    Uuid::parse_str(value)
        .map(|v| v.to_string())
        .map_err(|_| Error::Invalid)
}
fn message(value: String) -> Result<String> {
    if value.is_empty() || value.len() > 20 || !value.bytes().all(|b| b.is_ascii_digit()) {
        return Err(Error::Invalid);
    }
    Ok(value)
}
fn text(value: &str, max: usize) -> Result<&str> {
    let value = value.trim();
    if value.is_empty() || value.encode_utf16().count() > max {
        return Err(Error::Invalid);
    }
    Ok(value)
}

impl Command {
    pub fn call(self) -> Result<Call> {
        use Command::*;
        const FRIENDS: &str = "friends.chat";
        const QA: &str = "knowledge.qa";
        const TRACES: &str = "trace.square";
        const RECYCLE: &str = "recycle.cloud";
        let mut query = vec![];
        let (module, path, body) = match self {
            Friends {} => (FRIENDS, "/friends".into(), None),
            RequestFriend { code } => {
                if code.len() != 12 || !code.bytes().all(|b| b.is_ascii_hexdigit()) {
                    return Err(Error::Invalid);
                }
                (
                    FRIENDS,
                    "/friends/requests".into(),
                    Some(json!({"code":code})),
                )
            }
            Respond {
                id,
                decision,
                version,
            } => {
                if !matches!(decision.as_str(), "accept" | "decline" | "cancel") || version == 0 {
                    return Err(Error::Invalid);
                }
                (
                    FRIENDS,
                    format!("/friends/{}/action", uuid(&id)?),
                    Some(json!({"action":decision,"version":version})),
                )
            }
            Messages { id, before, after } => {
                if before.is_some() && after.is_some() {
                    return Err(Error::Invalid);
                }
                if let Some(v) = before {
                    query.push(("before", message(v)?))
                }
                if let Some(v) = after {
                    query.push(("after", message(v)?))
                }
                (FRIENDS, format!("/friends/{}/messages", uuid(&id)?), None)
            }
            Send { id, client, body } => (
                FRIENDS,
                format!("/friends/{}/messages", uuid(&id)?),
                Some(json!({"client_id":uuid(&client)?,"body":text(&body,4000)?})),
            ),
            Read { id, through } => (
                FRIENDS,
                format!("/friends/{}/read", uuid(&id)?),
                Some(json!({"through":message(through)?})),
            ),
            Ask {
                allow_outbound: false,
                ..
            } => return Err(Error::Rule("请先确认本次发送给第三方模型的内容。")),
            Ask {
                question,
                allow_outbound: true,
            } => (
                QA,
                "/knowledge-qa".into(),
                Some(json!({"question":text(&question,8000)?})),
            ),
            History { cursor } => {
                if let Some(v) = cursor {
                    if v.len() > 256
                        || !v
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
                    {
                        return Err(Error::Invalid);
                    }
                    query.push(("cursor", v));
                }
                (QA, "/knowledge-qa/history".into(), None)
            }
            Answer { id } => (QA, format!("/knowledge-qa/history/{}", uuid(&id)?), None),
            Traces {
                tab,
                kind,
                q,
                before,
            } => {
                if !matches!(tab.as_str(), "all" | "saved" | "mine")
                    || !matches!(kind.as_str(), "all" | "card" | "graph" | "canvas")
                    || q.encode_utf16().count() > 120
                {
                    return Err(Error::Invalid);
                }
                query.extend([
                    ("tab", tab),
                    ("kind", kind),
                    ("q", q),
                    ("preview", "1".into()),
                ]);
                if let Some(id) = before {
                    query.push(("before", uuid(&id)?));
                }
                (TRACES, "/traces".into(), None)
            }
            Trace { id } => (TRACES, format!("/traces/{}", uuid(&id)?), None),
            SaveTrace { version: 0, .. } => return Err(Error::Invalid),
            SaveTrace { id, version } => (
                TRACES,
                format!("/traces/{}/import", uuid(&id)?),
                Some(json!({"version": version})),
            ),
            Recycle {} => (RECYCLE, "/recycle-space".into(), None),
            Restore { id } => (
                RECYCLE,
                format!("/recycle-space/{}/restore", uuid(&id)?),
                Some(json!({})),
            ),
        };
        let method = if body.is_none() {
            Method::GET
        } else {
            Method::POST
        };
        Ok(Call {
            module,
            path,
            method,
            body,
            query,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn accepts_only_known_fields_and_identifiers() {
        let id = Uuid::new_v4().to_string();
        for v in [
            json!({"action":"friends","path":"/auth/me"}),
            json!({"action":"ask","question":"?","model":"arbitrary"}),
            json!({"action":"trace","id":"../auth/me"}),
            json!({"action":"saveTrace","id":"../auth/me","version":1}),
            json!({"action":"saveTrace","id":id,"version":0}),
            json!({"action":"saveTrace","id":id,"version":1,"snapshot":{"title":"client"}}),
            json!({"action":"saveTrace","id":id,"version":1,"team_id":id}),
            json!({"action":"bookmark","id":id,"saved":true}),
            json!({"action":"respond","id":id,"decision":"remove","version":1}),
            json!({"action":"messages","id":id,"after":"1&before=2"}),
            json!({"action":"ask","question":"test"}),
            json!({"action":"ask","question":"test","allowOutbound":false}),
            json!({"action":"ask","question":"  ","allowOutbound":true}),
            json!({"action":"purge","id":id}),
        ] {
            assert!(serde_json::from_value::<Command>(v)
                .ok()
                .and_then(|c| c.call().ok())
                .is_none());
        }
        let permitted = serde_json::from_value::<Command>(json!({
            "action":"ask","question":"本次问题","allowOutbound":true
        }))
        .unwrap()
        .call()
        .unwrap();
        assert_eq!(permitted.body, Some(json!({"question":"本次问题"})));
        let v = serde_json::from_value::<Command>(json!({
            "action":"saveTrace","id":id,"version":3
        }))
        .unwrap()
        .call()
        .unwrap();
        assert_eq!(v.body, Some(json!({"version":3})));
        assert_eq!(
            (v.module, v.method, v.path),
            ("trace.square", Method::POST, format!("/traces/{id}/import"))
        );
    }
}
