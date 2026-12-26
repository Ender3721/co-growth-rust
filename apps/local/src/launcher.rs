//! Portable Windows build. Only the current numeric loopback URL is opened.
//! Do not put the link on a public command line, clipboard or in a log.
use crate::account::Accounts;
use std::{io::BufRead, ptr::null, sync::Arc};
use windows_sys::Win32::UI::{
    Shell::ShellExecuteW,
    WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK, SW_SHOWNORMAL},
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
pub fn start(host: String, accounts: Arc<Accounts>) {
    println!(
        "Co-Growth · 本地版 {}\n请保留此窗口。按回车重新打开工作台，按 Ctrl+C 退出。",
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
