//! Portable Windows build. Only the current numeric loopback URL is opened.
//! Do not put the link on a public command line, clipboard or in a log.
use crate::account::Accounts;
use sha2::{Digest, Sha256};
use std::{
    io::{self, BufRead},
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    path::Path,
    ptr::null,
    sync::Arc,
    time::Duration,
};
use windows_sys::Win32::UI::{
    Shell::ShellExecuteW,
    WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK, SW_SHOWNORMAL},
};
use windows_sys::Win32::{
    Foundation::WAIT_OBJECT_0,
    System::{
        Console::SetConsoleTitleW,
        Threading::{
            CreateEventW, OpenEventW, SetEvent, WaitForSingleObject, EVENT_MODIFY_STATE, INFINITE,
        },
    },
};
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}
fn open(host: &str, accounts: &Accounts) {
    if let Some(key) = accounts.launch_key() {
        let url = format!("http://{host}/#unlock={key}");
        let action = wide("open");
        let target = wide(&url);
        // SAFETY: Both strings have a trailing NUL and stay live during this call.
        let result = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                action.as_ptr(),
                target.as_ptr(),
                null(),
                null(),
                SW_SHOWNORMAL,
            )
        };
        if result as isize <= 32 {
            eprintln!("无法自动打开浏览器。请在本机打开下方私人链接，请勿转发。\n{url}");
        }
    }
}
// The event only requests a fresh browser launch. No profile, URL or credentials
// pass between processes. The file lock remains the sole authority for the DB.
fn event_name(data: &Path) -> io::Result<Vec<u16>> {
    use std::os::windows::ffi::OsStrExt;
    let path = data.canonicalize()?;
    let mut hash = Sha256::new();
    for unit in path.as_os_str().encode_wide() {
        hash.update(unit.to_le_bytes());
    }
    Ok(wide(&format!("Local\\CoGrowth-Open-{:x}", hash.finalize())))
}

pub fn listen(data: &Path) -> io::Result<OwnedHandle> {
    let name = event_name(data)?;
    // SAFETY: Default security for this logon, auto-reset, initially unsignaled.
    let handle = unsafe { CreateEventW(null(), 0, 0, name.as_ptr()) };
    if handle.is_null() {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: Transfer ownership of the only handle returned by CreateEventW.
    Ok(unsafe { OwnedHandle::from_raw_handle(handle) })
}

fn signal(name: &[u16]) -> bool {
    // SAFETY: event_name provides a live, NUL-terminated UTF-16 string.
    let handle = unsafe { OpenEventW(EVENT_MODIFY_STATE, 0, name.as_ptr()) };
    if handle.is_null() {
        return false;
    }
    // SAFETY: This process owns the opened handle until the call returns.
    let event = unsafe { OwnedHandle::from_raw_handle(handle) };
    unsafe { SetEvent(event.as_raw_handle()) != 0 }
}

pub fn reopen(data: &Path) -> bool {
    let Ok(name) = event_name(data) else {
        return false;
    };
    // Two double-clicks can arrive before the first process creates the event.
    (0..20).any(|i| {
        if i != 0 {
            std::thread::sleep(Duration::from_millis(50));
        }
        signal(&name)
    })
}

pub fn start(host: String, accounts: Arc<Accounts>, wake: OwnedHandle) {
    let title = wide("Co-Growth · 本地版 · 按回车打开工作台");
    // SAFETY: A live NUL-terminated title is provided for this call.
    unsafe { SetConsoleTitleW(title.as_ptr()) };
    let owner = accounts.clone();
    let address = host.clone();
    std::thread::spawn(move || {
        // SAFETY: This thread owns the event for the entire wait loop.
        while unsafe { WaitForSingleObject(wake.as_raw_handle(), INFINITE) } == WAIT_OBJECT_0 {
            open(&address, &owner);
        }
    });
    println!(
        "Co-Growth · 本地版 {}\n请保留此窗口。双击 Co-Growth.exe 或按回车重新打开工作台，按 Ctrl+C 退出。",
        env!("CARGO_PKG_VERSION")
    );
    std::thread::spawn(move || {
        open(&host, &accounts);
        for line in std::io::stdin().lock().lines() {
            if line.is_err() {
                break;
            }
            open(&host, &accounts);
        }
    });
}
pub fn failure(error: &std::io::Error) {
    let title = wide("Co-Growth · 本地版");
    let value = wide(&error.to_string());
    // SAFETY: Synchronous notification using two NUL-terminated UTF-16 strings.
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            value.as_ptr(),
            title.as_ptr(),
            MB_OK | MB_ICONERROR,
        )
    };
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_sys::Win32::Foundation::WAIT_TIMEOUT;

    #[test]
    fn only_wakes_the_matching_profile_once() {
        let first = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        let event = listen(first.path()).unwrap();
        assert!(!signal(&event_name(other.path()).unwrap()));
        assert!(reopen(&first.path().join(".")));
        // SAFETY: The event stays open until both checks finish.
        unsafe {
            assert_eq!(
                WaitForSingleObject(event.as_raw_handle(), 500),
                WAIT_OBJECT_0
            );
            assert_eq!(WaitForSingleObject(event.as_raw_handle(), 0), WAIT_TIMEOUT);
        }
        drop(event);
        assert!(!signal(&event_name(first.path()).unwrap()));
    }
}
