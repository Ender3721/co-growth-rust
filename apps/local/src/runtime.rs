//! Local assembly is device-wide. Feature switches are owned by individual
//! spaces. Recovery remains available without an editor or object storage.
use crate::{db::Store, link::digest, model::*};
use capability_runtime::{Authority, Catalog, Change, Config, Module, Resolution, Slot, Space};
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
        let report = graph
            .resolve(&graph.defaults(), &Space::default())
            .expect("invalid defaults");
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
fn read<T: DeserializeOwned>(db: &Connection, key: &str, initial: T) -> Result<Revision<T>> {
    let data: Option<(u64, String, Option<String>)> = db
        .query_row(
            "SELECT revision,current,previous FROM runtime_settings WHERE scope=?1",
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
        catalog()
            .resolve(c, &Space::default())
            .map_err(Error::Rule)?;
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
        "INSERT INTO runtime_settings(scope,revision,current,previous) VALUES (?1,1,?2,?3) ON CONFLICT(scope)
        DO UPDATE SET revision=revision+1,previous=current,current=excluded.current",
        params![key, serde_json::to_string(value)?,serde_json::to_string(previous)?],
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
    fn config(&self) -> Result<(Revision<Config>, Revision<Space>)> {
        Ok((
            read(self.db, DEVICE, catalog().defaults())?,
            read(self.db, self.space, Space::default())?,
        ))
    }
    pub fn resolution(&self) -> Result<Resolution> {
        let (device, space) = self.config()?;
        catalog()
            .resolve(&device.current, &space.current)
            .map_err(Error::Rule)
    }
    pub fn require(&self, module: &str) -> Result<Self> {
        if !ready(&self.resolution()?, module) {
            return Err(Error::Stopped);
        }
        Ok(*self)
    }
    pub fn runtime(&self) -> Result<Value> {
        let (device, scope) = self.config()?;
        let report = catalog()
            .resolve(&device.current, &scope.current)
            .map_err(Error::Rule)?;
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
            json!({"diagram":diagram,"catalog":catalog(),"device":device.current,"space":scope.current,"revision":[device.version,scope.version],
            "undo":device.previous.is_some(),"undoSpace":scope.previous.is_some(),"report":report,"enabled":enabled}),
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
    revision: [u64; 2],
    confirm: Option<String>,
    #[serde(default)]
    stop_io: bool,
    #[serde(default)]
    outbound: bool,
}
pub fn control(db: &mut Connection, space: &str, input: Request) -> Result<Value> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let here = Store::authorized(&tx, space)?;
    let (machine, local) = here.config()?;
    if input.revision != [machine.version, local.version] {
        return Err(Error::Conflict);
    }
    let g = catalog();
    // The process credential authenticates the device owner. A space role
    // alone would grant administrator, never device authority.
    let auth = Authority {
        administrator: true,
        device: true,
    };
    let (dev, new, scope) = match input.operation {
        Operation::Change(op) => {
            let (c, s) = g
                .edit(&machine.current, &local.current, auth, &op)
                .map_err(Error::Rule)?;
            (op.local(), c, s)
        }
        Operation::Undo(Undo { undo }) => match undo.as_str() {
            "device" if auth.device => (
                true,
                machine.previous.ok_or(Error::Missing)?,
                local.current.clone(),
            ),
            "space" if auth.administrator => (
                false,
                machine.current.clone(),
                local.previous.ok_or(Error::Missing)?,
            ),
            _ => return Err(Error::Forbidden),
        },
    };
    let mut impact = vec![];
    let mut stop = false;
    let mut outbound = false;
    {
        let mut q = tx.prepare(
            "SELECT id,title FROM spaces WHERE owner='device' AND (?1=1 OR id=?2) ORDER BY id",
        )?;
        let mut spaces = q.query(params![dev, space])?;
        while let Some(row) = spaces.next()? {
            let key: String = row.get(0)?;
            let title: String = row.get(1)?;
            let current = read(&tx, &key, Space::default())?;
            let after = if dev { &current.current } else { &scope };
            let start = g
                .resolve(&machine.current, &current.current)
                .map_err(Error::Rule)?;
            let end = g.resolve(&new, after).map_err(Error::Rule)?;
            let diff = start.delta(&end);
            stop |= ready(&start, "object.operations") && !ready(&end, "object.operations");
            outbound |= start.provider("model") != Some("ai.hosted")
                && end.provider("model") == Some("ai.hosted");
            if !diff.changed.is_empty()
                || !diff.stopped.is_empty()
                || !diff.resumed.is_empty()
                || key == space
            {
                impact.push(json!({"space":key,"name":title,"revision":current.version,"changes":diff,
                    "gaps":end.gaps.iter().filter(|gap|diff.stopped.contains(&gap.consumer)).collect::<Vec<_>>()}));
            }
        }
    }
    let token = digest(&json!([
        space,
        input.revision,
        dev,
        new,
        scope,
        impact,
        stop,
        outbound
    ]));
    let Some(confirm) = input.confirm else {
        return Ok(
            json!({"device":dev,"impact":impact,"token":token,"stopIO":stop,"outbound":outbound}),
        );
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
    if dev && machine.current != new {
        write(&tx, DEVICE, &new, &machine.current)?;
    }
    if !dev && local.current != scope {
        write(&tx, space, &scope, &local.current)?;
    }
    let result = here.runtime()?;
    tx.commit()?;
    Ok(result)
}
