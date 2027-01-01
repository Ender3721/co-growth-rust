//! Keep Explorer's COM objects, thumbnail handlers and shell extensions out
//! of the long-lived workspace. Only the picker child ever loads them. Its one
//! reply travels over an inherited pipe; no path is passed on the command line.
use super::platform;
use std::{
    env,
    io::{self, Read, Write},
    os::windows::process::CommandExt,
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::Mutex,
};
use windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;

const FLAG: &str = "--pick-local-directory";
const MAX_REPLY: u64 = 256 * 1024;
pub(crate) fn picker_mode() -> io::Result<bool> {
    let mut args = env::args_os().skip(1);
    if args.next().as_deref() != Some(std::ffi::OsStr::new(FLAG)) {
        return Ok(false);
    }
    let en = args.next().is_some_and(|v| v == "en");
    let value = platform::pick(en)?;
    let mut output = io::stdout().lock();
    serde_json::to_writer(&mut output, &value).map_err(io::Error::other)?;
    output.flush()?;
    Ok(true)
}

#[derive(Default)]
pub(super) struct Picker(Mutex<Option<Child>>);
impl Picker {
    pub fn cancel(&self) {
        if let Ok(mut slot) = self.0.lock() {
            if let Some(child) = slot.as_mut() {
                let _ = child.kill();
            }
        }
    }
    pub fn show(
        &self,
        english: bool,
        closed: &std::sync::atomic::AtomicBool,
    ) -> io::Result<Option<PathBuf>> {
        let pipe = {
            let mut slot = self.0.lock().map_err(|_| io::ErrorKind::BrokenPipe)?;
            if slot.is_some() || closed.load(std::sync::atomic::Ordering::Acquire) {
                return Err(io::ErrorKind::Interrupted.into());
            }
            let mut child = Command::new(env::current_exe()?)
                .arg(FLAG)
                .arg(if english { "en" } else { "zh-CN" })
                .creation_flags(CREATE_NO_WINDOW)
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()?;
            let pipe = child.stdout.take().ok_or(io::ErrorKind::BrokenPipe)?;
            *slot = Some(child);
            pipe
        };
        let mut reply = Vec::new();
        let read = pipe.take(MAX_REPLY).read_to_end(&mut reply);
        let mut child = self
            .0
            .lock()
            .map_err(|_| io::ErrorKind::BrokenPipe)?
            .take()
            .ok_or(io::ErrorKind::BrokenPipe)?;
        if read.is_err() || reply.len() >= MAX_REPLY as usize {
            let _ = child.kill();
        }
        let status = child.wait()?;
        read?;
        if !status.success() {
            return Err(io::ErrorKind::Interrupted.into());
        }
        serde_json::from_slice(&reply).map_err(io::Error::other)
    }
}
