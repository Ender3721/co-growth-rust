mod account;
mod activity;
mod db;
mod editor;
mod explain;
mod history;
mod http;
#[cfg(all(windows, feature = "embedded"))]
mod launcher;
mod library;
mod link;
mod model;
mod plans;
mod progress;
mod projects;
mod reuse;
mod sync;
use information_core::placement as projection;
mod runtime;
mod service;
mod structure;
#[cfg(test)]
mod tests;
use std::{env, path::PathBuf};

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
    let result = run().await;
    #[cfg(all(windows, feature = "embedded"))]
    if let Err(e) = &result {
        if env::var_os("CO_GROWTH_NO_OPEN").is_none() {
            launcher::failure(e);
        }
    }
    result
}

async fn run() -> std::io::Result<()> {
    #[cfg(not(feature = "embedded"))]
    let root = env::var_os("CO_GROWTH_WEB")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../web/dist"));
    #[cfg(not(feature = "embedded"))]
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
    // Keep an exclusive lock until the listener exits. A second process must
    // not race a logout or reuse another profile's offline authorization.
    let guard = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(data.join("instance.lock"))?;
    let automatic =
        cfg!(all(windows, feature = "embedded")) && env::var_os("CO_GROWTH_NO_OPEN").is_none();
    match guard.try_lock() {
        Ok(()) => {}
        Err(std::fs::TryLockError::WouldBlock) => {
            #[cfg(all(windows, feature = "embedded"))]
            if automatic && launcher::reopen(&data) {
                return Ok(());
            }
            return Err(std::io::Error::other(
                "已有程序打开了本机库。若正在使用旧版，请回到原程序窗口按回车继续。升级前请先保存，再关闭旧版。",
            ));
        }
        Err(std::fs::TryLockError::Error(error)) => return Err(error),
    }
    #[cfg(all(windows, feature = "embedded"))]
    let wake = automatic.then(|| launcher::listen(&data)).transpose()?;
    let (accounts, token) = account::Accounts::open(data)
        .map_err(|_| std::io::Error::other("无法打开本机库，请检查数据目录"))?;
    let port = env::var("CO_GROWTH_PORT")
        .unwrap_or_else(|_| "4328".into())
        .parse::<u16>()
        .map_err(|_| std::io::Error::other("Invalid port"))?;
    let socket = match tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port)).await {
        Ok(socket) => socket,
        Err(e)
            if e.kind() == std::io::ErrorKind::AddrInUse
                && env::var_os("CO_GROWTH_PORT").is_none() =>
        {
            tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).await?
        }
        Err(e) => return Err(e),
    };
    let host = socket.local_addr()?.to_string();
    if automatic {
        #[cfg(all(windows, feature = "embedded"))]
        launcher::start(host.clone(), accounts.clone(), wake.unwrap());
    } else {
        println!("Co-Growth · 本地版\n请用本机浏览器打开以下私人链接，请勿转发。\nhttp://{host}/#unlock={token}");
    }
    axum::serve(
        socket,
        http::router(http::App {
            accounts,
            #[cfg(not(feature = "embedded"))]
            root,
            host,
        }),
    )
    .await
}
