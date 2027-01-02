//! The UI chooses a named operation only. URL, verb, credentials, dynamic
//! path segments, resource limits and confirmation gates belong to Rust.
use super::{Device, Error, Method, Result, Value};
use serde::Deserialize;
use uuid::Uuid;

#[path = "trace_tools.rs"]
mod trace_tools;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Request {
    action: String,
    id: Option<String>,
    target: Option<String>,
    body: Option<Value>,
    #[serde(default)]
    confirmed: bool,
    #[serde(default)]
    query: std::collections::BTreeMap<String, String>,
}
pub(super) struct Operation {
    pub method: Method,
    pub path: String,
    pub query: Vec<(String, String)>,
    pub body: Option<Value>,
    pub permissions: bool,
    pub personal: bool,
    pub ends_session: bool,
    pub shield: Option<(String, u64)>,
    pub one_time_key: bool,
    pub seconds: u64,
    pub feedback: bool,
    pub attachment: bool,
}
fn uuid(s: Option<&str>) -> Result<String> {
    let id = s.ok_or(Error::Invalid)?;
    if Uuid::parse_str(id).is_ok_and(|v| v.to_string() == id) {
        Ok(id.to_owned())
    } else {
        Err(Error::Invalid)
    }
}
// Earlier versions used short, sometimes non-ASCII project identifiers.
fn project(s: Option<&str>) -> Result<String> {
    let raw = s.ok_or(Error::Invalid)?;
    if raw.trim().is_empty()
        || raw.encode_utf16().count() > 64
        || matches!(raw, "." | "..")
        || raw
            .chars()
            .any(|c| c.is_control() || matches!(c, '/' | '\\'))
    {
        return Err(Error::Invalid);
    }
    let mut url = reqwest::Url::parse("https://localhost/").map_err(|_| Error::Invalid)?;
    url.path_segments_mut()
        .map_err(|_| Error::Invalid)?
        .push(raw);
    Ok(url.path()[1..].to_owned())
}
fn handle(s: Option<&str>) -> Result<&str> {
    s.filter(|id| id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or(Error::Invalid)
}

// The attachment index belongs to one specific message in a relationship.
// Neither identifier may include URL delimiters or other path fragments.
fn friend_item(relation: &str, target: Option<&str>) -> Result<String> {
    let (message, index) = target
        .and_then(|v| v.split_once(':'))
        .ok_or(Error::Invalid)?;
    if message.is_empty()
        || message.len() > 20
        || message.starts_with('0')
        || !message.bytes().all(|b| b.is_ascii_digit())
        || index.len() != 1
        || !index.bytes().all(|b| b.is_ascii_digit())
    {
        return Err(Error::Invalid);
    }
    Ok(format!(
        "/friends/{relation}/messages/{message}/items/{index}"
    ))
}

impl Request {
    pub(super) fn resolve(self, d: &Device) -> Result<Operation> {
        let id = || uuid(self.id.as_deref());
        let target = || uuid(self.target.as_deref());
        let handle = || handle(self.id.as_deref());
        let action = self.action.as_str();
        let mut allowed: &[&str] = &[];
        let entry = || match self.id.as_deref() {
            Some(
                v @ ("explain" | "follow_up" | "standalone" | "conversation" | "guide" | "card"
                | "knowledge" | "interview" | "study"),
            ) => Ok(v),
            _ => Err(Error::Invalid),
        };
        let (method, path): (Method, String) = match action {
            "myAccess" => (Method::GET, format!("/v1/devices/online/{}", d.id)),
            "allowAccess" => (Method::POST, format!("/v1/devices/online/{}", d.id)),
            "account" => (Method::GET, "/auth/me".into()),
            "rename" => (Method::PATCH, "/auth/me".into()),
            "devices" => (Method::GET, "/v1/devices".into()),
            "device" => (Method::GET, format!("/v1/devices/online/{}", handle()?)),
            "deviceAccess" => (Method::POST, format!("/v1/devices/online/{}", handle()?)),
            "forgetDevice" if handle()? != d.id => {
                (Method::DELETE, format!("/v1/devices/{}", handle()?))
            }
            "passwordCode" => (Method::POST, "/auth/password-reset/request".into()),
            "changePassword" => (Method::POST, "/auth/password".into()),
            "requestDeletion" => (Method::POST, "/auth/account-deletion/request".into()),
            "deleteAccount" => (Method::POST, "/auth/account-deletion/confirm".into()),
            "viewKey" => (Method::GET, "/settings/view-key".into()),
            "setViewKey" => (Method::PUT, "/settings/view-key".into()),
            "privacy" => (Method::PUT, format!("/cards/{}/privacy", id()?)),
            "protect" | "view" | "remove" => {
                (Method::POST, format!("/cards/{}/view-lock/{action}", id()?))
            }
            "profileQuestions" | "profileScore" => {
                let scale = match self.id.as_deref() {
                    Some(v @ ("personality" | "work_orientation" | "learning")) => v,
                    _ => return Err(Error::Invalid),
                };
                (
                    if action == "profileScore" {
                        Method::POST
                    } else {
                        Method::GET
                    },
                    format!("/gem/questionnaire/{scale}"),
                )
            }
            "background" => {
                allowed = &["offset", "q"];
                (Method::GET, "/gem/background".into())
            }
            "profileCard" => (Method::GET, format!("/gem/background/{}", id()?)),
            "gem" => (Method::GET, "/gem".into()),
            "gemPreference" => (Method::POST, "/gem/preferences".into()),
            "gems" => (Method::GET, "/gems/collection".into()),
            "removeGem" => (Method::DELETE, format!("/gems/collection/{}", id()?)),
            "personalCards" => {
                allowed = &["limit", "offset"];
                (Method::GET, "/cards".into())
            }
            "sharePersonalCard" => (
                Method::PUT,
                format!("/workspaces/{}/cards/{}/sharing", id()?, target()?),
            ),
            "cardPacks" => {
                allowed = &["card_type"];
                (Method::GET, "/card-packs".into())
            }
            "createCardPack" => (Method::POST, "/card-packs".into()),
            "packCard" => (
                Method::PUT,
                format!("/card-packs/{}/cards/{}", id()?, target()?),
            ),
            "newCard" => (Method::POST, "/cards".into()),
            "editCard" => (Method::PUT, format!("/cards/{}", id()?)),
            "preferences" => (Method::GET, "/settings".into()),
            "writePreferences" => (Method::PATCH, "/settings".into()),
            "providers" => (Method::GET, "/question-sources/providers".into()),
            "sources" => (Method::GET, format!("/question-sources/{}", entry()?)),
            "customApis" => (Method::GET, "/question-sources/custom-apis".into()),
            "createSearch" => (Method::POST, "/question-sources/custom-apis".into()),
            "updateSearch" => (
                Method::PUT,
                format!("/question-sources/custom-apis/{}", id()?),
            ),
            "deleteSearch" => (
                Method::DELETE,
                format!("/question-sources/custom-apis/{}", id()?),
            ),
            "writeSources" => (Method::PATCH, format!("/question-sources/{}", entry()?)),
            "catalog" => {
                allowed = &["q", "offset"];
                (Method::GET, "/question-sources/catalog".into())
            }
            "models" => (Method::GET, "/models".into()),
            "aiProviders" => (Method::GET, "/ai/providers".into()),
            "aiConnections" => {
                allowed = &["team_id"];
                (Method::GET, "/ai/connections".into())
            }
            "newConnection" => (Method::POST, "/ai/connections".into()),
            "changeConnection" => (Method::PUT, format!("/ai/connections/{}", id()?)),
            "removeConnection" => (Method::DELETE, format!("/ai/connections/{}", id()?)),
            "agents" => (Method::GET, "/agent/connections".into()),
            "newApiKey" => (Method::POST, "/agent/api-keys".into()),
            "pairAgent" => (Method::POST, "/agent/connections".into()),
            "approveAgent" => (Method::POST, "/agent/device/approve".into()),
            "renameAgent" => (Method::PUT, format!("/agent/connections/{}/name", id()?)),
            "agentScopes" => (Method::PUT, format!("/agent/connections/{}/scopes", id()?)),
            "clearAgent" => (
                Method::DELETE,
                format!("/agent/connections/{}/history", id()?),
            ),
            "forgetAgent" => (Method::DELETE, format!("/agent/connections/{}", id()?)),
            "feedback" => (Method::POST, "/feedback".into()),
            "feedbackList" => {
                allowed = &["before", "rank", "view"];
                (Method::GET, "/feedback/mine".into())
            }
            "feedbackDetail" => (Method::GET, format!("/feedback/mine/{}", id()?)),
            "verifyFeedback" => (Method::POST, format!("/feedback/mine/{}/verify", id()?)),
            "usage" => (Method::GET, "/usage".into()),
            "storage" => (Method::GET, "/storage/usage".into()),
            "workspaces" => (Method::GET, "/workspaces".into()),
            "newTeamCanvas" => (Method::POST, "/canvases".into()),
            "newTeam" => (Method::POST, "/workspaces".into()),
            "renameTeam" => (Method::PATCH, format!("/workspaces/{}", id()?)),
            "disband" => (Method::DELETE, format!("/workspaces/{}", id()?)),
            "transfer" => (
                Method::POST,
                format!("/workspaces/{}/transfer-ownership", id()?),
            ),
            "members" => (Method::GET, format!("/workspaces/{}/members", id()?)),
            "member" => (Method::POST, format!("/workspaces/{}/members", id()?)),
            "exclude" => (
                Method::DELETE,
                format!("/workspaces/{}/members/{}", id()?, target()?),
            ),
            "teamCards" => {
                allowed = &["limit", "offset"];
                (Method::GET, format!("/workspaces/{}/cards", id()?))
            }
            "withdrawCard" => (
                Method::DELETE,
                format!("/workspaces/{}/cards/{}", id()?, target()?),
            ),
            "teamCopy" => (Method::POST, "/cards/copy-to-team".into()),
            "personalCopy" => (Method::POST, "/cards/copy-to-personal".into()),
            name if name.starts_with("bundle")
                || matches!(
                    name,
                    "traceSources" | "withdrawTrace" | "trashedCards" | "restoreCard" | "purgeCard"
                ) =>
            {
                return trace_tools::resolve(self);
            }
            "previewTrace" => (Method::POST, "/traces/preview".into()),
            "shareTrace" => (Method::POST, "/traces".into()),
            "canvases" => {
                allowed = &["team_id"];
                (Method::GET, "/canvases".into())
            }
            "canvas" => (
                Method::GET,
                format!("/canvases/{}", project(self.id.as_deref())?),
            ),
            "addCard" => (
                Method::POST,
                format!("/canvases/{}/cards", project(self.id.as_deref())?),
            ),
            "reviews" => (Method::GET, "/model-reviews".into()),
            "rate" => (Method::PUT, "/model-reviews".into()),
            "saveChunk" => (Method::POST, "/file-reverse-rag/submit".into()),
            "chunkHistory" => (Method::GET, "/file-reverse-rag/feedback".into()),
            "analyze" => (Method::POST, "/file-reverse-rag/analyze".into()),
            "cluster" => (Method::GET, "/cards/cluster".into()),
            "analytics" => {
                allowed = &["days"];
                (Method::GET, "/developer/analytics".into())
            }
            "aiUsage" => {
                allowed = &["days"];
                (Method::GET, "/developer/ai-usage".into())
            }
            "developerModule" => (Method::GET, "/settings/modules/developer".into()),
            "managementModule" => (Method::GET, "/settings/modules/management".into()),
            "adminList" => {
                allowed = &["before", "rank", "view"];
                (Method::GET, "/feedback/admin".into())
            }
            "adminDetail" => (Method::GET, format!("/feedback/admin/{}", id()?)),
            "process" => (Method::POST, "/feedback/admin/actions".into()),
            "staff" => {
                allowed = &["account", "after"];
                (Method::GET, "/traces/staff".into())
            }
            "newStaff" => (Method::POST, "/traces/staff".into()),
            "assign" => (Method::PUT, format!("/traces/staff/{}", id()?)),
            "coreStatus" => (Method::GET, "/traces/core-management-password".into()),
            "corePassword" => (Method::PUT, "/traces/core-management-password".into()),
            "moderation" => {
                allowed = &["status", "after"];
                (Method::GET, "/traces/review".into())
            }
            "reviewTrace" => {
                allowed = &["version"];
                (Method::GET, format!("/traces/review/{}", id()?))
            }
            "friendCanvas" | "friendFile" => {
                (Method::GET, friend_item(&id()?, self.target.as_deref())?)
            }
            "moderate" => (Method::POST, format!("/traces/review/{}", id()?)),
            _ => return Err(Error::Invalid),
        };
        let writes = method != Method::GET && method != Method::DELETE;
        if writes != self.body.is_some() || self.body.as_ref().is_some_and(|v| !v.is_object()) {
            return Err(Error::Invalid);
        }
        if (method == Method::DELETE
            || matches!(
                action,
                "transfer"
                    | "allowAccess"
                    | "deviceAccess"
                    | "agentScopes"
                    | "member"
                    | "newApiKey"
                    | "approveAgent"
                    | "pairAgent"
                    | "shareTrace"
                    | "teamCopy"
                    | "personalCopy"
                    | "newConnection"
                    | "changeConnection"
                    | "createSearch"
                    | "updateSearch"
                    | "deleteAccount"
                    | "changePassword"
                    | "remove"
                    | "protect"
                    | "analyze"
                    | "saveChunk"
                    | "moderate"
                    | "newStaff"
                    | "assign"
                    | "corePassword"
                    | "process"
            ))
            && !self.confirmed
        {
            return Err(Error::Invalid);
        }
        if action == "editCard"
            && self
                .body
                .as_ref()
                .and_then(|v| v["expected_version"].as_u64())
                .unwrap_or(0)
                == 0
        {
            return Err(Error::Invalid);
        }
        let mut query = Vec::new();
        for (k, v) in self.query {
            if !allowed.contains(&k.as_str()) || v.len() > 1024 {
                return Err(Error::Invalid);
            }
            if action == "cardPacks" && !matches!(v.as_str(), "knowledge" | "engineering") {
                return Err(Error::Invalid);
            }
            if matches!(action, "teamCards" | "personalCards") {
                let n = v.parse::<u32>().map_err(|_| Error::Invalid)?;
                if k == "limit" && !(1..=200).contains(&n) || k == "offset" && n > 1_000_000 {
                    return Err(Error::Invalid);
                }
            }
            query.push((k, v));
        }
        if action == "friendFile" {
            query.push(("download".into(), "1".into()));
        }
        if action == "personalCards" {
            query.push(("view".into(), "workspace".into()));
        }
        if action == "canvases" {
            query.push(("view".into(), "catalog".into()));
        }
        let shield = if action == "protect" {
            Some((
                id()?,
                self.body
                    .as_ref()
                    .and_then(|v| v["version"].as_u64())
                    .filter(|v| *v > 0)
                    .ok_or(Error::Invalid)?,
            ))
        } else {
            None
        };
        Ok(Operation {
            attachment: action == "friendFile",
            feedback: matches!(
                action,
                "feedback" | "feedbackDetail" | "adminDetail" | "verifyFeedback"
            ),
            shield,
            method,
            path,
            query,
            body: self.body,
            permissions: matches!(action, "myAccess" | "allowAccess"),
            personal: matches!(
                action,
                "privacy"
                    | "protect"
                    | "remove"
                    | "view"
                    | "addCard"
                    | "teamCopy"
                    | "personalCopy"
                    | "friendCanvas"
                    | "friendFile"
                    | "previewTrace"
                    | "shareTrace"
                    | "personalCards"
                    | "sharePersonalCard"
                    | "cardPacks"
                    | "createCardPack"
                    | "packCard"
                    | "newCard"
                    | "background"
                    | "profileCard"
                    | "profileScore"
                    | "editCard"
                    | "saveChunk"
                    | "chunkHistory"
                    | "cluster"
                    | "analyze"
            ),
            ends_session: matches!(action, "changePassword" | "deleteAccount"),
            one_time_key: action == "newApiKey",
            seconds: if matches!(action, "newConnection" | "changeConnection" | "analyze") {
                120
            } else {
                30
            },
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn workspace_catalog_bounds_and_legacy_project_segments() {
        let d:Device=serde_json::from_value(json!({"id":"1".repeat(32),"account":Uuid::new_v4().to_string(),"name":"Test","personal":true,"token":"","until":0})).unwrap();
        let resolve = |j| {
            serde_json::from_value::<Request>(j)
                .ok()
                .and_then(|r| r.resolve(&d).ok())
        };
        let t = Uuid::new_v4().to_string();
        for id in ["", ".", "..", "abc/entry", "a\\b", "a\nb"] {
            assert!(resolve(json!({"action":"canvas","id":id})).is_none());
        }
        let a = resolve(json!({"action":"canvas","id":"示例 ?#%"})).unwrap();
        assert_eq!(a.path, "/canvases/%E7%A4%BA%E4%BE%8B%20%3F%23%25");
        assert!(resolve(json!({"action":"personalCards","query":{"limit":"201"}})).is_none());
        assert!(resolve(json!({"action":"teamCards","id":t,"query":{"offset":"-1"}})).is_none());
        assert!(resolve(
            json!({"action":"teamCards","id":t,"query":{"offset":"400","limit":"100"}})
        )
        .is_some());
        assert_eq!(
            resolve(json!({"action":"personalCards"})).unwrap().query[0].1,
            "workspace"
        );
    }
    #[test]
    fn only_named_and_checked_operations() {
        let d:Device=serde_json::from_value(json!({"id":"1".repeat(32),"account":Uuid::new_v4().to_string(),"name":"Test","personal":true,"token":"","until":0})).unwrap();
        let resolve = |j| {
            serde_json::from_value::<Request>(j)
                .ok()
                .and_then(|r| r.resolve(&d).ok())
        };
        assert!(resolve(json!({"action":"url","url":"https://example.org"})).is_none());
        assert!(resolve(json!({"action":"sources","id":"../auth"})).is_none());
        assert!(resolve(json!({"action":"members","id":"../settings"})).is_none());
        assert!(resolve(json!({"action":"forgetDevice","id":d.id,"confirmed":true})).is_none());
        assert!(resolve(json!({"action":"devices","query":{"x":"ignored"}})).is_none());
        assert!(
            resolve(json!({"action":"transfer","id":Uuid::new_v4().to_string(),"body":{}}))
                .is_none()
        );
        assert!(resolve(
            json!({"action":"deviceAccess","id":d.id,"confirmed":true,"body":{"allow":true}})
        )
        .is_some());
        assert_eq!(
            resolve(json!({"action":"canvases"})).unwrap().query[0].1,
            "catalog"
        );
    }
}

#[cfg(test)]
mod friend_item_tests {
    use super::*;
    #[test]
    fn attachment_path_rejects_untrusted_paths() {
        assert_eq!(
            friend_item("a", Some("123:9")).unwrap(),
            "/friends/a/messages/123/items/9"
        );
        for bad in [
            "",
            "0:0",
            "1:10",
            "1:-1",
            "1:1/2",
            "1:0?q",
            "../../1:1",
            "1:0:0",
        ] {
            assert!(friend_item("a", Some(bad)).is_err());
        }
    }
}
