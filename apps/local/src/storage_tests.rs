use super::*;
use rusqlite::params;
use std::path::{Path, PathBuf};

fn number(db: &Connection, sql: &str) -> i64 {
    db.query_row(sql, [], |r| r.get(0)).unwrap()
}
fn backups(home: &Path) -> Vec<PathBuf> {
    home.read_dir()
        .unwrap()
        .filter_map(|entry| {
            let p = entry.unwrap().path();
            p.extension().is_some_and(|e| e == "bak").then_some(p)
        })
        .collect()
}
// Re-create a v4 profile, including the prior table shapes, WAL, receipt,
// history cursor and unsent edits. Never open a real profile in these tests.
fn legacy(path: &Path) -> Connection {
    let old = Connection::open(path).unwrap();
    old.execute_batch(
        "PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; PRAGMA foreign_keys=ON;",
    )
    .unwrap();
    old.execute_batch(include_str!("db/fixture-v4.sql"))
        .unwrap();
    crate::sync::initialize(&old).unwrap();
    let mut card = note("alpha", "original body");
    card.id = "A".into();
    card.body["media"] = json!([{"kind":"image","data":"original media"}]);
    let mut copy = card.fork("variant");
    copy.id = "C".into();
    copy.body["content"] = json!("private copy");
    let sheet = |key: &str| json!({"pins":{"a":{"x":15.0,"y":38.0,"card":key,"group":null,"added":10,"attributes":{}}},"edges":{},"drawings":{}});
    let mut canvas = Object::new("canvas", "old canvas", sheet("A"));
    canvas.id = "B".into();
    for (i, o) in [card, copy, canvas].iter().enumerate() {
        let raw = serde_json::to_string(o).unwrap();
        old.execute(
            "INSERT INTO objects(space,id,kind,title,revision,created,parent,reason,snapshot)
          VALUES ('personal',?,?,?,1,?,?,?,?)",
            params![
                o.id,
                o.kind,
                o.title,
                o.created,
                o.split_from,
                o.reason,
                raw
            ],
        )
        .unwrap();
        old.execute(
            "INSERT INTO history(rowid,space,id,revision,saved,snapshot)
          VALUES (?,'personal',?,1,20,?)",
            params![100 + i, o.id, raw],
        )
        .unwrap();
    }
    for (v, card) in [("B", "A"), ("other", "C")] {
        old.execute(
            "INSERT INTO views VALUES ('personal',?,'B',7,?)",
            params![v, sheet(card).to_string()],
        )
        .unwrap();
        old.execute(
            "INSERT INTO refs VALUES ('personal',?1,'B',?1,''),('personal',?1,?2,'a','a')",
            [v, card],
        )
        .unwrap();
    }
    old.execute_batch(
        "INSERT INTO favorites VALUES('personal','A');
      INSERT INTO receipts VALUES('personal','receipt','digest','{}');
      INSERT INTO sync_bindings VALUES('remote-A','A',1);
      INSERT INTO sync_items VALUES('canvas','remote-B','B','old-stamp',4,6,0);
      INSERT INTO sync_writes VALUES('canvas','B',7,json_object('operation','preserved'));
      INSERT INTO file_links VALUES('guest','doc','personal','B',7,'f1');
      INSERT INTO file_links VALUES('other','doc','personal','other',7,'f2');
      INSERT INTO spaces(id,title,owner) VALUES('foreign','not accessible','other');",
    )
    .unwrap();
    old
}

#[test]
fn upgrade_preserves_wal_history_cursors_permissions_and_pending_writes() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.sqlite3");
    let wal = legacy(&path);
    assert_eq!(number(&wal, "SELECT count(*) FROM sync_repairs"), 0);
    let db = db::open(&path).unwrap();
    drop(wal);
    assert_eq!(number(&db, "PRAGMA user_version"), 5);
    crate::sync::initialize(&db).unwrap();
    assert_eq!(
        number(
            &db,
            "SELECT count(*) FROM sync_repairs WHERE name IN ('wire-members-v1','legacy-display-v1')"
        ),
        2
    );
    assert_eq!(
        number(&db, "SELECT count(*) FROM pragma_foreign_key_check"),
        0
    );
    assert_eq!(
        number(
            &db,
            "SELECT count(*) FROM views WHERE base_revision=1 AND layout=''"
        ),
        1
    );
    assert_eq!(number(&db, "SELECT rowid FROM history WHERE id='B'"), 102);
    assert_eq!(
        number(
            &db,
            "SELECT count(*) FROM file_links f JOIN views v ON v.id=f.target
         AND v.space=f.destination AND v.revision=f.version WHERE f.document='doc'
         AND ((owner='guest' AND target='B' AND synced='f1') OR
              (owner='other' AND target='other' AND synced='f2'))"
        ),
        2
    );
    assert_eq!(
        number(
            &db,
            "SELECT count(*) FROM sync_items WHERE local='B' AND stamp='old-stamp' AND clean=6"
        ),
        1
    );
    assert_eq!(
        number(
            &db,
            "SELECT count(*) FROM sync_bindings WHERE local='A' AND remote='remote-A' AND star=1"
        ),
        1
    );
    assert_eq!(
        number(
            &db,
            "SELECT count(*) FROM sync_writes WHERE json_extract(body,'$.operation')='preserved'"
        ),
        1
    );
    assert!(Store::authorized(&db, "foreign").is_err());
    assert_eq!(read(&db, "B")["nodes"][0]["content"], "original body");
    assert_eq!(read(&db, "other")["nodes"][0]["content"], "private copy");
    assert_eq!(
        read(&db, "B")["nodes"][0]["media"][0]["data"],
        "original media"
    );
    assert_eq!(
        store(&db).get("C").unwrap().split_from.as_deref(),
        Some("A")
    );
    assert_eq!(store(&db).favorites("B").unwrap()["ids"], json!(["A"]));
    assert!(store(&db).receipt("receipt", "digest").unwrap().is_some());
    drop(db);
    drop(db::open(&path).unwrap());
    let files = backups(dir.path());
    assert_eq!(files.len(), 1);
    let old = Connection::open(&files[0]).unwrap();
    assert_eq!(number(&old, "PRAGMA user_version"), 4);
    assert_eq!(number(&old,"SELECT count(*) FROM objects WHERE json_extract(snapshot,'$.body.content')='original body'"),1);
    assert_eq!(number(&old, "SELECT count(*) FROM sync_writes"), 1);
    assert_eq!(number(&old, "SELECT count(*) FROM file_links"), 2);
}

#[test]
fn inconsistent_source_and_interrupted_conversion_leave_v4_readable() {
    for corruption in [
        "UPDATE objects SET snapshot='{}' WHERE id='A'",
        "UPDATE views SET layout='{}' WHERE id='other'",
    ] {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("library.sqlite3");
        let source = legacy(&path);
        source.execute_batch(corruption).unwrap();
        drop(source);
        assert!(db::open(&path).is_err());
        let old = Connection::open(path).unwrap();
        assert_eq!(number(&old, "PRAGMA user_version"), 4);
        assert_eq!(number(&old, "SELECT count(snapshot) FROM objects"), 3);
        assert_eq!(number(&old, "SELECT count(*) FROM refs"), 4);
        assert_eq!(backups(dir.path()).len(), 1);
    }
}

#[test]
fn linked_body_media_and_structural_edge_are_stored_once_per_version() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let v = new(&mut db, "One");
    let mut draft = read(&db, &v);
    draft["nodes"] = json!([node("a", 0.), node("b", 220.)]);
    draft["nodes"][0]["content"] = json!("unique linked note");
    draft["nodes"][0]["media"] = json!([{"data":"unique shared image"}]);
    draft["edges"] = json!([edge("ab", "a", "b")]);
    draft["edges"][0]["label"] = json!("unique shared structure");
    let d = save(&mut db, &v, &draft);
    let g = graph(&d, "a").to_owned();
    let mut ids = vec![v.clone()];
    for i in 1..5 {
        let k = new(&mut db, &format!("View {i}"));
        place(&mut db, &k, &g);
        ids.push(k);
    }
    assert_eq!(
        number(&db, "SELECT count(*) FROM objects WHERE kind='card'"),
        2
    );
    assert_eq!(
        number(&db, "SELECT count(*) FROM objects WHERE kind='graph'"),
        1
    );
    assert_eq!(
        number(
            &db,
            "SELECT count(*) FROM pragma_table_info('objects') WHERE name='snapshot'"
        ),
        0
    );
    for needle in [
        "unique linked note",
        "unique shared image",
        "unique shared structure",
    ] {
        let n: i64 = db
            .query_row(
                "SELECT count(*) FROM history WHERE instr(snapshot,?)>0",
                [needle],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 1);
    }
    assert_eq!(
        number(
            &db,
            "SELECT count(*) FROM views WHERE base_revision IS NOT NULL AND layout=''"
        ),
        5
    );
    let before = number(&db, "SELECT count(*) FROM history");
    let mut original = read(&db, &v);
    let old_version = original["canvas"]["version"].clone();
    for row in original["nodes"].as_array_mut().unwrap() {
        row["comment"] = json!("");
        row["subtitle"] = json!(null);
        row["sourceTerm"] = json!("");
        if row["title"] == "b" {
            row["media"] = json!([]);
        }
    }
    for _ in 0..2 {
        let after = save(&mut db, &v, &original);
        assert_eq!(after["canvas"]["version"], old_version);
    }
    assert_eq!(number(&db, "SELECT count(*) FROM history"), before);
    edit(&mut original, "a")["content"] = json!("modified");
    let mut updated = save(&mut db, &v, &original);
    assert_eq!(number(&db, "SELECT count(*) FROM history"), before + 1);
    for id in &ids {
        let live = read(&db, id);
        assert_eq!(get(&live, "a")["content"], "modified");
        assert_eq!(get(&live, "a")["media"][0]["data"], "unique shared image");
    }
    let revision = store(&db).get(&v).unwrap().version;
    updated["edges"][0]["label"] = json!("modified edge");
    save(&mut db, &v, &updated);
    for id in &ids {
        assert_eq!(read(&db, id)["edges"][0]["label"], "modified edge");
    }
    let old = store(&db).history(&v, Some(revision)).unwrap();
    assert_eq!(
        old["body"]["edges"]["ab"]["label"],
        "unique shared structure"
    );
}

#[test]
fn clearing_notes_and_media_is_an_edit() {
    let mut db = db::open(":memory:".as_ref()).unwrap();
    let v = new(&mut db, "Notes");
    let mut d = read(&db, &v);
    d["nodes"] = json!([node("a", 0.)]);
    edit(&mut d, "a")["comment"] = json!("keep hidden until clear");
    edit(&mut d, "a")["media"] = json!([{"id":"media"}]);
    d = save(&mut db, &v, &d);
    edit(&mut d, "a")["comment"] = json!("");
    edit(&mut d, "a")["media"] = json!([]);
    d = save(&mut db, &v, &d);
    assert_eq!(get(&d, "a")["identity"]["card"]["version"], 2);
    assert_eq!(get(&d, "a")["comment"], "");
    assert_eq!(get(&d, "a")["media"], json!([]));
}
