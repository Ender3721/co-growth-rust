//! macOS only. Use a fresh guest, the public C bridge and the real HTTP
//! endpoints without reading a user's HOME or requiring a file chooser.
use super::*;
use reqwest::{Client, StatusCode};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{ffi::CString, time::Duration};

#[test]
fn explicit_review_then_read_only_access_ends_on_window_close() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path().canonicalize().unwrap();
    let workspace = home.join("project");
    let digest = |s: &str| format!("{:x}", Sha256::digest(s.as_bytes()));
    let key = digest(workspace.to_str().unwrap());
    let binding = crate::model::id();
    let token = "c".repeat(64);
    let directory = home.join("rooms").join(&key);
    fs::create_dir_all(&directory).unwrap();
    let request = json!({"workspace":workspace,"dedicated":false,"proof":digest(&token),
        "binding_id":binding,"expires":crate::model::now()+600_000});
    fs::write(directory.join("request.json"), request.to_string()).unwrap();

    let entry = start(&home).unwrap();
    let (origin, owner) = entry.split_once("/#unlock=").unwrap();
    let accounts = INSTANCE.lock().unwrap().as_ref().unwrap().accounts.clone();
    let view = accounts
        .with_current(|a, _| {
            let db = a.db.lock().unwrap();
            Ok(crate::db::Store::authorized(&db, "personal")?
                .new_canvas("Local")?
                .id)
        })
        .unwrap();
    let folder = CString::new(directory.to_str().unwrap()).unwrap();
    let space_id = CString::new("personal").unwrap();
    let view_id = CString::new(view.as_str()).unwrap();
    let stage =
        || unsafe { cg_local_room_choice(folder.as_ptr(), space_id.as_ptr(), view_id.as_ptr()) };

    let client = Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(5))
        .build()
        .unwrap();
    let pending = || {
        client
            .get(format!("{origin}/api/room?requests=true"))
            .bearer_auth(owner)
    };
    let agent = || {
        client
            .post(format!("{origin}/room"))
            .header("authorization", format!("Room {token}"))
            .json(&json!({"binding_id":binding,"operation":{"action":"status"}}))
    };
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap()
        .block_on(async {
            let before = pending()
                .send()
                .await
                .unwrap()
                .json::<Value>()
                .await
                .unwrap();
            assert_eq!(before["pending"], json!([]));
            assert_eq!(stage(), 1);
            let review = pending()
                .send()
                .await
                .unwrap()
                .json::<Value>()
                .await
                .unwrap();
            assert_eq!(review["pending"][0]["key"], key);
            assert!(review["current"].is_null());
            assert_eq!(
                agent().send().await.unwrap().status(),
                StatusCode::FORBIDDEN
            );
            assert_eq!(
                unsafe {
                    cg_local_room_choice(std::ptr::null(), std::ptr::null(), std::ptr::null())
                },
                1
            );
            let cancelled = pending()
                .send()
                .await
                .unwrap()
                .json::<Value>()
                .await
                .unwrap();
            assert_eq!(cancelled["pending"], json!([]));
            assert_eq!(stage(), 1);
            let approval = client
                .post(format!("{origin}/api/room"))
                .bearer_auth(owner)
                .header("origin", origin)
                .json(&json!({"action":"connect","binding_id":binding,
                "space":"personal","view":view,"key":key,"write":false}))
                .send()
                .await
                .unwrap();
            assert_eq!(approval.status(), StatusCode::OK);
            let access = agent().send().await.unwrap().json::<Value>().await.unwrap();
            assert_eq!(access["write"], false);
            cg_local_end_room();
            // This request must fail before WebKit has refreshed the UI.
            assert_eq!(
                agent().send().await.unwrap().status(),
                StatusCode::FORBIDDEN
            );
            let closed = pending()
                .send()
                .await
                .unwrap()
                .json::<Value>()
                .await
                .unwrap();
            assert!(closed["current"].is_null());
        });
    drop(INSTANCE.lock().unwrap().take());
}
