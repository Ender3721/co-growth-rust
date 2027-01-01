//! The source of every root is the native picker. No HTTP argument names a path.
//! Enumerate a verified directory handle so replacing a parent with a junction
//! cannot redirect a pending scan. An entry's payload is never opened for reading.
use std::{
    ffi::{OsStr, OsString},
    fs::{File, OpenOptions},
    io,
    mem::{offset_of, size_of},
    os::windows::{ffi::OsStringExt, fs::OpenOptionsExt, io::AsRawHandle},
    path::{Component, Path, PathBuf, Prefix},
};
use windows_sys::Win32::{
    Foundation::{ERROR_FILE_NOT_FOUND, ERROR_NO_MORE_FILES, FILETIME},
    Storage::FileSystem::*,
};

pub(crate) fn pick(english: bool) -> io::Result<Option<PathBuf>> {
    use windows::{
        core::w,
        Win32::{
            Foundation::ERROR_CANCELLED,
            System::Com::{
                CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize,
                CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
            },
            UI::Shell::{
                FileOpenDialog, IFileOpenDialog, FOS_DONTADDTORECENT, FOS_FORCEFILESYSTEM,
                FOS_NOCHANGEDIR, FOS_PATHMUSTEXIST, FOS_PICKFOLDERS, SIGDN_FILESYSPATH,
            },
        },
    };
    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            // SAFETY: balanced by successful initialization on this dialog thread.
            unsafe { CoUninitialize() };
        }
    }
    // SAFETY: all shell objects are released on this dedicated STA before it exits.
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
        let _apartment = Apartment;
        let dialog: IFileOpenDialog =
            CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
        dialog.SetOptions(
            dialog.GetOptions()?
                | FOS_PICKFOLDERS
                | FOS_FORCEFILESYSTEM
                | FOS_PATHMUSTEXIST
                | FOS_DONTADDTORECENT
                | FOS_NOCHANGEDIR,
        )?;
        dialog.SetTitle(if english {
            w!("Co-Growth · Connect a local folder (read only)")
        } else {
            w!("Co-Growth · 连接本机目录（只读）")
        })?;
        dialog.SetOkButtonLabel(if english {
            w!("Connect folder")
        } else {
            w!("连接目录")
        })?;
        if let Err(e) = dialog.Show(None) {
            if e.code() == ERROR_CANCELLED.to_hresult() {
                return Ok(None);
            }
            return Err(e.into());
        }
        let picked = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
        let path = OsString::from_wide(picked.as_wide());
        CoTaskMemFree(Some(picked.0.cast()));
        Ok(Some(path.into()))
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(super) struct Identity {
    pub volume: u32,
    pub file: i64,
    pub created: i64,
}
#[derive(Debug)]
pub(super) struct Entry {
    pub name: String,
    pub folder: bool,
    pub size: i64,
    pub written: i64,
    pub fid: i64,
    pub created: i64,
}
#[derive(Clone)]
pub(super) struct Root {
    pub path: PathBuf,
    pub key: Identity,
    pub private: PathBuf,
}
fn blocked() -> io::Error {
    io::ErrorKind::PermissionDenied.into()
}

fn open(path: &Path, list: bool, asynchronous: bool) -> io::Result<File> {
    let flags = FILE_FLAG_BACKUP_SEMANTICS
        | FILE_FLAG_OPEN_REPARSE_POINT
        | if asynchronous {
            FILE_FLAG_OVERLAPPED
        } else {
            0
        };
    let rights = FILE_READ_ATTRIBUTES | if list { FILE_LIST_DIRECTORY } else { 0 };
    OpenOptions::new()
        .access_mode(rights)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
        .custom_flags(flags)
        .open(path)
}

fn filetime(t: FILETIME) -> i64 {
    ((t.dwHighDateTime as i64) << 32) | t.dwLowDateTime as i64
}

fn info(file: &File) -> io::Result<(Identity, BY_HANDLE_FILE_INFORMATION)> {
    let mut m = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: borrowed live handle, writable fixed-size result.
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut m) } == 0 {
        return Err(io::Error::last_os_error());
    }
    if m.dwFileAttributes & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DEVICE) != 0 {
        return Err(blocked());
    }
    let id = Identity {
        volume: m.dwVolumeSerialNumber,
        file: ((m.nFileIndexHigh as i64) << 32) | m.nFileIndexLow as i64,
        created: filetime(m.ftCreationTime),
    };
    Ok((id, m))
}

fn final_path(file: &File) -> io::Result<PathBuf> {
    let mut buf = vec![0u16; 512];
    loop {
        // SAFETY: the number of UTF-16 units is the current writable slice length.
        let n = unsafe {
            GetFinalPathNameByHandleW(file.as_raw_handle(), buf.as_mut_ptr(), buf.len() as u32, 0)
        } as usize;
        if n == 0 {
            return Err(io::Error::last_os_error());
        }
        if n < buf.len() {
            return Ok(OsString::from_wide(&buf[..n]).into());
        }
        if n > 32768 {
            return Err(blocked());
        }
        buf.resize(n + 1, 0);
    }
}
pub(super) fn valid_name(name: &str) -> bool {
    !name.is_empty() && !matches!(name, "." | "..") && !name.contains(['\\', '/', ':', '\0'])
}
fn drive(path: &Path) -> io::Result<u8> {
    if let Some(Component::Prefix(p)) = path.components().next() {
        if let Prefix::Disk(d) | Prefix::VerbatimDisk(d) = p.kind() {
            let disk = [d as u16, 58, 92, 0];
            // SAFETY: NUL-terminated local drive root. Do not accept a mapped share.
            if path.has_root() && matches!(unsafe { GetDriveTypeW(disk.as_ptr()) }, 2 | 3 | 6) {
                return Ok(d);
            }
        }
    }
    Err(blocked())
}
pub(super) fn slash(path: &Path) -> io::Result<String> {
    path.to_str()
        .map(|s| s.replace('\\', "/"))
        .ok_or_else(blocked)
}
impl Root {
    pub fn choose(path: &Path, private: &Path) -> io::Result<Self> {
        drive(path)?;
        let handle = open(path, true, false)?;
        let (key, m) = info(&handle)?;
        let path = final_path(&handle)?;
        drive(&path)?;
        if !path.is_dir()
            || m.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY == 0
            || path.to_str().is_none()
            || path.starts_with(private)
        {
            return Err(blocked());
        }
        Ok(Self {
            path,
            key,
            private: private.to_owned(),
        })
    }
    pub fn label(&self) -> String {
        self.path
            .file_name()
            .and_then(OsStr::to_str)
            .map(str::to_owned)
            .unwrap_or_else(|| {
                self.path
                    .to_string_lossy()
                    .trim_start_matches(r"\\?\")
                    .trim_end_matches('\\')
                    .to_string()
            })
    }
    pub fn allowed(&self, relative: &Path) -> bool {
        if relative.is_absolute()
            || relative
                .components()
                .any(|c| !matches!(c,Component::Normal(s) if s.to_str().is_some_and(valid_name)))
        {
            return false;
        }
        !self.path.join(relative).starts_with(&self.private)
    }
    pub fn verify(&self, asynchronous: bool) -> io::Result<File> {
        drive(&self.path)?;
        let f = open(&self.path, true, asynchronous)?;
        if info(&f)?.0 != self.key
            || final_path(&f)? != self.path
            || self.path.starts_with(&self.private)
        {
            return Err(blocked());
        }
        Ok(f)
    }
    pub fn entry(&self, relative: &Path) -> io::Result<Entry> {
        if !self.allowed(relative) {
            return Err(blocked());
        }
        let expected = self.path.join(relative);
        let f = open(&expected, false, false)?;
        let (key, m) = info(&f)?;
        if key.volume != self.key.volume || final_path(&f)? != expected {
            return Err(blocked());
        }
        let folder = m.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY != 0;
        Ok(Entry {
            name: relative
                .file_name()
                .and_then(OsStr::to_str)
                .unwrap_or("")
                .to_owned(),
            folder,
            size: if folder {
                0
            } else {
                ((m.nFileSizeHigh as i64) << 32) | m.nFileSizeLow as i64
            },
            written: filetime(m.ftLastWriteTime),
            fid: key.file,
            created: key.created,
        })
    }
    pub fn listing(&self, relative: &Path, fid: i64, created: i64) -> io::Result<Listing> {
        if !self.allowed(relative) {
            return Err(blocked());
        }
        let expected = self.path.join(relative);
        let file = if relative.as_os_str().is_empty() {
            self.verify(false)?
        } else {
            open(&expected, true, false)?
        };
        let (key, m) = info(&file)?;
        if key.volume != self.key.volume
            || key.file != fid
            || key.created != created
            || final_path(&file)? != expected
            || m.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY == 0
        {
            return Err(blocked());
        }
        Ok(Listing {
            file,
            buf: vec![0u64; 8192],
            first: true,
            skipped: 0,
        })
    }
}

pub(super) struct Listing {
    file: File,
    buf: Vec<u64>,
    first: bool,
    pub skipped: u64,
}
impl Listing {
    /// Resume on the same handle. A small first batch makes the initial list
    /// responsive; subsequent queries amortize the cost over a full buffer.
    pub fn batch(&mut self) -> io::Result<Option<Vec<Entry>>> {
        type D = FILE_ID_BOTH_DIR_INFO;
        let len = if self.first { 16384 } else { 65536 };
        self.first = false;
        // SAFETY: buf is an aligned 64 KiB allocation and remains live throughout
        // the synchronous call. The variable tail is checked for every record.
        let ok = unsafe {
            GetFileInformationByHandleEx(
                self.file.as_raw_handle(),
                FileIdBothDirectoryInfo,
                self.buf.as_mut_ptr().cast(),
                len,
            )
        };
        if ok == 0 {
            let error = io::Error::last_os_error();
            return match error.raw_os_error().map(|x| x as u32) {
                Some(ERROR_NO_MORE_FILES | ERROR_FILE_NOT_FOUND) => Ok(None),
                _ => Err(error),
            };
        }
        let mut items = Vec::new();
        let mut at = 0usize;
        loop {
            if at + size_of::<D>() > len as usize {
                return Err(io::ErrorKind::InvalidData.into());
            }
            // SAFETY: the fixed header lies inside the output. Windows records
            // may carry trailing padding, so no typed reference crosses a record.
            let ptr = unsafe { self.buf.as_ptr().cast::<u8>().add(at) };
            let data = unsafe { ptr.cast::<D>().read_unaligned() };
            let next = data.NextEntryOffset as usize;
            let bytes = data.FileNameLength as usize;
            let start = offset_of!(D, FileName);
            let bound = if next == 0 { len as usize - at } else { next };
            if !at.is_multiple_of(8)
                || !bytes.is_multiple_of(2)
                || bound < start + bytes
                || at + bound > len as usize
            {
                return Err(io::ErrorKind::InvalidData.into());
            }
            // SAFETY: the offset and filename length are validated above.
            let units =
                unsafe { std::slice::from_raw_parts(ptr.add(start).cast::<u16>(), bytes / 2) };
            if units != [46] && units != [46, 46] {
                let name = String::from_utf16(units).ok().filter(|n| valid_name(n));
                if let Some(name) = name.filter(|_| {
                    data.FileAttributes & (FILE_ATTRIBUTE_DEVICE | FILE_ATTRIBUTE_REPARSE_POINT)
                        == 0
                }) {
                    let folder = data.FileAttributes & FILE_ATTRIBUTE_DIRECTORY != 0;
                    items.push(Entry {
                        name,
                        folder,
                        size: if folder { 0 } else { data.EndOfFile },
                        written: data.LastWriteTime,
                        fid: data.FileId,
                        created: data.CreationTime,
                    });
                } else {
                    self.skipped += 1
                }
            }
            if next == 0 {
                break;
            }
            at += next;
        }
        Ok(Some(items))
    }
}
