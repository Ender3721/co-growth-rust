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
    EditCard {
        object: Id,
        version: u64,
        title: String,
        content: String,
    },
    NewCard {
        title: String,
        content: String,
    },
    IncludeProject {
        object: Id,
        version: u64,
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
        #[serde(default)]
        draft: Option<Draft>,
    },
    NewSpace {
        title: String,
    },
    RenameSpace {
        id: Id,
        previous: String,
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
#[cfg(test)]
pub fn execute(db: &mut Connection, space: &str, key: &str, body: Value) -> Result<Value> {
    execute_as(db, space, key, body, crate::runtime::Audience::Guest)
}
pub fn execute_as(
    db: &mut Connection,
    space: &str,
    key: &str,
    body: Value,
    audience: crate::runtime::Audience,
) -> Result<Value> {
    if !valid(key) {
        return Err(Error::Invalid);
    }
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let s = Store::authorized(&tx, space)?.for_session(audience);
    let op = body["action"].as_str();
    let created = matches!(op, Some("newCard" | "newGraph"));
    s.require(match op {
        Some("save" | "newSpace" | "renameSpace" | "newCanvas" | "removeView") => "canvas.library",
        Some("pinProject" | "removeProject") => "projects.index",
        Some("newGraph") => "graph.structure",
        Some("includeProject") => "device.sync",
        Some("newCard" | "editCard") => "card.content",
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
        Command::EditCard {
            object,
            version,
            title,
            content,
        } => s.edit_card(&object, version, &title, &content)?,
        Command::NewCard { title, content } => s.new_card(&title, &content)?,
        Command::IncludeProject { object, version } => {
            s.require("object.operations")?;
            let target = s.get(&object)?;
            if target.version != version || !crate::sync::projects::offer(s, &target)? {
                return Err(Error::Conflict);
            }
            crate::sync::projects::enroll(s, &object)?;
            json!({"object":object,"version":version})
        }
        Command::PinProject { object, pinned } => s.project_flag(&object, "project-pin", pinned)?,
        Command::RemoveProject { object, removed } => {
            s.project_flag(&object, "project-removed", removed)?
        }
        Command::NewCanvas { title, draft } => {
            let v = s.new_canvas(&title)?;
            if let Some(draft) = draft {
                s.require("canvas.workspace")?;
                s.save(&v.id, v.version, draft)?
            } else {
                json!({"view":v.id,"version":v.version})
            }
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
        Command::RenameSpace {
            id,
            previous,
            title: name,
        } => {
            if id == "personal" || name.trim().is_empty() || name.chars().count() > 120 {
                return Err(Error::Invalid);
            }
            Store::authorized(&tx, &id)?;
            let changed = tx.execute(
                "UPDATE spaces SET title=?1 WHERE id=?2 AND title=?3 AND owner='device'",
                rusqlite::params![name.trim(), id, previous],
            )?;
            if changed != 1 {
                return Err(Error::Conflict);
            }
            json!({"renamed":id})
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
    if created && space == "personal" && audience == crate::runtime::Audience::Personal {
        crate::sync::projects::enroll(s, result["object"].as_str().ok_or(Error::Invalid)?)?;
    }
    s.remember(key, &hash, &result)?;
    tx.commit()?;
    Ok(result)
}
