//! Personal card pins are preferences, independent of revisions and favorites.
//! Only sync_items(kind=card) maps a web knowledge card. A canvas occurrence
//! can have the same title or text but is not a substitute for that identity.
use super::*;
use rusqlite::{params, OptionalExtension};
use std::collections::BTreeSet;

// Called in the same transaction as the user's click. A generation guards
// against a second click while the first request is still in flight.
pub(crate) fn changed(db: &Connection, local: &str) -> Result<()> {
    db.execute(
        "INSERT INTO sync_card_pins(local,pending) SELECT ?1,1
        WHERE EXISTS(SELECT 1 FROM sync_items WHERE kind='card' AND local=?1)
           OR EXISTS(SELECT 1 FROM sync_projects WHERE kind='card' AND local=?1)
        ON CONFLICT(local) DO UPDATE SET pending=pending+1",
        [local],
    )?;
    Ok(())
}

fn cards(index: &Manifest) -> BTreeSet<String> {
    index
        .items
        .iter()
        .filter(|e| e.kind == "card")
        .map(|e| e.id.clone())
        .collect()
}

pub(super) fn validate(index: &Manifest) -> Result<()> {
    if let Some(ids) = &index.card_pins {
        let available = cards(index);
        if ids.iter().any(|id| !available.contains(id))
            || ids.iter().collect::<BTreeSet<_>>().len() != ids.len()
        {
            return Err(Error::Invalid);
        }
    }
    Ok(())
}

#[derive(Debug)]
struct Pin {
    id: String,
    local: String,
    pinned: bool,
    prior: Option<bool>,
    pending: i64,
}

impl Pin {
    fn initial(&self) -> bool {
        self.prior.is_none() && self.pending == 0 && self.pinned
    }

    fn change(&self) -> Value {
        let mut op = json!({"id":self.id, "pinned":self.pinned});
        if self.initial() {
            op["initial"] = json!(true);
        }
        op
    }
}

fn rows(db: &Connection) -> Result<Vec<Pin>> {
    let mut query = db.prepare(
        "SELECT i.remote,i.local,p.id IS NOT NULL,s.baseline,coalesce(s.pending,0)
         FROM sync_items i JOIN objects o ON o.space='personal' AND o.id=i.local AND o.kind='card'
         LEFT JOIN progress p ON p.space=o.space AND p.kind='project-pin' AND p.id=i.local
         LEFT JOIN sync_card_pins s ON s.local=i.local
         WHERE i.kind='card' AND o.archived=0 AND o.redirect IS NULL",
    )?;
    let items = query.query_map([], |r| {
        Ok(Pin {
            id: r.get(0)?,
            local: r.get(1)?,
            pinned: r.get(2)?,
            prior: r.get(3)?,
            pending: r.get(4)?,
        })
    })?;
    Ok(items.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn remember(db: &Connection, key: &str, value: bool) -> Result<()> {
    db.execute(
        "INSERT INTO sync_card_pins(local,baseline,pending) VALUES(?1,?2,0)
        ON CONFLICT(local) DO UPDATE SET baseline=excluded.baseline,pending=0",
        params![key, value],
    )?;
    Ok(())
}

fn plan(
    db: &Connection,
    available: &BTreeSet<String>,
    pinned: &BTreeSet<String>,
    direction: Direction,
) -> Result<(Vec<Pin>, usize)> {
    let mut push = Vec::new();
    let mut changed = 0;
    let store = Store::authorized(db, "personal")?;
    for row in rows(db)? {
        if !available.contains(&row.id) {
            continue;
        }
        let there = pinned.contains(&row.id);
        if row.pending > 0 || (row.pinned != there && row.pinned != row.prior.unwrap_or(false)) {
            if direction != Direction::Download {
                push.push(row);
            }
            continue;
        }
        if row.pinned != there {
            if direction == Direction::Upload {
                continue;
            }
            store.project_flag(&row.local, "project-pin", there)?;
            changed += 1;
        }
        if row.prior != Some(there) {
            remember(db, &row.local, there)?;
        }
    }
    Ok((push, changed))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Receipt {
    accepted: BTreeSet<String>,
    card_pins: BTreeSet<String>,
}

fn acknowledge(db: &Connection, row: &Pin, there: bool, direction: Direction) -> Result<()> {
    let current = db
        .query_row(
            "SELECT coalesce(s.pending,0),p.id IS NOT NULL FROM sync_items i
        LEFT JOIN sync_card_pins s ON s.local=i.local
        LEFT JOIN progress p ON p.space='personal' AND p.kind='project-pin' AND p.id=i.local
        WHERE i.kind='card' AND i.remote=?1 AND i.local=?2",
            params![row.id, row.local],
            |r| Ok((r.get::<_, i64>(0)?, r.get::<_, bool>(1)?)),
        )
        .optional()?;
    if current != Some((row.pending, row.pinned)) {
        return Ok(());
    }
    if there != row.pinned {
        if !row.initial() {
            return Err(Error::Invalid);
        }
        // Another device has explicitly unpinned an older local pin.
        if direction == Direction::Upload {
            return Ok(());
        }
        Store::authorized(db, "personal")?.project_flag(&row.local, "project-pin", there)?;
    }
    remember(db, &row.local, there)
}

pub(super) async fn transfer(
    a: &Active,
    d: &Device,
    client: &Client,
    index: &Manifest,
    direction: Direction,
    result: &mut Summary,
) -> Result<()> {
    let Some(remote) = &index.card_pins else {
        return Ok(());
    };
    let available = cards(index);
    let pinned = remote.iter().cloned().collect();
    let (changes, downloaded) =
        local(a, move |db| plan(db, &available, &pinned, direction)).await?;
    result.pin_changes += downloaded;
    let mut iter = changes.into_iter();
    loop {
        let batch: Vec<_> = iter.by_ref().take(200).collect();
        if batch.is_empty() {
            break;
        }
        let body = json!({"changes":batch.iter().map(Pin::change).collect::<Vec<_>>()});
        let receipt: Receipt = serde_json::from_value(
            cloud::request(
                client,
                Some(d),
                Method::POST,
                "/sync/card-pins",
                Some(&body),
            )
            .await?,
        )?;
        for row in &batch {
            if !receipt.accepted.contains(&row.id) {
                result.skip(
                    "upload",
                    "card",
                    &row.id,
                    "云端卡片已变化，置顶仍保留在本机",
                );
            }
        }
        result.pin_changes += local(a, move |db| {
            let mut accepted = 0;
            for row in batch {
                if receipt.accepted.contains(&row.id) {
                    acknowledge(db, &row, receipt.card_pins.contains(&row.id), direction)?;
                    accepted += 1;
                }
            }
            Ok(accepted)
        })
        .await?;
    }
    Ok(())
}

pub(super) fn differences(db: &Connection, index: &Manifest) -> Result<usize> {
    let available = cards(index);
    let mut pinned: BTreeSet<_> = index.card_pins.iter().flatten().cloned().collect();
    let mut count = 0;
    for row in rows(db)? {
        if available.contains(&row.id) {
            let there = pinned.remove(&row.id);
            if row.pinned != there || row.pending > 0 {
                count += 1;
            }
        }
    }
    Ok(count + pinned.len())
}

#[cfg(test)]
#[path = "pins_test.rs"]
mod tests;
