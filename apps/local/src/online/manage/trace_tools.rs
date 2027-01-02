//! Public bundle reads use the signed online session. Source material,
//! publication, imports and trash always require personal-space access.
use super::{uuid, Error, Method, Operation, Request, Result};

pub(super) fn resolve(input: Request) -> Result<Operation> {
    let action = input.action.as_str();
    let id = || uuid(input.id.as_deref());
    let target = || uuid(input.target.as_deref());
    let mut query = Vec::new();
    if action != "traceSources" && !input.query.is_empty() {
        return Err(Error::Invalid);
    }
    let (method, path): (Method, String) = match action {
        "traceSources" => {
            for (key, value) in input.query {
                let valid = match key.as_str() {
                    "kind" => matches!(value.as_str(), "canvas" | "card" | "graph"),
                    "q" => value.encode_utf16().count() <= 120,
                    "body" => matches!(value.as_str(), "0" | "1"),
                    _ => false,
                };
                if !valid {
                    return Err(Error::Invalid);
                }
                query.push((key, value));
            }
            (Method::GET, "/traces/sources".into())
        }
        "withdrawTrace" => (Method::DELETE, format!("/traces/{}", id()?)),
        "bundles" => (Method::GET, "/trace-bundles".into()),
        "bundle" => (Method::GET, format!("/trace-bundles/{}", id()?)),
        "bundleUnlock" => (Method::POST, format!("/trace-bundles/{}/unlock", id()?)),
        "bundlePreview" => (Method::POST, "/trace-bundles/preview".into()),
        "bundleCreate" => (Method::POST, "/trace-bundles".into()),
        "bundleEdit" => (Method::PUT, format!("/trace-bundles/{}", id()?)),
        "bundleManage" => (Method::PATCH, format!("/trace-bundles/{}", id()?)),
        "bundleItem" => (
            Method::GET,
            format!("/trace-bundles/{}/items/{}", id()?, target()?),
        ),
        "bundleImport" => (
            Method::POST,
            format!("/trace-bundles/{}/items/{}/import", id()?, target()?),
        ),
        "trashedCards" => {
            query.push(("scope".into(), "trash".into()));
            query.push(("view".into(), "recycle".into()));
            (Method::GET, "/cards".into())
        }
        "restoreCard" => (Method::POST, format!("/cards/{}/restore", id()?)),
        "purgeCard" => (Method::DELETE, format!("/cards/{}/permanent", id()?)),
        _ => return Err(Error::Invalid),
    };
    let needs_body = method != Method::GET && !matches!(action, "purgeCard" | "restoreCard");
    if needs_body != input.body.is_some()
        || input.body.as_ref().is_some_and(|body| !body.is_object())
        || (method != Method::GET
            && !matches!(action, "bundlePreview" | "bundleUnlock")
            && !input.confirmed)
    {
        return Err(Error::Invalid);
    }
    Ok(Operation {
        method,
        path,
        query,
        body: input.body,
        permissions: false,
        personal: !matches!(action, "bundles" | "bundle" | "bundleUnlock" | "bundleItem"),
        ends_session: false,
        shield: None,
        one_time_key: false,
        seconds: 45,
        feedback: false,
        attachment: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use uuid::Uuid;

    #[test]
    fn only_public_reads_skip_workspace_access() {
        let id = Uuid::new_v4().to_string();
        let resolve = |val| super::resolve(serde_json::from_value(val).unwrap());
        assert!(
            !resolve(json!({"action":"bundleItem","id":id,"target":id}))
                .unwrap()
                .personal
        );
        let import = json!({"action":"bundleImport","id":id,"target":id,"body":{"version":1}});
        assert!(resolve(import.clone()).is_err());
        let mut approved = import;
        approved["confirmed"] = json!(true);
        assert!(resolve(approved).unwrap().personal);
        assert!(resolve(json!({"action":"bundleItem","id":id,"target":"../auth"})).is_err());
        assert!(
            resolve(json!({"action":"traceSources","query":{"kind":"canvas","q":"x"}}))
                .unwrap()
                .personal
        );
        assert!(resolve(json!({"action":"traceSources","query":{"body":"2"}})).is_err());
    }

    #[test]
    fn trash_scope_and_confirmation_cannot_be_overridden() {
        let id = Uuid::new_v4().to_string();
        let resolve = |val| super::resolve(serde_json::from_value(val).unwrap());
        let trash = resolve(json!({"action":"trashedCards"})).unwrap();
        assert!(trash.personal);
        assert_eq!(
            trash.query,
            [
                ("scope".to_string(), "trash".to_string()),
                ("view".to_string(), "recycle".to_string())
            ]
        );
        assert!(resolve(json!({"action":"trashedCards","query":{"scope":"all"}})).is_err());
        for action in ["restoreCard", "purgeCard"] {
            assert!(resolve(json!({"action":action,"id":id})).is_err());
            assert!(resolve(json!({"action":action,"id":"../auth","confirmed":true})).is_err());
            assert!(
                resolve(json!({"action":action,"id":id,"confirmed":true}))
                    .unwrap()
                    .personal
            );
        }
    }
}
