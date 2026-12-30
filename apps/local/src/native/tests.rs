use super::*;
use reqwest::{Client, StatusCode};
use serde_json::{json, Value};
use std::{ffi::CString, net::TcpListener, time::Duration};

#[test]
fn guest_writes_survive_reopen_but_its_token_cannot_be_replayed() {
    let dir = tempfile::tempdir().unwrap();
    let open = || Host::open(dir.path().to_owned()).unwrap();
    let app = open();
    assert!(Host::open(dir.path().to_owned()).is_err());
    let client = Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(5))
        .build()
        .unwrap();
    let first_key = app.accounts.launch_key().unwrap();
    let origin = format!("http://{}", app.host);
    assert!(app.entry().unwrap().starts_with("http://127.0.0.1:"));
    let id = app._runtime.block_on(async {
        let root = client.get(format!("{origin}/")).send().await.unwrap();
        assert_eq!(root.status(), StatusCode::OK);
        assert!(root.headers()["content-security-policy"].to_str().unwrap().contains("frame-ancestors 'none'"));
        assert!(!root.text().await.unwrap().contains(&first_key));
        let request = || client.get(format!("{origin}/api/session"));
        assert_eq!(request().send().await.unwrap().status(), StatusCode::FORBIDDEN);
        for (name, value) in [("host","example.invalid"), ("origin","https://example.invalid"),
                              ("sec-fetch-site","cross-site")] {
            assert_eq!(request().bearer_auth(&first_key).header(name,value)
                .send().await.unwrap().status(), StatusCode::FORBIDDEN);
        }
        let url = format!("{origin}/api/spaces/personal/commands/{}", crate::model::id());
        let create = || client.post(&url).bearer_auth(&first_key).header("origin",&origin)
            .json(&json!({"action":"newCard","title":"手机离线记录","content":"断网后重开仍可阅读"}));
        let receipt = create().send().await.unwrap().error_for_status().unwrap().json::<Value>().await.unwrap();
        let retried = create().send().await.unwrap().error_for_status().unwrap().json::<Value>().await.unwrap();
        assert_eq!(receipt,retried);
        receipt["object"].as_str().unwrap().to_owned()
    });
    drop(app);
    let app = open();
    let url = format!("http://{}/api/spaces/personal/projects/{id}", app.host);
    app._runtime.block_on(async {
        assert_eq!(
            client
                .get(&url)
                .bearer_auth(first_key)
                .send()
                .await
                .unwrap()
                .status(),
            StatusCode::FORBIDDEN
        );
        let body = client
            .get(&url)
            .bearer_auth(app.accounts.launch_key().unwrap())
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap()
            .json::<Value>()
            .await
            .unwrap();
        assert_eq!(body["title"], "手机离线记录");
        assert_eq!(body["nodes"][0]["content"], "断网后重开仍可阅读");
    });
}

#[test]
fn occupied_preferred_port_is_never_used_for_navigation() {
    let dir = tempfile::tempdir().unwrap();
    let data = dir.path().join("CoGrowthLocal");
    fs::create_dir(&data).unwrap();
    let other = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).unwrap();
    let addr = other.local_addr().unwrap();
    fs::write(data.join("webview.port"), addr.port().to_string()).unwrap();
    let app = Host::open(dir.path().to_owned()).unwrap();
    assert_ne!(app.host, addr.to_string());
    assert!(app.host.starts_with("127.0.0.1:"));
}

#[test]
fn old_blocked_webview_port_is_replaced() {
    let dir = tempfile::tempdir().unwrap();
    let data = dir.path().join("CoGrowthLocal");
    fs::create_dir(&data).unwrap();
    fs::write(data.join("webview.port"), "6669").unwrap();
    let app = Host::open(dir.path().to_owned()).unwrap();
    let port = fs::read_to_string(data.join("webview.port"))
        .unwrap()
        .parse()
        .unwrap();
    assert!(crate::web_port(port));
    assert_eq!(app.host, format!("127.0.0.1:{port}"));
}

#[test]
fn bridge_rejects_invalid_storage_and_non_product_navigation() {
    let mut out = [0 as c_char; 192];
    let relative = CString::new("not-absolute").unwrap();
    assert_eq!(
        unsafe { cg_local_entry(relative.as_ptr(), out.as_mut_ptr(), out.len()) },
        0
    );
    let permit = |text: &str| {
        let text = CString::new(text).unwrap();
        unsafe { cg_local_external(text.as_ptr()) == 1 }
    };
    let site = account::cloud::site();
    let login = format!("{site}/#connect-device/{}", "a".repeat(32));
    assert!(permit(&login));
    assert!(permit(&format!("{login}/online")));
    for tool in ["information", "model-reviews", "file-reverse-rag"] {
        assert!(permit(&format!("{site}/#{tool}")));
    }
    for denied in [
        "file:///data",
        "intent://data",
        "http://127.0.0.1:9999",
        "https://example.org/#information",
        &format!("{login}?token=value"),
        &format!("{site}/#information/extra"),
        &format!("{site}.invalid/#information"),
        &format!("{site}/#unlock=secret"),
    ] {
        assert!(!permit(denied));
    }
}
