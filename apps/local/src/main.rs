mod db;
mod editor;
mod explain;
mod history;
mod http;
mod library;
mod link;
mod model;
mod progress;
mod reuse;
use information_core::placement as projection;
mod runtime;
mod service;
mod structure;
#[cfg(test)]
mod tests;
use std::{
    env,
    path::PathBuf,
    sync::{Arc, Mutex},
};

fn data_dir() -> std::io::Result<PathBuf> {
    if let Some(custom) = env::var_os("CO_GROWTH_DATA") {
        return Ok(custom.into());
    }
    let base = env::var_os("LOCALAPPDATA")
        .or_else(|| env::var_os("XDG_DATA_HOME"))
        .map(PathBuf::from)
        .or_else(|| env::var_os("HOME").map(|p| PathBuf::from(p).join(".local/share")))
        .ok_or_else(|| std::io::Error::other("Please set CO_GROWTH_DATA"))?;
    Ok(base.join("CoGrowthLocal"))
}
#[tokio::main]
async fn main() -> std::io::Result<()> {
    let root = env::var_os("CO_GROWTH_WEB")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../web/dist"));
    if !root.join("index.html").is_file() {
        return Err(std::io::Error::other(
            "Run pnpm build before starting the local workspace.",
        ));
    }
    let data = data_dir()?;
    std::fs::create_dir_all(&data)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if env::var_os("CO_GROWTH_DATA").is_none() {
            std::fs::set_permissions(&data, std::fs::Permissions::from_mode(0o700))?;
        }
    }
    let db = db::open(&data.join("library.sqlite3"))
        .map_err(|_| std::io::Error::other("Cannot open local library"))?;
    let s = db::Store::authorized(&db, "personal")
        .map_err(|_| std::io::Error::other("Missing personal space"))?;
    if db
        .query_row(
            "SELECT COUNT(*) FROM objects WHERE space='personal'",
            [],
            |r| r.get::<_, usize>(0),
        )
        .unwrap_or(1)
        == 0
    {
        let tx = db.unchecked_transaction().map_err(std::io::Error::other)?;
        s.new_canvas("第一幅画布")
            .map_err(|_| std::io::Error::other("Cannot create a canvas"))?;
        tx.commit().map_err(std::io::Error::other)?;
    }
    let port = env::var("CO_GROWTH_PORT")
        .unwrap_or_else(|_| "4328".into())
        .parse::<u16>()
        .map_err(|_| std::io::Error::other("Invalid port"))?;
    let socket = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port)).await?;
    let host = socket.local_addr()?.to_string();
    let token = format!("{}{}", model::id(), model::id());
    println!("Co-Growth · 本地版\n请用本机浏览器打开以下私人链接，请勿转发。\nhttp://{host}/#unlock={token}");
    axum::serve(
        socket,
        http::router(http::App {
            db: Arc::new(Mutex::new(db)),
            root,
            host,
            token,
        }),
    )
    .await
}
