//! One durable appearance per device. A saved default is distinct from no row:
//! an old WebView origin must not re-import its cache after a reset.
use super::Audience;
use crate::{
    db::Store,
    model::{Error, Result},
};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Skin {
    version: u8,
    enabled: bool,
    accent: String,
    background: String,
    paper: String,
    font: String,
    radius: u8,
}

impl Skin {
    fn validate(&self) -> Result<()> {
        let color = |v: &str| {
            v.len() == 7
                && v.starts_with('#')
                && v.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
        };
        if self.version != 1
            || self.radius > 18
            || !matches!(self.font.as_str(), "system" | "sans" | "serif")
            || !color(&self.accent)
            || !color(&self.background)
            || !color(&self.paper)
        {
            return Err(Error::Invalid);
        }
        Ok(())
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Change {
    revision: u64,
    skin: Skin,
}

fn authorize(db: &Connection, audience: Audience) -> Result<()> {
    Store::authorized(db, "personal")?
        .for_session(audience)
        .require("ui.custom")?;
    Ok(())
}

pub(crate) fn read(db: &Connection, audience: Audience) -> Result<Value> {
    authorize(db, audience)?;
    let row: Option<(u64, String)> = db
        .query_row(
            "SELECT revision,value FROM module_host.device_skin WHERE device=1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let Some((revision, text)) = row else {
        return Ok(json!({"revision":0,"skin":null}));
    };
    let skin: Skin = serde_json::from_str(&text)?;
    skin.validate()?;
    Ok(json!({"revision":revision,"skin":skin}))
}

pub(crate) fn save(db: &mut Connection, audience: Audience, change: Change) -> Result<Value> {
    change.skin.validate()?;
    if change.revision >= 9_007_199_254_740_991 {
        return Err(Error::Invalid);
    }
    let value = serde_json::to_string(&change.skin)?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    authorize(&tx, audience)?;
    // Revision zero is create-only, including a one-time import of a legacy skin.
    let changed = if change.revision == 0 {
        tx.execute(
            "INSERT INTO module_host.device_skin(device,revision,value) VALUES(1,1,?1)
             ON CONFLICT(device) DO NOTHING",
            [value],
        )?
    } else {
        tx.execute(
            "UPDATE module_host.device_skin SET revision=revision+1,value=?1
             WHERE device=1 AND revision=?2",
            params![value, change.revision],
        )?
    };
    if changed != 1 {
        return Err(Error::Conflict);
    }
    tx.commit()?;
    Ok(json!({"revision":change.revision+1,"skin":change.skin}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        db,
        runtime::{self, Audience::*},
    };
    use std::path::Path;

    fn library(home: &Path, name: &str) -> Connection {
        let db = db::open(&home.join(name)).unwrap();
        runtime::attach(&db, home).unwrap();
        db
    }
    fn change(revision: u64) -> Change {
        serde_json::from_value(json!({"revision":revision,"skin":{"version":1,"enabled":true,
            "accent":"#7baaff","background":"#111722","paper":"#1c2533","radius":10,"font":"system"
        }})).unwrap()
    }
    #[test]
    fn one_device_across_libraries_without_rewriting_other_settings() {
        let home = tempfile::tempdir().unwrap();
        let mut guest = library(home.path(), "guest.sqlite3");
        assert_eq!(
            read(&guest, Guest).unwrap(),
            json!({"revision":0,"skin":null})
        );
        runtime::set_visibility(
            &guest,
            serde_json::from_value(json!({"hideOffline":true})).unwrap(),
        )
        .unwrap();
        let before = Store::authorized(&guest, "personal")
            .unwrap()
            .runtime()
            .unwrap();
        let first = save(&mut guest, Guest, change(0)).unwrap();
        let mut other = library(home.path(), "personal.sqlite3");
        assert_eq!(first, read(&other, Personal).unwrap());
        assert!(matches!(
            save(&mut other, Personal, change(0)),
            Err(Error::Conflict)
        ));
        let mut reset = change(1);
        reset.skin.enabled = false;
        save(&mut other, Personal, reset).unwrap();
        assert!(matches!(
            save(&mut guest, Guest, change(1)),
            Err(Error::Conflict)
        ));
        let after = Store::authorized(&guest, "personal")
            .unwrap()
            .runtime()
            .unwrap();
        for key in ["revision", "device", "hideOffline", "undo"] {
            assert_eq!(before[key], after[key]);
        }
        drop(guest);
        drop(other);
        let mut reopened = library(home.path(), "guest.sqlite3");
        let value = read(&reopened, Guest).unwrap();
        assert_eq!(value["revision"], 2);
        assert_eq!(value["skin"]["enabled"], false);
        assert!(matches!(
            save(&mut reopened, Guest, change(0)),
            Err(Error::Conflict)
        ));
    }

    #[test]
    fn invalid_unavailable_or_disabled_edits_leave_saved_skin_intact() {
        let home = tempfile::tempdir().unwrap();
        let mut db = library(home.path(), "guest.sqlite3");
        let saved = save(&mut db, Guest, change(0)).unwrap();
        let mut bad = change(1);
        bad.skin.accent = "url(file:///private)".into();
        assert!(matches!(save(&mut db, Guest, bad), Err(Error::Invalid)));
        db.execute_batch("PRAGMA query_only=ON;").unwrap();
        assert!(save(&mut db, Guest, change(1)).is_err());
        db.execute_batch("PRAGMA query_only=OFF;").unwrap();
        assert_eq!(saved, read(&db, Guest).unwrap());
        let mut edit = json!({"revision":0,"operation":{"op":"disable","id":"ui.custom"}});
        let preview = runtime::control(
            &mut db,
            Guest,
            serde_json::from_value(edit.clone()).unwrap(),
        )
        .unwrap();
        edit["confirm"] = preview["token"].clone();
        runtime::control(&mut db, Guest, serde_json::from_value(edit).unwrap()).unwrap();
        assert!(matches!(read(&db, Guest), Err(Error::Stopped)));
        assert!(matches!(
            save(&mut db, Guest, change(1)),
            Err(Error::Stopped)
        ));
        assert_eq!(
            db.query_row("SELECT revision FROM module_host.device_skin", [], |r| r
                .get::<_, u64>(0))
                .unwrap(),
            1
        );
    }
}
