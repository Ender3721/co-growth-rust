use super::{
    catalog::{Catalog, TOP},
    watch::{Changes, Watch},
    *,
};
use std::time::{Duration, Instant};

const IDLE: Duration = Duration::from_secs(55);
const WAIT: Duration = Duration::from_secs(20);
const COALESCE: Duration = Duration::from_millis(100);
const PROGRESS: Duration = Duration::from_millis(500);

struct Worker {
    tree: Catalog,
    token: String,
    rev: u64,
    online: bool,
    watch: Option<Watch>,
    waiting: Vec<(Instant, Reply)>,
    pending: Changes,
    due: Option<Instant>,
    last_update: Instant,
}
impl Worker {
    fn new(tree: Catalog) -> Result<Self> {
        let mut worker = Self {
            tree,
            token: id(),
            rev: 1,
            online: false,
            watch: None,
            waiting: Vec::new(),
            pending: Changes::default(),
            due: None,
            last_update: Instant::now(),
        };
        worker.refresh(false)?;
        Ok(worker)
    }
    fn refresh(&mut self, explicit: bool) -> Result<()> {
        self.online = self.tree.root.verify(false).is_ok();
        self.watch = self
            .online
            .then(|| Watch::start(&self.tree.root).ok())
            .flatten();
        self.pending = Changes::default();
        self.due = None;
        if self.online {
            self.tree.check_links(None)?;
            if explicit || self.tree.mode == "index" {
                self.tree.reconcile()?
            }
        }
        Ok(())
    }
    fn notify(&mut self) {
        self.rev += 1;
        self.last_update = Instant::now();
        for (_, reply) in self.waiting.drain(..) {
            let _ = reply.send(Ok(json!({"changed":true})));
        }
    }
    fn check_root(&mut self) {
        if self.online && self.tree.root.verify(false).is_err() {
            self.online = false;
            self.watch = None;
            self.tree.scan = None;
            self.notify();
        }
    }
    fn state(&mut self, folder: Option<i64>, after: i64, query: &str) -> Result<Value> {
        self.check_root();
        if query.len() > 512 || query.contains('\0') || after < 0 {
            return Err(Error::Invalid);
        }
        let page = match folder {
            Some(id) if self.online => self.tree.page(id.max(TOP), after, query.trim())?,
            _ => Value::Null,
        };
        let (count, skipped, denied) = self.tree.stats()?;
        Ok(
            json!({"connected":true,"token":self.token,"revision":self.rev,"label":self.tree.root.label(),
            "online":self.online,"watching":self.watch.is_some(),"mode":self.tree.mode,
            "working":self.online && self.tree.pending()?,"count":count,"skipped":skipped,"denied":denied,
            "links":self.tree.links()?,"page":page}),
        )
    }
    fn command(&mut self, req: Request) -> Result<Value> {
        if req.token().is_some_and(|v| v != self.token) {
            return Err(Error::Conflict);
        }
        match req {
            Request::Connect { .. } => return self.state(Some(TOP), 0, ""),
            Request::State {
                folder,
                after,
                query,
            } => return self.state(folder, after.unwrap_or(0), &query.unwrap_or_default()),
            Request::Wait { .. } => return Ok(json!({"changed":true})),
            Request::Refresh { .. } => self.refresh(true)?,
            Request::Unlink { node, .. } => {
                self.tree
                    .db
                    .execute("DELETE FROM links WHERE node=?1", [node])?;
            }
            Request::Clear { .. } => self.tree.clear()?,
            Request::Pause { .. } => self.tree.pause()?,
            Request::Build { .. } => {
                if self.tree.root.verify(false).is_err() {
                    return Err(Error::Unavailable);
                }
                self.tree.set_mode("index")?;
                self.refresh(true)?;
            }
            Request::Pin { item, node, .. } => {
                self.tree
                    .root
                    .verify(false)
                    .map_err(|_| Error::Unavailable)?;
                let result = self.tree.pin(item, &node)?;
                self.notify();
                return Ok(result);
            }
            Request::Rebind { item, node, .. } => {
                self.tree
                    .root
                    .verify(false)
                    .map_err(|_| Error::Unavailable)?;
                self.tree.rebind(item, &node)?;
            }
            Request::Locate { node, .. } => {
                self.tree
                    .root
                    .verify(false)
                    .map_err(|_| Error::Unavailable)?;
                self.tree.check_links(None)?;
                return Ok(json!({"folder":self.tree.locate(&node)?}));
            }
            Request::Disconnect { .. } => return Err(Error::Conflict),
        }
        self.notify();
        Ok(json!({"ok":true}))
    }
    fn collect(&mut self, signal: &Signal, timeout: Duration) -> Result<()> {
        if signal
            .wait(
                self.watch.as_mut(),
                timeout,
                &self.tree.root,
                &mut self.pending,
            )
            .is_err()
        {
            if self.watch.take().is_none() {
                return Err(Error::Unavailable);
            }
            self.pending.overflow();
            self.check_root();
            self.notify();
        }
        if !self.pending.empty() && self.due.is_none() {
            self.due = Some(Instant::now() + COALESCE)
        }
        Ok(())
    }
    fn updates(&mut self) -> Result<()> {
        if self.due.is_some_and(|due| Instant::now() >= due) {
            self.due = None;
            let changes = std::mem::take(&mut self.pending);
            self.check_root();
            if self.online && self.tree.apply(&changes)? {
                self.notify()
            }
        }
        Ok(())
    }
    fn task(
        &mut self,
        control: &Control,
        rx: &mpsc::Receiver<Call>,
        expiry: u64,
    ) -> Result<Option<Reply>> {
        let mut lease = Instant::now() + IDLE;
        let mut next_batch = Instant::now();
        while !control.stopped.load(Ordering::Acquire) && now() < expiry && Instant::now() < lease {
            for _ in 0..16 {
                let Ok(Call { req, reply }) = rx.try_recv() else {
                    break;
                };
                if reply.is_closed() {
                    continue;
                }
                lease = Instant::now() + IDLE;
                if let Request::Wait { ref token, since } = req {
                    if token == &self.token && since == self.rev {
                        self.waiting.retain(|(_, r)| !r.is_closed());
                        if self.waiting.len() >= 8 {
                            let _ = reply.send(Err(Error::Limited));
                            continue;
                        }
                        self.waiting.push((Instant::now() + WAIT, reply));
                        continue;
                    }
                }
                if let Request::Disconnect { ref token } = req {
                    if token == &self.token {
                        return Ok(Some(reply));
                    }
                }
                let result = self.command(req);
                let _ = reply.send(result);
            }
            if self.waiting.iter().any(|(t, _)| *t <= Instant::now()) {
                self.check_root();
                while self
                    .waiting
                    .first()
                    .is_some_and(|(t, _)| *t <= Instant::now())
                {
                    let (_, reply) = self.waiting.remove(0);
                    let _ = reply.send(Ok(json!({"changed":false})));
                }
            }
            self.updates()?;
            let mut wake_at = lease.min(
                Instant::now() + Duration::from_millis(expiry.saturating_sub(now()).min(55000)),
            );
            if let Some((at, _)) = self.waiting.first() {
                wake_at = wake_at.min(*at)
            }
            if let Some(at) = self.due {
                wake_at = wake_at.min(at)
            }
            if self.online && self.tree.pending()? {
                if Instant::now() >= next_batch {
                    let opening = self.tree.scan.is_none();
                    self.tree.step()?;
                    if opening && self.tree.foreground()
                        || !self.tree.pending()?
                        || self.last_update.elapsed() >= PROGRESS
                    {
                        self.notify()
                    }
                    next_batch = Instant::now()
                        + Duration::from_millis(if self.tree.foreground() { 2 } else { 10 });
                }
                wake_at = wake_at.min(next_batch);
            }
            // A kernel wait consumes no CPU while the directory is quiet.
            self.collect(
                &control.signal,
                wake_at.saturating_duration_since(Instant::now()),
            )?;
        }
        Ok(None)
    }
}

fn forget(folder: &FsPath) -> Result<()> {
    for name in ["catalog.sqlite3", "binding.sqlite3"] {
        for suffix in ["-shm", "-wal", "-journal", ""] {
            match fs::remove_file(folder.join(format!("{name}{suffix}"))) {
                Ok(()) => (),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
                Err(_) => return Err(Error::Storage),
            }
        }
    }
    let _ = fs::remove_dir(folder);
    Ok(())
}
pub(super) fn run(
    control: &Control,
    rx: mpsc::Receiver<Call>,
    folder: PathBuf,
    private: PathBuf,
    chosen: Option<Root>,
    expiry: u64,
) {
    let mut worker = match Catalog::open(&folder, &private, chosen).and_then(Worker::new) {
        Ok(w) => w,
        Err(e) => {
            if let Ok(call) = rx.try_recv() {
                let _ = call.reply.send(Err(e));
            }
            return;
        }
    };
    // Keep disk scans out of the app's async runtime and below interactive work.
    // SAFETY: sets priority of this thread only.
    unsafe {
        use windows_sys::Win32::System::Threading::*;
        SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    }
    let result = worker.task(control, &rx, expiry);
    if let Ok(Some(reply)) = result {
        let waiting = std::mem::take(&mut worker.waiting);
        drop(worker);
        let outcome = forget(&folder);
        control.stopped.store(true, Ordering::Release);
        // Wake subscribers only after dispatch can no longer route a fresh
        // State request to this closing worker. Finish any already in flight.
        for (_, pending) in waiting {
            let _ = pending.send(Ok(json!({"changed":true})));
        }
        for call in rx.try_iter() {
            let response = match call.req {
                Request::State { .. } => Ok(json!({"connected":false})),
                Request::Wait { .. } => Ok(json!({"changed":true})),
                _ => Err(Error::Conflict),
            };
            let _ = call.reply.send(response);
        }
        let _ = reply.send(outcome.map(|_| json!({"connected":false})));
    }
}
