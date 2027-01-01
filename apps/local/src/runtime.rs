//! One device configuration across all libraries. Project permissions never
//! grant module authority. Recovery works even if object editing is stopped.
use crate::{db::Store, link::digest, model::*};
use capability_runtime::{
    Activation, Authority, Catalog, Change, Config, Module, Phase, Resolution, Set, Slot,
};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::OnceLock;

mod audience;
pub(crate) mod skin;
pub use audience::Audience;

#[derive(Deserialize)]
struct Manifest {
    network: capability_runtime::Map<Audience>,
    entries: Set,
    modules: Vec<Module>,
    slots: Vec<Slot>,
}
pub fn catalog() -> &'static Catalog {
    &Audience::Personal.host().graph
}
#[derive(Serialize, Deserialize)]
struct Revision<T> {
    version: u64,
    current: T,
    previous: Option<T>,
}
/// The shared database contains only installation state, never account content.
/// Preserve legacy rows in their original library. Only the device row is
/// copied on first use. A removed module must stay removed after sign-in.
pub(crate) fn attach(db: &Connection, folder: &std::path::Path) -> Result<()> {
    let file = folder.join("modules.sqlite3");
    db.execute(
        "ATTACH DATABASE ?1 AS module_host",
        [file.to_str().ok_or(Error::Storage)?],
    )?;
    // Each generation initializes its own table once. An older EXE can still
    // open its settings and will never have to interpret newer module ids.
    let tx = db.unchecked_transaction()?;
    let schema: u32 = tx.query_row("PRAGMA module_host.user_version", [], |r| r.get(0))?;
    if schema > 1 {
        return Err(Error::Conflict);
    }
    let exists = |name: &str| -> Result<bool> {
        Ok(tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM module_host.sqlite_master WHERE type='table' AND name=?1)",
            [name],
            |r| r.get(0),
        )?)
    };
    if !exists("runtime_settings_v9")? {
        tx.execute_batch("CREATE TABLE module_host.runtime_settings_v9(
          scope TEXT PRIMARY KEY CHECK(scope='@device'), revision INTEGER NOT NULL, current TEXT NOT NULL, previous TEXT
        );")?;
        let has_v8 = exists("runtime_settings_v8")?;
        let has_v7 = has_v8 || exists("runtime_settings_v7")?;
        let has_v6 = has_v7 || exists("runtime_settings_v6")?;
        let has_v5 = has_v6 || exists("runtime_settings_v5")?;
        let has_online = has_v5 || exists("runtime_settings_v4")?;
        let has_projects = has_online || exists("runtime_settings_v3")?;
        if has_v8 {
            tx.execute_batch(
                "INSERT INTO module_host.runtime_settings_v9
                 SELECT * FROM module_host.runtime_settings_v8 WHERE scope='@device';",
            )?;
        } else if has_v7 {
            tx.execute_batch(
                "INSERT INTO module_host.runtime_settings_v9
                 SELECT * FROM module_host.runtime_settings_v7 WHERE scope='@device';",
            )?;
        } else if has_v6 {
            tx.execute_batch(
                "INSERT INTO module_host.runtime_settings_v9
                SELECT * FROM module_host.runtime_settings_v6 WHERE scope='@device';",
            )?;
        } else if has_v5 {
            tx.execute_batch(
                "INSERT INTO module_host.runtime_settings_v9
                SELECT * FROM module_host.runtime_settings_v5 WHERE scope='@device';",
            )?;
        } else if has_online {
            tx.execute_batch(
                "INSERT INTO module_host.runtime_settings_v9
                SELECT * FROM module_host.runtime_settings_v4 WHERE scope='@device';",
            )?;
        } else if has_projects {
            tx.execute_batch(
                "INSERT INTO module_host.runtime_settings_v9
                SELECT * FROM module_host.runtime_settings_v3 WHERE scope='@device';",
            )?;
        } else if schema == 1 {
            tx.execute_batch(
                "INSERT INTO module_host.runtime_settings_v9
                SELECT * FROM module_host.runtime_settings_v2 WHERE scope='@device';",
            )?;
        } else {
            if exists("runtime_settings")? {
                tx.execute_batch(
                    "INSERT INTO module_host.runtime_settings_v9
                    SELECT * FROM module_host.runtime_settings WHERE scope='@device';",
                )?;
            }
            tx.execute_batch("INSERT OR IGNORE INTO module_host.runtime_settings_v9
                SELECT scope,revision,current,previous FROM main.runtime_settings WHERE scope='@device';")?;
        }
        let defaults = catalog().defaults();
        let mut saved = read(&tx, DEVICE, defaults.clone())?;
        if saved.version > 0 {
            for c in std::iter::once(&mut saved.current).chain(saved.previous.iter_mut()) {
                // Installation makes the adapter selectable. It stays unbound
                // until the user explicitly changes the provider.
                c.installed.entry("ai.personal".into()).or_insert(true);
                if has_v8 {
                    catalog().resolve(c).map_err(Error::Rule)?;
                    continue;
                }
                // Do not put back a removed document reader, export module or wire.
                c.installed.entry("graph.run".into()).or_insert(true);
                if !has_v6 || c.installed.contains_key("file.cgraph") {
                    c.links
                        .entry("runDocument".into())
                        .or_insert_with(|| defaults.links["runDocument"].clone());
                }
                if has_v7 {
                    catalog().resolve(c).map_err(Error::Rule)?;
                    continue;
                }
                c.installed.entry("graph.export".into()).or_insert(true);
                if c.installed.contains_key("canvas.workspace") {
                    c.links
                        .entry("exportCanvas".into())
                        .or_insert_with(|| defaults.links["exportCanvas"].clone());
                }
                if has_v6 {
                    // The file editor may have been deliberately removed in v6.
                    catalog().resolve(c).map_err(Error::Rule)?;
                    continue;
                }
                embed_selection(c);
                c.installed.entry("file.cgraph".into()).or_insert(true);
                if c.installed.contains_key("canvas.workspace") {
                    c.links
                        .entry("cgraphCanvas".into())
                        .or_insert_with(|| defaults.links["cgraphCanvas"].clone());
                }
                if has_online {
                    catalog().resolve(c).map_err(Error::Rule)?;
                    continue;
                }
                let mut added = vec![
                    "online.gateway",
                    "friends.chat",
                    "knowledge.qa",
                    "trace.square",
                    "recycle.cloud",
                ];
                if !has_projects {
                    added.extend(["projects.index", "projects.ui"]);
                }
                if !has_projects && schema == 0 {
                    added.extend([
                        "home.start",
                        "home.timeline",
                        "home.activity",
                        "plans.local",
                        "plans.ui",
                    ]);
                }
                for name in &added {
                    c.installed.entry((*name).into()).or_insert(true);
                }
                for slot in catalog()
                    .slots
                    .values()
                    .filter(|slot| added.contains(&slot.consumer.as_str()))
                {
                    let providers = &defaults.links[&slot.id];
                    if providers.iter().all(|id| c.installed.contains_key(id)) {
                        c.links
                            .entry(slot.id.clone())
                            .or_insert_with(|| providers.clone());
                    }
                }
                catalog().resolve(c).map_err(Error::Rule)?;
            }
            tx.execute(
                "UPDATE module_host.runtime_settings_v9 SET current=?1,previous=?2 WHERE scope=?3",
                params![
                    serde_json::to_string(&saved.current)?,
                    saved
                        .previous
                        .as_ref()
                        .map(serde_json::to_string)
                        .transpose()?,
                    DEVICE
                ],
            )?;
        }
    }
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS module_host.ui_preferences(
        device INTEGER PRIMARY KEY CHECK(device=1),
        hide_offline INTEGER NOT NULL CHECK(hide_offline IN (0,1))
    );
    CREATE TABLE IF NOT EXISTS module_host.device_skin(
        device INTEGER PRIMARY KEY CHECK(device=1),
        revision INTEGER NOT NULL CHECK(revision>0),
        value TEXT NOT NULL CHECK(length(value)<=512)
    );",
    )?;
    tx.commit()?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Visibility {
    hide_offline: bool,
}

pub fn set_visibility(db: &Connection, preference: Visibility) -> Result<Value> {
    db.execute(
        "INSERT INTO module_host.ui_preferences(device,hide_offline) VALUES(1,?1)
        ON CONFLICT(device) DO UPDATE SET hide_offline=excluded.hide_offline",
        [preference.hide_offline],
    )?;
    Ok(json!({"hideOffline":preference.hide_offline}))
}

fn hide_offline(db: &Connection) -> Result<bool> {
    if table(db)? == "main.runtime_settings" {
        return Ok(false);
    }
    Ok(db
        .query_row(
            "SELECT hide_offline FROM module_host.ui_preferences WHERE device=1",
            [],
            |r| r.get(0),
        )
        .optional()?
        .unwrap_or(false))
}
fn table(db: &Connection) -> Result<&'static str> {
    let attached: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_database_list WHERE name='module_host')",
        [],
        |r| r.get(0),
    )?;
    Ok(if attached {
        "module_host.runtime_settings_v9"
    } else {
        "main.runtime_settings"
    })
}
fn read<T: DeserializeOwned>(db: &Connection, key: &str, initial: T) -> Result<Revision<T>> {
    let data: Option<(u64, String, Option<String>)> = db
        .query_row(
            &format!(
                "SELECT revision,current,previous FROM {} WHERE scope=?1",
                table(db)?
            ),
            [key],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    if let Some((version, current, previous)) = data {
        return Ok(Revision {
            version,
            current: serde_json::from_str(&current)?,
            previous: previous.map(|s| serde_json::from_str(&s)).transpose()?,
        });
    }
    Ok(Revision {
        version: 0,
        current: initial,
        previous: None,
    })
}
// Selection is part of canvas.interaction. Retire only the obsolete
// provider and socket, preserving the user's setting for interaction itself.
fn embed_selection(config: &mut Config) {
    config.installed.remove("canvas.selection");
    config.links.remove("selection");
}

/// Add only capabilities introduced after the stored schema version.
/// Do not restore a removed provider or reattach a disconnected input on restart.
pub(crate) fn upgrade_operations(db: &Connection, version: u32) -> Result<()> {
    let mut config = read(db, DEVICE, catalog().defaults())?;
    if config.version == 0 {
        return Ok(());
    }
    let defaults = catalog().defaults();
    for c in std::iter::once(&mut config.current).chain(config.previous.iter_mut()) {
        embed_selection(c);
        let mut additions = vec!["device.login", "device.sync"];
        let mut connections = vec!["loginOwner", "syncAccount", "syncObjects", "hostedAccount"];
        if version < 3 {
            additions.extend(["object.reuse", "object.history"]);
            connections.extend(["reuseCanvas", "historyReader", "linkReuse", "linkHistory"]);
        }
        for name in additions {
            c.installed.entry(name.into()).or_insert(true);
        }
        for slot in connections {
            let consumer = &catalog().slots[slot].consumer;
            let providers = &defaults.links[slot];
            if c.installed.contains_key(consumer)
                && providers.iter().all(|id| c.installed.contains_key(id))
            {
                c.links
                    .entry(slot.into())
                    .or_insert_with(|| providers.clone());
            }
        }
        catalog().resolve(c).map_err(Error::Rule)?;
    }
    db.execute(
        "UPDATE runtime_settings SET revision=revision+1, current=?1, previous=?2 WHERE scope=?3",
        params![
            serde_json::to_string(&config.current)?,
            config
                .previous
                .map(|p| serde_json::to_string(&p))
                .transpose()?,
            DEVICE
        ],
    )?;
    Ok(())
}
fn write(
    db: &Connection,
    key: &str,
    value: &impl Serialize,
    previous: &impl Serialize,
) -> Result<()> {
    db.execute(
        &format!(
            "INSERT INTO {}(scope,revision,current,previous) VALUES (?1,1,?2,?3) ON CONFLICT(scope)
        DO UPDATE SET revision=revision+1,previous=current,current=excluded.current",
            table(db)?
        ),
        params![
            key,
            serde_json::to_string(value)?,
            serde_json::to_string(previous)?
        ],
    )?;
    Ok(())
}
const DEVICE: &str = "@device";

impl Store<'_> {
    fn config(&self) -> Result<Revision<Config>> {
        read(self.db, DEVICE, catalog().defaults())
    }
    pub fn resolution(&self) -> Result<Resolution> {
        let host = self.audience.host();
        Ok(host.activate(&host.visible(self.config()?.current))?.live)
    }
    pub fn require(&self, module: &str) -> Result<Self> {
        if !self.resolution()?.active.contains(module) {
            return Err(Error::Stopped);
        }
        Ok(*self)
    }
    pub fn runtime(&self) -> Result<Value> {
        let host = self.audience.host();
        let device = self.config()?;
        let current = host.visible(device.current);
        let undo = device.previous.is_some_and(|p| host.visible(p) != current);
        let Activation {
            live: report,
            phases,
        } = host.activate(&current)?;
        let mut evidence: capability_runtime::architecture::Evidence =
            serde_json::from_str(include_str!("../architecture.generated.json"))
                .map_err(|_| Error::Invalid)?;
        let visible = |id: &str| host.graph.modules.contains_key(id);
        evidence.declarations.retain(|m| visible(&m.id));
        evidence
            .references
            .retain(|r| visible(&r.from) && visible(&r.to));
        let diagram =
            capability_runtime::architecture::project(&host.graph, &current, &report, evidence);
        Ok(
            json!({"appVersion":env!("CARGO_PKG_VERSION"),"localDirectories":cfg!(windows),"diagram":diagram,"catalog":host.graph,"device":current,"revision":device.version,
            "undo":undo,"hideOffline":hide_offline(self.db)?,"network":host.internet(&report),"report":report,"enabled":report.active,"phases":phases}),
        )
    }
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Operation {
    Change(Change),
    Undo(Undo),
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Undo {
    undo: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    operation: Operation,
    revision: u64,
    confirm: Option<String>,
    #[serde(default)]
    stop_io: bool,
    #[serde(default)]
    outbound: bool,
}
pub fn control(db: &mut Connection, audience: Audience, input: Request) -> Result<Value> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let here = Store::authorized(&tx, "personal")?.for_session(audience);
    let machine = here.config()?;
    if input.revision != machine.version {
        return Err(Error::Conflict);
    }
    let host = audience.host();
    let g = &host.graph;
    let current = host.visible(machine.current.clone());
    let next = match input.operation {
        Operation::Change(op) => g
            .edit(&current, Authority { device: true }, &op)
            .map_err(Error::Rule)?,
        Operation::Undo(Undo { undo }) if undo == "device" => {
            host.visible(machine.previous.ok_or(Error::Missing)?)
        }
        Operation::Undo(_) => return Err(Error::Forbidden),
    };
    let before = host.activate(&current)?;
    let after = host.activate(&next)?;
    let saved = host.merge(machine.current.clone(), &current, &next)?;
    let diff = before.live.delta(&after.live);
    let stop = diff.stopped.contains("object.operations");
    // Rewiring between external services also needs an explicit decision.
    // No installation, recovery or undo grants consent for a model call.
    let external = |id: &str| matches!(id, "ai.hosted" | "ai.personal");
    let selected = next
        .links
        .get("model")
        .and_then(|ids| ids.first())
        .map(String::as_str);
    let prior = current
        .links
        .get("model")
        .and_then(|ids| ids.first())
        .map(String::as_str);
    let enabled = after.live.provider("model");
    let outbound = selected.is_some_and(external) && selected != prior
        || enabled.is_some_and(external) && enabled != before.live.provider("model");
    let gaps = after
        .live
        .gaps
        .iter()
        .filter(|gap| {
            gap.required
                && diff.stopped.contains(&gap.consumer)
                && after.phases[&gap.consumer] == Phase::Blocked
        })
        .collect::<Vec<_>>();
    let transitions: Vec<_> = after
        .phases
        .iter()
        .filter(|(id, phase)| before.phases[*id] != **phase)
        .map(|(id, phase)| json!({"id":id,"from":before.phases[id],"to":phase}))
        .collect();
    let impact = json!({"changes":diff,"gaps":gaps,"transitions":transitions});
    let token = digest(&json!([
        input.revision,
        current,
        next,
        impact,
        stop,
        outbound
    ]));
    let Some(confirm) = input.confirm else {
        return Ok(
            json!({"impact":impact,"token":token,"stopIO":stop,"outbound":outbound,"provider":selected}),
        );
    };
    if token != confirm {
        return Err(Error::Conflict);
    }
    if stop && !input.stop_io {
        return Err(Error::Rule("关闭最后一个存储实现前，须确认停止对象读写。"));
    }
    if outbound && !input.outbound {
        return Err(Error::Rule("请先确认解词服务和外发范围。"));
    }
    if machine.current != saved {
        write(&tx, DEVICE, &saved, &machine.current)?;
    }
    let result = here.runtime()?;
    tx.commit()?;
    Ok(result)
}

#[test]
fn upgrade_live_graph_only_once_and_leave_v7_readable() {
    let folder = tempfile::tempdir().unwrap();
    let mut old = catalog().defaults();
    old.installed.remove("graph.run");
    old.links.remove("runDocument");
    old.installed.remove("graph.export");
    old.links.remove("exportCanvas");
    let mut previous = old.clone();
    previous.installed.remove("file.cgraph");
    previous.links.remove("cgraphCanvas");
    let v7 = Connection::open(folder.path().join("modules.sqlite3")).unwrap();
    v7.execute_batch(
        "CREATE TABLE runtime_settings_v7(
         scope TEXT PRIMARY KEY, revision INTEGER NOT NULL, current TEXT NOT NULL, previous TEXT);",
    )
    .unwrap();
    v7.execute(
        "INSERT INTO runtime_settings_v7 VALUES (?1, 4, ?2, ?3)",
        params![DEVICE, json!(old).to_string(), json!(previous).to_string()],
    )
    .unwrap();
    drop(v7);
    let db = Connection::open_in_memory().unwrap();
    attach(&db, folder.path()).unwrap();
    let saved = read(&db, DEVICE, catalog().defaults()).unwrap();
    assert_eq!(saved.version, 4);
    assert!(saved.current.installed["graph.run"]);
    assert_eq!(
        saved.current.links["runDocument"],
        catalog().defaults().links["runDocument"]
    );
    assert!(!saved.current.installed.contains_key("graph.export"));
    let prev = saved.previous.as_ref().unwrap();
    assert!(!prev.installed.contains_key("file.cgraph"));
    assert!(!prev.links.contains_key("runDocument"));
    write(&db, DEVICE, &old, &saved.current).unwrap();
    drop(db);
    let db = Connection::open_in_memory().unwrap();
    attach(&db, folder.path()).unwrap();
    let saved = read(&db, DEVICE, catalog().defaults()).unwrap();
    assert_eq!(saved.current, old);
    let raw: String = db
        .query_row(
            "SELECT current FROM module_host.runtime_settings_v7",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(raw, json!(old).to_string());
}

#[test]
fn upgrade_export_once_and_preserve_removed_modules() {
    let folder = tempfile::tempdir().unwrap();
    let mut old = catalog().defaults();
    old.installed.remove("graph.run");
    old.links.remove("runDocument");
    old.installed.remove("graph.export");
    old.links.remove("exportCanvas");
    old.installed.remove("file.cgraph");
    old.links.remove("cgraphCanvas");
    let mut previous = old.clone();
    previous.installed.insert("canvas.layout".into(), false);
    let v6 = Connection::open(folder.path().join("modules.sqlite3")).unwrap();
    v6.execute_batch(
        "CREATE TABLE runtime_settings_v6(
         scope TEXT PRIMARY KEY, revision INTEGER NOT NULL, current TEXT NOT NULL, previous TEXT);",
    )
    .unwrap();
    v6.execute(
        "INSERT INTO runtime_settings_v6 VALUES (?1, 9, ?2, ?3)",
        params![DEVICE, json!(old).to_string(), json!(previous).to_string()],
    )
    .unwrap();
    drop(v6);

    let db = Connection::open_in_memory().unwrap();
    attach(&db, folder.path()).unwrap();
    let saved = read(&db, DEVICE, catalog().defaults()).unwrap();
    assert_eq!(saved.version, 9);
    for config in [&saved.current, saved.previous.as_ref().unwrap()] {
        assert!(config.installed["graph.export"]);
        assert!(!config.installed.contains_key("file.cgraph"));
        assert!(config.links["exportCanvas"]
            .iter()
            .any(|id| id == "canvas.workspace"));
    }
    assert!(!saved.previous.as_ref().unwrap().installed["canvas.layout"]);
    let mut removed = saved.current.clone();
    removed.installed.remove("graph.export");
    removed.links.remove("exportCanvas");
    write(&db, DEVICE, &removed, &saved.current).unwrap();
    drop(db);

    let db = Connection::open_in_memory().unwrap();
    attach(&db, folder.path()).unwrap();
    let saved = read(&db, DEVICE, catalog().defaults()).unwrap();
    assert_eq!(saved.current, removed);
    let raw: String = db
        .query_row(
            "SELECT current FROM module_host.runtime_settings_v6",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(raw, json!(old).to_string());
}

#[cfg(test)]
#[test]
fn v8_keeps_explicit_model_and_api_adapter_removal_on_reopen() {
    let folder = tempfile::tempdir().unwrap();
    let mut old = catalog().defaults();
    old.installed.remove("ai.personal");
    old.installed.remove("graph.run");
    old.links.remove("runDocument");
    old.links.insert("model".into(), vec!["ai.hosted".into()]);
    let mut previous = old.clone();
    previous.links.remove("model");
    let db = Connection::open(folder.path().join("modules.sqlite3")).unwrap();
    db.execute_batch("CREATE TABLE runtime_settings_v8(scope TEXT PRIMARY KEY,revision INTEGER NOT NULL,current TEXT NOT NULL,previous TEXT)").unwrap();
    db.execute(
        "INSERT INTO runtime_settings_v8 VALUES (?1, 8, ?2, ?3)",
        params![DEVICE, json!(old).to_string(), json!(previous).to_string()],
    )
    .unwrap();
    drop(db);
    let db = Connection::open_in_memory().unwrap();
    attach(&db, folder.path()).unwrap();
    let saved: Revision<Config> = read(&db, DEVICE, catalog().defaults()).unwrap();
    assert_eq!(saved.version, 8);
    assert_eq!(saved.current.links["model"], ["ai.hosted"]);
    assert!(!saved.current.installed.contains_key("graph.run"));
    assert!(!saved.previous.unwrap().links.contains_key("model"));
    assert!(saved.current.installed["ai.personal"]);
    let mut removed = saved.current;
    removed.installed.remove("ai.personal");
    db.execute(
        "UPDATE module_host.runtime_settings_v9 SET current=?1",
        [json!(removed).to_string()],
    )
    .unwrap();
    drop(db);
    let db = Connection::open_in_memory().unwrap();
    attach(&db, folder.path()).unwrap();
    let reopened: Revision<Config> = read(&db, DEVICE, catalog().defaults()).unwrap();
    assert!(!reopened.current.installed.contains_key("ai.personal"));
    let prior: String = db
        .query_row(
            "SELECT current FROM module_host.runtime_settings_v8",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(prior, json!(old).to_string());
}
