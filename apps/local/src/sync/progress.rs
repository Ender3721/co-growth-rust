//! Only the current device session can see its in-flight transfer. Keep this
//! out of SQLite so a progress read never waits for an import transaction.
use crate::{
    account::Active,
    model::{Error, Result},
};
use axum::{Extension, Json};
use serde::Serialize;
use std::sync::{Arc, Mutex};

#[derive(Clone, Copy, Serialize, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub(super) enum Stage {
    Checking,
    Upload,
    Comparing,
    Download,
    Favorites,
    Finishing,
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Snapshot {
    stage: Stage,
    completed: usize,
    total: usize,
    downloaded: usize,
    uploaded: usize,
    skipped: usize,
    online: Option<bool>,
}

#[derive(Default, Clone)]
pub(crate) struct Progress(Arc<Mutex<Option<Snapshot>>>);

pub(super) struct Transfer<'a>(&'a Mutex<Option<Snapshot>>);

impl Progress {
    // The account transfer lock is held from here until Drop. A cancelled
    // request releases its guard as well, with no stale value on the next run.
    pub(super) fn begin(&self) -> Transfer<'_> {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(Snapshot {
            stage: Stage::Checking,
            completed: 0,
            total: 0,
            downloaded: 0,
            uploaded: 0,
            skipped: 0,
            online: None,
        });
        Transfer(&self.0)
    }
    fn snapshot(&self) -> Option<Snapshot> {
        *self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

impl Transfer<'_> {
    pub(super) fn publish(
        &self,
        stage: Stage,
        completed: usize,
        total: usize,
        stats: &super::Summary,
    ) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(Snapshot {
            stage,
            completed,
            total,
            downloaded: stats.downloaded,
            uploaded: stats.uploaded,
            skipped: stats.skipped,
            online: Some(stats.online),
        });
    }
}
impl Drop for Transfer<'_> {
    fn drop(&mut self) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

pub(crate) async fn read(Extension(active): Extension<Active>) -> Result<Json<Option<Snapshot>>> {
    if !active
        .device
        .as_ref()
        .is_some_and(|device| device.valid() && device.personal)
    {
        return Err(Error::Forbidden);
    }
    Ok(Json(active.progress.snapshot()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scoped_to_one_session_and_cleared_on_cancellation() {
        let owner = Progress::default();
        let tab = owner.clone();
        let other = Progress::default();
        assert!(tab.snapshot().is_none());
        let transfer = owner.begin();
        assert_eq!(tab.snapshot().unwrap().stage, Stage::Checking);
        let counters = super::super::Summary {
            downloaded: 1,
            skipped: 1,
            ..Default::default()
        };
        transfer.publish(Stage::Download, 2, 6, &counters);
        let s = tab.snapshot().unwrap();
        assert_eq!(
            (s.completed, s.total, s.downloaded, s.skipped),
            (2, 6, 1, 1)
        );
        assert!(other.snapshot().is_none());
        drop(transfer);
        assert!(tab.snapshot().is_none());
    }
}
