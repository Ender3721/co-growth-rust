mod account;
mod activity;
mod cgraph;
mod graph_document;
mod db;
#[cfg(all(windows, feature = "desktop"))]
mod desktop;
mod documents;
mod editor;
mod explain;
mod history;
mod http;
#[cfg(all(windows, feature = "embedded"))]
mod launcher;
mod library;
mod link;
mod model;
mod online;
#[cfg(feature = "native")]
mod native;
mod plans;
mod progress;
mod projects;
mod reuse;
#[cfg(any(not(feature = "native"), target_os = "macos"))]
mod room;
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
pub fn launch() -> std::io::Result<()> {
    // The Windows event loop owns this thread. Axum runs on the workers.
    let result = tokio::runtime::Runtime::new().and_then(run);
    #[cfg(all(windows, feature = "embedded"))]
    if let Err(e) = &result {
        if env::var_os("CO_GROWTH_NO_OPEN").is_none() {
            launcher::failure(e);
        }
    }
    result
}

fn run(runtime: tokio::runtime::Runtime) -> std::io::Result<()> {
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
    let document = cgraph::argument()?;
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
    loop {
        match guard.try_lock() {
            Ok(()) => break,
            Err(std::fs::TryLockError::WouldBlock) => {
                #[cfg(all(windows, feature = "embedded"))]
                if automatic {
                    if let Some(path) = &document {
                        cgraph::notify(&data, path)?;
                    }
                    if launcher::reopen(&data) {
                        return Ok(());
                    }
                    // Older builds do not listen for activation. Never terminate
                    // their server or move a library while it is still open.
                    if launcher::retry_upgrade() {
                        continue;
                    }
                    return Ok(());
                }
                return Err(std::io::Error::other(
                    "本机库正在使用。请先保存内容并关闭旧版。",
                ));
            }
            Err(std::fs::TryLockError::Error(error)) => return Err(error),
        }
    }
    #[cfg(all(windows, feature = "embedded"))]
    let wake = automatic.then(|| launcher::listen(&data)).transpose()?;
    let (accounts, token) = account::Accounts::open(data.clone())
        .map_err(|_| std::io::Error::other("无法打开本机库，请检查数据目录"))?;
    let port = env::var("CO_GROWTH_PORT")
        .unwrap_or_else(|_| "4328".into())
        .parse::<u16>()
        .map_err(|_| std::io::Error::other("Invalid port"))?;
    let bind = |port| {
        runtime.block_on(tokio::net::TcpListener::bind((
            std::net::Ipv4Addr::LOCALHOST,
            port,
        )))
    };
    let socket = match bind(port) {
        Ok(socket) => socket,
        Err(e)
            if e.kind() == std::io::ErrorKind::AddrInUse
                && env::var_os("CO_GROWTH_PORT").is_none() =>
        {
            bind(0)?
        }
        Err(e) => return Err(e),
    };
    let host = socket.local_addr()?.to_string();
    let router = http::router(http::App {
        accounts: accounts.clone(),
        documents: cgraph::Documents::new(&data, document),
        #[cfg(not(feature = "embedded"))]
        root,
        host: host.clone(),
    });
    let server = runtime.spawn(async move { axum::serve(socket, router).await });
    if automatic {
        #[cfg(all(windows, feature = "embedded"))]
        {
            let wake = wake.unwrap();
            #[cfg(all(windows, feature = "desktop"))]
            {
                let browser = env::args_os().skip(1).any(|v| v == "--browser");
                if !browser {
                    if let Ok(app) = desktop::create(&host, &token, &data) {
                        desktop::run(app, wake);
                        server.abort();
                        return Ok(());
                    }
                }
                launcher::console(!browser);
            }
            launcher::start(host, accounts, wake);
        }
    } else {
        println!("Co-Growth · 本地版\n请用本机浏览器打开以下私人链接，请勿转发。\nhttp://{host}/#unlock={token}");
    }
    runtime.block_on(server).map_err(std::io::Error::other)?
}
