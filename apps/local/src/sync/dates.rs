//! Read-only metadata kept separate from local history and sync receipts.
use super::*;
use crate::runtime::Audience;
use rusqlite::{params, OptionalExtension};
use std::collections::BTreeMap;

#[derive(Clone, Debug, Deserialize, Serialize, Eq, PartialEq, Ord, PartialOrd)]
struct Key {
    kind: String,
    id: String,
    version: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Dates {
    #[serde(flatten)]
    key: Key,
    created_at: u64,
    updated_at: u64,
}

#[derive(Deserialize)]
struct Response {
    items: Vec<Dates>,
}

struct Pending {
    key: Key,
    local: String,
    revision: u64,
    legacy: Option<(String, String)>,
}

fn synced(s: Store<'_>) -> Result<bool> {
    Ok(s.space == "personal" && s.audience == Audience::Personal && s.db.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='sync_object_dates')",
        [], |row| row.get::<_,bool>(0))?)
}

// All consumers use the same saved revision. The projections are fixed
// SQL fragments. Anonymous and separate local libraries have no sync tables.
// Keep this as an inline subquery so SQLite can push down space, id and kind.
pub(crate) fn query<'a>(s: Store<'a>, sql: &'static str) -> Result<rusqlite::CachedStatement<'a>> {
    let source = if synced(s)? {
        "(SELECT o.*,COALESCE(d.created,o.created) AS born,
          CASE WHEN d.revision=o.revision THEN d.modified
               WHEN d.local IS NULL AND EXISTS(SELECT 1 FROM sync_bindings b WHERE b.local=o.id
                 UNION ALL SELECT 1 FROM sync_items i WHERE i.local=o.id AND i.kind IN ('stored','graph','card'))
                 THEN 0
               ELSE h.saved END AS saved
        FROM objects o JOIN history h ON h.space=o.space AND h.id=o.id AND h.revision=o.revision
        LEFT JOIN sync_object_dates d ON d.local=o.id
        WHERE o.space='personal')"
    } else {
        "(SELECT o.*,o.created AS born,h.saved
        FROM objects o JOIN history h ON h.space=o.space AND h.id=o.id AND h.revision=o.revision)"
    };
    Ok(s.db.prepare_cached(&sql.replace("timed_objects", source))?)
}

pub(crate) fn document(s: Store<'_>, view: &str) -> Result<Option<Value>> {
    // The document also includes the latest edit to any visible card or graph.
    let mut statement = query(
        s,
        "SELECT MAX(CASE WHEN v.object=t.id THEN t.born END),
        MAX(t.saved),MIN(t.saved)
        FROM (SELECT DISTINCT object FROM refs WHERE space=?1 AND view=?2) r
        JOIN views v ON v.space=?1 AND v.id=?2
        JOIN timed_objects t ON t.id=r.object AND t.space=?1",
    )?;
    let dates: (Option<u64>, Option<u64>, Option<u64>) =
        statement.query_row([s.space, view], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
    Ok(match dates {
        (Some(created), Some(modified), Some(oldest)) if created > 0 && oldest > 0 => {
            Some(json!({"createdAt":created,"updatedAt":modified}))
        }
        _ => None,
    })
}

pub(crate) fn detail(s: Store<'_>, o: &Object) -> Result<Option<(u64, u64)>> {
    let mut statement = query(
        s,
        "SELECT born,saved FROM timed_objects WHERE space=? AND id=? AND revision=? AND saved>0",
    )?;
    Ok(statement
        .query_row(params![s.space, o.id, o.version], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()?)
}

// Exclude a locally edited occurrence, an unconfirmed write and a binding
// that no longer occurs in any synchronized view. Standalone knowledge cards
// and graphs have a different ID namespace from reusable space objects.
fn pending(db: &Connection) -> Result<Vec<Pending>> {
    let mut q = db.prepare(
        "WITH sources(kind,remote,local,version) AS (
      SELECT i.kind,i.remote,i.local,i.version FROM sync_items i
        JOIN objects o ON o.space='personal' AND o.id=i.local AND o.kind=i.kind
        WHERE i.refresh=0 AND (i.kind='card' AND i.clean=o.revision OR i.kind='graph' AND
          EXISTS(SELECT 1 FROM sync_projects p WHERE p.kind='graph' AND p.local=i.local))
      UNION ALL
      SELECT 'object',b.remote,b.local,COALESCE(v.version,0) FROM sync_bindings b
        LEFT JOIN sync_object_versions v ON v.remote=b.remote
        WHERE EXISTS(SELECT 1 FROM refs r JOIN sync_items i ON i.local=r.view AND i.kind='canvas'
          WHERE r.object=b.local AND r.space='personal')
      UNION ALL
      SELECT 'object',i.remote,i.local,i.version FROM sync_items i JOIN objects o
        ON o.id=i.local AND o.space='personal' AND o.revision=i.clean
        WHERE i.kind='stored' AND i.refresh=0 AND
          NOT EXISTS(SELECT 1 FROM refs r WHERE r.space='personal' AND r.object=i.local)
    )
    SELECT s.kind,s.remote,s.local,s.version,o.revision FROM sources s
    JOIN objects o ON o.space='personal' AND o.id=s.local AND o.archived=0 AND o.redirect IS NULL
    LEFT JOIN sync_object_dates d ON d.local=s.local AND d.kind=s.kind AND d.remote=s.remote
    WHERE (d.local IS NULL OR d.version<s.version)
      AND NOT EXISTS(SELECT 1 FROM sync_writes w WHERE w.local=s.local)
      AND NOT EXISTS(SELECT 1 FROM refs r JOIN views v ON v.space=r.space AND v.id=r.view
        LEFT JOIN sync_items i ON i.local=v.id AND i.kind IN ('graph','canvas')
        WHERE r.object=s.local AND r.space='personal'
          AND (i.local IS NULL OR i.refresh<>0 OR i.clean<>v.revision))",
    )?;
    let mut rows = q.query([])?;
    let mut need = vec![];
    while let Some(r) = rows.next()? {
        let key = Key {
            kind: r.get(0)?,
            id: r.get(1)?,
            version: r.get(3)?,
        };
        let local: String = r.get(2)?;
        if key.kind == "graph" {
            let clean: u64 = db.query_row(
                "SELECT clean FROM sync_items WHERE kind='graph' AND local=?",
                [&local],
                |r| r.get(0),
            )?;
            if clean != projects::revision(db, &local)? {
                continue;
            }
        }
        let legacy = if key.version == 0 {
            Some(db.prepare_cached("SELECT i.remote,i.stamp FROM refs r JOIN sync_items i ON r.view=i.local
                AND i.kind='canvas' WHERE r.object=? AND r.space='personal' ORDER BY i.remote LIMIT 1")?
                .query_row([&local],|r|Ok((r.get(0)?,r.get(1)?)))?)
        } else {
            None
        };
        need.push(Pending {
            legacy,
            key,
            local,
            revision: r.get(4)?,
        });
    }
    Ok(need)
}

fn record(db: &Connection, batch: Vec<Pending>, response: Response) -> Result<()> {
    let mut expected = batch
        .into_iter()
        .map(|p| ((p.key.kind.clone(), p.key.id.clone()), p))
        .collect::<BTreeMap<_, _>>();
    for row in response.items {
        let p = expected
            .remove(&(row.key.kind, row.key.id))
            .ok_or(Error::Invalid)?;
        if row.key.version == 0 || (p.legacy.is_none() && p.key.version != row.key.version) {
            return Err(Error::Invalid);
        }
        if [row.created_at, row.updated_at]
            .iter()
            .any(|n| !(1..=8_640_000_000_000_000).contains(n))
        {
            return Err(Error::Invalid);
        }
        // The editor may have saved while the request was travelling.
        db.prepare_cached(
            "INSERT INTO sync_object_dates(local,kind,remote,version,revision,created,modified)
           SELECT ?1,?2,?3,?4,?5,?6,?7 FROM objects
           WHERE space='personal' AND id=?1 AND revision=?5 AND archived=0 AND redirect IS NULL
           ON CONFLICT(local) DO UPDATE SET revision=excluded.revision,version=excluded.version,
             created=excluded.created,modified=excluded.modified
           WHERE kind=excluded.kind AND remote=excluded.remote AND version<excluded.version",
        )?
        .execute(params![
            p.local,
            p.key.kind,
            p.key.id,
            row.key.version,
            p.revision,
            row.created_at,
            row.updated_at
        ])?;
    }
    Ok(())
}

pub(super) async fn transfer(a: &Active, d: &Device, client: &Client) -> Result<()> {
    let mut requests = BTreeMap::<_, Vec<Pending>>::new();
    for item in local(a, pending).await? {
        requests.entry(item.legacy.clone()).or_default().push(item);
    }
    for (legacy, mut need) in requests {
        while !need.is_empty() {
            let batch = need.split_off(need.len().saturating_sub(500));
            let body = if let Some((view, stamp)) = &legacy {
                json!({"view":view,"stamp":stamp,"objects":batch.iter().map(|p| &p.key.id).collect::<Vec<_>>()})
            } else {
                json!({"items":batch.iter().map(|p| &p.key).collect::<Vec<_>>()})
            };
            let data =
                cloud::request(client, Some(d), Method::POST, "/sync/dates", Some(&body)).await?;
            let response: Response = serde_json::from_value(data)?;
            local(a, move |db| record(db, batch, response)).await?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn user(db: &Connection) -> Store<'_> {
        Store::authorized(db, "personal")
            .unwrap()
            .for_session(Audience::Personal)
    }

    fn accepted() -> (Connection, View, Entry) {
        let db = db::open(":memory:".as_ref()).unwrap();
        initialize(&db).unwrap();
        let view = user(&db).new_canvas("时间记录").unwrap();
        let e = Entry {
            kind: "canvas".into(),
            id: "cloud-view".into(),
            stamp: "document-5".into(),
            version: 5,
        };
        queue::note(&db, &e, &view.id, view.version, false).unwrap();
        queue::local_for(&db, "cloud-object", Some(&view.object)).unwrap();
        scopes::remember(&db, "cloud-object", 4).unwrap();
        (db, view, e)
    }

    fn sample(remote: &str, version: u64) -> Response {
        serde_json::from_value(
            json!({"items":[{"kind":"object","id":remote,"version":version,
            "createdAt":1681432000123u64,"updatedAt":1681442000345u64}]}),
        )
        .unwrap()
    }

    #[test]
    fn dates_are_not_history_or_a_write_and_are_scoped_to_the_active_profile() {
        let (db, v, _) = accepted();
        let s = user(&db);
        let id = &v.object;
        let local = Store::authorized(&db, "personal").unwrap();
        let before = local.object_detail(id).unwrap();
        assert!(before["createdAt"].is_u64() && before["updatedAt"].is_u64());
        assert!(s.object_detail(id).unwrap().get("updatedAt").is_none());
        let work = pending(&db).unwrap();
        assert_eq!(work.len(), 1);
        record(&db, work, sample("cloud-object", 4)).unwrap();
        for star in [true, false] {
            s.favorite(id, star).unwrap();
            let detail = s.object_detail(id).unwrap();
            assert_eq!(detail["createdAt"], 1681432000123u64);
            assert_eq!(detail["updatedAt"], 1681442000345u64);
            assert_eq!(detail["version"], before["version"]);
            assert!(pending(&db).unwrap().is_empty());
            assert!(queue::dirty(&db).unwrap().is_empty());
        }
        let page = s
            .projects(crate::projects::ProjectQuery {
                kind: "canvas".into(),
                category: "all".into(),
                offset: 0,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(page["items"][0]["updated"], 1681442000345u64);
        assert_eq!(
            s.catalog().unwrap()["views"][0]["updated"],
            1681442000345u64
        );
        assert_eq!(
            document(s, &v.id).unwrap().unwrap()["updatedAt"],
            1681442000345u64
        );
        assert_eq!(local.object_detail(id).unwrap(), before);
        assert_eq!(
            s.get(id).unwrap().created,
            before["createdAt"].as_u64().unwrap()
        );
        let count: i64 = db
            .query_row("SELECT count(*) FROM history WHERE id=?", [id], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn a_late_reply_cannot_replace_offline_edit_time() {
        let (db, v, mut e) = accepted();
        let s = user(&db);
        record(&db, pending(&db).unwrap(), sample("cloud-object", 4)).unwrap();
        scopes::remember(&db, "cloud-object", 5).unwrap();
        let batch = pending(&db).unwrap();
        assert_eq!(batch.len(), 1);
        let raw = json!({"title":"offline change","nodes":[],"edges":[]});
        s.save(&v.id, v.version, serde_json::from_value(raw).unwrap())
            .unwrap();
        record(&db, batch, sample("cloud-object", 5)).unwrap();
        let after = s.object_detail(&v.object).unwrap();
        assert_eq!(after["createdAt"], 1681432000123u64);
        assert!(after["updatedAt"].as_u64().unwrap() > 1681442000345u64);
        assert!(pending(&db).unwrap().is_empty());
        assert_eq!(queue::dirty(&db).unwrap().len(), 1);
        e.version += 1;
        e.stamp = "acknowledgement".into();
        queue::note(&db, &e, &v.id, s.view(&v.id).unwrap().version, true).unwrap();
        assert!(pending(&db).unwrap().is_empty());
        queue::note(&db, &e, &v.id, s.view(&v.id).unwrap().version, false).unwrap();
        assert_eq!(pending(&db).unwrap().len(), 1);
    }

    #[test]
    fn project_order_uses_confirmed_times_until_a_local_edit_supersedes_them() {
        let db = db::open(":memory:".as_ref()).unwrap();
        initialize(&db).unwrap();
        let s = user(&db);
        let page = || {
            s.projects(crate::projects::ProjectQuery {
                kind: "card".into(),
                category: "all".into(),
                offset: 0,
                ..Default::default()
            })
            .unwrap()
        };
        let mut last = String::new();
        for i in 0..30 {
            let o = Object::new("card", &format!("Card {i}"), json!({"content":"initial"}));
            s.put(&o).unwrap();
            let e = Entry {
                kind: "card".into(),
                id: format!("remote-{i}"),
                stamp: "first".into(),
                version: 1,
            };
            queue::note(&db, &e, &o.id, o.version, false).unwrap();
            last = o.id;
        }
        let need = pending(&db).unwrap();
        let rows = need
            .iter()
            .map(|p| {
                let i = p
                    .key
                    .id
                    .strip_prefix("remote-")
                    .unwrap()
                    .parse::<u64>()
                    .unwrap();
                Dates {
                    key: p.key.clone(),
                    created_at: 1631000000000,
                    updated_at: 1631000600000 - i * 1000,
                }
            })
            .collect();
        record(&db, need, Response { items: rows }).unwrap();
        let first = page();
        assert_eq!(first["total"], 30);
        assert_eq!(first["items"][0]["title"], "Card 0");
        assert_eq!(first["items"][0]["updated"], 1631000600000u64);
        assert_eq!(first["items"][23]["title"], "Card 23");
        let mut obj = s.get(&last).unwrap();
        s.update(&mut obj, json!({"content":"edited"}), "Device edit")
            .unwrap();
        let changed = page();
        assert_eq!(changed["items"][0]["id"], last);
        assert_eq!(
            changed["items"][0]["updated"],
            s.object_detail(&last).unwrap()["updatedAt"]
        );
        assert_eq!(
            s.object_detail(&last).unwrap()["createdAt"],
            1631000000000u64
        );
        assert!(pending(&db).unwrap().is_empty());
    }

    #[test]
    fn older_view_stamp_fills_a_missing_revision_without_rewriting_its_snapshot() {
        let (db, v, e) = accepted();
        db.execute("DELETE FROM sync_object_versions", []).unwrap();
        let request = pending(&db).unwrap();
        assert_eq!(request[0].legacy, Some((e.id, e.stamp)));
        record(&db, request, sample("cloud-object", 4)).unwrap();
        assert_eq!(
            user(&db).object_detail(&v.object).unwrap()["updatedAt"],
            1681442000345u64
        );
        assert!(pending(&db).unwrap().is_empty());
        assert!(queue::dirty(&db).unwrap().is_empty());
        assert_eq!(user(&db).view(&v.id).unwrap().version, v.version);
    }

    #[test]
    fn unverifiable_metadata_is_not_bound_to_an_object() {
        let (db, v, _) = accepted();
        for result in [sample("different-object", 4), sample("cloud-object", 3)] {
            assert!(matches!(
                record(&db, pending(&db).unwrap(), result),
                Err(Error::Invalid)
            ));
        }
        let mut invalid = sample("cloud-object", 4);
        invalid.items[0].created_at = 0;
        assert!(matches!(
            record(&db, pending(&db).unwrap(), invalid),
            Err(Error::Invalid)
        ));
        record(&db, pending(&db).unwrap(), Response { items: vec![] }).unwrap();
        assert!(user(&db)
            .object_detail(&v.object)
            .unwrap()
            .get("createdAt")
            .is_none());
        assert_eq!(pending(&db).unwrap().len(), 1);
    }
}
