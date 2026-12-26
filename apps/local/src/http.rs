//! A process-scoped owner session on a numeric loopback address. Never accept
//! an arbitrary Host, a foreign document or a client-selected filesystem path.
use crate::{db::Store, library::Filter, model::*, service};
use axum::{
    body::Body,
    extract::{DefaultBodyLimit, Path, Query, Request, State},
    http::{header, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post, put},
    Json, Router,
};
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
};

#[derive(Clone)]
pub struct App {
    pub db: Arc<Mutex<Connection>>,
    pub host: String,
    pub token: String,
    pub root: PathBuf,
}
impl App {
    async fn run<F>(&self, operation: F) -> Result<Json<Value>>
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
            Error::Missing => (404, "当前空间找不到这个对象"),
            Error::Invalid => (400, "数据格式或连接无效"),
            Error::Conflict => (409, "其他位置已保存更新。请重新载入或将草稿另存为副本。"),
            Error::Forbidden => (403, "请从本机启动链接重新进入"),
            Error::InUse => (409, "对象仍在使用中，请先移除相关位置。"),
            Error::Stopped => (409, "此操作所需的功能已停用，可在基础设置中恢复。"),
            Error::Storage => (500, "保存未完成，请检查本地存储。"),
            Error::Unavailable => (503, "服务暂时不可用，输入已保留。"),
        };
        (
            StatusCode::from_u16(code).unwrap(),
            Json(json!({"error":msg})),
        )
            .into_response()
    }
}
async fn check(State(app): State<App>, req: Request, next: Next) -> Response {
    let headers = req.headers();
    if headers.get(header::HOST).and_then(|v| v.to_str().ok()) != Some(&app.host)
        || headers
            .get(header::ORIGIN)
            .is_some_and(|v| v.as_bytes() != format!("http://{}", app.host).as_bytes())
        || headers
            .get("sec-fetch-site")
            .is_some_and(|v| !matches!(v.as_bytes(), b"none" | b"same-origin"))
        || req.uri().path().starts_with("/api/")
            && headers
                .get(header::AUTHORIZATION)
                .is_none_or(|v| v.as_bytes() != format!("Bearer {}", app.token).as_bytes())
    {
        return Error::Forbidden.into_response();
    }
    let mut response = next.run(req).await;
    let h = response.headers_mut();
    h.insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    h.insert("x-content-type-options", "nosniff".parse().unwrap());
    h.insert("referrer-policy", "no-referrer".parse().unwrap());
    h.insert("content-security-policy","default-src 'self'; connect-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'".parse().unwrap());
    response
}
async fn asset(State(a): State<App>, req: Request) -> Result<Response> {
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
    let data = tokio::fs::read(a.root.join(key))
        .await
        .map_err(|_| Error::Missing)?;
    Ok(([(header::CONTENT_TYPE, mime)], Body::from(data)).into_response())
}
type Reply = Result<Json<Value>>;
async fn catalog(State(a): State<App>, Path(space): Path<Id>) -> Reply {
    a.run(move |db| Store::authorized(db, &space)?.catalog())
        .await
}
async fn detail(State(a): State<App>, Path((space, v)): Path<(Id, Id)>) -> Reply {
    a.run(move |db| Store::authorized(db, &space)?.detail(&v))
        .await
}
async fn list(State(a): State<App>, Path(space): Path<Id>, Query(q): Query<Filter>) -> Reply {
    a.run(move |db| Store::authorized(db, &space)?.list(q))
        .await
}
async fn read(State(a): State<App>, Path((space, obj)): Path<(Id, Id)>) -> Reply {
    a.run(move |db| Store::authorized(db, &space)?.object_detail(&obj))
        .await
}
async fn favorites(State(a): State<App>, Path((space, v)): Path<(Id, Id)>) -> Reply {
    a.run(move |db| Store::authorized(db, &space)?.favorites(&v))
        .await
}
#[derive(Deserialize)]
struct Fav {
    favorite: bool,
}
async fn favorite(
    State(a): State<App>,
    Path((space, obj)): Path<(Id, Id)>,
    Json(f): Json<Fav>,
) -> Reply {
    a.run(move |db| Store::authorized(db, &space)?.favorite(&obj, f.favorite))
        .await
}
#[derive(Deserialize)]
struct Revision {
    version: Option<u64>,
}
async fn history(
    State(a): State<App>,
    Path((space, obj)): Path<(Id, Id)>,
    Query(rev): Query<Revision>,
) -> Reply {
    a.run(move |db| Store::authorized(db, &space)?.history(&obj, rev.version))
        .await
}
async fn mutate(
    State(a): State<App>,
    Path((space, key)): Path<(Id, Id)>,
    Json(body): Json<Value>,
) -> Reply {
    a.run(move |db| service::execute(db, &space, &key, body))
        .await
}
pub fn router(a: App) -> Router {
    Router::new()
        .route("/", get(asset))
        .route("/index.html", get(asset))
        .route("/assets/{file}", get(asset))
        .route("/api/spaces/{space}/catalog", get(catalog))
        .route("/api/spaces/{space}/views/{view}", get(detail))
        .route("/api/spaces/{space}/commands/{key}", post(mutate))
        .route("/api/spaces/{space}/objects", get(list))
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
