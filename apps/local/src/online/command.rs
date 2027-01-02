//! A webview can submit a named operation, never a URL or HTTP headers.
use crate::model::{Error, Result};
use reqwest::Method;
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
pub(super) enum Command {
    StudyIndex {},
    StudyHistory {
        card: String,
        before: Option<String>,
    },
    StudyMembership {
        card: String,
        enabled: bool,
    },
    StudyStart {
        card: String,
    },
    StudyFinish {
        card: String,
        reading: String,
    },
    ClearPortrait {
        confirmed: bool,
    },
    Profile {},
    PlatformUsage {},
    Portrait {
        avatar: String,
    },
    Teams {},
    Plans {},
    WritePlan {
        id: Option<String>,
        draft: PlanDraft,
    },
    DeletePlan {
        id: String,
        version: u32,
    },
    Friends {
        #[serde(default, rename = "includeGem")]
        include_gem: bool,
    },
    FriendSources {
        kind: String,
        q: String,
    },
    FriendSnapshot {
        id: String,
        message: String,
    },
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
        source: Option<FriendSource>,
        #[serde(rename = "fileCard")]
        file_card: Option<FriendFileCard>,
    },
    Read {
        id: String,
        through: String,
    },
    QuestionModels {},
    QuestionProviders {},
    QuestionConsent {},
    SetQuestionConsent {
        agreed: bool,
    },
    QuestionCatalog {
        q: String,
        offset: u32,
        #[serde(default)]
        background: bool,
        ids: Option<Vec<String>>,
    },
    Ask {
        question: String,
        model_selected: Option<String>,
        images: Option<Vec<Attachment>>,
        materials: Option<Selection>,
        use_saved_consent: Option<bool>,
        #[serde(default, rename = "allowOutbound")]
        allow_outbound: bool,
    },
    History {
        cursor: Option<String>,
    },
    Answer {
        id: String,
        images: Option<bool>,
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
    Purge {
        id: String,
        confirmed: bool,
    },
    Restore {
        id: String,
    },
}

#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Attachment {
    name: String,
    data_url: String,
}

#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Selection {
    library: String,
    card_ids: Vec<String>,
    pack_ids: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    web: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    web_providers: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    background_card_ids: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    custom_api_ids: Option<Vec<String>>,
}

impl Selection {
    fn validate(&self, consent: Option<bool>) -> Result<()> {
        let backgrounds = self.background_card_ids.as_deref().unwrap_or_default();
        let custom = self.custom_api_ids.as_deref().unwrap_or_default();
        let providers = self.web_providers.as_deref().unwrap_or_default();
        let explicit_web = self.web_providers.is_some() || self.custom_api_ids.is_some();
        let manual = !self.card_ids.is_empty() || !self.pack_ids.is_empty();
        if !matches!(self.library.as_str(), "inherit" | "manual" | "off" | "auto")
            || !matches!(self.web.as_deref(), None | Some("off" | "auto" | "always"))
            || self.library == "inherit" && self.web.is_none() && !explicit_web
            || !backgrounds.is_empty() && matches!(self.library.as_str(), "inherit" | "off")
            || self.library == "manual" && !manual && backgrounds.is_empty()
            || self.library != "manual" && manual
            || explicit_web
                && (self.web.as_deref() == Some("off") || providers.is_empty() && custom.is_empty())
            || self.card_ids.len() > 100
            || self.pack_ids.len() > 30
            || backgrounds.len() > 100
            || custom.len() > 5
            || providers.len() > 3
            || !custom.is_empty() && consent.is_none()
            || providers.iter().enumerate().any(|(i, id)| {
                !matches!(id.as_str(), "tavily" | "zhihu" | "zhihu_global")
                    || providers[..i].contains(id)
            })
            || custom
                .iter()
                .enumerate()
                .any(|(i, id)| custom[..i].contains(id))
        {
            return Err(Error::Invalid);
        }
        for id in self
            .card_ids
            .iter()
            .chain(&self.pack_ids)
            .chain(backgrounds)
            .chain(custom)
        {
            uuid(id)?;
        }
        Ok(())
    }
}

#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct FriendSource {
    kind: String,
    id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct FriendFileCard {
    name: String,
    bytes: String,
}

#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct PlanDraft {
    title: String,
    notes: String,
    due_date: Option<String>,
    priority: String,
    completed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    version: Option<u32>,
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
            StudyIndex {} => ("study.session", "/v1/devices/study".into(), None),
            StudyHistory { card, before } => {
                if let Some(id) = before {
                    query.push(("before", uuid(&id)?));
                }
                (
                    "study.session",
                    format!("/cards/{}/study/reviews", uuid(&card)?),
                    None,
                )
            }
            StudyMembership { card, enabled } => (
                "study.session",
                format!("/cards/{}/study", uuid(&card)?),
                Some(json!({"enabled":enabled})),
            ),
            StudyStart { card } => (
                "study.session",
                "/study/readings".into(),
                Some(json!({"card_id":uuid(&card)?})),
            ),
            StudyFinish { card, reading } => (
                "study.session",
                format!("/study/readings/{}/complete", uuid(&reading)?),
                Some(json!({"card_id":uuid(&card)?})),
            ),
            Profile {} => ("device.login", "/v1/devices/profile".into(), None),
            PlatformUsage {} => ("device.login", "/v1/devices/usage".into(), None),
            ClearPortrait { confirmed: true } => (
                "device.login",
                "/settings/avatar".into(),
                Some(json!({"avatar":null})),
            ),
            ClearPortrait { confirmed: false } => return Err(Error::Invalid),
            Portrait { avatar } => {
                if avatar.len() > 131104 || !avatar.starts_with("data:image/jpeg;base64,") {
                    return Err(Error::Invalid);
                }
                (
                    "device.login",
                    "/settings/avatar".into(),
                    Some(json!({"avatar":avatar})),
                )
            }
            Teams {} => {
                query.push(("view", "overview".into()));
                ("device.login", "/workspaces".into(), None)
            }
            Plans {} => ("plans.local", "/plans".into(), None),
            WritePlan { id, draft } => {
                text(&draft.title, 200)?;
                if draft.notes.encode_utf16().count() > 2000
                    || !matches!(draft.priority.as_str(), "normal" | "important")
                    || draft.due_date.as_ref().is_some_and(|d| d.len() != 10)
                    || draft.version == Some(0)
                    || id.is_some() != draft.version.is_some()
                {
                    return Err(Error::Invalid);
                }
                let route = if let Some(id) = id {
                    format!("/plans/{}", uuid(&id)?)
                } else {
                    "/plans".into()
                };
                ("plans.local", route, Some(json!(draft)))
            }
            DeletePlan { id, version } => {
                if version == 0 {
                    return Err(Error::Invalid);
                }
                query.push(("version", version.to_string()));
                ("plans.local", format!("/plans/{}", uuid(&id)?), None)
            }
            Friends { include_gem } => {
                if include_gem {
                    query.push(("include_gem", "1".into()));
                }
                (FRIENDS, "/friends".into(), None)
            }
            FriendSources { kind, q } => {
                if !matches!(kind.as_str(), "card" | "graph" | "canvas")
                    || q.encode_utf16().count() > 120
                {
                    return Err(Error::Invalid);
                }
                query.extend([("kind", kind), ("q", q)]);
                (FRIENDS, "/friends/sources".into(), None)
            }
            FriendSnapshot { id, message: mid } => (
                FRIENDS,
                format!("/friends/{}/messages/{}/items/0", uuid(&id)?, message(mid)?),
                None,
            ),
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
                if !matches!(
                    decision.as_str(),
                    "accept" | "decline" | "cancel" | "remove" | "block" | "unblock"
                ) || version == 0
                {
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
            Send {
                id,
                client,
                body,
                source,
                file_card,
            } => {
                let client = uuid(&client)?;
                let mut draft = json!({"client_id":client,"body":body.trim()});
                if body.trim().encode_utf16().count() > 4000 {
                    return Err(Error::Invalid);
                }
                if let Some(file) = file_card {
                    if source.is_some()
                        || file.name.contains(['/', '\\'])
                        || file.name.chars().any(char::is_control)
                        || file.bytes.len() > 16 * 1024 * 1024 - 4096
                        || file.bytes.is_empty()
                        || file.bytes.len() % 4 != 0
                        || !file
                            .bytes
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b"+/=".contains(&b))
                    {
                        return Err(Error::Invalid);
                    }
                    draft["items"] = json!([{"kind":"card","id":client}]);
                    draft["file_card"] = json!({"name":text(&file.name,240)?,"bytes":file.bytes});
                } else if let Some(item) = source {
                    let source_id = match item.kind.as_str() {
                        "card" | "graph" => uuid(&item.id)?,
                        "canvas"
                            if !item.id.chars().any(char::is_control)
                                && item.id == item.id.trim() =>
                        {
                            text(&item.id, 64)?.to_owned()
                        }
                        _ => return Err(Error::Invalid),
                    };
                    draft["items"] = json!([{"kind":item.kind,"id":source_id}]);
                } else {
                    text(&body, 4000)?;
                }
                (
                    FRIENDS,
                    format!("/friends/{}/messages", uuid(&id)?),
                    Some(draft),
                )
            }
            Read { id, through } => (
                FRIENDS,
                format!("/friends/{}/read", uuid(&id)?),
                Some(json!({"through":message(through)?})),
            ),
            Ask {
                allow_outbound: false,
                ..
            } => return Err(Error::Rule("请先确认本次发送给第三方模型的内容。")),
            QuestionModels {} => (QA, "/models".into(), None),
            QuestionProviders {} => (QA, "/question-sources/providers".into(), None),
            QuestionConsent {} => (QA, "/knowledge-qa/consent".into(), None),
            SetQuestionConsent { agreed } => (
                QA,
                "/knowledge-qa/consent".into(),
                Some(json!({"agreed":agreed})),
            ),
            QuestionCatalog {
                q,
                offset,
                background,
                ids,
            } => {
                if q.encode_utf16().count() > 200 || offset > 100_000 {
                    return Err(Error::Invalid);
                }
                query.push(("q", q));
                query.push(("offset", offset.to_string()));
                query.push((
                    "kind",
                    if background { "background" } else { "library" }.into(),
                ));
                if let Some(ids) = ids {
                    if ids.is_empty() || ids.len() > 130 {
                        return Err(Error::Invalid);
                    }
                    let ids = ids.iter().map(|id| uuid(id)).collect::<Result<Vec<_>>>()?;
                    query.push(("ids", ids.join(",")));
                }
                (QA, "/question-sources/catalog".into(), None)
            }
            Ask {
                question,
                model_selected,
                images,
                materials,
                use_saved_consent,
                allow_outbound: true,
            } => {
                let mut body = json!({"question":text(&question,8000)?});
                if let Some(saved) = use_saved_consent {
                    body["use_saved_consent"] = json!(saved);
                }
                if let Some(model) = model_selected {
                    body["model_selected"] = json!(text(&model, 120)?);
                }
                if let Some(images) = images {
                    if images.len() > 4 {
                        return Err(Error::Invalid);
                    }
                    let mut total = 0;
                    for image in &images {
                        text(&image.name, 200)?;
                        let (prefix, data) =
                            image.data_url.split_once(',').ok_or(Error::Invalid)?;
                        if !matches!(
                            prefix,
                            "data:image/png;base64"
                                | "data:image/webp;base64"
                                | "data:image/jpeg;base64"
                        ) || data.is_empty()
                            || data.len() % 4 != 0
                            || data.len() > 2_796_204
                            || !data.bytes().all(|c| {
                                c.is_ascii_alphanumeric() || matches!(c, b'+' | b'/' | b'=')
                            })
                        {
                            return Err(Error::Invalid);
                        }
                        total += data.len();
                    }
                    // The account service also validates the decoded image dimensions and signatures.
                    if total > 8 * 1024 * 1024 + 8 {
                        return Err(Error::Invalid);
                    }
                    body["images"] = json!(images);
                }
                if let Some(value) = materials {
                    value.validate(use_saved_consent)?;
                    body["materials"] = json!(value);
                }
                (QA, "/knowledge-qa".into(), Some(body))
            }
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
            Answer { id, images } => {
                if images == Some(true) {
                    query.push(("images", "1".into()));
                }
                (QA, format!("/knowledge-qa/history/{}", uuid(&id)?), None)
            }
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
            Purge {
                confirmed: false, ..
            } => return Err(Error::Invalid),
            Purge {
                id,
                confirmed: true,
            } => (
                RECYCLE,
                format!("/recycle-space/{}", uuid(&id)?),
                Some(json!({"confirmed":true})),
            ),
            Recycle {} => (RECYCLE, "/recycle-space".into(), None),
            Restore { id } => (
                RECYCLE,
                format!("/recycle-space/{}/restore", uuid(&id)?),
                Some(json!({})),
            ),
        };
        let method = if path.starts_with("/recycle-space/") && !path.ends_with("/restore") {
            Method::DELETE
        } else if (path.starts_with("/cards/") && body.is_some()) || path == "/settings/avatar" {
            Method::PUT
        } else if path.starts_with("/plans/") {
            if body.is_none() {
                Method::DELETE
            } else {
                Method::PUT
            }
        } else if body.is_none() {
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
    fn friend_actions_and_snapshot_ids() {
        let id = Uuid::new_v4().to_string();
        let call = |input| serde_json::from_value::<Command>(input).unwrap().call();
        for decision in ["remove", "block", "unblock"] {
            let op =
                call(json!({"action":"respond","id":id,"decision":decision,"version":2})).unwrap();
            assert_eq!(op.path, format!("/friends/{id}/action"));
            assert_eq!(op.body.unwrap()["action"], decision);
        }
        let mut send = json!({"action":"send","id":id,"client":id,"body":"","source":{"kind":"canvas","id":"old-project-7"}});
        let op = call(send.clone()).unwrap();
        assert_eq!(op.body.unwrap()["items"][0]["id"], "old-project-7");
        send["source"]["kind"] = json!("card");
        assert!(call(send.clone()).is_err());
        send["fileCard"] = json!({"name":"demo.txt","bytes":"dGVzdA=="});
        assert!(call(send.clone()).is_err());
        send.as_object_mut().unwrap().remove("source");
        let op = call(send.clone()).unwrap().body.unwrap();
        assert_eq!(op["items"][0]["kind"], "card");
        assert_eq!(op["file_card"]["name"], "demo.txt");
        send["fileCard"]["name"] = json!("../demo");
        assert!(call(send).is_err());
    }

    #[test]
    fn account_consent_and_question_sources_are_validated() {
        let call = |input| serde_json::from_value::<Command>(input).unwrap().call();
        let read = call(json!({"action":"questionConsent"})).unwrap();
        assert_eq!(read.path, "/knowledge-qa/consent");
        assert_eq!(read.method, Method::GET);
        let revoke = call(json!({"action":"setQuestionConsent","agreed":false})).unwrap();
        assert_eq!(revoke.method, Method::POST);
        assert_eq!(revoke.body.unwrap()["agreed"], false);
        let mut ask = json!({"action":"ask","question":"查资料","allowOutbound":true,"use_saved_consent":true,
            "materials":{"library":"off","card_ids":[],"pack_ids":[],"web":"always","web_providers":["zhihu"]}});
        let body = call(ask.clone()).unwrap().body.unwrap();
        assert_eq!(body["use_saved_consent"], true);
        assert_eq!(body["materials"]["web_providers"], json!(["zhihu"]));
        let id = Uuid::new_v4().to_string();
        let catalog = call(
            json!({"action":"questionCatalog","q":"","offset":0,"background":true,"ids":[id]}),
        )
        .unwrap();
        assert_eq!(catalog.query.last(), Some(&("ids", id.clone())));
        assert!(call(json!({"action":"questionCatalog","q":"","offset":0,"ids":["bad"]})).is_err());
        assert!(call(
            json!({"action":"questionCatalog","q":"","offset":0,"ids":vec![id.clone();131]})
        )
        .is_err());
        let mut scoped = json!({"action":"ask","question":"请看指定背景","allowOutbound":true,"use_saved_consent":false,
          "materials":{"library":"manual","card_ids":[],"pack_ids":[],"background_card_ids":[id],
          "web":"always","web_providers":[],"custom_api_ids":[id]}});
        assert_eq!(
            call(scoped.clone()).unwrap().body.unwrap()["use_saved_consent"],
            false
        );
        scoped["materials"]["library"] = json!("off");
        assert!(call(scoped).is_err());
        ask["materials"]["web_providers"] = json!(["unknown"]);
        assert!(call(ask.clone()).is_err());
        ask["materials"]["web_providers"] = json!(["zhihu", "zhihu"]);
        assert!(call(ask.clone()).is_err());
        ask["materials"]["web_providers"] = json!(["tavily"]);
        ask["materials"]["web"] = json!("off");
        assert!(call(ask).is_err());
    }

    #[test]
    fn study_history_is_a_read_with_validated_cursor() {
        let id = Uuid::new_v4().to_string();
        let read = |before| {
            Command::StudyHistory {
                card: id.clone(),
                before,
            }
            .call()
        };
        let first = read(None).unwrap();
        assert_eq!(first.method, Method::GET);
        assert_eq!(first.path, format!("/cards/{id}/study/reviews"));
        assert!(first.query.is_empty());
        assert_eq!(
            read(Some(id.clone())).unwrap().query,
            vec![("before", id.clone())]
        );
        assert!(read(Some("../wrong".into())).is_err());
    }
    #[test]
    fn accepts_only_known_fields_and_identifiers() {
        let id = Uuid::new_v4().to_string();
        for v in [
            json!({"action":"friends","path":"/auth/me"}),
            json!({"action":"portrait"}),
            json!({"action":"portrait","avatar":"data:image/svg+xml;base64,xxx"}),
            json!({"action":"clearPortrait","confirmed":false}),
            json!({"action":"ask","question":"?","model":"arbitrary"}),
            json!({"action":"trace","id":"../auth/me"}),
            json!({"action":"saveTrace","id":"../auth/me","version":1}),
            json!({"action":"saveTrace","id":id,"version":0}),
            json!({"action":"saveTrace","id":id,"version":1,"snapshot":{"title":"client"}}),
            json!({"action":"saveTrace","id":id,"version":1,"team_id":id}),
            json!({"action":"bookmark","id":id,"saved":true}),
            json!({"action":"respond","id":id,"decision":"remove","version":0}),
            json!({"action":"respond","id":id,"decision":"delete","version":1}),
            json!({"action":"messages","id":id,"after":"1&before=2"}),
            json!({"action":"ask","question":"test","allowOutbound":true,"images":[{"name":"a","data_url":"https://invalid.example"}]}),
            json!({"action":"ask","question":"test","allowOutbound":true,"materials":{"library":"manual","card_ids":[],"pack_ids":[]}}),
            json!({"action":"ask","question":"test","allowOutbound":true,"materials":{"library":"manual","card_ids":["x"],"pack_ids":[]}}),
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
        let ask = serde_json::from_value::<Command>(json!({
            "action":"ask","question":"选择","allowOutbound":true,"model_selected":"example",
            "materials":{"library":"manual","card_ids":[id],"pack_ids":[]}
        }))
        .unwrap()
        .call()
        .unwrap();
        assert_eq!(ask.body.unwrap()["materials"]["card_ids"][0], id);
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
