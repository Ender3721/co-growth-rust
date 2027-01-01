//! One kernel subscription per open canvas. Signal and IO both wake the same
//! worker, including a synchronous cancel path when switching accounts.
use super::platform::Root;
use std::{
    collections::BTreeSet,
    ffi::OsString,
    fs::File,
    io,
    os::windows::{
        ffi::OsStringExt,
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
    },
    path::PathBuf,
    ptr::{null, null_mut},
    time::Duration,
};
use windows_sys::Win32::{
    Foundation::{ERROR_NOTIFY_ENUM_DIR, WAIT_OBJECT_0, WAIT_TIMEOUT},
    Storage::FileSystem::*,
    System::{
        Threading::*,
        IO::{CancelIoEx, GetOverlappedResult, OVERLAPPED},
    },
};

#[derive(Default)]
pub(super) struct Changes {
    pub dirty: BTreeSet<PathBuf>,
    pub moved: Vec<(PathBuf, PathBuf)>,
    pub lost: bool,
    previous: Option<PathBuf>,
    bytes: usize,
}
impl Changes {
    pub fn empty(&self) -> bool {
        !self.lost && self.dirty.is_empty()
    }
    fn decode(&mut self, root: &Root, data: &[u32], n: usize) -> Option<()> {
        if self.lost || n == 0 || n > data.len() * 4 {
            return None;
        }
        let mut at = 0;
        loop {
            if at * 4 + 12 > n {
                return None;
            }
            let next = data[at] as usize;
            let action = data[at + 1];
            let len = data[at + 2] as usize;
            if len == 0 || !len.is_multiple_of(2) || at * 4 + 12 + len > n {
                return None;
            }
            // SAFETY: record is DWORD aligned; name length and byte count checked.
            let units = unsafe {
                std::slice::from_raw_parts(data.as_ptr().add(at + 3).cast::<u16>(), len / 2)
            };
            let path = PathBuf::from(OsString::from_wide(units));
            let old = self.previous.take();
            if root.allowed(&path) {
                if action == FILE_ACTION_RENAMED_NEW_NAME {
                    if let Some(old) = old {
                        self.bytes += old.as_os_str().len() + path.as_os_str().len();
                        self.moved.push((old, path.clone()));
                    }
                } else if action == FILE_ACTION_RENAMED_OLD_NAME {
                    self.previous = Some(path.clone());
                }
                self.bytes += path.as_os_str().len();
                self.dirty.insert(path);
                if self.bytes > 256 * 1024 || self.dirty.len() + self.moved.len() > 2048 {
                    return None;
                }
            }
            if next == 0 {
                return Some(());
            }
            if !next.is_multiple_of(4) || next < 12 + len {
                return None;
            }
            at += next / 4;
        }
    }
    pub fn overflow(&mut self) {
        *self = Self {
            lost: true,
            ..Self::default()
        };
    }
}

fn event(manual: bool) -> io::Result<OwnedHandle> {
    // SAFETY: unnamed event. OwnedHandle takes its only reference.
    unsafe {
        let h = CreateEventW(null(), manual.into(), 0, null());
        if h.is_null() {
            Err(io::Error::last_os_error())
        } else {
            Ok(OwnedHandle::from_raw_handle(h))
        }
    }
}
pub(super) struct Signal(OwnedHandle);
impl Signal {
    pub fn new() -> io::Result<Self> {
        event(false).map(Self)
    }
    pub fn wake(&self) {
        // SAFETY: event is valid for the lifetime of self.
        unsafe {
            SetEvent(self.0.as_raw_handle());
        }
    }
    pub fn wait(
        &self,
        watch: Option<&mut Watch>,
        timeout: Duration,
        root: &Root,
        changes: &mut Changes,
    ) -> io::Result<()> {
        let handles = [
            self.0.as_raw_handle(),
            watch
                .as_ref()
                .map_or(null_mut(), |w| w.event.as_raw_handle()),
        ];
        // SAFETY: only non-null, owned handles are included in the count.
        let rc = unsafe {
            WaitForMultipleObjects(
                1 + u32::from(watch.is_some()),
                handles.as_ptr(),
                0,
                timeout
                    .as_nanos()
                    .div_ceil(1_000_000)
                    .min(u32::MAX as u128 - 1) as u32,
            )
        };
        match rc {
            WAIT_OBJECT_0 | WAIT_TIMEOUT => Ok(()),
            x if x == WAIT_OBJECT_0 + 1 => watch.unwrap().collect(root, changes),
            _ => Err(io::Error::last_os_error()),
        }
    }
}
pub(super) struct Watch {
    file: File,
    event: OwnedHandle,
    pending: bool,
    ov: Box<OVERLAPPED>,
    buf: Box<[u32]>,
}
impl Watch {
    pub fn start(root: &Root) -> io::Result<Self> {
        let mut this = Watch {
            file: root.verify(true)?,
            event: event(true)?,
            pending: false,
            ov: Box::default(),
            buf: vec![0; 16384].into_boxed_slice(),
        };
        this.arm()?;
        Ok(this)
    }
    fn arm(&mut self) -> io::Result<()> {
        debug_assert!(!self.pending);
        let event = self.event.as_raw_handle();
        *self.ov = OVERLAPPED::default();
        self.ov.hEvent = event;
        let mask = FILE_NOTIFY_CHANGE_FILE_NAME
            | FILE_NOTIFY_CHANGE_DIR_NAME
            | FILE_NOTIFY_CHANGE_SIZE
            | FILE_NOTIFY_CHANGE_LAST_WRITE;
        // SAFETY: aligned boxes remain allocated and unused until completion or Drop.
        unsafe {
            if ResetEvent(event) == 0
                || ReadDirectoryChangesW(
                    self.file.as_raw_handle(),
                    self.buf.as_mut_ptr().cast(),
                    (self.buf.len() * 4) as u32,
                    1,
                    mask,
                    null_mut(),
                    &mut *self.ov,
                    None,
                ) == 0
            {
                return Err(io::Error::last_os_error());
            }
        }
        self.pending = true;
        Ok(())
    }
    fn collect(&mut self, root: &Root, changes: &mut Changes) -> io::Result<()> {
        let mut n = 0;
        // SAFETY: this worker is the sole consumer of an outstanding IO operation.
        let ok = unsafe { GetOverlappedResult(self.file.as_raw_handle(), &*self.ov, &mut n, 1) };
        self.pending = false;
        if ok == 0 {
            let err = io::Error::last_os_error();
            if err.raw_os_error() != Some(ERROR_NOTIFY_ENUM_DIR as i32) {
                return Err(err);
            }
            n = 0;
        }
        if changes.decode(root, &self.buf, n as usize).is_none() {
            changes.overflow()
        }
        self.arm()
    }
}
impl Drop for Watch {
    fn drop(&mut self) {
        if self.pending {
            // SAFETY: wait even if cancellation raced with normal completion.
            unsafe {
                let h = self.file.as_raw_handle();
                CancelIoEx(h, &*self.ov);
                let mut n = 0;
                GetOverlappedResult(h, &*self.ov, &mut n, 1);
            }
        }
    }
}
