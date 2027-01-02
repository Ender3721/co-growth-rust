//! A process-scoped owner session on a numeric loopback address. Never accept
//! an arbitrary Host, a foreign document or a client-selected filesystem path.
use crate::{
    account::{Accounts, Active},
    db::Store,
    library::Filter,
    model::*,
    service,
};
use axum::{
    body::Body,
    extract::{DefaultBodyLimit, Path, Query, Request, State},
    http::{header, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post, put},
    Extension, Json, Router,
};
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::{json, Value};
#[cfg(not(feature = "embedded"))]
use std::path::PathBuf;
use std::sync::Arc;
#[cfg(feature = "embedded")]
include!(concat!(env!("OUT_DIR"), "/assets.rs"));

#[derive(Clone)]
pub struct App {
    pub accounts: Arc<Accounts>,
    pub documents: crate::cgraph::Documents,
    pub host: String,
    #[cfg(not(feature = "embedded"))]
    pub root: PathBuf,
}
impl Active {
    pub(crate) async fn run<F>(&self, operation: F) -> Result<Json<Value>>
    where
        F: FnOnce(&mut Connection) -> Result<Value> + Send + 'static,
    {
        let db = self.db.clone();
        tokio::task::spawn_blocking(move || {
            let mut db = db.lock().map_err(|_| Error::Storage)?;
            operation(&mut db).map(Json)
        })
        .await
        .map_err(|_| Error::Storage)?
    }
}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let (code, msg) = match self {
            Error::Rule(message) => (400, message),
            Error::Missing => (404, "当前空间找不到这个对象"),
            Error::Invalid => (400, "数据格式或连接无效"),
            Error::Conflict => (409, "其他位置已保存更新。请重新载入或将草稿另存为副本。"),
            Error::Forbidden => (403, "请从本机启动链接重新进入"),
            Error::InUse => (409, "对象仍在使用中，请先移除相关位置。"),
            Error::Stopped => (409, "此操作所需的功能已停用，可在基础设置中恢复。"),
            Error::Storage => (500, "保存未完成，请检查本地存储。"),
            Error::Revoked => (401, "设备授权已失效，请重新登录。"),
            Error::ModelChanged => (409, "API 设置已经改变。请重新确认接收方。"),
            Error::Offline => (423, "已设为离线。切回在线后可继续。"),
            Error::OnlineConsent => (412, "请在本机联网权限中允许使用联网功能。"),
            Error::Limited => (429, "请求频繁，请稍后重试。"),
            Error::Unavailable => (503, "服务暂时不可用，输入已保留。"),
        };
        (
            StatusCode::from_u16(code).unwrap(),
            Json(json!({"error":msg})),
        )
            .into_response()
    }
}
async fn check(State(app): State<App>, mut req: Request, next: Next) -> Response {
    let headers = req.headers();
    if headers.get(header::HOST).and_then(|v| v.to_str().ok()) != Some(&app.host)
        || headers
            .get(header::ORIGIN)
            .is_some_and(|v| v.as_bytes() != format!("http://{}", app.host).as_bytes())
        || headers
            .get("sec-fetch-site")
            .is_some_and(|v| !matches!(v.as_bytes(), b"none" | b"same-origin"))
    {
        return Error::Forbidden.into_response();
    }
    if req.uri().path().starts_with("/api/") {
        let auth = headers
            .get(header::AUTHORIZATION)
            .map_or(&[][..], |h| h.as_bytes());
        let session = req.uri().path().starts_with("/api/session");
        match app.accounts.authorized(auth, session) {
            Ok(active) => {
                req.extensions_mut().insert(active);
            }
            Err(e) => return e.into_response(),
        }
    }
    let mut response = next.run(req).await;
    let h = response.headers_mut();
    h.insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    h.insert("x-content-type-options", "nosniff".parse().unwrap());
    h.insert("referrer-policy", "no-referrer".parse().unwrap());
    h.insert("content-security-policy","default-src 'self'; connect-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'".parse().unwrap());
    response
}
async fn asset(State(_app): State<App>, req: Request) -> Result<Response> {
    let path = req.uri().path();
    let (key, mime) = if path == "/" || path == "/index.html" {
        ("index.html", "text/html; charset=utf-8")
    } else {
        let name = path.strip_prefix("/assets/").ok_or(Error::Missing)?;
        if name.is_empty()
            || name.contains("..")
            || !name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_-.".contains(&b))
        {
            return Err(Error::Missing);
        }
        let mime = match name.rsplit('.').next() {
            Some("js" | "mjs") => "text/javascript",
            Some("css") => "text/css",
            Some("woff2") => "font/woff2",
            Some("svg") => "image/svg+xml",
            Some("png") => "image/png",
            Some("wasm") => "application/wasm",
            _ => return Err(Error::Missing),
        };
        (&path[1..], mime)
    };
    #[cfg(feature = "embedded")]
    let body = match embedded_asset(key) {
        Some(bytes) => Body::from(bytes),
        None => Body::from(_app.accounts.panel(key)?),
    };
    #[cfg(not(feature = "embedded"))]
    let body = {
        _app.accounts.check_panel(key)?;
        Body::from(
            tokio::fs::read(_app.root.join(key))
                .await
                .map_err(|_| Error::Missing)?,
        )
    };
    Ok(([(header::CONTENT_TYPE, mime)], body).into_response())
}
type Reply = Result<Json<Value>>;
async fn catalog(Extension(a): Extension<Active>, Path(space): Path<Id>) -> Reply {
    let audience = a.audience();
    a.run(move |db| {
        Store::authorized(db, &space)?
            .for_session(audience)
            .catalog()
    })
    .await
}
#[cfg(test)]
#[tokio::test]
async fn catalog_exposes_synced_days_only_to_the_active_personal_profile() {
    let dir = tempfile::tempdir().unwrap();
    let (desktop, secret) = Accounts::open(dir.path().to_path_buf()).unwrap();
    let session = |key: &str| {
        desktop
            .authorized(format!("Bearer {key}").as_bytes(), false)
            .unwrap()
    };
    let guest = session(&secret);
    let profile = serde_json::from_value(json!({
        "id":"a".repeat(32),"name":"sample","account":id(),"personal":true,
        "until":now()+60000,"token":format!("dv1.{}","b".repeat(43)),"offline":true
    }))
    .unwrap();
    let login = desktop.switch(&guest, Some(profile)).unwrap();
    let user = session(login["session"].as_str().unwrap());
    let days = json!([{"day":"2026-01-14","count":3},{"day":"2026-02-22","count":8}]);
    let parsed: Vec<crate::activity::Day> = serde_json::from_value(days.clone()).unwrap();
    crate::activity::remember(&user.db.lock().unwrap(), &parsed).unwrap();
    let page = catalog(Extension(user.clone()), Path("personal".into()))
        .await
        .unwrap()
        .0;
    assert_eq!(page["accountActivity"], days);
    let other = service::execute(
        &mut user.db.lock().unwrap(),
        "personal",
        &id(),
        json!({"action":"newSpace","title":"local"}),
    )
    .unwrap();
    let local = catalog(
        Extension(user.clone()),
        Path(other["space"].as_str().unwrap().into()),
    )
    .await
    .unwrap()
    .0;
    assert!(local["accountActivity"].is_null());
    let logout = desktop.switch(&user, None).unwrap();
    let guest = session(logout["session"].as_str().unwrap());
    let home = catalog(Extension(guest), Path("personal".into()))
        .await
        .unwrap()
        .0;
    assert!(home["accountActivity"].is_null());
}
async fn detail(Extension(a): Extension<Active>, Path((space, v)): Path<(Id, Id)>) -> Reply {
    a.run(move |db| {
        let mut detail = Store::authorized(db, &space)?
            .require("canvas.library")?
            .detail(&v)?;
        let attached: bool = db.query_row(
            "SELECT EXISTS(SELECT 1 FROM graph_documents d,json_each(d.manifest,'$.parts') part
            WHERE d.space=?1 AND d.view=?2 AND json_extract(part.value,'$.name') LIKE 'media/%')",
            [&space, &v],
            |row| row.get(0),
        )?;
        if attached {
            detail["canvas"]["file_attachments"] = serde_json::json!(true);
        }
        Ok(detail)
    })
    .await
}
async fn document(Extension(a): Extension<Active>, Path((space, id)): Path<(Id, Id)>) -> Reply {
    let audience = a.audience();
    a.run(move |db| {
        Store::authorized(db, &space)?
            .for_session(audience)
            .document(&id)
    })
    .await
}
async fn projects(
    Extension(a): Extension<Active>,
    Path(space): Path<Id>,
    Query(q): Query<crate::projects::ProjectQuery>,
) -> Reply {
    let audience = a.audience();
    a.run(move |db| {
        Store::authorized(db, &space)?
            .for_session(audience)
            .projects(q)
    })
    .await
}
async fn list(
    Extension(a): Extension<Active>,
    Path(space): Path<Id>,
    Query(q): Query<Filter>,
) -> Reply {
    let audience = a.audience();
    a.run(move |db| {
        Store::authorized(db, &space)?
            .for_session(audience)
            .require(if q.favorites == Some(1) {
                "favorites"
            } else {
                "object.operations"
            })?
            .list(q)
    })
    .await
}
#[derive(Deserialize, Default)]
struct DetailOptions {
    sources: Option<bool>,
}
async fn read(
    Extension(a): Extension<Active>,
    Path((space, obj)): Path<(Id, Id)>,
    Query(options): Query<DetailOptions>,
) -> Reply {
    let audience = a.audience();
    a.run(move |db| {
        Store::authorized(db, &space)?
            .for_session(audience)
            .require("object.operations")?
            .object_detail_with_sources(&obj, options.sources.unwrap_or(false))
    })
    .await
}
async fn favorites(Extension(a): Extension<Active>, Path((space, v)): Path<(Id, Id)>) -> Reply {
    a.run(move |db| {
        Store::authorized(db, &space)?
            .require("favorites")?
            .favorites(&v)
    })
    .await
}
#[derive(Deserialize)]
struct Fav {
    favorite: bool,
}
async fn favorite(
    Extension(a): Extension<Active>,
    Path((space, obj)): Path<(Id, Id)>,
    Json(f): Json<Fav>,
) -> Reply {
    a.run(move |db| {
        Store::authorized(db, &space)?
            .require("favorites")?
            .favorite(&obj, f.favorite)
    })
    .await
}
#[derive(Deserialize)]
struct Revision {
    version: Option<u64>,
}
async fn history(
    Extension(a): Extension<Active>,
    Path((space, obj)): Path<(Id, Id)>,
    Query(rev): Query<Revision>,
) -> Reply {
    a.run(move |db| {
        Store::authorized(db, &space)?
            .require("object.history")?
            .history(&obj, rev.version)
    })
    .await
}
async fn mutate(
    Extension(a): Extension<Active>,
    Path((space, key)): Path<(Id, Id)>,
    Json(body): Json<Value>,
) -> Reply {
    let audience = a.audience();
    a.run(move |db| service::execute_as(db, &space, &key, body, audience))
        .await
}
async fn runtime(Extension(a): Extension<Active>) -> Reply {
    let audience = a.audience();
    a.run(move |db| {
        Store::authorized(db, "personal")?
            .for_session(audience)
            .runtime()
    })
    .await
}
async fn visibility(
    Extension(a): Extension<Active>,
    Json(value): Json<crate::runtime::Visibility>,
) -> Reply {
    a.run(move |db| crate::runtime::set_visibility(db, value))
        .await
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct FileSyncChoice {
    enabled: bool,
}

async fn file_sync_choice(Extension(a): Extension<Active>) -> Reply {
    file_sync_preference(a, None).await
}

async fn set_file_sync_choice(
    Extension(a): Extension<Active>,
    Json(change): Json<FileSyncChoice>,
) -> Reply {
    file_sync_preference(a, Some(change.enabled)).await
}

async fn file_sync_preference(a: Active, change: Option<bool>) -> Reply {
    let d = a
        .device
        .as_ref()
        .filter(|d| d.personal && d.valid())
        .ok_or(Error::Revoked)?;
    let owner = d.account.clone();
    let audience = a.audience();
    a.run(move |db| {
        Store::authorized(db, "personal")?
            .for_session(audience)
            .require("file.cgraph")?
            .require("device.sync")?;
        if let Some(enabled) = change {
            db.execute(
                "INSERT INTO progress(space,kind,id,version,data)
                VALUES ('personal','new_file_sync',?1,1,?2)
                ON CONFLICT(space,kind,id) DO UPDATE SET version=version+1,data=excluded.data",
                [&owner, &enabled.to_string()],
            )?;
        }
        let enabled: bool = db.query_row(
            "SELECT EXISTS(SELECT 1 FROM progress
            WHERE space='personal' AND kind='new_file_sync' AND id=?1 AND data='true')",
            [&owner],
            |row| row.get(0),
        )?;
        Ok(json!({"enabled":enabled, "account":owner}))
    })
    .await
}

async fn skin(Extension(a): Extension<Active>) -> Reply {
    let audience = a.audience();
    a.run(move |db| crate::runtime::skin::read(db, audience))
        .await
}
async fn save_skin(
    Extension(a): Extension<Active>,
    Json(change): Json<crate::runtime::skin::Change>,
) -> Reply {
    let audience = a.audience();
    a.run(move |db| crate::runtime::skin::save(db, audience, change))
        .await
}
async fn model_access(Extension(active): Extension<Active>) -> Reply {
    let vault = active.models;
    tokio::task::spawn_blocking(move || vault.status().map(Json))
        .await
        .map_err(|_| Error::Storage)?
}
async fn update_model_access(
    Extension(active): Extension<Active>,
    input: std::result::Result<
        Json<crate::account::model_vault::Change>,
        axum::extract::rejection::JsonRejection,
    >,
) -> Reply {
    let Json(change) = input.map_err(|_| Error::Invalid)?;
    let vault = active.models;
    tokio::task::spawn_blocking(move || vault.change(change).map(Json))
        .await
        .map_err(|_| Error::Storage)?
}
async fn change(
    Extension(a): Extension<Active>,
    Json(input): Json<crate::runtime::Request>,
) -> Reply {
    let audience = a.audience();
    let result = a
        .run(move |db| crate::runtime::control(db, audience, input))
        .await?;
    #[cfg(windows)]
    if result.0["enabled"]
        .as_array()
        .is_some_and(|v| !v.iter().any(|m| m == "canvas.engineering"))
    {
        a.directories.stop();
    }
    Ok(result)
}
async fn guide(Extension(a): Extension<Active>, Path((space, id)): Path<(Id, Id)>) -> Reply {
    a.run(move |db| Store::authorized(db, &space)?.progress(&id))
        .await
}
async fn save_guide(
    Extension(a): Extension<Active>,
    Path((space, id)): Path<(Id, Id)>,
    Json(value): Json<crate::progress::Guide>,
) -> Reply {
    a.run(move |db| Store::authorized(db, &space)?.save_progress(&id, value))
        .await
}
async fn study(Extension(a): Extension<Active>, Path(space): Path<Id>) -> Reply {
    let audience = a.audience();
    a.run(move |db| Store::authorized(db, &space)?.for_session(audience).study())
        .await
}
#[derive(Deserialize)]
struct ReviewCursor {
    before: Option<Id>,
}
async fn study_history(
    Extension(a): Extension<Active>,
    Path((space, card)): Path<(Id, Id)>,
    Query(cursor): Query<ReviewCursor>,
) -> Reply {
    let audience = a.audience();
    a.run(move |db| {
        Store::authorized(db, &space)?
            .for_session(audience)
            .study_history(&card, cursor.before)
    })
    .await
}
async fn reading(
    Extension(a): Extension<Active>,
    Path(space): Path<Id>,
    Json(input): Json<crate::progress::reading::Input>,
) -> Reply {
    let audience = a.audience();
    a.run(move |db| {
        Store::authorized(db, &space)?
            .for_session(audience)
            .reading(input)
    })
    .await
}
async fn answer(
    Extension(a): Extension<Active>,
    Path(space): Path<Id>,
    Json(value): Json<crate::progress::Answer>,
) -> Reply {
    let audience = a.audience();
    a.run(move |db| {
        Store::authorized(db, &space)?
            .for_session(audience)
            .answer(value)
    })
    .await
}
async fn explain(
    Extension(a): Extension<Active>,
    Path(space): Path<Id>,
    Json(request): Json<crate::explain::Request>,
) -> Reply {
    crate::explain::execute(&a, space, request).await.map(Json)
}
async fn canvas_reply(
    Extension(a): Extension<Active>,
    Json(request): Json<crate::explain::CanvasRequest>,
) -> Reply {
    crate::explain::canvas(&a, request).await.map(Json)
}
pub fn router(a: App) -> Router {
    let routes = Router::new();
    #[cfg(windows)]
    let routes = routes.merge(crate::file_tree::routes());
    #[cfg(any(not(feature = "native"), target_os = "macos"))]
    let routes = routes.merge(crate::room::routes(a.accounts.clone(), &a.host));
    routes
        .merge(crate::account::routes())
        .merge(crate::cgraph::routes(a.documents.clone()))
        .merge(crate::online::routes())
        .merge(crate::plans::routes())
        .route("/", get(asset))
        .route("/index.html", get(asset))
        .route("/assets/{file}", get(asset))
        .route("/api/spaces/{space}/catalog", get(catalog))
        .route("/api/spaces/{space}/guide/{id}", get(guide).put(save_guide))
        .route("/api/spaces/{space}/study", get(study).post(answer))
        .route("/api/spaces/{space}/study/reading", post(reading))
        .route(
            "/api/spaces/{space}/study/reviews/{card}",
            get(study_history),
        )
        .route("/api/spaces/{space}/explain", post(explain))
        .route("/api/session/canvas-reply", post(canvas_reply))
        .route("/api/runtime", get(runtime).post(change))
        .route(
            "/api/model-access",
            get(model_access)
                .post(update_model_access)
                .layer(DefaultBodyLimit::max(8192)),
        )
        .route("/api/runtime/visibility", post(visibility))
        .route(
            "/api/runtime/new-file-sync",
            get(file_sync_choice).post(set_file_sync_choice),
        )
        .route(
            "/api/runtime/skin",
            get(skin).post(save_skin).layer(DefaultBodyLimit::max(1024)),
        )
        .route("/api/spaces/{space}/views/{view}", get(detail))
        .route("/api/spaces/{space}/commands/{key}", post(mutate))
        .route("/api/spaces/{space}/objects", get(list))
        .route("/api/spaces/{space}/projects", get(projects))
        .route("/api/spaces/{space}/projects/{id}", get(document))
        .route(
            "/api/spaces/{space}/objects/favorites/{view}",
            get(favorites),
        )
        .route("/api/spaces/{space}/objects/{object}", get(read))
        .route("/api/spaces/{space}/objects/{object}/history", get(history))
        .route(
            "/api/spaces/{space}/objects/{object}/favorite",
            put(favorite),
        )
        .layer(DefaultBodyLimit::max(64 * 1024 * 1024))
        .layer(middleware::from_fn_with_state(a.clone(), check))
        .with_state(a)
}
