//! Personal account synchronization. Every network operation runs between
//! SQLite transactions. A dropped acknowledgement is replayed with the same
//! operation id and body. No local or cloud deletions are inferred.
mod compare;
mod confirmation;
pub(crate) mod dates;
mod import;
pub(crate) mod library;
pub(crate) mod locations;
mod media;
pub(crate) mod pins;
mod placements;
pub(crate) mod privacy;
mod progress;
pub(crate) mod projects;
pub(crate) mod scopes;
pub(crate) use progress::{read as progress_snapshot, Progress};
use progress::{Stage, Transfer};
mod queue;
use crate::{
    account::{cloud, Active, Device},
    db::Store,
    http::App,
    model::*,
};
use axum::{
    extract::{Query, State},
    Extension, Json,
};
use reqwest::{Client, Method};
use rusqlite::{Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Clone, Deserialize, Serialize)]
struct Entry {
    kind: String,
    id: String,
    version: u64,
    stamp: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    items: Vec<Entry>,
    favorites: Vec<String>,
    #[serde(default)]
    object_dates: bool,
    card_pins: Option<Vec<String>>,
    card_locations: Option<Vec<locations::Location>>,
    library: Option<library::Library>,
    #[serde(default)]
    protected_graphs: usize,
    privacy: Option<privacy::Privacy>,
    activity: Option<Vec<crate::activity::Day>>,
}
#[derive(Default, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Direction {
    #[default]
    Both,
    Upload,
    Download,
    Library,
}
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Options {
    #[serde(default)]
    direction: Direction,
}
#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Summary {
    #[serde(skip_serializing_if = "Option::is_none")]
    space_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    account_name: Option<String>,
    direction: Direction,
    issues: Vec<Value>,
    online: bool,
    uploaded: usize,
    downloaded: usize,
    skipped: usize,
    favorites: usize,
    pin_changes: usize,
    pending: usize,
    protected_graphs: usize,
    verification: Option<confirmation::Verification>,
    privacy_changed: bool,
    library_changed: bool,
    activity_changed: bool,
    conflicts: Vec<String>,
    copies: Vec<Value>,
    last_sync: u64,
}
impl Summary {
    fn skip(&mut self, direction: &str, kind: &str, id: &str, reason: &str) {
        self.skip_named(direction, kind, id, reason, None);
    }
    fn skip_named(
        &mut self,
        direction: &str,
        kind: &str,
        id: &str,
        reason: &str,
        name: Option<&str>,
    ) {
        self.skipped += 1;
        if self.issues.len() < 20 {
            let key: String = id
                .chars()
                .rev()
                .take(8)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect();
            let title = name.map(|s| s.trim().chars().take(80).collect::<String>());
            self.issues.push(
                json!({"direction":direction,"kind":kind,"title":title,"key":key,"reason":reason}),
            );
        }
    }
}
pub fn initialize(db: &Connection) -> Result<()> {
    let upgrade:bool=db.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='sync_items')
        AND NOT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='sync_object_versions')", [], |r|r.get(0))?;
    let migration = db.unchecked_transaction()?;
    migration.execute_batch(include_str!("schema.sql"))?;
    if upgrade {
        // Fetch metadata only for projects containing copies or their sources.
        // Existing drafts and their acknowledgement counters stay untouched.
        migration.execute("UPDATE sync_items SET refresh=1 WHERE (kind='stored' OR kind='canvas' AND EXISTS(
            SELECT 1 FROM refs r JOIN objects o ON o.space=r.space AND o.id=r.object
            WHERE r.space='personal' AND r.view=sync_items.local AND
            (o.parent IS NOT NULL OR EXISTS(SELECT 1 FROM objects b WHERE b.space=o.space AND b.parent=o.id))))",[])?;
    }
    // A v4 profile can initialize the sync tables before storage conversion.
    // Wait for view_layouts so neither repair is marked done prematurely.
    if migration.query_row("PRAGMA user_version", [], |r| r.get::<_, u32>(0))? < 5 {
        migration.commit()?;
        return Ok(());
    }
    // Before the first-ack fix, already paired canvases could keep locally
    // allocated graph edge members forever. Ask for the service's assignment
    // once, via the regular authorized read. Never restage outstanding writes.
    let first_wires = migration.execute(
        "INSERT OR IGNORE INTO sync_repairs(name) VALUES('wire-members-v1')",
        [],
    )? == 1;
    // Some old views have already acknowledged the wire pass, but never
    // stored fold/maximize settings. Revisit only these clean views once.
    let first_display = migration.execute(
        "INSERT OR IGNORE INTO sync_repairs(name) VALUES('legacy-display-v1')",
        [],
    )? == 1;
    if first_wires || first_display {
        migration.execute(
            "UPDATE sync_items SET refresh=2 WHERE kind='canvas' AND refresh=0
             AND NOT EXISTS (SELECT 1 FROM sync_writes w WHERE w.kind='canvas' AND w.local=sync_items.local)
             AND NOT EXISTS (SELECT 1 FROM sync_scope_changes c WHERE c.view=sync_items.local)
             AND (?1 OR EXISTS (
               SELECT 1 FROM view_layouts l, json_each(l.layout,'$.pins') pin
                WHERE l.space='personal' AND l.id=sync_items.local
                  AND json_type(pin.value,'$.attributes.collapsed') IS NULL
                  AND json_type(pin.value,'$.attributes.maximized') IS NULL))
             AND EXISTS (
               SELECT 1 FROM views v JOIN refs r ON r.space=v.space AND r.view=v.id
               JOIN objects o ON o.space=r.space AND o.id=r.object AND o.kind='graph'
               JOIN sync_bindings b ON b.local=o.id
               WHERE v.space='personal' AND v.id=sync_items.local AND v.revision=sync_items.clean
               AND o.archived=0 AND o.redirect IS NULL
               AND EXISTS (SELECT 1 FROM refs p WHERE p.space=r.space AND p.view=r.view
                           AND p.object=r.object AND p.placement=r.placement AND p.node<>r.node))",
            [first_wires],
        )?;
    }
    migration.commit()?;
    Ok(())
}

async fn local<T: Send + 'static>(
    a: &Active,
    f: impl FnOnce(&Connection) -> Result<T> + Send + 'static,
) -> Result<T> {
    let db = a.db.clone();
    tokio::task::spawn_blocking(move || {
        let mut guard = db.lock().map_err(|_| Error::Storage)?;
        let tx = guard.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let result = f(&tx)?;
        tx.commit()?;
        Ok(result)
    })
    .await
    .map_err(|_| Error::Storage)?
}
fn prioritize(pulls: impl Iterator<Item = (Entry, bool)>) -> impl Iterator<Item = (Entry, bool)> {
    let (writes, others): (Vec<_>, Vec<_>) = pulls.partition(|(_, conflict)| *conflict);
    writes.into_iter().chain(others)
}

async fn manifest(client: &Client, d: &Device, direction: Direction) -> Result<Manifest> {
    let path = match direction {
        Direction::Both | Direction::Download => "/sync?activity=1&library=1",
        Direction::Library => "/sync?library=1",
        Direction::Upload => "/sync",
    };
    let list: Manifest =
        serde_json::from_value(cloud::request(client, Some(d), Method::GET, path, None).await?)?;
    if list.items.iter().any(|item| {
        !matches!(item.kind.as_str(), "canvas" | "card" | "graph" | "stored")
            || !valid(&item.id)
            || item.stamp.is_empty()
            || item.version == 0
    }) {
        return Err(Error::Invalid);
    }
    pins::validate(&list)?;
    Ok(list)
}

async fn transfer(
    a: &Active,
    d: &Device,
    client: &Client,
    updates: &Transfer<'_>,
    direction: Direction,
) -> Result<Summary> {
    let audience = a.audience();
    let enabled = local(a, move |db| {
        let s = Store::authorized(db, "personal")?.for_session(audience);
        s.require("device.login")?;
        Ok(s.require("device.sync").is_ok())
    })
    .await?;
    let mut result = Summary {
        direction,
        online: cloud::current(client, d).await?,
        ..Default::default()
    };
    if !d.personal {
        result.last_sync = now();
        return Ok(result);
    }
    if !enabled {
        return Err(Error::Stopped);
    }
    updates.publish(Stage::Comparing, 0, 0, &result);
    let download = direction != Direction::Upload;
    let index = manifest(client, d, direction).await?;
    if let Some(ref library) = index.library {
        result.space_name = library.space_name.clone();
        result.account_name = library.account_name.clone();
    }
    if direction == Direction::Library {
        // Refreshing the gem must never start a transfer, resolve a conflict
        // or change the timestamp of the last full synchronization.
        return local(a, move |db| {
            result.privacy_changed = privacy::remember(db, index.privacy.as_ref())?;
            result.library_changed = library::remember(db, index.library)?;
            Ok(result)
        })
        .await;
    }
    let (mut index, mut result, writes, mut conflicts) = local(a, move |db| {
        let (writes, conflicts) = compare::plan(db, &index, &mut result)?;
        Ok((index, result, writes, conflicts))
    })
    .await?;
    let total = writes.len();
    let mut sent = false;
    for (i, (kind, key)) in writes.into_iter().enumerate() {
        updates.publish(Stage::Upload, i, total, &result);
        let (job, resource) = (kind.clone(), key.clone());
        let delivery = match local(a, move |db| queue::stage(db, kind, key)).await {
            Ok(v) => v,
            Err(Error::Missing | Error::Conflict) => {
                result.skip(
                    "upload",
                    &job,
                    &resource,
                    "依赖的本机内容已变化，请检查后重试",
                );
                continue;
            }
            Err(e) => return Err(e),
        };
        sent = true;
        match cloud::request(
            client,
            Some(d),
            Method::POST,
            "/sync/write",
            Some(&delivery.body),
        )
        .await
        {
            Ok(data) => {
                let ack: Entry = serde_json::from_value(data)?;
                let key = delivery.local.clone();
                let revision = delivery.revision;
                let shared = ack.kind == "canvas"
                    && local(a, move |db| {
                        Ok(placements::shared(db, &key)?
                            || scopes::needs_assignment(db, &key, revision)?)
                    })
                    .await?;
                let assignments = if shared {
                    // Keep the receipt replayable if the network drops before
                    // the object assignment response reaches this computer.
                    let resource = json!({"kind":ack.kind,"id":ack.id});
                    let data = cloud::request(
                        client,
                        Some(d),
                        Method::POST,
                        "/sync/read",
                        Some(&resource),
                    )
                    .await?;
                    if data["id"] != resource["id"] || data["kind"] != "canvas" {
                        return Err(Error::Invalid);
                    }
                    Some(serde_json::from_value(data)?)
                } else {
                    None
                };
                local(a, move |db| {
                    if let Some(ref incoming) = assignments {
                        if scopes::needs_assignment(db, &delivery.local, delivery.revision)?
                            && import::acknowledge_copies(db, &delivery, &ack, incoming)?
                        {
                            // Record the assigned ids and receipt. A newer local
                            // choice will be sent using its own operation id.
                            queue::complete(db, &delivery, &ack)?;
                            return queue::note(
                                db,
                                &ack,
                                &delivery.local,
                                delivery.revision,
                                false,
                            );
                        }
                    }
                    queue::complete(db, &delivery, &ack)?;
                    if let Some(incoming) = assignments {
                        if matches!(
                            import::apply(db, incoming, false)?,
                            import::Imported::Deferred
                        ) {
                            return Err(Error::Conflict);
                        }
                    }
                    Ok(())
                })
                .await?;
                result.uploaded += 1;
            }
            Err(e @ (Error::Conflict | Error::Missing | Error::Rule(_))) => {
                if direction == Direction::Upload
                    || delivery.body["id"].is_null()
                    || !matches!(e, Error::Conflict)
                {
                    let reason = match e {
                        Error::Conflict => "云端已有其他版本，请用立即同步保留两个版本",
                        Error::Rule(message) => message,
                        _ => "云端项目不可访问，已保留本机改动",
                    };
                    result.skip_named(
                        "upload",
                        &job,
                        &resource,
                        reason,
                        delivery.body["draft"]["title"].as_str(),
                    );
                }
                if let Some(id) = delivery.body["id"].as_str() {
                    conflicts.insert((delivery.kind.clone(), id.to_owned()));
                }
                // A definitive rejection is safe to restage after another edit.
                // The local revision remains dirty until success or a preserved fork.
                let stale_scope =
                    matches!(e, Error::Conflict) && delivery.body.get("scopeChanges").is_some();
                local(a, move |db| {
                    if stale_scope {
                        // A parent edit can reject the rejoin without changing
                        // this view's own stamp. Pull it for conflict handling.
                        db.execute(
                            "UPDATE sync_items SET refresh=1 WHERE kind='canvas' AND local=?",
                            [&delivery.local],
                        )?;
                    }
                    queue::clear(db, &delivery.kind, &delivery.local)
                })
                .await?;
            }
            Err(e) => return Err(e),
        }
    }
    if sent {
        // A single write can change the revisions of several linked views.
        updates.publish(Stage::Comparing, 0, 0, &result);
        index = manifest(client, d, direction).await?;
    }
    if let Some(days) = index.activity.take().filter(|_| download) {
        result.activity_changed = local(a, move |db| crate::activity::remember(db, &days)).await?;
    }
    let (mut index, pull, privacy_changed, library_changed) = local(a, move |db| {
        let mut need = Vec::new();
        if direction == Direction::Upload {
            return Ok((index, need, false, false));
        }
        // Save labels before any downloads become visible in the library.
        let changed = privacy::remember(db, index.privacy.as_ref())?;
        let library_changed = library::remember(db, index.library.take())?;
        for item in &index.items {
            if !queue::lookup(db, item)?.is_some_and(|r| r.stamp == item.stamp && !r.refresh) {
                need.push(item.clone());
            }
        }
        Ok((index, need, changed, library_changed))
    })
    .await?;
    result.privacy_changed = privacy_changed;
    result.library_changed = library_changed;
    // One linked edit advances multiple server views. Resolve acknowledgements
    // and rejected writes before importing their clean siblings. Otherwise a
    // sibling that sorts first by UUID still sees an unconfirmed local edit
    // and must skip its download. Preserve manifest order within each group.
    let total_pulls = pull.len();
    let pulls = pull.into_iter().map(|item| {
        let conflict = conflicts.contains(&(item.kind.clone(), item.id.clone()));
        (item, conflict)
    });
    // At each boundary the previous transaction is committed. Skipped
    // items count as processed, but never as material available locally.
    for (i, (item, conflict)) in prioritize(pulls).enumerate() {
        updates.publish(Stage::Download, i, total_pulls, &result);
        let (kind, key) = (item.kind.clone(), item.id.clone());
        let query = item.clone();
        let request = local(a, move |db| media::request(db, &query)).await?;
        let data = match cloud::request(
            client,
            Some(d),
            Method::POST,
            "/sync/read",
            Some(&request.body),
        )
        .await
        {
            Ok(data) => request.restore(data)?,
            Err(e @ (Error::Missing | Error::Rule(_) | Error::Conflict)) => {
                result.skip(
                    "download",
                    &kind,
                    &key,
                    match e {
                        Error::Rule(message) => message,
                        Error::Conflict => "云端版本已变化，下次同步重试",
                        _ => "云端没有可用版本，请检查项目是否已移除或访问权限是否有变化",
                    },
                );
                continue;
            }
            Err(e) => return Err(e),
        };
        let name = data["draft"]["title"]
            .as_str()
            .or_else(|| data["title"].as_str())
            .map(str::to_owned);
        let skip = |summary: &mut Summary, reason: &str| {
            summary.skip_named("download", &kind, &key, reason, name.as_deref())
        };
        if item.kind == "stored" {
            match local(a, move |db| import::stored(db, item, data)).await {
                Ok(true) => result.downloaded += 1,
                Ok(false) => {}
                Err(Error::Missing) => {
                    skip(&mut result, "缺少关联卡片，请核对空间权限和回收项后重试")
                }
                Err(Error::Conflict) => skip(&mut result, "本机与云端内容不同，已保留本机版本"),
                Err(Error::Invalid) => skip(&mut result, "当前版本无法读取这项内容"),
                Err(e) => return Err(e),
            }
            continue;
        }
        let incoming: import::Incoming = match serde_json::from_value(data) {
            Ok(v) => v,
            Err(_) => {
                skip(&mut result, "当前版本无法解析云端内容");
                continue;
            }
        };
        if incoming.entry.id != item.id || incoming.entry.kind != item.kind {
            return Err(Error::Invalid);
        }
        match local(a, move |db| import::apply(db, incoming, conflict)).await {
            Ok(import::Imported::Applied) => result.downloaded += 1,
            Ok(import::Imported::Copy(id)) => {
                result.conflicts.push(id);
                result.downloaded += 1;
            }
            Ok(import::Imported::Unchanged) => {}
            Ok(import::Imported::Deferred) => {
                skip(&mut result, "本机有待上传的修改，请使用立即同步")
            }
            Err(Error::Missing) => skip(&mut result, "缺少关联对象，请检查依赖后重试"),
            Err(Error::Rule(reason)) => skip(&mut result, reason),
            Err(Error::Conflict) => skip(&mut result, "相关项目仍有本机改动，稍后再同步"),
            Err(Error::Invalid) => skip(&mut result, "数据格式或连接无效"),
            Err(e) => return Err(e),
        }
    }
    if download && index.object_dates {
        dates::transfer(a, d, client).await?;
    }
    updates.publish(Stage::Favorites, 0, 0, &result);
    let stars = index.favorites.clone();
    let changes = local(a, move |db| import::favorites(db, &stars, direction)).await?;
    let total = changes.len();
    for (i, (id, favorite)) in changes.into_iter().enumerate() {
        updates.publish(Stage::Favorites, i, total, &result);
        let request = json!({"id":id,"favorite":favorite});
        match cloud::request(
            client,
            Some(d),
            Method::POST,
            "/sync/favorite",
            Some(&request),
        )
        .await
        {
            Ok(value) if value["id"] == id && value["favorite"] == favorite => {
                local(a, move |db| import::ack(db, &id, favorite)).await?;
                result.favorites += 1;
            }
            Ok(_) | Err(Error::Missing | Error::Conflict | Error::Rule(_)) => {
                result.skip("upload", "favorite", &id, "收藏对象已变化或不可访问")
            }
            Err(e) => return Err(e),
        }
    }
    pins::transfer(a, d, client, &index, direction, &mut result).await?;
    updates.publish(Stage::Finishing, 0, 0, &result);
    // A long download can span another device's save. Compare the committed
    // receipts with a fresh manifest before reporting a two-way success.
    let recheck = direction == Direction::Both
        && (total_pulls > 0 || result.favorites > 0 || result.pin_changes > 0);
    if recheck {
        index = manifest(client, d, Direction::Upload).await?;
    }
    local(a, move |db| {
        result.protected_graphs = index.protected_graphs;
        if recheck {
            result.privacy_changed |= privacy::remember(db, index.privacy.as_ref())?;
        }
        if direction != Direction::Upload {
            locations::remember(db, &index)?;
        }
        let pending = queue::dirty(db)?;
        result.pending = pending.len();
        if direction == Direction::Both {
            result.verification = Some(confirmation::verify(db, &index, pending)?);
        }
        result.copies = import::copies(db)?;
        result.last_sync = now();
        Ok(result)
    })
    .await
}
pub async fn synchronize(
    State(app): State<App>,
    Extension(a): Extension<Active>,
    Query(options): Query<Options>,
) -> Result<Json<Value>> {
    let _lock = app.accounts.transfers.lock().await;
    app.accounts.unchanged(&a)?;
    let d = a.device.as_ref().ok_or(Error::Forbidden)?;
    let updates = a.progress.begin();
    match if d.valid() {
        a.connected(transfer(
            &a,
            d,
            &cloud::client()?,
            &updates,
            options.direction,
        ))
        .await
    } else {
        Err(Error::Revoked)
    } {
        Ok(report) => Ok(Json(serde_json::to_value(report)?)),
        Err(Error::Revoked) => {
            let mut state = app.accounts.switch(&a, None)?;
            state["revoked"] = json!(true);
            Ok(Json(state))
        }
        Err(e) => Err(e),
    }
}
