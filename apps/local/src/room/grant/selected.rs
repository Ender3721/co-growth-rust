//! macOS exposes one user-picked request directory, never its parent or
//! the plugin's session file. This choice belongs to one Active instance.
use super::*;
use std::sync::atomic::{AtomicU64, Ordering};

#[derive(Default)]
pub(crate) struct Choice {
    pending: Mutex<Option<Review>>,
    epoch: Arc<AtomicU64>,
}

pub(super) struct WindowLease(Arc<AtomicU64>, u64);

impl WindowLease {
    pub(super) fn current(&self) -> bool {
        self.0.load(Ordering::Acquire) == self.1
    }
}

struct Review {
    directory: PathBuf,
    key: String,
    space: String,
    view: String,
    request: Request,
}

fn plain(path: &Path) -> bool {
    path.is_absolute()
        && !path
            .components()
            .any(|part| part == std::path::Component::ParentDir)
}

fn inspect(directory: &Path) -> Result<(String, Request)> {
    let key = directory
        .file_name()
        .and_then(|v| v.to_str())
        .ok_or(Error::Invalid)?;
    if !plain(directory)
        || !hex(key)
        || directory
            .parent()
            .and_then(Path::file_name)
            .and_then(|s| s.to_str())
            != Some("rooms")
        || !fs::symlink_metadata(directory).is_ok_and(|m| m.is_dir())
    {
        return Err(Error::Invalid);
    }
    // On a Mac the panel yields an absolute filesystem URL. Refuse aliases
    // or paths traversing symlinks, including a replaced parent directory.
    #[cfg(unix)]
    if directory.canonicalize().as_deref().ok() != Some(directory) {
        return Err(Error::Invalid);
    }
    let path = directory.join("request.json");
    if fs::symlink_metadata(directory.join("ready.json")).is_ok_and(|m| !m.is_file()) {
        return Err(Error::Invalid);
    }
    let request = read_request(&path)?;
    if request.dedicated
        || !plain(Path::new(&request.workspace))
        || format!("{:x}", Sha256::digest(request.workspace.as_bytes())) != key
    {
        return Err(Error::Forbidden);
    }
    Ok((key.to_owned(), request))
}

impl Choice {
    // Closing a window keeps the Mac app and its local service alive.
    // Discard an approved connection too, even when there is no web page.
    pub(crate) fn window_closed(&self) -> Result<()> {
        let mut slot = self.pending.lock().map_err(|_| Error::Storage)?;
        self.epoch.fetch_add(1, Ordering::AcqRel);
        *slot = None;
        Ok(())
    }

    pub(super) fn lease(&self) -> WindowLease {
        WindowLease(self.epoch.clone(), self.epoch.load(Ordering::Acquire))
    }

    pub(crate) fn clear(&self) -> Result<()> {
        *self.pending.lock().map_err(|_| Error::Storage)? = None;
        Ok(())
    }

    pub(crate) fn review(&self, directory: &Path, space: &str, view: &str) -> Result<()> {
        let window = self.lease();
        self.clear()?;
        if [space, view]
            .iter()
            .any(|value| value.is_empty() || value.len() > 256)
        {
            return Err(Error::Invalid);
        }
        let (key, request) = inspect(directory)?;
        let review = Review {
            directory: directory.to_owned(),
            key,
            request,
            space: space.to_owned(),
            view: view.to_owned(),
        };
        let mut slot = self.pending.lock().map_err(|_| Error::Storage)?;
        if !window.current() {
            return Err(Error::Forbidden);
        }
        *slot = Some(review);
        Ok(())
    }

    pub(super) fn pending(&self) -> Result<Vec<Value>> {
        let mut slot = self.pending.lock().map_err(|_| Error::Storage)?;
        let Some(item) = slot.as_ref() else {
            return Ok(vec![]);
        };
        let request = &item.request;
        if request.expires < now() {
            *slot = None;
            return Ok(vec![]);
        }
        Ok(vec![json!({"key":item.key, "workspace":request.workspace,
            "binding_id":request.binding_id, "expires":request.expires})])
    }

    pub(super) fn consume(
        &self,
        key: &str,
        binding: &str,
        space: &str,
        view: &str,
    ) -> Result<(PathBuf, Request)> {
        let item = self
            .pending
            .lock()
            .map_err(|_| Error::Storage)?
            .take()
            .ok_or(Error::Forbidden)?;
        if key != item.key
            || binding != item.request.binding_id
            || space != item.space
            || view != item.view
        {
            return Err(Error::Forbidden);
        }
        // Never silently accept a refreshed or replaced request under an
        // earlier approval, even if the displayed project name is unchanged.
        let (_, latest) = inspect(&item.directory)?;
        if latest != item.request {
            return Err(Error::Conflict);
        }
        Ok((item.directory, item.request))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::account::Accounts;

    fn fixture() -> (tempfile::TempDir, PathBuf, Value) {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path().canonicalize().unwrap();
        let workspace = base.join("项目 A");
        let key = format!(
            "{:x}",
            Sha256::digest(workspace.to_str().unwrap().as_bytes())
        );
        let dir = base.join("rooms").join(key);
        fs::create_dir_all(&dir).unwrap();
        let request = json!({"binding_id":id(),"workspace":workspace,"proof":"a".repeat(64),
                           "expires":now()+600_000,"dedicated":false});
        fs::write(dir.join("request.json"), request.to_string()).unwrap();
        (temp, dir, request)
    }

    #[test]
    fn approval_is_bound_to_one_reviewed_request_and_canvas() {
        let (_temp, dir, request) = fixture();
        let (accounts, secret) = Accounts::open(_temp.path().to_owned()).unwrap();
        let owner = accounts
            .authorized(format!("Bearer {secret}").as_bytes(), false)
            .unwrap();
        let view = Store::authorized(&owner.db.lock().unwrap(), "personal")
            .unwrap()
            .new_canvas("Selected")
            .unwrap()
            .id;
        let sibling = dir.parent().unwrap().join("b".repeat(64));
        fs::create_dir(&sibling).unwrap();
        fs::write(sibling.join("request.json"), request.to_string()).unwrap();
        let file = dir.join("request.json");
        let binding = request["binding_id"].as_str().unwrap();
        let key = dir.file_name().unwrap().to_str().unwrap();
        let choice = Choice::default();
        let picked = Offers::Selected(&choice);
        let connect = |v: &str| {
            Grant::connect(
                &picked,
                5678,
                &owner,
                key,
                binding,
                "personal".into(),
                v.into(),
                false,
            )
        };
        assert!(picked.pending().unwrap().is_empty());
        assert!(connect(&view).is_err());
        choice.review(&dir, "personal", &view).unwrap();
        let pending = picked.pending().unwrap();
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0]["binding_id"], binding);
        assert!(pending[0].get("proof").is_none());
        assert!(connect(&id()).is_err());
        assert!(file.exists());
        assert!(!dir.join("ready.json").exists());
        choice.review(&dir, "personal", &view).unwrap();
        let mut swapped = request.clone();
        swapped["proof"] = json!("b".repeat(64));
        fs::write(&file, swapped.to_string()).unwrap();
        assert!(connect(&view).is_err());
        fs::write(&file, request.to_string()).unwrap();
        choice.review(&dir, "personal", &view).unwrap();
        choice.clear().unwrap();
        assert!(connect(&view).is_err());
        choice.review(&dir, "personal", &view).unwrap();
        let grant = connect(&view).unwrap();
        assert!(!grant.write);
        choice.clear().unwrap();
        assert!(grant.owns(&owner));
        choice.window_closed().unwrap();
        assert!(!grant.owns(&owner));
        assert!(choice.lease().current());
        assert_eq!(grant.view, view);
        assert!(!file.exists());
        assert_eq!(
            serde_json::from_slice::<Value>(&fs::read(dir.join("ready.json")).unwrap()).unwrap(),
            json!({"binding_id":binding,"port":5678})
        );
        assert!(sibling.join("request.json").is_file());
        assert!(picked.pending().unwrap().is_empty());
        assert!(connect(&view).is_err());
    }

    #[test]
    fn reject_invalid_paths_and_noninteractive_or_expired_requests() {
        let (_temp, dir, request) = fixture();
        let choice = Choice::default();
        let leaf = dir.file_name().unwrap();
        let file = dir.join("request.json");
        let select = |folder: &Path| choice.review(folder, "personal", "view");
        assert!(select(dir.parent().unwrap()).is_err());
        // PathBuf::push normalizes '..' on a Windows verbatim path. Pass
        // the untrusted spelling across the same boundary as AppKit.
        let sep = std::path::MAIN_SEPARATOR;
        let traversal = format!("{}{sep}..{sep}{}", dir.display(), leaf.to_string_lossy());
        assert!(select(Path::new(&traversal)).is_err());
        assert!(select(&file).is_err());
        for (name, value) in [
            ("dedicated", json!(true)),
            ("expires", json!(now() - 1)),
            ("workspace", json!(dir)),
            ("binding_id", json!("not an identifier")),
        ] {
            let mut bad = request.clone();
            bad[name] = value;
            fs::write(&file, bad.to_string()).unwrap();
            assert!(select(&dir).is_err());
        }
        fs::write(&file, vec![b' '; 8193]).unwrap();
        assert!(select(&dir).is_err());
        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            fs::remove_file(&file).unwrap();
            let other = dir.join("other");
            fs::write(&other, request.to_string()).unwrap();
            symlink(&other, &file).unwrap();
            assert!(select(&dir).is_err());
            fs::remove_file(&file).unwrap();
            fs::rename(other, &file).unwrap();
            symlink(&file, dir.join("ready.json")).unwrap();
            assert!(select(&dir).is_err());
        }
        assert!(choice.pending().unwrap().is_empty());
    }
}
