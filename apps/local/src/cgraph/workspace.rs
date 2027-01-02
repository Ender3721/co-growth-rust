//! The local space is a file catalogue, never a source for automatic library discovery.
//! Only a successfully parsed native handle may add a path. Reopening uses an opaque ID.
use super::{enabled, local, read, revision, Documents, Param};
use crate::graph_document::Archive;
use crate::{
    account::Active,
    db::Store,
    model::{id, now, title, Draft, Error, Result},
    runtime::Audience,
};
use axum::{Extension, Json};
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection, OptionalExtension, Row, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;

fn owner(a: &Active) -> String {
    a.device
        .as_ref()
        .map_or_else(|| "guest".to_string(), |d| d.account.clone())
}

// A device document remains available after login. Only native paths and display
// metadata live here. Account-specific destinations never leave their library.
pub(crate) fn attach(db: &Connection, path: &std::path::Path) -> Result<()> {
    db.execute(
        "ATTACH DATABASE ?1 AS local_files",
        [path.to_str().ok_or(Error::Storage)?],
    )?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS local_files.documents(
        id TEXT PRIMARY KEY,path TEXT UNIQUE NOT NULL,opened INTEGER NOT NULL,
        title TEXT NOT NULL,nodes INTEGER NOT NULL,revision TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS local_files.previews(
        file_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
        file_revision TEXT NOT NULL,geometry TEXT NOT NULL
    );
    DELETE FROM file_preview_titles WHERE NOT EXISTS(
        SELECT 1 FROM local_files.documents WHERE id=file_key AND revision=saved_revision
    );",
    )?;
    Ok(())
}
// The catalogue is shared across accounts. Only bounded, normalized geometry
// belongs here, never card text, object IDs, attachments or executable markup.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Preview {
    nodes: Vec<[u16; 4]>,
    edges: Vec<(u16, u16, bool)>,
}
impl Preview {
    fn valid(&self, count: u64) -> bool {
        let n = self.nodes.len();
        n <= 200
            && n as u64 <= count
            && (n == 0) == (count == 0)
            && self.edges.len() <= 512
            && self.nodes.iter().all(|[x, y, w, h]| {
                *x <= 4096 && *y <= 4096 && (1..=4096).contains(w) && (1..=4096).contains(h)
            })
            && self
                .edges
                .iter()
                .all(|&(a, b, _)| usize::from(a.max(b)) < n)
    }
}
fn valid_labels(labels: &[String], n: usize) -> bool {
    labels.len() == n
        && labels
            .iter()
            .all(|v| v.chars().count() <= 64 && !v.contains(char::is_control))
}
const SELECT: &str =
    "SELECT id,path,title,nodes,opened,destination,target,version,synced,revision,geometry,labels,
    (SELECT v.revision FROM views v WHERE v.space=destination AND v.id=target),
    (SELECT o.title FROM views v JOIN objects o ON v.space=o.space AND v.object=o.id
     WHERE v.space=destination AND v.id=target)
    FROM local_files.documents LEFT JOIN file_links ON document=id AND owner=?1
    LEFT JOIN local_files.previews ON file_id=id AND file_revision=revision
    LEFT JOIN file_preview_titles ON viewer=?1 AND file_key=file_id AND saved_revision=revision";
fn item(row: &Row<'_>) -> rusqlite::Result<Value> {
    let path = PathBuf::from(row.get::<_, String>(1)?);
    let destination: Option<String> = row.get(5)?;
    let synced: Option<String> = row.get(8)?;
    let revision: String = row.get(9)?;
    let count = row.get::<_, u64>(3)?;
    let preview = row
        .get::<_, Option<String>>(10)?
        .and_then(|raw| serde_json::from_str::<Preview>(&raw).ok())
        .filter(|p| p.valid(count));
    let private = row
        .get::<_, Option<String>>(11)?
        .and_then(|s| serde_json::from_str::<Value>(&s).ok());
    let labels = private
        .as_ref()
        .and_then(|v| {
            serde_json::from_value::<Vec<String>>(v.get("titles").unwrap_or(v).clone()).ok()
        })
        .filter(|l| {
            preview
                .as_ref()
                .is_some_and(|p| valid_labels(l, p.nodes.len()))
        });
    let version = row.get::<_, Option<u64>>(7)?;
    let modified = version != row.get::<_, Option<u64>>(12)?;
    Ok(
        json!({"id":row.get::<_,String>(0)?,"name":path.file_name().unwrap_or_default().to_string_lossy(),
        "title":row.get::<_,String>(2)?,"nodes":count,"opened":row.get::<_,u64>(4)?,"preview":preview,"previewTitles":labels,"previewDrawings":private.as_ref().and_then(|v|v.get("drawings")),
        "previewCurrent":private.as_ref().and_then(|v|v.get("version")).is_some_and(|v|v==2),
        "link":destination.map(|space| json!({"space":space,"view":row.get::<_,String>(6).ok(),
            "title":row.get::<_,Option<String>>(13).ok().flatten(),
            "version":version,"current":synced.as_ref()==Some(&revision),"modified":modified}))}),
    )
}

pub(super) async fn snapshot(
    Extension(a): Extension<Active>,
    Param((space, view)): Param<(String, String)>,
) -> Result<Json<Value>> {
    enabled(&a).await.map_err(|_| Error::Stopped)?;
    let audience = a.audience();
    a.run(move |db| {
        let s = Store::authorized(db, &space)?
            .for_session(audience)
            .require("canvas.library")?;
        let mut detail = s.detail(&view)?;
        detail["document"] = json!(s.document_parts(&view, false)?);
        if let Some(dates) = crate::sync::dates::document(s, &view)? {
            detail["dates"] = dates;
        }
        Ok(detail)
    })
    .await
}
pub(super) async fn list(Extension(a): Extension<Active>) -> Result<Json<Value>> {
    enabled(&a).await.map_err(|_| Error::Stopped)?;
    let owner = owner(&a);
    a.run(move |db| {
        let mut statement = db.prepare(&format!("{SELECT} ORDER BY opened DESC"))?;
        let items = statement
            .query_map([owner], item)?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(json!(items))
    })
    .await
}

pub(super) async fn reopen(
    Extension(a): Extension<Active>,
    Extension(d): Extension<Documents>,
    Param(key): Param<String>,
) -> Result<Json<Value>> {
    enabled(&a).await.map_err(|_| Error::Stopped)?;
    let session = a.key.clone();
    a.run(move |db| {
        let name: String = db.query_row(
            "SELECT path FROM local_files.documents WHERE id=?1",
            [key],
            |r| r.get(0),
        )?;
        let path = PathBuf::from(name);
        local(&path).map_err(|_| Error::Invalid)?;
        if !path.is_file() {
            return Err(Error::Rule("文件已移动或删除，请重新选择文件。"));
        }
        Ok(d.remember(session, path).0)
    })
    .await
}
pub(super) async fn forget(
    Extension(a): Extension<Active>,
    Param(key): Param<String>,
) -> Result<Json<Value>> {
    let owner = owner(&a);
    a.run(move |db| {
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute(
            "DELETE FROM file_links WHERE owner=?1 AND document=?2",
            [&owner, &key],
        )?;
        tx.execute(
            "DELETE FROM file_preview_titles WHERE viewer=?1 AND file_key=?2",
            [&owner, &key],
        )?;
        tx.execute("DELETE FROM local_files.documents WHERE id=?1", [key])?;
        tx.commit()?;
        Ok(Value::Null)
    })
    .await
}
#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
pub(super) enum Action {
    Visit {
        title: String,
        nodes: u64,
        preview: Option<Preview>,
        #[serde(rename = "previewTitles")]
        preview_titles: Option<Vec<String>>,
        #[serde(rename = "previewDrawings")]
        preview_drawings: Option<Vec<Value>>,
        refresh: Option<String>,
    },
    Copy {
        space: String,
        draft: Draft,
        document: Option<Archive>,
    },
    Link {
        space: String,
        draft: Draft,
        document: Option<Archive>,
    },
    Push {
        view: String,
        version: u64,
        draft: Draft,
        document: Option<Archive>,
    },
    Pull {
        view: String,
        version: u64,
        data: String,
    },
    Unlink {
        view: String,
    },
}
#[derive(Deserialize)]
pub(super) struct Request {
    revision: String,
    #[serde(flatten)]
    action: Action,
}

pub(super) async fn update(
    Extension(a): Extension<Active>,
    Extension(d): Extension<Documents>,
    Param(token): Param<String>,
    Json(request): Json<Request>,
) -> Result<Json<Value>> {
    let path = d
        .handle(&a.key, super::id(&token).map_err(|_| Error::Invalid)?)
        .map_err(|_| Error::Missing)?;
    let audience = a.audience();
    let owner = owner(&a);
    a.run(move |db| {
        let _guard = d.writing.lock().map_err(|_| Error::Storage)?;
        if !matches!(request.action, Action::Unlink { .. })
            && revision(&read(&path).map_err(|_| Error::Missing)?) != request.revision
        {
            return Err(Error::Rule("文件已在外部更改，请重新打开后再操作。"));
        }
        apply(
            db,
            audience,
            &owner,
            path.to_str().ok_or(Error::Invalid)?,
            &request.revision,
            request.action,
        )
    })
    .await
}
fn apply(
    db: &mut Connection,
    audience: Audience,
    owner: &str,
    path: &str,
    revision: &str,
    mut action: Action,
) -> Result<Value> {
    if let Action::Copy {
        draft,
        document: Some(doc),
        ..
    }
    | Action::Link {
        draft,
        document: Some(doc),
        ..
    }
    | Action::Push {
        draft,
        document: Some(doc),
        ..
    } = &mut action
    {
        doc.restore(&mut draft.nodes)?;
    }
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    Store::authorized(&tx, "personal")?
        .for_session(audience)
        .require("file.cgraph")?;
    let existing: Option<(String, String, u64)> = tx
        .query_row(
            "SELECT destination,target,version FROM file_links
      JOIN local_files.documents ON document=id WHERE owner=?1 AND path=?2",
            [owner, path],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    if !matches!(action, Action::Visit { .. } | Action::Unlink { .. })
        && !tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM local_files.documents WHERE path=?1 AND revision=?2)",
            [path, revision],
            |r| r.get::<_, bool>(0),
        )?
    {
        return Err(Error::Conflict);
    }
    let mut receipt = None;
    let link = matches!(action, Action::Link { .. });
    match action {
        Action::Visit{title:name,nodes,preview,preview_titles,preview_drawings,refresh}=>{
            let name=title(&name,"未命名画布");
            if let Some(key)=refresh {
                // An explicit thumbnail refresh must not reopen a forgotten file or
                // change the order of recent documents.
                if tx.execute("UPDATE local_files.documents SET title=?3,nodes=?4,revision=?5
                     WHERE id=?1 AND path=?2",params![key,path,name,nodes,revision])?!=1 {
                    return Err(Error::Missing);
                }
            } else {
                tx.execute("INSERT INTO local_files.documents(id,path,title,nodes,opened,revision) VALUES(?1,?2,?3,?4,?5,?6)
                  ON CONFLICT(path) DO UPDATE SET title=excluded.title,nodes=excluded.nodes,opened=excluded.opened,revision=excluded.revision",
                  params![id(),path,name,nodes,now(),revision])?;
            }
            if let Some(preview) = preview {
                if !preview.valid(nodes) {return Err(Error::Invalid);}
                tx.execute("INSERT INTO local_files.previews(file_id,file_revision,geometry)
                    SELECT id,revision,?2 FROM local_files.documents WHERE path=?1
                    ON CONFLICT(file_id) DO UPDATE SET file_revision=excluded.file_revision,geometry=excluded.geometry",
                    params![path,serde_json::to_string(&preview)?])?;
                if let Some(labels) = preview_titles {
                    if !valid_labels(&labels,preview.nodes.len()){return Err(Error::Invalid);}
                    let private=if let Some(drawings)=preview_drawings{
                        if drawings.len()!=labels.len()||drawings.iter().any(|d|!d.is_null() &&
                            (d["version"]!=1 || !d["points"].as_array().is_some_and(|pts|pts.len()<=48)
                             || d.to_string().len()>8192)){return Err(Error::Invalid);}
                        json!({"version":2,"titles":labels,"drawings":drawings})
                    }else{json!({"version":2,"titles":labels})};
                    tx.execute("INSERT INTO file_preview_titles(viewer,file_key,saved_revision,labels)
                        SELECT ?1,id,revision,?3 FROM local_files.documents WHERE path=?2
                        ON CONFLICT(viewer,file_key) DO UPDATE SET saved_revision=excluded.saved_revision,labels=excluded.labels",
                        params![owner,path,serde_json::to_string(&private)?])?;
                }
            } else if preview_titles.is_some(){return Err(Error::Invalid);}
        }
        Action::Pull{view,version,data}=>{
            let (space,target,_)=existing.ok_or(Error::Missing)?;
            if target!=view{return Err(Error::Conflict);}
            let store=Store::authorized(&tx,&space)?.for_session(audience).require("canvas.library")?;
            store.check_version(&view,version)?;
            let bytes=STANDARD.decode(data).map_err(|_|Error::Invalid)?;
            let next=super::revision(&bytes);
            // Both ends must still match the preview. A second file edit may
            // never be acknowledged or overwritten by a delayed download.
            if tx.execute("UPDATE file_links SET version=?3,synced=?4 WHERE owner=?1
                AND document=(SELECT id FROM local_files.documents WHERE path=?2 AND revision=?5)
                AND target=?6 AND synced=?5",params![owner,path,version,next,revision,view])?!=1{return Err(Error::Conflict);}
            tx.execute("UPDATE local_files.documents SET revision=?1 WHERE path=?2",[&next,path])?;
            super::write(std::path::Path::new(path),&bytes,Some(revision)).map_err(|_|Error::Rule("文件已变化或无法写入，请重新打开后再操作。"))?;
            receipt=Some(json!({"revision":next}));
        }
        Action::Unlink{view}=>{
            if tx.execute("DELETE FROM file_links WHERE owner=?1 AND document=(SELECT id FROM local_files.documents WHERE path=?2) AND target=?3",
               params![owner,path,view])?!=1{return Err(Error::Conflict);}
        }
        Action::Copy{space,draft,document}|Action::Link{space,draft,document}=>{
            if link && existing.is_some(){return Err(Error::Conflict);}
            let store=Store::authorized(&tx,&space)?.for_session(audience).require("canvas.library")?;
            let v=store.new_canvas(&draft.title)?;
            let result=store.save(&v.id,v.version,draft)?;
            if let Some(doc)=document{store.set_document(&v.id,doc,false)?;}
            if link && tx.execute("INSERT INTO file_links(owner,document,destination,target,version,synced)
               SELECT ?1,id,?3,?4,?5,?6 FROM local_files.documents WHERE path=?2 AND revision=?6",
               params![owner,path,space,v.id,result["version"].as_u64().ok_or(Error::Invalid)?,revision])?!=1{return Err(Error::Conflict);}
            receipt=Some(result);
        }
        Action::Push{view,version,draft,document}=>{
            let (space,target,expected)=existing.ok_or(Error::Missing)?;
            if target!=view || expected!=version{return Err(Error::Conflict);}
            let store=Store::authorized(&tx,&space)?.for_session(audience).require("canvas.library")?;
            let mut result=store.save(&view,version,draft)?;
            if let Some(doc)=document{
                // A file-only change (e.g. an attachment or run settings)
                // must also enter the offline queue even if every card and
                // position is unchanged.
                if result["version"].as_u64()==Some(version)&&!store.document_matches(&view,Some(&doc))?{
                    store.bump(&view)?;
                    result["version"]=json!(version+1);
                }
                store.set_document(&view,doc,false)?;
            }
            if tx.execute("UPDATE file_links SET version=?3,synced=?4 WHERE owner=?1 AND document=(SELECT id FROM local_files.documents WHERE path=?2 AND revision=?4)",
              params![owner,path,result["version"].as_u64().ok_or(Error::Invalid)?,revision])?!=1{return Err(Error::Conflict);}
            receipt=Some(result);
        }
    }
    let mut row = tx.query_row(&format!("{SELECT} WHERE path=?2"), [owner, path], item)?;
    row["receipt"] = json!(receipt);
    tx.commit()?;
    Ok(row)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn draft(text: &str) -> Draft {
        serde_json::from_value(json!({"title":"例","nodes":[{"id":"one","type":"note","title":"甲","content":text,"x":1,"y":2}],"edges":[]})).unwrap()
    }
    #[test]
    fn previews_follow_the_saved_file_and_survive_restarts() {
        let dir = tempfile::tempdir().unwrap();
        let catalog = dir.path().join("cgraph-files.sqlite3");
        let legacy = Connection::open(&catalog).unwrap();
        legacy.execute_batch("CREATE TABLE documents(id TEXT PRIMARY KEY,path TEXT UNIQUE NOT NULL,
            opened INTEGER NOT NULL,title TEXT NOT NULL,nodes INTEGER NOT NULL,revision TEXT NOT NULL);
            INSERT INTO documents VALUES('old','example.cgraph',1,'图',2,'r1');").unwrap();
        drop(legacy);
        let open = || {
            let db = crate::db::open(std::path::Path::new(":memory:")).unwrap();
            attach(&db, &catalog).unwrap();
            db
        };
        let read = |db: &Connection| db.query_row(SELECT, ["guest"], item).unwrap();
        let mut db = open();
        assert!(read(&db)["preview"].is_null());
        let geometry = json!({"nodes":[[0,0,200,140],[900,280,200,140]],"edges":[[0,1,true]]});
        let visit = |db: &mut Connection, rev: &str, preview: Value| {
            let action = serde_json::from_value(
                json!({"action":"visit","title":"图","nodes":2,"preview":preview}),
            )
            .unwrap();
            apply(db, Audience::Guest, "guest", "example.cgraph", rev, action)
        };
        assert_eq!(visit(&mut db, "r1", geometry.clone()).unwrap()["id"], "old");
        drop(db);
        let mut db = open();
        assert_eq!(read(&db)["preview"], geometry);
        let mut changed = geometry.clone();
        changed["edges"][0][1] = json!(3);
        assert!(visit(&mut db, "r2", changed.clone()).is_err());
        assert_eq!(read(&db)["preview"], geometry);
        changed["edges"] = json!([]);
        assert_eq!(
            visit(&mut db, "r2", changed.clone()).unwrap()["preview"],
            changed
        );
        db.execute("UPDATE local_files.documents SET revision='r3'", [])
            .unwrap();
        assert!(read(&db)["preview"].is_null());
        db.execute("DELETE FROM local_files.documents WHERE id='old'", [])
            .unwrap();
        assert_eq!(
            db.query_row("SELECT count(*) FROM local_files.previews", [], |r| r
                .get::<_, u64>(0))
                .unwrap(),
            0
        );
    }
    #[test]
    fn title_cache_is_private_bounded_and_follows_only_the_saved_revision() {
        let dir = tempfile::tempdir().unwrap();
        let open = || {
            let db = crate::db::open(&dir.path().join("private.db")).unwrap();
            attach(&db, &dir.path().join("shared.db")).unwrap();
            db
        };
        let mut db = open();
        let action = |labels: Value, refresh: Value| -> Action {
            serde_json::from_value(json!({"action":"visit","title":"File","nodes":2,
               "preview":{"nodes":[[0,0,100,150],[600,300,100,150]],"edges":[[0,1,true]]},
               "previewTitles":labels,"refresh":refresh}))
            .unwrap()
        };
        let visit = |db: &mut Connection, rev: &str, labels: Value, refresh: Value| {
            apply(
                db,
                Audience::Guest,
                "guest",
                "local.cgraph",
                rev,
                action(labels, refresh),
            )
        };
        let labels = json!(["first label", "second label"]);
        let row = visit(&mut db, "v1", labels.clone(), Value::Null).unwrap();
        let key = row["id"].clone();
        assert_eq!(row["previewTitles"], labels);
        drop(db);
        let mut db = open();
        let read = |db: &Connection, viewer: &str| db.query_row(SELECT, [viewer], item).unwrap();
        assert_eq!(read(&db, "guest")["previewTitles"], labels);
        assert!(read(&db, "another")["previewTitles"].is_null());
        let raw: String = db
            .query_row("SELECT geometry FROM local_files.previews", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert!(!raw.contains("label"));
        for invalid in [
            json!(["one"]),
            json!(["ok", "x".repeat(65)]),
            json!(["ok", "a\nb"]),
        ] {
            assert!(visit(&mut db, "v2", invalid, key.clone()).is_err());
        }
        assert_eq!(read(&db, "guest")["previewTitles"], labels);
        assert!(visit(&mut db, "v2", labels.clone(), json!("forgotten")).is_err());
        db.execute(
            "UPDATE local_files.documents SET opened=42,revision='v2'",
            [],
        )
        .unwrap();
        assert!(read(&db, "guest")["previewTitles"].is_null());
        assert_eq!(visit(&mut db, "v2", labels, key).unwrap()["opened"], 42);
        db.execute("DELETE FROM local_files.documents", []).unwrap();
        drop(db);
        assert_eq!(
            open()
                .query_row("SELECT count(*) FROM file_preview_titles", [], |r| r
                    .get::<_, u64>(0))
                .unwrap(),
            0
        );
    }
    #[test]
    fn opening_is_local_copy_is_independent_and_sync_checks_both_versions() {
        let mut db = crate::db::open(std::path::Path::new(":memory:")).unwrap();
        attach(&db, std::path::Path::new(":memory:")).unwrap();
        db.execute(
            "INSERT INTO spaces(id,title,owner) VALUES('second','第二','device')",
            [],
        )
        .unwrap();
        let count = |db: &Connection| -> i64 {
            db.query_row("SELECT count(*) FROM views", [], |r| r.get(0))
                .unwrap()
        };
        let n = count(&db);
        let run = |db: &mut Connection, revision: &str, action| {
            apply(db, Audience::Guest, "guest", "a.cgraph", revision, action)
        };
        let visit = || Action::Visit {
            title: "例".into(),
            nodes: 1,
            preview: None,
            preview_titles: None,
            preview_drawings: None,
            refresh: None,
        };
        let link = || Action::Link {
            space: "second".into(),
            document: None,
            draft: draft("原件"),
        };
        let first = run(&mut db, "r1", visit()).unwrap();
        assert_eq!(n, count(&db));
        let copy = run(
            &mut db,
            "r1",
            Action::Copy {
                space: "second".into(),
                document: None,
                draft: draft("副本"),
            },
        )
        .unwrap();
        assert!(copy["link"].is_null());
        assert!(run(&mut db, "r0", link()).is_err());
        assert_eq!(count(&db), n + 1);
        let row = run(&mut db, "r1", link()).unwrap();
        let view = row["link"]["view"].as_str().unwrap().to_string();
        assert_eq!(row["link"]["title"], "例");
        assert_ne!(copy["receipt"]["view"], view);
        let after_login = apply(
            &mut db,
            Audience::Personal,
            "other",
            "a.cgraph",
            "r1",
            visit(),
        )
        .unwrap();
        assert_eq!(after_login["id"], first["id"]);
        assert!(after_login["link"].is_null());
        assert!(run(&mut db, "r1", link()).is_err());
        assert_eq!(run(&mut db, "r2", visit()).unwrap()["id"], first["id"]);
        let push = |version| Action::Push {
            view: view.clone(),
            version,
            document: None,
            draft: draft("变更"),
        };
        assert!(run(&mut db, "r1", push(2)).is_err());
        assert_eq!(run(&mut db, "r2", push(2)).unwrap()["link"]["version"], 3);
        let history = |db: &Connection| -> i64 {
            db.query_row("SELECT count(*) FROM history", [], |r| r.get(0))
                .unwrap()
        };
        let before = history(&db);
        run(&mut db, "r3", visit()).unwrap();
        let repeated = run(&mut db, "r3", push(3)).unwrap();
        assert_eq!(repeated["link"]["version"], 3);
        assert_eq!(repeated["link"]["current"], true);
        assert_eq!(history(&db), before);
        assert!(apply(&mut db, Audience::Guest, "other", "a.cgraph", "r3", push(3)).is_err());
        Store::authorized(&db, "second")
            .unwrap()
            .save(&view, 3, draft("独立更改"))
            .unwrap();
        assert!(run(&mut db, "r3", push(3)).is_err());
        run(&mut db, "r3", Action::Unlink { view: view.clone() }).unwrap();
        assert!(run(&mut db, "r3", push(4)).is_err());
        assert_eq!(count(&db), n + 2);
    }
}
