//! Thin native entry point for Android and Apple hosts. The hosts never
//! receive a database handle, a cloud credential or an unrestricted RPC.
use crate::{account, cgraph, http};
use std::{
    ffi::{c_char, c_int, CStr},
    fs::{self, File, OpenOptions},
    io,
    net::Ipv4Addr,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

struct Host {
    home: PathBuf,
    #[cfg(unix)]
    documents: cgraph::Documents,
    host: String,
    accounts: Arc<account::Accounts>,
    // Stop workers before releasing the library lock.
    _runtime: tokio::runtime::Runtime,
    _lock: File,
}

impl Host {
    fn open(home: PathBuf) -> io::Result<Self> {
        let data = home.join("CoGrowthLocal");
        fs::create_dir_all(&data)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&data, fs::Permissions::from_mode(0o700))?;
        }
        let lock = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(data.join("instance.lock"))?;
        lock.try_lock()?;
        let (accounts, _) = account::Accounts::open(data.clone())
            .map_err(|_| io::Error::other("cannot open the local library"))?;
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()?;
        // Keep the same WebView origin for local appearance preferences.
        // If another process is listening, never connect to it.
        let preferred = data.join("webview.port");
        let port = fs::read_to_string(&preferred)
            .ok()
            .and_then(|s| s.parse::<u16>().ok())
            .filter(|&port| port > 1023)
            .unwrap_or(0);
        let bind =
            |port| runtime.block_on(tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, port)));
        let socket = bind(port).or_else(|_| bind(0))?;
        let addr = socket.local_addr()?;
        let host = addr.to_string();
        if port != addr.port() {
            let _ = fs::write(preferred, addr.port().to_string());
        }
        let documents = cgraph::Documents::new(&data, None);
        let router = http::router(http::App {
            accounts: accounts.clone(),
            documents: documents.clone(),
            host: host.clone(),
        });
        runtime.spawn(async move { axum::serve(socket, router).await });
        Ok(Self {
            home,
            #[cfg(unix)]
            documents,
            host,
            accounts,
            _runtime: runtime,
            _lock: lock,
        })
    }

    fn entry(&self) -> Option<String> {
        let key = self.accounts.launch_key()?;
        Some(format!("http://{}/#unlock={key}", self.host))
    }
}

// An Android activity can be recreated without restarting the app. Reuse
// the live account, including a session key rotated by login or logout.
static INSTANCE: Mutex<Option<Host>> = Mutex::new(None);

fn start(root: &Path) -> Option<String> {
    if !root.is_absolute() || !root.is_dir() {
        return None;
    }
    let root = root.canonicalize().ok()?;
    let mut slot = INSTANCE.lock().ok()?;
    if slot.is_none() {
        *slot = Some(Host::open(root.clone()).ok()?);
    }
    let host = slot.as_ref()?;
    if root != host.home {
        return None;
    }
    host.entry()
}

/// # Safety
/// The host passes a NUL-terminated UTF-8 private-directory path and a
/// separate writable buffer of capacity bytes. No pointers are retained.
#[no_mangle]
pub unsafe extern "C" fn cg_local_entry(
    root: *const c_char,
    out: *mut c_char,
    capacity: usize,
) -> c_int {
    if root.is_null() || out.is_null() || capacity == 0 {
        return 0;
    }
    unsafe { out.write(0) };
    std::panic::catch_unwind(|| {
        let path = unsafe { CStr::from_ptr(root) }.to_str().ok()?;
        let entry = start(Path::new(path))?;
        if entry.len() >= capacity {
            return None;
        }
        unsafe {
            std::ptr::copy_nonoverlapping(entry.as_ptr(), out.cast(), entry.len());
            out.add(entry.len()).write(0);
        }
        Some(1)
    })
    .ok()
    .flatten()
    .unwrap_or(0)
}

/// # Safety
/// The host keeps the NUL-terminated UTF-8 URL alive during the call.
#[no_mangle]
pub unsafe extern "C" fn cg_local_external(url: *const c_char) -> c_int {
    if url.is_null() {
        return 0;
    }
    std::panic::catch_unwind(|| {
        let value = unsafe { CStr::from_ptr(url) };
        c_int::from(value.to_str().is_ok_and(account::cloud::allows_external))
    })
    .unwrap_or(0)
}

/// # Safety
/// Provide a NUL-terminated UTF-8 display name and a freshly opened
/// read-only descriptor. Both belong to the caller until we return.
#[cfg(unix)]
#[no_mangle]
pub unsafe extern "C" fn cg_local_offer(name: *const c_char, descriptor: c_int) -> c_int {
    use std::os::fd::BorrowedFd;
    if name.is_null() || descriptor < 0 {
        return 0;
    }
    std::panic::catch_unwind(|| {
        let name = unsafe { CStr::from_ptr(name) }.to_str().ok()?;
        let fd = unsafe { BorrowedFd::borrow_raw(descriptor) };
        let file = File::from(fd.try_clone_to_owned().ok()?);
        let documents = INSTANCE.lock().ok()?.as_ref()?.documents.clone();
        documents.offer(name, file)?;
        Some(1)
    })
    .ok()
    .flatten()
    .unwrap_or(0)
}

/// # Safety
/// AppKit supplies a user-selected folder and the active canvas identifiers
/// as NUL-terminated UTF-8 strings. A null folder forgets a pending choice.
/// This operation cannot grant access. The canvas must approve it separately.
#[cfg(target_os = "macos")]
#[no_mangle]
pub unsafe extern "C" fn cg_local_room_choice(
    directory: *const c_char,
    space: *const c_char,
    view: *const c_char,
) -> c_int {
    std::panic::catch_unwind(|| {
        let accounts = INSTANCE.lock().ok()?.as_ref()?.accounts.clone();
        if directory.is_null() {
            accounts.with_current(|a, _| a.room_choice.clear()).ok()?;
        } else {
            if space.is_null() || view.is_null() {
                return None;
            }
            let directory = unsafe { CStr::from_ptr(directory) }.to_str().ok()?;
            let space = unsafe { CStr::from_ptr(space) }.to_str().ok()?;
            let view = unsafe { CStr::from_ptr(view) }.to_str().ok()?;
            accounts
                .with_current(|a, _| a.room_choice.review(Path::new(directory), space, view))
                .ok()?;
        }
        Some(1)
    })
    .ok()
    .flatten()
    .unwrap_or(0)
}

/// A confirmed window close or WebKit termination must end agent access
/// even if AppKit keeps this process running for Finder and the Dock.
#[cfg(target_os = "macos")]
#[no_mangle]
pub extern "C" fn cg_local_end_room() {
    let _ = std::panic::catch_unwind(|| {
        let accounts = INSTANCE.lock().ok()?.as_ref()?.accounts.clone();
        accounts
            .with_current(|a, _| a.room_choice.window_closed())
            .ok()
    });
}

#[cfg(all(test, target_os = "macos"))]
mod mac_room_tests;
#[cfg(test)]
mod tests;
