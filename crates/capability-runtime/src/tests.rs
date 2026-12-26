use super::*;
fn port() -> Protocol {
    Protocol::new("action", 1, "Selection", "Draft")
}
fn fixture() -> Catalog {
    let mut g = Catalog::default();
    for id in ["root", "list", "practice", "recommend", "local", "hosted"] {
        g.register(Module {
            id: id.into(),
            name: id.into(),
            scope: "study".into(),
            task: "open".into(),
            entry: "src/lib.rs".into(),
            layer: match id {
                "root" => Layer::Core,
                "recommend" => Layer::Extension,
                _ => Layer::Base,
            },
            start: true,
            owns: String::new(),
            verify: String::new(),
            location: "local".into(),
            outbound: vec![],
            areas: vec![],
            fallback: String::new(),
            offers: vec![port()],
        })
        .unwrap();
    }
    for (consumer, provider, min, max) in [
        ("list", "local", 0, 2),
        ("practice", "local", 1, 1),
        ("recommend", "practice", 1, 1),
        ("local", "root", 1, 1),
    ] {
        g.require(Slot {
            id: consumer.into(),
            consumer: consumer.into(),
            name: consumer.into(),
            min,
            max,
            defaults: vec![provider.into()],
            protocol: port(),
        })
        .unwrap();
    }
    g
}
fn owner() -> Authority {
    Authority { device: true }
}
#[test]
fn lifecycle_only_stops_required_consumers() {
    let g = fixture();
    let c = g.defaults();
    let before = g.resolve(&c).unwrap();
    let off = g
        .edit(&c, owner(), &Change::Disable { id: "local".into() })
        .unwrap();
    let after = g.resolve(&off).unwrap();
    assert_eq!(
        before.delta(&after).stopped,
        Set::from(["practice".into(), "recommend".into(), "local".into()])
    );
    assert!(after.active.contains("list"));
    assert_eq!(off.links, c.links);
    assert!(after
        .gaps
        .iter()
        .any(|g| g.slot == "practice" && g.alternatives.contains(&"hosted".into())));
    let other = g
        .edit(
            &off,
            owner(),
            &Change::Connect {
                slot: "practice".into(),
                id: "hosted".into(),
            },
        )
        .unwrap();
    assert!(g.resolve(&other).unwrap().active.contains("recommend"));
    let removed = g
        .edit(&other, owner(), &Change::Uninstall { id: "local".into() })
        .unwrap();
    let readded = g
        .edit(&removed, owner(), &Change::Install { id: "local".into() })
        .unwrap();
    assert!(!readded.links.contains_key("local"));
    assert_eq!(
        g.resolve(&readded).unwrap().provider("practice"),
        Some("hosted")
    );
}
#[test]
fn rejects_invalid_contracts_cycles_permission_and_counts() {
    let mut g = fixture();
    let c = g.defaults();
    let connect = |slot: &str, id: &str| Change::Connect {
        slot: slot.into(),
        id: id.into(),
    };
    let visitor = Authority { device: false };
    assert!(g.edit(&c, visitor, &connect("list", "hosted")).is_err());
    assert!(g.edit(&c, owner(), &connect("local", "recommend")).is_err());
    assert!(g
        .edit(&c, owner(), &Change::Uninstall { id: "root".into() })
        .is_err());
    assert!(g.resolve(&c).unwrap().active.contains("recommend"));
    let double = g.edit(&c, owner(), &connect("list", "hosted")).unwrap();
    assert!(g.edit(&double, owner(), &connect("list", "root")).is_err());
    for invalid in [
        Protocol::new("action", 2, "Selection", "Draft"),
        Protocol::new("action", 1, "Card", "Draft"),
        Protocol::new("action", 1, "Selection", "Saved"),
    ] {
        g.modules.get_mut("hosted").unwrap().offers = vec![invalid];
        assert!(g.edit(&c, owner(), &connect("practice", "hosted")).is_err());
    }
}
