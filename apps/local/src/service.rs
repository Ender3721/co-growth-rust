use crate::{
    db::Store,
    link::{digest, LinkRequest},
    model::*,
};
use rusqlite::{Connection, TransactionBehavior};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
enum Command {
    NewCard {
        title: String,
        content: String,
    },
    NewGraph {
        title: String,
        members: Vec<String>,
    },
    PinProject {
        object: Id,
        pinned: bool,
    },
    RemoveProject {
        object: Id,
        removed: bool,
    },
    NewCanvas {
        title: String,
    },
    NewSpace {
        title: String,
    },
    Save {
        view: Id,
        version: u64,
        draft: Draft,
    },
    Place {
        object: Id,
        view: Id,
        version: u64,
        independent: bool,
    },
    Preview {
        request: LinkRequest,
    },
    Link {
        request: LinkRequest,
        token: String,
    },
    Restore {
        object: Id,
        version: u64,
    },
    RemoveView {
        view: Id,
        version: u64,
    },
    Archive {
        object: Id,
        version: u64,
    },
}
pub fn execute(db: &mut Connection, space: &str, key: &str, body: Value) -> Result<Value> {
    if !valid(key) {
        return Err(Error::Invalid);
    }
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let s = Store::authorized(&tx, space)?;
    let op = body["action"].as_str();
    s.require(match op {
        Some("save" | "newSpace" | "newCanvas" | "removeView") => "canvas.library",
        Some("pinProject" | "removeProject") => "projects.index",
        Some("newGraph") => "graph.structure",
        Some("newCard") => "card.content",
        Some("place") => "object.reuse",
        Some("restore") => "object.history",
        Some("link" | "preview") => "linking",
        _ => "object.operations",
    })?;
    if op == Some("place") && body["independent"] == false {
        s.require("linking")?;
    }
    let hash = digest(&body);
    if let Some(result) = s.receipt(key, &hash)? {
        return Ok(result);
    }
    let result = match serde_json::from_value::<Command>(body)? {
        Command::NewGraph { title, members } => s.new_graph(&title, members)?,
        Command::NewCard { title, content } => s.new_card(&title, &content)?,
        Command::PinProject { object, pinned } => s.project_flag(&object, "project-pin", pinned)?,
        Command::RemoveProject { object, removed } => {
            s.project_flag(&object, "project-removed", removed)?
        }
        Command::NewCanvas { title } => {
            let v = s.new_canvas(&title)?;
            json!({"view":v.id,"version":v.version})
        }
        Command::NewSpace { title: name } => {
            let id = id();
            s.db.execute(
                "INSERT INTO spaces(id,title,owner) VALUES (?1,?2,'device')",
                [&id, &title(&name, "新空间")],
            )?;
            let v = Store::authorized(&tx, &id)?.new_canvas("第一幅画布")?;
            json!({"space":id,"view":v.id})
        }
        Command::Save {
            view,
            version,
            draft,
        } => s.save(&view, version, draft)?,
        Command::Place {
            object,
            view,
            version,
            independent,
        } => s.place(&object, &view, version, independent)?,
        Command::Preview { request } => return s.link(&request, None),
        Command::Link { request, token } => s.link(&request, Some(&token))?,
        Command::Restore { object, version } => s.restore_copy(&object, version)?,
        Command::RemoveView { view, version } => s.remove_view(&view, version)?,
        Command::Archive { object, version } => s.archive(&object, version)?,
    };
    s.remember(key, &hash, &result)?;
    tx.commit()?;
    Ok(result)
}
