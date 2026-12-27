//! Check committed receipts and live local objects, not just HTTP success.
//! The report contains counts only; no titles, text or object ids leave SQLite.
use super::*;
use rusqlite::OptionalExtension;
use std::collections::BTreeSet;

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Verification {
    total: usize,
    matched: usize,
    cards: usize,
    graphs: usize,
    canvases: usize,
    stored: usize,
    locked_cards: Option<usize>,
    favorite_differences: usize,
    pinned_cards: Option<usize>,
    pin_differences: Option<usize>,
}

pub(super) fn verify(
    db: &Connection,
    index: &Manifest,
    pending: Vec<(String, String)>,
) -> Result<Verification> {
    let pending: BTreeSet<_> = pending.into_iter().collect();
    let mut result = Verification {
        total: index.items.len(),
        locked_cards: index.privacy.as_ref().map(|p| p.cards.len()),
        ..Default::default()
    };
    let mut receipt=db.prepare_cached(
        "SELECT i.local FROM sync_items i
         WHERE i.kind=?1 AND i.remote=?2 AND i.stamp=?3 AND i.version=?4 AND i.refresh=0
         AND ((i.kind IN ('canvas','graph') AND EXISTS(
           SELECT 1 FROM views v WHERE v.space='personal' AND v.id=i.local AND v.revision=i.clean))
         OR (i.kind<>'canvas' AND EXISTS(
           SELECT 1 FROM objects o WHERE o.space='personal' AND o.id=i.local AND o.archived=0 AND o.redirect IS NULL
           AND ((i.kind='graph' AND o.kind='graph') OR ((i.kind='stored' OR i.kind=o.kind) AND o.revision=i.clean)))))"
    )?;
    for item in &index.items {
        match item.kind.as_str() {
            "card" => result.cards += 1,
            "graph" => result.graphs += 1,
            "canvas" => result.canvases += 1,
            "stored" => result.stored += 1,
            _ => return Err(Error::Invalid),
        }
        let key: Option<String> = receipt
            .query_row(
                rusqlite::params![item.kind, item.id, item.stamp, item.version],
                |r| r.get(0),
            )
            .optional()?;
        if key.is_some_and(|id| !pending.contains(&(item.kind.clone(), id))) {
            result.matched += 1;
        }
    }
    // Favorites have their own acknowledgements, separate from object versions.
    let mut stars: BTreeSet<_> = index.favorites.iter().cloned().collect();
    let mut bound = db.prepare(
        "SELECT b.remote, f.id IS NOT NULL FROM sync_bindings b
         JOIN objects o ON o.space='personal' AND o.id=b.local
         LEFT JOIN favorites f ON f.space=o.space AND f.id=o.id
         WHERE o.archived=0 AND o.redirect IS NULL",
    )?;
    let mut rows = bound.query([])?;
    while let Some(row) = rows.next()? {
        if stars.remove(&row.get::<_, String>(0)?) != row.get::<_, bool>(1)? {
            result.favorite_differences += 1;
        }
    }
    result.favorite_differences += stars.len();
    if let Some(remote) = &index.card_pins {
        result.pinned_cards = Some(remote.len());
        result.pin_differences = Some(pins::differences(db, index)?);
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_op_and_version_drift_are_distinct() {
        let db = crate::db::open(":memory:".as_ref()).unwrap();
        initialize(&db).unwrap();
        let mut list: Manifest = serde_json::from_value(
            json!({"items":[{"kind":"card","id":"mine","version":1,"stamp":"a"}],
            "favorites":[],"privacy":{"cards":["mine"],"objects":[],"graphNodes":[]}}),
        )
        .unwrap();
        let check = |list: &Manifest| verify(&db, list, queue::dirty(&db).unwrap()).unwrap();
        assert_eq!(check(&list).matched, 0);
        let doc=serde_json::from_value(json!({"kind":"card","id":"mine","version":1,"stamp":"a",
            "draft":{"title":"test","nodes":[{"id":"x","type":"note","title":"test","content":"ok","x":0,"y":0}],"edges":[]}})).unwrap();
        import::apply(&db, doc, false).unwrap();
        let result = check(&list);
        assert_eq!(
            (
                result.matched,
                result.total,
                result.cards,
                result.locked_cards
            ),
            (1, 1, 1, Some(1))
        );
        assert_eq!(
            verify(&db, &list, vec![("card".into(), "mine".into())])
                .unwrap()
                .matched,
            0
        );
        list.favorites.push("unknown".into());
        assert_eq!(check(&list).favorite_differences, 1);
        list.items[0].stamp = "b".into();
        assert_eq!(check(&list).matched, 0);
        list.items[0].stamp = "a".into();
        db.execute("UPDATE sync_items SET refresh=1", []).unwrap();
        assert_eq!(check(&list).matched, 0);
    }
}
