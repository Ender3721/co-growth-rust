//! One device configuration across all libraries. Project permissions never
//! grant module authority. Recovery works even if object editing is stopped.
use crate::{db::Store, link::digest, model::*};
use capability_runtime::{Authority, Catalog, Change, Config, Module, Resolution, Slot};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::OnceLock;

#[derive(Deserialize)]
struct Manifest {
    modules: Vec<Module>,
    slots: Vec<Slot>,
}
pub fn catalog() -> &'static Catalog {
    static GRAPH: OnceLock<Catalog> = OnceLock::new();
    GRAPH.get_or_init(|| {
        let manifest: Manifest = serde_json::from_str(include_str!("../capabilities.json"))
            .expect("local capability manifest");
        let mut graph = Catalog::default();
        for m in manifest.modules {
            graph.register(m).expect("invalid module")
        }
        for s in manifest.slots {
            graph.require(s).expect("invalid input")
        }
        let report = graph.resolve(&graph.defaults()).expect("invalid defaults");
        assert!(report.gaps.iter().all(|g| !g.required));
        graph
    })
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
    // Keep the 0.2.0 row usable by the previous binary. Import it once so
    // switching profiles or restarting cannot re-enable a removed module.
    let tx = db.unchecked_transaction()?;
    tx.execute_batch("CREATE TABLE IF NOT EXISTS module_host.runtime_settings(
        scope TEXT PRIMARY KEY CHECK(scope='@device'), revision INTEGER NOT NULL, current TEXT NOT NULL, previous TEXT
      );
      CREATE TABLE IF NOT EXISTS module_host.runtime_settings_v2(
        scope TEXT PRIMARY KEY CHECK(scope='@device'), revision INTEGER NOT NULL, current TEXT NOT NULL, previous TEXT
      );")?;
    let schema: u32 = tx.query_row("PRAGMA module_host.user_version", [], |r| r.get(0))?;
    if schema == 0 {
        tx.execute_batch("INSERT OR IGNORE INTO module_host.runtime_settings_v2
            SELECT * FROM module_host.runtime_settings WHERE scope='@device';
            INSERT OR IGNORE INTO module_host.runtime_settings_v2
            SELECT scope,revision,current,previous FROM main.runtime_settings WHERE scope='@device';")?;
        let defaults = catalog().defaults();
        let mut saved = read(&tx, DEVICE, defaults.clone())?;
        if saved.version > 0 {
            for c in std::iter::once(&mut saved.current).chain(saved.previous.iter_mut()) {
                for name in [
                    "home.start",
                    "home.timeline",
                    "home.activity",
                    "plans.local",
                    "plans.ui",
                ] {
                    c.installed.entry(name.into()).or_insert(true);
                }
                for slot in [
                    "startCanvas",
                    "startStars",
                    "startObjects",
                    "timelineReader",
                    "activityDays",
                    "planData",
                    "planOwner",
                    "planEditor",
                ] {
                    let providers = &defaults.links[slot];
                    if providers.iter().all(|id| c.installed.contains_key(id)) {
                        c.links
                            .entry(slot.into())
                            .or_insert_with(|| providers.clone());
                    }
                }
                catalog().resolve(c).map_err(Error::Rule)?;
            }
            tx.execute(
                "UPDATE module_host.runtime_settings_v2 SET current=?1,previous=?2 WHERE scope=?3",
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
        tx.execute_batch("PRAGMA module_host.user_version=1")?;
    } else if schema > 1 {
        return Err(Error::Conflict);
    }
    tx.commit()?;
    Ok(())
}
fn table(db: &Connection) -> Result<&'static str> {
    let attached: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_database_list WHERE name='module_host')",
        [],
        |r| r.get(0),
    )?;
    Ok(if attached {
        "module_host.runtime_settings_v2"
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
/// Add only capabilities introduced after the stored schema version.
/// Do not restore a removed provider or reattach a disconnected input on restart.
pub(crate) fn upgrade_operations(db: &Connection, version: u32) -> Result<()> {
    let mut config = read(db, DEVICE, catalog().defaults())?;
    if config.version == 0 {
        return Ok(());
    }
    let defaults = catalog().defaults();
    for c in std::iter::once(&mut config.current).chain(config.previous.iter_mut()) {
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

fn ready(r: &Resolution, module: &str) -> bool {
    if !r.active.contains(module) {
        return false;
    }
    // An extension accessed only through optional inputs must also have
    // a live consumer. Standalone tasks have their own entry point.
    let g = catalog();
    let mut hooks = g
        .slots
        .values()
        .filter(|s| g.compatible(s, module))
        .peekable();
    if hooks.peek().is_none() {
        return true;
    }
    hooks.any(|slot| {
        slot.min > 0
            || r.active.contains(&slot.consumer)
                && r.bound
                    .get(&slot.id)
                    .is_some_and(|ids| ids.iter().any(|id| id == module))
    })
}
impl Store<'_> {
    fn config(&self) -> Result<Revision<Config>> {
        read(self.db, DEVICE, catalog().defaults())
    }
    pub fn resolution(&self) -> Result<Resolution> {
        catalog()
            .resolve(&self.config()?.current)
            .map_err(Error::Rule)
    }
    pub fn require(&self, module: &str) -> Result<Self> {
        if !ready(&self.resolution()?, module) {
            return Err(Error::Stopped);
        }
        Ok(*self)
    }
    pub fn runtime(&self) -> Result<Value> {
        let device = self.config()?;
        let report = catalog().resolve(&device.current).map_err(Error::Rule)?;
        let enabled: Vec<_> = report
            .active
            .iter()
            .filter(|id| ready(&report, id))
            .collect();
        let evidence = serde_json::from_str(include_str!("../architecture.generated.json"))
            .map_err(|_| Error::Invalid)?;
        let diagram = capability_runtime::architecture::project(
            catalog(),
            &device.current,
            &report,
            evidence,
        );
        Ok(
            json!({"diagram":diagram,"catalog":catalog(),"device":device.current,"revision":device.version,
            "undo":device.previous.is_some(),"report":report,"enabled":enabled}),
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
pub fn control(db: &mut Connection, input: Request) -> Result<Value> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let here = Store::authorized(&tx, "personal")?;
    let machine = here.config()?;
    if input.revision != machine.version {
        return Err(Error::Conflict);
    }
    let g = catalog();
    let next = match input.operation {
        Operation::Change(op) => g
            .edit(&machine.current, Authority { device: true }, &op)
            .map_err(Error::Rule)?,
        Operation::Undo(Undo { undo }) if undo == "device" => {
            machine.previous.ok_or(Error::Missing)?
        }
        Operation::Undo(_) => return Err(Error::Forbidden),
    };
    let before = g.resolve(&machine.current).map_err(Error::Rule)?;
    let after = g.resolve(&next).map_err(Error::Rule)?;
    let diff = before.delta(&after);
    let stop = ready(&before, "object.operations") && !ready(&after, "object.operations");
    let outbound = before.provider("model") != Some("ai.hosted")
        && after.provider("model") == Some("ai.hosted");
    let gaps = after
        .gaps
        .iter()
        .filter(|gap| diff.stopped.contains(&gap.consumer))
        .collect::<Vec<_>>();
    let impact = json!({"changes":diff,"gaps":gaps});
    let token = digest(&json!([input.revision, next, impact, stop, outbound]));
    let Some(confirm) = input.confirm else {
        return Ok(json!({"impact":impact,"token":token,"stopIO":stop,"outbound":outbound}));
    };
    if token != confirm {
        return Err(Error::Conflict);
    }
    if stop && !input.stop_io {
        return Err(Error::Rule("关闭最后一个存储实现前，须确认停止对象读写。"));
    }
    if outbound && !input.outbound {
        return Err(Error::Rule("请先确认云端解词的外发范围。"));
    }
    if machine.current != next {
        write(&tx, DEVICE, &next, &machine.current)?;
    }
    let result = here.runtime()?;
    tx.commit()?;
    Ok(result)
}
