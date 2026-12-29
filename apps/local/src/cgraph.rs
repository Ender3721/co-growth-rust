//! Only a native dialog or a local shell launch can name an existing file.
//! Sandboxed devices import a copy into the app's private directory. The UI
//! receives a session-scoped handle and a content revision, never a path.
mod workspace;
use crate::{account::Active, db::Store, http::App};
use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, Path as Param},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Extension, Json, Router,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use uuid::Uuid;
pub(crate) use workspace::attach;

const MAX: u64 = 32 * 1024 * 1024;
type Problem = (StatusCode, Json<Value>);
type Result<T> = std::result::Result<T, Problem>;
fn failure(message: &str) -> Problem {
    (StatusCode::BAD_REQUEST, Json(json!({"error":message})))
}
fn revision(data: &[u8]) -> String {
    format!("{:x}", Sha256::digest(data))
}
fn file_format(path: &Path) -> Option<&'static str> {
    let extension = path.extension()?;
    ["cgraph", "cgraphx"]
        .into_iter()
        .find(|ext| extension.eq_ignore_ascii_case(ext))
}
fn valid(path: &Path) -> bool {
    file_format(path).is_some()
        && !path.to_string_lossy().starts_with(r"\\")
        && path
            .file_name()
            .is_some_and(|n| !n.to_string_lossy().contains(':'))
}
fn same_document(a: &Path, b: &Path) -> bool {
    a == b || same_file::is_same_file(a, b).unwrap_or(false)
}
fn local(path: &Path) -> Result<()> {
    if !valid(path) || path.is_symlink() {
        return Err(failure("请选择本机的 .cgraph 或 .cgraphx 文件。"));
    }
    Ok(())
}
fn read(path: &Path) -> Result<Vec<u8>> {
    local(path)?;
    let err = || failure("无法读取文件，可能已移动或没有读取权限。");
    let f = fs::File::open(path).map_err(|_| err())?;
    if !f.metadata().map_err(|_| err())?.is_file() {
        return Err(err());
    }
    let mut data = Vec::new();
    f.take(MAX + 1).read_to_end(&mut data).map_err(|_| err())?;
    if data.len() as u64 > MAX {
        return Err(failure("图文档不能超过 32 MB。"));
    }
    Ok(data)
}
fn write(path: &Path, data: &[u8], expected: Option<&str>) -> Result<()> {
    local(path)?;
    if data.len() as u64 > MAX || !data.starts_with(b"PK\x03\x04") {
        return Err(failure("保存内容不是有效的图文档。"));
    }
    let failed = || failure("无法保存，原件和修改都已保留。请检查文件权限或另存为。");
    let parent = path.parent().ok_or_else(failed)?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent).map_err(|_| failed())?;
    tmp.write_all(data)
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(|_| failed())?;
    if fs::read(tmp.path()).map_err(|_| failed())? != data {
        return Err(failed());
    }
    if let Some(expected) = expected {
        let conflict = || failure("原文件已被其他程序修改、移动或删除。为避免覆盖，请另存为。");
        if revision(&read(path).map_err(|_| conflict())?) != expected {
            return Err(conflict());
        }
        if fs::metadata(path)
            .map_err(|_| failed())?
            .permissions()
            .readonly()
        {
            return Err(failed());
        }
        tmp.persist(path).map_err(|_| failed())?;
    } else {
        tmp.persist_noclobber(path).map_err(|_| failed())?;
    }
    Ok(())
}

fn english(headers: &HeaderMap) -> bool {
    // The editor supplies its UI language independently of the file syntax.
    headers
        .get("accept-language")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(['-', ',', ';']).next())
        .is_some_and(|v| v.trim().eq_ignore_ascii_case("en"))
}

// A caller can choose a document format, never a file path or a filter string.
fn save_format(headers: &HeaderMap) -> Result<&'static str> {
    match headers.get("x-cgraph-format").map(|h| h.as_bytes()) {
        None | Some(b"cgraph") => Ok("cgraph"),
        Some(b"cgraphx") => Ok("cgraphx"),
        _ => Err(failure("不支持的图文档格式。")),
    }
}
#[cfg(windows)]
fn dialog(output: Option<&str>, en: bool) -> Result<Option<PathBuf>> {
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::UI::Controls::Dialogs::*;
    let mut name = vec![0u16; 32768];
    let save = output.is_some();
    let pattern = output.map_or_else(|| "*.cgraph;*.cgraphx".into(), |ext| format!("*.{ext}"));
    let label = if en {
        "Co-Growth graph document"
    } else {
        "Co-Growth 图文档"
    };
    let filter = format!("{label} ({pattern})\0{pattern}\0\0")
        .encode_utf16()
        .collect::<Vec<_>>();
    let ext = format!("{}\0", output.unwrap_or("cgraph"))
        .encode_utf16()
        .collect::<Vec<_>>();
    let title = match (save, en) {
        (true, true) => "Save graph document as\0",
        (false, true) => "Open graph document\0",
        (true, false) => "图文档另存为\0",
        (false, false) => "打开图文档\0",
    }
    .encode_utf16()
    .collect::<Vec<_>>();
    let mut input = OPENFILENAMEW {
        lStructSize: std::mem::size_of::<OPENFILENAMEW>() as u32,
        lpstrFile: name.as_mut_ptr(),
        nMaxFile: name.len() as u32,
        lpstrFilter: filter.as_ptr(),
        lpstrDefExt: ext.as_ptr(),
        lpstrTitle: title.as_ptr(),
        Flags: OFN_NOCHANGEDIR
            | OFN_PATHMUSTEXIST
            | OFN_EXPLORER
            | OFN_DONTADDTORECENT
            | OFN_HIDEREADONLY
            | if save {
                OFN_OVERWRITEPROMPT
            } else {
                OFN_FILEMUSTEXIST
            },
        ..Default::default()
    };
    // SAFETY: all UTF-16 buffers and the mutable result outlive this synchronous dialog.
    let ok = unsafe {
        if save {
            GetSaveFileNameW(&mut input)
        } else {
            GetOpenFileNameW(&mut input)
        }
    };
    if ok == 0 {
        // SAFETY: queried on the same thread immediately after the dialog returned.
        return if unsafe { CommDlgExtendedError() } == 0 {
            Ok(None)
        } else {
            Err(failure("无法使用系统文件对话框。"))
        };
    }
    let end = name.iter().position(|&c| c == 0).unwrap_or(name.len());
    Ok(Some(PathBuf::from(std::ffi::OsString::from_wide(
        &name[..end],
    ))))
}
#[cfg(not(windows))]
fn dialog(_: Option<&str>, _: bool) -> Result<Option<PathBuf>> {
    Err(failure("请使用浏览器的文件选择器。"))
}

type Handles = HashMap<Uuid, (String, PathBuf)>;
#[derive(Clone)]
pub struct Documents {
    folder: PathBuf,
    initial: Arc<Mutex<Option<PathBuf>>>,
    handles: Arc<Mutex<Handles>>,
    writing: Arc<Mutex<()>>,
}
pub fn argument() -> io::Result<Option<PathBuf>> {
    std::env::args_os()
        .skip(1)
        .map(PathBuf::from)
        .find(|p| valid(p))
        .map(std::path::absolute)
        .transpose()
}
#[cfg(any(feature = "native", all(windows, feature = "embedded")))]
pub fn notify(folder: &Path, path: &Path) -> io::Result<()> {
    let dir = folder.join("cgraph-inbox");
    fs::create_dir_all(&dir)?;
    let mut tmp = tempfile::NamedTempFile::new_in(&dir)?;
    tmp.write_all(
        path.to_str()
            .ok_or_else(|| io::Error::other("文件名无效"))?
            .as_bytes(),
    )?;
    tmp.persist_noclobber(dir.join(format!("{}.open", Uuid::new_v4())))?;
    Ok(())
}
impl Documents {
    // A system "Open in" supplies a read-only descriptor, never a pathname.
    // Stage a complete private copy before notifying the editor. A failed
    // launch may be retried without keeping the original descriptor open.
    #[cfg(all(feature = "native", any(unix, test)))]
    pub(crate) fn offer(&self, name: &str, file: fs::File) -> Option<()> {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let name = Path::new(name);
        let format = file_format(name)?;
        let metadata = file.metadata().ok()?;
        if !metadata.is_file() || metadata.len() > MAX || name.components().count() != 1 {
            return None;
        }
        let mut bytes = Vec::new();
        file.take(MAX + 1).read_to_end(&mut bytes).ok()?;
        if bytes.len() as u64 > MAX || !bytes.starts_with(b"PK\x03\x04") {
            return None;
        }
        let stem = STANDARD.encode(name.file_stem()?.to_str()?);
        let path = self.import_path(stem.as_bytes(), format).ok()?;
        if write(&path, &bytes, None).is_err() {
            let _ = fs::remove_dir(path.parent()?);
            return None;
        }
        if notify(self.folder.parent()?, &path).is_err() {
            let _ = fs::remove_file(&path);
            let _ = fs::remove_dir(path.parent()?);
            return None;
        }
        Some(())
    }

    // The display name is untrusted. The destination is always a fresh,
    // app-owned directory, even when two imports have the same name.
    #[cfg(feature = "native")]
    fn import_path(&self, encoded: &[u8], format: &str) -> Result<PathBuf> {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let invalid = || failure("图文档名称无效。");
        if encoded.len() > 2048 {
            return Err(invalid());
        }
        let name = String::from_utf8(STANDARD.decode(encoded).map_err(|_| invalid())?)
            .map_err(|_| invalid())?;
        let stem: String = name
            .chars()
            .filter(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_' | '.'))
            .take(48)
            .collect();
        let stem = stem.trim_matches([' ', '.']);
        let stem = if stem.is_empty() { "Co-Growth" } else { stem };
        let failed = || failure("无法保存本地副本，请检查剩余存储空间。");
        let base = self.folder.with_file_name("documents");
        if base.is_symlink() {
            return Err(failed());
        }
        fs::create_dir_all(&base).map_err(|_| failed())?;
        let dir = base.join(Uuid::new_v4().to_string());
        fs::create_dir(&dir).map_err(|_| failed())?;
        Ok(dir.join(format!("{stem}.{format}")))
    }

    fn destination(&self, format: &str, headers: &HeaderMap) -> Result<Option<PathBuf>> {
        #[cfg(feature = "native")]
        if let Some(encoded) = headers.get("x-cgraph-copy-name") {
            return self.import_path(encoded.as_bytes(), format).map(Some);
        }
        dialog(Some(format), english(headers))
    }

    pub fn new(data: &Path, initial: Option<PathBuf>) -> Self {
        Self {
            folder: data.join("cgraph-inbox"),
            initial: Arc::new(Mutex::new(initial)),
            handles: Default::default(),
            writing: Default::default(),
        }
    }
    fn pending(&self) -> Option<PathBuf> {
        if let Some(file) = self.initial.lock().ok()?.take() {
            return Some(file);
        }
        for item in fs::read_dir(&self.folder).ok()?.flatten() {
            let path = item.path();
            if path.extension().is_none_or(|e| e != "open")
                || path.is_symlink()
                || !path.is_file()
                || fs::metadata(&path).ok()?.len() > 131072
            {
                continue;
            }
            let file = PathBuf::from(fs::read_to_string(&path).ok()?);
            if fs::remove_file(&path).is_ok() && valid(&file) && file.is_absolute() {
                return Some(file);
            }
        }
        None
    }
    fn handle(&self, key: &str, id: Uuid) -> Result<PathBuf> {
        self.handles
            .lock()
            .unwrap()
            .get(&id)
            .filter(|v| v.0 == key)
            .map(|v| v.1.clone())
            .ok_or_else(|| failure("文件已关闭。请重新打开。"))
    }
    fn remember(&self, key: String, file: PathBuf) -> Json<Value> {
        let mut handles = self.handles.lock().unwrap();
        handles.retain(|_, v| v.0 == key);
        let id = handles
            .iter()
            .find(|(_, v)| same_document(&v.1, &file))
            .map(|(k, _)| *k)
            .unwrap_or_else(Uuid::new_v4);
        let name = file.file_name().unwrap().to_string_lossy().into_owned();
        handles.entry(id).or_insert((key, file));
        Json(json!({"id":id.to_string(),"name":name}))
    }
}
async fn enabled(a: &Active) -> Result<()> {
    let audience = a.audience();
    a.run(move |db| {
        Store::authorized(db, "personal")?
            .for_session(audience)
            .require("file.cgraph")?;
        Ok(Value::Null)
    })
    .await
    .map(|_| ())
    .map_err(|_| failure("图文档模块已暂停，请到构建空间检查模块和画布编辑接线。"))
}
async fn worker<T: Send + 'static>(f: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|_| failure("文件操作失败，请重试。"))?
}
async fn open(
    Extension(a): Extension<Active>,
    Extension(d): Extension<Documents>,
    Param(mode): Param<String>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    let file = match mode.as_str() {
        "pending" => d.pending(),
        "pick" => {
            enabled(&a).await?;
            worker(move || dialog(None, english(&headers))).await?
        }
        _ => return Err(failure("无效的打开操作。")),
    };
    let Some(file) = file else {
        return Ok(Json(Value::Null));
    };
    enabled(&a).await?;
    local(&file)?;
    Ok(d.remember(a.key, file))
}
fn id(value: &str) -> Result<Uuid> {
    Uuid::parse_str(value).map_err(|_| failure("文件标识无效。"))
}
async fn load(
    Extension(a): Extension<Active>,
    Extension(d): Extension<Documents>,
    Param(token): Param<String>,
) -> Result<Response> {
    enabled(&a).await?;
    let path = d.handle(&a.key, id(&token)?)?;
    let data = worker(move || read(&path)).await?;
    Ok(([("x-cgraph-revision", revision(&data))], data).into_response())
}
async fn save(
    Extension(a): Extension<Active>,
    Extension(d): Extension<Documents>,
    Param(token): Param<String>,
    headers: HeaderMap,
    data: Bytes,
) -> Result<Json<Value>> {
    enabled(&a).await?;
    worker(move || {
        let _guard = d.writing.lock().unwrap();
        let format = save_format(&headers)?;
        let (file, expected) = if token == "copy" {
            let Some(file) = d.destination(format, &headers)? else {
                return Ok(Json(Value::Null));
            };
            local(&file)?;
            if d.handles
                .lock()
                .unwrap()
                .values()
                .any(|v| same_document(&v.1, &file))
            {
                return Err(failure("请另选文件名，不要覆盖已打开的文档。"));
            }
            let expected = if file
                .try_exists()
                .map_err(|_| failure("无法访问保存位置。"))?
            {
                Some(revision(&read(&file)?))
            } else {
                None
            };
            (file, expected)
        } else {
            let path = d.handle(&a.key, id(&token)?)?;
            let expected = headers
                .get("x-cgraph-revision")
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| failure("缺少原件版本。"))?;
            (path, Some(expected.to_owned()))
        };
        if file_format(&file) != Some(format) {
            return Err(failure("扩展名与所选图文档格式不符，原文件未修改。"));
        }
        write(&file, &data, expected.as_deref())?;
        let mut saved = d.remember(a.key, file);
        saved.0["revision"] = json!(revision(&data));
        Ok(saved)
    })
    .await
}
async fn close(
    Extension(a): Extension<Active>,
    Extension(d): Extension<Documents>,
    Param(token): Param<String>,
) -> Result<StatusCode> {
    let token = id(&token)?;
    d.handle(&a.key, token)?;
    d.handles.lock().unwrap().remove(&token);
    Ok(StatusCode::NO_CONTENT)
}
// The editor supplies only the participating cards and wires of the current
// draft. The file handle grants no new file access to the runner.
async fn run_graph(
    Extension(a): Extension<Active>,
    Extension(d): Extension<Documents>,
    Param(token): Param<String>,
    bytes: Bytes,
) -> Result<Json<Value>> {
    let file = d.handle(&a.key, id(&token)?)?;
    if file_format(&file) != Some("cgraphx") {
        return Err(failure("请先另存为 .cgraphx 再运行。"));
    }
    let audience = a.audience();
    a.run(move |db| {
        let store = Store::authorized(db, "personal")?.for_session(audience);
        store.require("file.cgraph")?;
        store.require("graph.run")?;
        Ok(Value::Null)
    })
    .await
    .map(|_| ())
    .map_err(|_| failure("活图运行已暂停，请检查构建空间中的模块和接线。"))?;
    worker(move || {
        let request = serde_json::from_slice(&bytes)
            .map_err(|_| failure("无法识别运行设置，请检查节点和连线。"))?;
        Ok(Json(match information_core::flow::run(request) {
            Ok(report) => json!(report),
            Err(problem) => json!(problem),
        }))
    })
    .await
}
pub fn routes(d: Documents) -> Router<App> {
    Router::new()
        .route(
            "/api/session/cgraph/run/{token}",
            post(run_graph).layer(DefaultBodyLimit::max(1024 * 1024)),
        )
        .route("/api/session/cgraph/open/{mode}", post(open))
        .route("/api/cgraph/recent", get(workspace::list))
        .route("/api/cgraph/spaces/{space}/{view}",get(workspace::snapshot))
        .route(
            "/api/cgraph/recent/{id}",
            post(workspace::reopen).delete(workspace::forget),
        )
        .route("/api/cgraph/workspace/{token}", post(workspace::update))
        .route(
            "/api/session/cgraph/files/{token}",
            get(load).put(save).delete(close),
        )
        .layer(Extension(d))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(feature = "native")]
    #[test]
    fn a_system_offer_is_single_use_and_the_source_remains_untouched() {
        let data = tempfile::tempdir().unwrap();
        let d = Documents::new(data.path(), None);
        let source = data.path().join("原文档.cgraph");
        let body = b"PK\x03\x04unchanged";
        fs::write(&source, body).unwrap();
        let input = || fs::File::open(&source).unwrap();
        assert!(d.offer("../unsafe.cgraph", input()).is_none());
        assert!(d.offer("unsupported.txt", input()).is_none());
        assert!(d.pending().is_none());
        d.offer("原文档.cgraph", input()).unwrap();
        let reopened = Documents::new(data.path(), None);
        let copy = reopened.pending().unwrap();
        assert_ne!(copy, source);
        assert_eq!(copy.file_name(), source.file_name());
        assert_eq!(read(&copy).unwrap(), body);
        assert!(reopened.pending().is_none());
        write(&copy, b"PK\x03\x04changed", Some(&revision(body))).unwrap();
        assert_eq!(fs::read(source).unwrap(), body);
    }
    #[cfg(feature = "native")]
    #[test]
    fn imported_documents_are_private_versioned_copies() {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let data = tempfile::tempdir().unwrap();
        let d = Documents::new(data.path(), None);
        let label = STANDARD.encode(r"../..\test:图");
        let file = d.import_path(label.as_bytes(), "cgraphx").unwrap();
        assert_eq!(file.parent().unwrap().parent().unwrap(), data.path().join("documents"));
        assert_eq!(file.file_name().unwrap(), "test图.cgraphx");
        let other = d.import_path(label.as_bytes(), "cgraphx").unwrap();
        assert_ne!(file, other);
        let original = b"PK\x03\x04x";
        let edited = b"PK\x03\x04y";
        write(&file, original, None).unwrap();
        write(&other, original, None).unwrap();
        write(&file, edited, Some(&revision(original))).unwrap();
        assert!(write(&file, original, Some(&revision(original))).is_err());
        assert_eq!(read(&file).unwrap(), edited);
        assert_eq!(read(&other).unwrap(), original);
        assert!(d.import_path(b"bad!", "cgraphx").is_err());
    }
    #[test]
    fn native_formats_are_explicit_and_local() {
        for name in ["old.cgraph", "图.CGRAPHX", "a.b.CGraphX"] {
            assert!(valid(Path::new(name)));
        }
        for name in [
            r"\\server\share\a.cgraphx",
            "a.cgraphx.exe",
            "a.cgraphx:b.cgraph",
            "x.zip",
        ] {
            assert!(!valid(Path::new(name)));
        }
        let mut headers = HeaderMap::new();
        assert_eq!(save_format(&headers).unwrap(), "cgraph");
        headers.insert("x-cgraph-format", "cgraphx".parse().unwrap());
        assert_eq!(save_format(&headers).unwrap(), "cgraphx");
        headers.insert("x-cgraph-format", "txt".parse().unwrap());
        assert!(save_format(&headers).is_err());
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("文档.cgraphx");
        let body = b"PK\x03\x04x";
        write(&file, body, None).unwrap();
        assert_eq!(read(&file).unwrap(), body);
        assert!(write(&file, body, Some("stale")).is_err());
    }
    #[test]
    fn opening_the_same_file_reuses_its_session_handle() {
        let dir = tempfile::tempdir().unwrap();
        let docs = Documents::new(dir.path(), None);
        let first = dir.path().join("a.cgraph");
        let alias = dir.path().join("b.cgraph");
        fs::write(&first, b"test").unwrap();
        fs::hard_link(&first, &alias).unwrap();
        let id = docs.remember("test".into(), first.clone()).0["id"].clone();
        assert_eq!(docs.remember("test".into(), alias).0["id"], id);
        assert_eq!(docs.remember("test".into(), first).0["id"], id);
    }

    #[test]
    fn files_check_revision_and_leave_external_changes_intact() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("图.cgraph");
        let body = b"PK\x03\x04a";
        write(&path, body, None).unwrap();
        assert!(write(&path, body, None).is_err());
        let original = read(&path).unwrap();
        write(&path, b"PK\x03\x04b", Some(&revision(&original))).unwrap();
        fs::write(&path, b"changed elsewhere").unwrap();
        assert!(write(&path, body, Some(&revision(&original))).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"changed elsewhere");
        assert!(write(&dir.path().join("test.txt"), body, None).is_err());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
}
