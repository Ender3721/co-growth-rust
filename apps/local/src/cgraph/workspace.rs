//! The local space is a file catalogue, never a source for automatic library discovery.
//! Only a successfully parsed native handle may add a path. Reopening uses an opaque ID.
use super::{enabled, local, read, revision, Documents, Param};
use crate::{
    account::Active,
    db::Store,
    model::{id, now, title, Draft, Error, Result},
    runtime::Audience,
};
use axum::{Extension, Json};
use rusqlite::{params, Connection, OptionalExtension, Row, TransactionBehavior};
use serde::Deserialize;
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
    );",
    )?;
    Ok(())
}
const SELECT: &str = "SELECT id,path,title,nodes,opened,destination,target,version,synced,revision
    FROM local_files.documents LEFT JOIN file_links ON document=id AND owner=?1";
fn item(row: &Row<'_>) -> rusqlite::Result<Value> {
    let path = PathBuf::from(row.get::<_, String>(1)?);
    let destination: Option<String> = row.get(5)?;
    let synced: Option<String> = row.get(8)?;
    let revision: String = row.get(9)?;
    Ok(
        json!({"id":row.get::<_,String>(0)?,"name":path.file_name().unwrap_or_default().to_string_lossy(),
        "title":row.get::<_,String>(2)?,"nodes":row.get::<_,u64>(3)?,"opened":row.get::<_,u64>(4)?,
        "link":destination.map(|space| json!({"space":space,"view":row.get::<_,String>(6).ok(),
            "version":row.get::<_,u64>(7).ok(),"current":synced.as_ref()==Some(&revision)}))}),
    )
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
    },
    Copy {
        space: String,
        draft: Draft,
    },
    Link {
        space: String,
        draft: Draft,
    },
    Push {
        view: String,
        version: u64,
        draft: Draft,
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
    action: Action,
) -> Result<Value> {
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
        Action::Visit{title:name,nodes}=>{
            tx.execute("INSERT INTO local_files.documents(id,path,title,nodes,opened,revision) VALUES(?1,?2,?3,?4,?5,?6)
              ON CONFLICT(path) DO UPDATE SET title=excluded.title,nodes=excluded.nodes,opened=excluded.opened,revision=excluded.revision",
              params![id(),path,title(&name,"未命名画布"),nodes,now(),revision])?;
        }
        Action::Unlink{view}=>{
            if tx.execute("DELETE FROM file_links WHERE owner=?1 AND document=(SELECT id FROM local_files.documents WHERE path=?2) AND target=?3",
               params![owner,path,view])?!=1{return Err(Error::Conflict);}
        }
        Action::Copy{space,draft}|Action::Link{space,draft}=>{
            if link && existing.is_some(){return Err(Error::Conflict);}
            let store=Store::authorized(&tx,&space)?.for_session(audience).require("canvas.library")?;
            let v=store.new_canvas(&draft.title)?;
            let result=store.save(&v.id,v.version,draft)?;
            if link && tx.execute("INSERT INTO file_links(owner,document,destination,target,version,synced)
               SELECT ?1,id,?3,?4,?5,?6 FROM local_files.documents WHERE path=?2 AND revision=?6",
               params![owner,path,space,v.id,result["version"].as_u64().ok_or(Error::Invalid)?,revision])?!=1{return Err(Error::Conflict);}
            receipt=Some(result);
        }
        Action::Push{view,version,draft}=>{
            let (space,target,expected)=existing.ok_or(Error::Missing)?;
            if target!=view || expected!=version{return Err(Error::Conflict);}
            let store=Store::authorized(&tx,&space)?.for_session(audience).require("canvas.library")?;
            let result=store.save(&view,version,draft)?;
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
        };
        let link = || Action::Link {
            space: "second".into(),
            draft: draft("原件"),
        };
        let first = run(&mut db, "r1", visit()).unwrap();
        assert_eq!(n, count(&db));
        let copy = run(
            &mut db,
            "r1",
            Action::Copy {
                space: "second".into(),
                draft: draft("副本"),
            },
        )
        .unwrap();
        assert!(copy["link"].is_null());
        assert!(run(&mut db, "r0", link()).is_err());
        assert_eq!(count(&db), n + 1);
        let row = run(&mut db, "r1", link()).unwrap();
        let view = row["link"]["view"].as_str().unwrap().to_string();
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
