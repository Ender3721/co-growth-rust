use super::*;
use crate::runtime::Audience;

fn fixture() -> (Connection, String, Manifest) {
    let db = crate::db::open(":memory:".as_ref()).unwrap();
    initialize(&db).unwrap();
    let store = Store::authorized(&db, "personal").unwrap();
    let key = store.new_card("same", "content").unwrap()["object"]
        .as_str()
        .unwrap()
        .to_string();
    let list: Manifest = serde_json::from_value(json!({
        "items":[{"kind":"card","id":"remote","version":1,"stamp":"a"}],
        "favorites":[],"cardPins":["remote"]}))
    .unwrap();
    queue::note(&db, &list.items[0], &key, 1, false).unwrap();
    (db, key, list)
}

fn reconcile(db: &Connection, list: &Manifest, direction: Direction) -> (Vec<Pin>, usize) {
    let pinned = list.card_pins.clone().unwrap().into_iter().collect();
    plan(db, &cards(list), &pinned, direction).unwrap()
}

#[test]
fn pins_follow_server_card_identity_in_both_directions() {
    let (db, key, mut list) = fixture();
    let store = Store::authorized(&db, "personal")
        .unwrap()
        .for_session(Audience::Personal);
    let other = store.new_card("same", "content").unwrap();
    let other = other["object"].as_str().unwrap();
    assert_ne!(key, other);
    assert_eq!(differences(&db, &list).unwrap(), 1);
    assert_eq!(reconcile(&db, &list, Direction::Upload).1, 0);
    assert!(!rows(&db).unwrap()[0].pinned);
    assert_eq!(reconcile(&db, &list, Direction::Both).1, 1);
    assert_eq!(differences(&db, &list).unwrap(), 0);
    assert_eq!(
        db.query_row(
            "SELECT id FROM progress WHERE kind='project-pin'",
            [],
            |r| r.get::<_, String>(0)
        )
        .unwrap(),
        key
    );
    assert_eq!(store.get(&key).unwrap().version, 1);
    assert!(queue::dirty(&db).unwrap().is_empty());
    assert_eq!(reconcile(&db, &list, Direction::Both).1, 0);
    store.project_flag(other, "project-pin", true).unwrap();
    list.card_pins = Some(vec![]);
    let (send, count) = reconcile(&db, &list, Direction::Download);
    assert!(send.is_empty());
    assert_eq!(count, 1);
    assert_eq!(
        db.query_row(
            "SELECT id FROM progress WHERE kind='project-pin'",
            [],
            |r| r.get::<_, String>(0)
        )
        .unwrap(),
        other
    );
    assert_eq!(differences(&db, &list).unwrap(), 0);
    list.card_pins = Some(vec!["unrelated".into()]);
    assert!(validate(&list).is_err());
    list.card_pins = None;
    assert!(validate(&list).is_ok());
}

#[test]
fn newer_offline_click_survives_download_and_late_receipt() {
    let (db, key, mut list) = fixture();
    let store = Store::authorized(&db, "personal")
        .unwrap()
        .for_session(Audience::Personal);
    reconcile(&db, &list, Direction::Both);
    store.project_flag(&key, "project-pin", false).unwrap();
    assert!(reconcile(&db, &list, Direction::Download).0.is_empty());
    assert!(!rows(&db).unwrap()[0].pinned);
    let (first, _) = reconcile(&db, &list, Direction::Both);
    assert_eq!(first[0].change(), json!({"id":"remote","pinned":false}));
    store.project_flag(&key, "project-pin", true).unwrap();
    acknowledge(&db, &first[0], false, Direction::Both).unwrap();
    assert!(rows(&db).unwrap()[0].pinned);
    assert_eq!(differences(&db, &list).unwrap(), 1);
    list.card_pins = Some(vec![]);
    let (last, _) = reconcile(&db, &list, Direction::Both);
    assert_eq!(last[0].change(), json!({"id":"remote","pinned":true}));
    acknowledge(&db, &last[0], true, Direction::Both).unwrap();
    list.card_pins = Some(vec!["remote".into()]);
    assert_eq!(differences(&db, &list).unwrap(), 0);
    assert!(reconcile(&db, &list, Direction::Both).0.is_empty());
}

#[test]
fn legacy_pin_import_respects_explicit_cloud_unpin() {
    let (db, key, mut list) = fixture();
    let store = Store::authorized(&db, "personal").unwrap();
    store.project_flag(&key, "project-pin", true).unwrap();
    list.card_pins = Some(vec![]);
    let (first, _) = reconcile(&db, &list, Direction::Both);
    assert_eq!(
        first[0].change(),
        json!({"id":"remote","pinned":true,"initial":true})
    );
    acknowledge(&db, &first[0], false, Direction::Both).unwrap();
    assert_eq!(differences(&db, &list).unwrap(), 0);
    assert!(reconcile(&db, &list, Direction::Both).0.is_empty());
    assert!(!rows(&db).unwrap()[0].pinned);
}
