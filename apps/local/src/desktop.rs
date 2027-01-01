//! A single window for this library. The webview has no filesystem or shell
//! permissions. It uses the same authenticated loopback API as the browser.
use crate::{account::cloud, launcher};
use std::{
    os::windows::io::OwnedHandle,
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc,
    },
    time::Duration,
};
use tauri::{
    webview::NewWindowResponse, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};

fn approval(url: &Url) -> bool {
    cloud::allows_external(url.as_str())
}

pub fn create(host: &str, key: &str, data: &Path) -> Result<tauri::App, ()> {
    if !tauri::webview_version().is_ok_and(|s| !s.trim().is_empty()) {
        return Err(());
    }
    let profile = data.canonicalize().map_err(|_| ())?.join("webview");
    std::fs::create_dir_all(&profile).map_err(|_| ())?;
    let entry: Url = format!("http://{host}/#unlock={key}")
        .parse()
        .map_err(|_| ())?;
    let origin = entry.origin();
    let app = tauri::Builder::default()
        .build(tauri::generate_context!())
        .map_err(|_| ())?;
    let window = WebviewWindowBuilder::new(&app, "main", WebviewUrl::External(entry))
        .title("Co-Growth · 本地版")
        .inner_size(1440., 900.)
        .min_inner_size(390., 520.)
        .center()
        .data_directory(profile)
        .disable_drag_drop_handler()
        .on_navigation(move |url| url.origin() == origin)
        .on_new_window(|url, _| {
            if approval(&url) && !launcher::open_url(url.as_str()) {
                launcher::failure(&std::io::Error::other(
                    "无法打开网页，请检查系统默认浏览器。",
                ));
            }
            NewWindowResponse::Deny
        })
        .build()
        .map_err(|_| ())?;
    guard_close(&window);
    Ok(app)
}

pub fn run(app: tauri::App, wake: OwnedHandle) {
    let window = app.get_webview_window("main").expect("main window");
    launcher::on_reopen(wake, move || {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        let _ = window.eval("window.dispatchEvent(new Event('cg-document-open'))");
    });
    app.run_return(|_, _| {});
}

// Windows does not reliably wait for asynchronous work in beforeunload.
// Keep the server running until the canvas has flushed its local write.
// No privileged IPC or new HTTP endpoint is needed for this handshake.
fn guard_close(window: &WebviewWindow) {
    let checking = Arc::new(AtomicBool::new(false));
    let target = window.clone();
    window.on_window_event(move |event| {
        let WindowEvent::CloseRequested { api, .. } = event else {
            return;
        };
        api.prevent_close();
        if checking.swap(true, Ordering::AcqRel) {
            return;
        }
        let window = target.clone();
        let checking = checking.clone();
        std::thread::spawn(move || {
            let result = can_exit(&window);
            if result == Some(true) || (result.is_none() && confirm_exit()) {
                let _ = window.destroy();
            }
            checking.store(false, Ordering::Release);
        });
    });
}

fn can_exit(window: &WebviewWindow) -> Option<bool> {
    let deadline = std::time::Instant::now() + Duration::from_secs(20);
    while std::time::Instant::now() < deadline {
        let (tx, rx) = mpsc::channel();
        window
            .eval_with_callback("window.__coGrowthClose?.() ?? 'saved'", move |value| {
                let _ = tx.send(value);
            })
            .ok()?;
        match rx.recv_timeout(Duration::from_secs(3)).ok()?.as_str() {
            r#""saved""# => return Some(true),
            r#""cancel""# => return Some(false),
            r#""wait""# => std::thread::sleep(Duration::from_millis(80)),
            _ => return None,
        }
    }
    None
}

fn confirm_exit() -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        MessageBoxW, IDYES, MB_DEFBUTTON2, MB_ICONWARNING, MB_YESNO,
    };
    let title = "Co-Growth · 本地版\0".encode_utf16().collect::<Vec<_>>();
    let message = "无法确认本机保存是否完成。强制退出可能丢失最近的修改，仍要退出吗？\0"
        .encode_utf16()
        .collect::<Vec<_>>();
    // SAFETY: Both strings are NUL-terminated and live throughout the dialog.
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            message.as_ptr(),
            title.as_ptr(),
            MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON2,
        ) == IDYES
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_device_authorization_and_explicit_tool_links_may_leave_the_window() {
        let valid = format!("{}/#connect-device/{}", cloud::site(), "a".repeat(32));
        assert!(approval(&valid.parse().unwrap()));
        assert!(approval(&format!("{valid}/online").parse().unwrap()));
        for link in [
            format!("{}/#vision", cloud::site()),
            format!("{}/downloads/local-windows", cloud::site()),
            "https://qm.qq.com/q/u62B0AEdQQ".into(),
            "mailto:contact@co-growth.cn".into(),
        ] {
            assert!(approval(&link.parse().unwrap()));
            assert!(!approval(&format!("{link}?extra").parse().unwrap()));
        }
        for section in [
            "settings",
            "settings/account",
            "file-reverse-rag",
            "model-reviews",
            "team",
            "information",
        ] {
            assert!(!approval(
                &format!("{}/#{section}", cloud::site()).parse().unwrap()
            ));
        }
        for denied in [
            format!("{valid}/online/extra"),
            format!("{valid}/online?extra"),
            format!("{valid}/"),
            format!("{valid}?extra"),
            valid.replace("/#", "/other#"),
            valid.replace("://", "://other.invalid/"),
            "file:///file.html".into(),
        ] {
            assert!(!approval(&denied.parse().unwrap()));
        }
    }
}
