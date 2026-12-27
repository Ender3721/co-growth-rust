use super::*;
use rusqlite::OptionalExtension;
use std::collections::{BTreeMap, BTreeSet};

type Key = (String, String);

// Local revisions and server versions are independent counters. The last
// acknowledged stamp is their common baseline. Never compare device clocks.
pub(super) fn plan(
    db: &Connection,
    index: &Manifest,
    result: &mut Summary,
) -> Result<(Vec<Key>, BTreeSet<Key>)> {
    let mut push = Vec::new();
    let mut conflicts = BTreeSet::new();
    if result.direction == Direction::Download {
        return Ok((push, conflicts));
    }
    let remote: BTreeMap<_, _> = index
        .items
        .iter()
        .map(|e| ((e.kind.as_str(), e.id.as_str()), e.stamp.as_str()))
        .collect();
    let mut base = db.prepare(
        "SELECT i.remote,i.stamp,EXISTS(SELECT 1 FROM sync_writes w
         WHERE w.kind=i.kind AND w.local=i.local) FROM sync_items i WHERE i.kind=? AND i.local=?",
    )?;
    for (kind, key) in queue::dirty(db)? {
        let previous = base
            .query_row([&kind, &key], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, bool>(2)?,
                ))
            })
            .optional()?;
        if let Some((id, stamp, replay)) = previous {
            let Some(current) = remote.get(&(kind.as_str(), id.as_str())) else {
                result.skip(
                    "upload",
                    &kind,
                    &key,
                    "云端项目已移除或不再可访问，已保留本机修改",
                );
                continue;
            };
            // An interrupted request may already have been committed. Reuse
            // the saved operation instead of treating its receipt as an edit.
            if !replay && *current != stamp {
                if result.direction == Direction::Both {
                    conflicts.insert((kind, id));
                } else {
                    result.skip(
                        "upload",
                        &kind,
                        &key,
                        "两端都已修改，未覆盖云端。请用立即同步保留两个版本",
                    );
                }
                continue;
            }
        }
        push.push((kind, key));
    }
    Ok((push, conflicts))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn index(stamp: &str) -> Manifest {
        serde_json::from_value(json!({"items":[{"kind":"canvas","id":"remote","stamp":stamp,"version":2}],"favorites":[]})).unwrap()
    }
    fn edited() -> (Connection, String) {
        let db = db::open(":memory:".as_ref()).unwrap();
        initialize(&db).unwrap();
        let s = Store::authorized(&db, "personal").unwrap();
        let view = s.new_canvas("before").unwrap();
        queue::note(&db, &index("v1").items[0], &view.id, view.version, false).unwrap();
        let draft = json!({"title":"edited","nodes":[{"id":"pin","title":"local","type":"note","content":"offline text","x":20,"y":10}],"edges":[]});
        s.save(
            &view.id,
            view.version,
            serde_json::from_value(draft).unwrap(),
        )
        .unwrap();
        (db, view.id)
    }
    fn incoming(version: u64) -> import::Incoming {
        serde_json::from_value(
            json!({"kind":"canvas","id":"remote","stamp":"other","version":version,
            "draft":{"title":"cloud","nodes":[],"edges":[]}}),
        )
        .unwrap()
    }
    #[test]
    fn compare_before_writing_preserves_changes_on_both_sides() {
        let (db, id) = edited();
        let local = ("canvas".into(), id.clone());
        let (jobs, conflicts) = plan(&db, &index("v1"), &mut Summary::default()).unwrap();
        assert_eq!(jobs, [local]);
        assert!(conflicts.is_empty());
        let (jobs, conflicts) = plan(&db, &index("other"), &mut Summary::default()).unwrap();
        assert!(jobs.is_empty());
        assert!(conflicts.contains(&("canvas".into(), "remote".into())));
        assert!(matches!(
            import::apply(&db, incoming(1), true),
            Err(Error::Rule(_))
        ));
        let import::Imported::Copy(copy) = import::apply(&db, incoming(3), true).unwrap() else {
            panic!()
        };
        let s = Store::authorized(&db, "personal").unwrap();
        assert_eq!(
            s.detail(&copy).unwrap()["nodes"][0]["content"],
            "offline text"
        );
        assert_eq!(s.detail(&id).unwrap()["canvas"]["title"], "cloud");
        assert!(queue::dirty(&db).unwrap().is_empty());
    }
    #[test]
    fn manual_modes_cannot_replace_pending_edits_or_an_unavailable_project() {
        let (db, id) = edited();
        let mut upload = Summary {
            direction: Direction::Upload,
            ..Default::default()
        };
        assert!(plan(&db, &index("other"), &mut upload)
            .unwrap()
            .0
            .is_empty());
        assert_eq!(upload.skipped, 1);
        let mut blocked = index("v1");
        blocked.items.clear();
        assert!(plan(&db, &blocked, &mut upload).unwrap().0.is_empty());
        let mut download = Summary {
            direction: Direction::Download,
            ..Default::default()
        };
        let (jobs, conflicts) = plan(&db, &index("other"), &mut download).unwrap();
        assert!(jobs.is_empty() && conflicts.is_empty());
        assert!(matches!(
            import::apply(&db, incoming(3), false),
            Ok(import::Imported::Deferred)
        ));
        assert_eq!(queue::dirty(&db).unwrap(), [("canvas".into(), id)]);
        assert!(import::copies(&db).unwrap().is_empty());
    }
    #[test]
    fn lost_acknowledgement_replays_the_original_request_even_after_the_stamp_moves() {
        let (db, id) = edited();
        let saved = queue::stage(&db, "canvas".into(), id.clone()).unwrap();
        let (jobs, conflicts) = plan(&db, &index("other"), &mut Summary::default()).unwrap();
        assert_eq!(jobs, [("canvas".into(), id.clone())]);
        assert!(conflicts.is_empty());
        assert_eq!(
            queue::stage(&db, "canvas".into(), id).unwrap().body,
            saved.body
        );
    }
}
