//! An explicitly selected Chat Completions endpoint, independent of Co-Growth.
use super::{card, client, reply, Input};
use crate::{
    account::{model_vault::Profile, Active},
    model::{Error, Result},
};
use serde_json::{json, Value};
use std::net::IpAddr;
use std::time::Duration;

const ADDRESS: Error = Error::Rule(
    "请输入公开的 HTTPS 服务地址，例如 https://api.example.com/v1。请勿在地址中放密钥。",
);
const UNREACHABLE: Error =
    Error::Rule("自己的 API 未响应，请核对网络和服务地址。输入已保留，没有转发给其他服务。");
const INVALID_REPLY: Error = Error::Rule("自己的 API 未返回可用的文本，请核对模型和接口格式。");

pub(crate) fn endpoint(value: &str) -> Result<String> {
    let path = value.strip_prefix("https://").ok_or(ADDRESS)?;
    let (authority, route) = path.split_once('/').unwrap_or((path, ""));
    let hostname = authority
        .strip_suffix(":443")
        .unwrap_or(authority)
        .to_ascii_lowercase();
    let label = |s: &str| {
        !s.is_empty()
            && s.len() <= 63
            && !s.starts_with('-')
            && !s.ends_with('-')
            && !s.starts_with("xn--")
            && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
    };
    if value.len() > 512
        || hostname.len() > 253
        || !hostname.contains('.')
        || !hostname.split('.').all(label)
        || !hostname
            .rsplit('.')
            .next()
            .is_some_and(|s| s.len() >= 2 && s.bytes().all(|b| b.is_ascii_alphabetic()))
        || [
            ".local",
            ".internal",
            ".localdomain",
            ".localhost",
            ".home",
            ".lan",
            ".arpa",
        ]
        .iter()
        .any(|s| hostname.ends_with(s))
    {
        return Err(ADDRESS);
    }
    let route = route.trim_end_matches('/');
    if !route.is_empty()
        && route.split('/').any(|part| {
            part.is_empty()
                || matches!(part, "." | "..")
                || !part
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        })
    {
        return Err(ADDRESS);
    }
    let mut url = format!("https://{hostname}");
    if !route.is_empty() {
        url.push('/');
        url.push_str(route);
    }
    if !url.ends_with("/chat/completions") {
        url.push_str("/chat/completions");
    }
    let parsed = reqwest::Url::parse(&url).map_err(|_| ADDRESS)?;
    if parsed.host_str() != Some(&hostname) || parsed.as_str() != url || url.len() > 512 {
        return Err(ADDRESS);
    }
    Ok(url)
}

fn public(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(ip) => !matches!(
            ip.octets(),
            [0 | 10 | 127 | 224..=255, ..]
                | [100, 64..=127, ..]
                | [169, 254, ..]
                | [172, 16..=31, ..]
                | [192, 0, 0 | 2, _]
                | [192, 88, 99, _]
                | [192, 168, ..]
                | [198, 18 | 19, ..]
                | [198, 51, 100, _]
                | [203, 0, 113, _]
        ),
        IpAddr::V6(ip) => {
            let [a, b, ..] = ip.segments();
            (0x2000..0x4000).contains(&a)
                && !matches!(
                    (a, b),
                    (0x2001, 0..=0x1ff | 0xdb8) | (0x2002, _) | (0x3fff, 0..=0xfff)
                )
        }
    }
}

async fn connect(p: &Profile) -> Result<reqwest::Client> {
    let checked = endpoint(&p.endpoint)?;
    if checked != p.endpoint {
        return Err(ADDRESS);
    }
    let url = reqwest::Url::parse(&checked).map_err(|_| ADDRESS)?;
    let host = url.host_str().ok_or(ADDRESS)?;
    // Validate once, then bind this call to those exact answers. TLS still
    // checks the hostname. Neither redirects nor system proxies may retarget it.
    let addrs: Vec<_> =
        tokio::time::timeout(Duration::from_secs(6), tokio::net::lookup_host((host, 443)))
            .await
            .map_err(|_| UNREACHABLE)?
            .map_err(|_| UNREACHABLE)?
            .collect();
    if addrs.is_empty() || addrs.iter().any(|a| !public(a.ip())) {
        return Err(ADDRESS);
    }
    client()
        .https_only(true)
        .no_proxy()
        .resolve_to_addrs(host, &addrs)
        .build()
        .map_err(|_| UNREACHABLE)
}

fn payload(p: &Profile, input: &Input) -> Result<Value> {
    Ok(json!({"model":p.model,"stream":false,"messages":[
        {"role":"system","content":input.instruction()},
        {"role":"user","content":serde_json::to_string(input)?}
    ]}))
}
async fn send(request: reqwest::RequestBuilder, p: &Profile, input: &Input) -> Result<Value> {
    let response = request
        .bearer_auth(&p.secret)
        .json(&payload(p, input)?)
        .send()
        .await
        .map_err(|_| UNREACHABLE)?;
    match response.status().as_u16() {
        200..=299 => {}
        300..=399 => {
            return Err(Error::Rule(
                "服务要求跳转，已停止。请直接填写最终接口地址。",
            ))
        }
        401 | 403 => return Err(Error::Rule("服务商拒绝了请求，请检查 API 密钥和模型权限。")),
        429 => {
            return Err(Error::Rule(
                "服务商暂时无法处理请求，请检查额度或稍后再试。",
            ))
        }
        _ => return Err(INVALID_REPLY),
    }
    let result = reply(response).await.map_err(|_| INVALID_REPLY)?;
    let text = result["choices"][0]["message"]["content"]
        .as_str()
        .ok_or(INVALID_REPLY)?;
    if text.contains(&p.secret) {
        return Err(INVALID_REPLY);
    }
    card(input.title(), text).map_err(|_| INVALID_REPLY)
}
pub(super) async fn run(a: &Active, revision: &str, input: Input) -> Result<Value> {
    let (p, mut changed) = a.models.approved(revision)?;
    tokio::select! {
        biased;
        _=changed.changed()=> Err(Error::Rule("API 配置已变更，本次请求已停止等待。")),
        result=async {let c=connect(&p).await?;send(c.post(&p.endpoint),&p,&input).await}=>result,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::account::model_vault::Change;
    use axum::{
        http::{HeaderMap, StatusCode},
        response::Redirect,
        routing::post,
        Json, Router,
    };
    #[test]
    fn validate_final_address_before_looking_it_up() {
        for bad in [
            "http://api.example.com",
            "https://localhost",
            "https://127.0.0.1",
            "https://[::1]",
            "https://api.example.com:81",
            "https://a.example.com/v1?secret=xx",
            "https://a.example.com/#test",
            "https://guest@api.example.com",
            "https://api.example.com/v1/../account",
            "https://api.example.com%20",
            "https://services.local",
            "https://api.example.com/one//two",
            "https://1.2.3.4",
            "https://vendor.lan",
            "https://api.example.com/a%2fb",
            "https://app.localhost",
            "https://a.b.example.com\\test",
        ] {
            assert!(endpoint(bad).is_err(), "{bad}");
        }
        let target = "https://api.example.com/v1/chat/completions";
        for good in [
            "https://API.EXAMPLE.com/v1/",
            "https://api.example.com:443/v1",
            target,
        ] {
            assert_eq!(endpoint(good).unwrap(), target);
        }
        for bad in [
            "127.0.0.1",
            "10.0.0.2",
            "100.64.0.1",
            "172.20.0.1",
            "192.0.2.10",
            "192.168.2.1",
            "169.254.0.1",
            "::1",
            "::ffff:127.0.0.1",
            "fe80::1",
            "fc01::5",
            "2001:db8::1",
            "2002::1",
        ] {
            assert!(!public(bad.parse().unwrap()));
        }
        assert!(public("1.1.1.1".parse().unwrap()));
        assert!(public("2606:4700::1111".parse().unwrap()));
    }
    #[tokio::test]
    async fn transport_uses_only_reviewed_fields_and_no_redirects_or_diagnostics() {
        let root = tempfile::tempdir().unwrap();
        let (accounts, key) = crate::account::Accounts::open(root.path().into()).unwrap();
        let active = accounts
            .authorized(format!("Bearer {key}").as_bytes(), false)
            .unwrap();
        let profile = active
            .models
            .change(Change::Save {
                previous: None,
                endpoint: "https://api.example.com/v1".into(),
                model: "trial".into(),
                secret: "test-only-abc".into(),
            })
            .unwrap();
        let (p, _) = active
            .models
            .approved(profile["profile"]["revision"].as_str().unwrap())
            .unwrap();
        let input = Input {
            intent: None,
            question: None,
            term: "叶片".into(),
            context: None,
            hint: Some("简短".into()),
        };
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let replies = Router::new()
            .route(
                "/ok",
                post(|headers: HeaderMap, Json(body): Json<Value>| async move {
                    assert_eq!(headers["authorization"], "Bearer test-only-abc");
                    assert!(headers.get("cookie").is_none());
                    assert_eq!(body.as_object().unwrap().len(), 3);
                    assert_eq!(body["model"], "trial");
                    assert_eq!(body["stream"], false);
                    assert_eq!(body["messages"].as_array().unwrap().len(), 2);
                    assert_eq!(body["messages"][1]["role"], "user");
                    let raw = body["messages"][1]["content"].as_str().unwrap();
                    assert_eq!(
                        serde_json::from_str::<Value>(raw).unwrap(),
                        json!({"term":"叶片","hint":"简短"})
                    );
                    Json(json!({"choices":[{"message":{"content":"叶的扁平部分。"}}]}))
                }),
            )
            .route("/redirect", post(|| async { Redirect::temporary("/ok") }))
            .route(
                "/echo",
                post(|| async {
                    Json(json!({"choices":[{"message":{"content":"secret test-only-abc"}}]}))
                }),
            )
            .route("/large", post(|| async { "x".repeat(140000) }))
            .route(
                "/failed",
                post(|| async { (StatusCode::UNAUTHORIZED, "secret test-only-abc") }),
            );
        let server = tokio::spawn(async move { axum::serve(listener, replies).await.unwrap() });
        let http = client().no_proxy().build().unwrap();
        let req = |suffix: &str| http.post(format!("http://127.0.0.1:{port}/{suffix}"));
        assert_eq!(
            send(req("ok"), &p, &input).await.unwrap(),
            json!({"title":"叶片","content":"叶的扁平部分。"})
        );
        for route in ["redirect", "echo", "large", "failed"] {
            let error = send(req(route), &p, &input).await.unwrap_err();
            assert!(!format!("{error:?}").contains("test-only-abc"));
        }
        server.abort();
    }

    #[test]
    fn approval_for_one_service_does_not_approve_another() {
        use crate::{
            db,
            db::Store,
            explain::{allowed, Request},
            runtime::{control, Audience},
        };
        let mut db = db::open(":memory:".as_ref()).unwrap();
        for (n, next) in ["ai.hosted", "ai.personal", "ai.hosted", "ai.personal"]
            .iter()
            .enumerate()
        {
            let mut request =
                json!({"revision":n,"operation":{"op":"connect","slot":"model","id":next}});
            let preview = control(
                &mut db,
                Audience::Personal,
                serde_json::from_value(request.clone()).unwrap(),
            )
            .unwrap();
            assert_eq!(preview["outbound"], true);
            assert_eq!(preview["provider"], *next);
            request["confirm"] = preview["token"].clone();
            assert!(control(
                &mut db,
                Audience::Personal,
                serde_json::from_value(request.clone()).unwrap()
            )
            .is_err());
            request["outbound"] = json!(true);
            control(
                &mut db,
                Audience::Personal,
                serde_json::from_value(request).unwrap(),
            )
            .unwrap();
        }
        let s = Store::authorized(&db, "personal")
            .unwrap()
            .for_session(Audience::Personal);
        let mut body =
            json!({"provider":"ai.personal","input":{"term":"叶片"},"key":crate::model::id()});
        let check = |v| allowed(&s, &serde_json::from_value(v).unwrap());
        assert!(check(body.clone()).is_err());
        body["revision"] = json!(crate::model::id());
        assert!(check(body.clone()).is_err());
        body["allowOutbound"] = Value::Bool(true);
        check(body.clone()).unwrap();
        body["url"] = json!("https://api.example.com");
        assert!(serde_json::from_value::<Request>(body).is_err());
    }
}
