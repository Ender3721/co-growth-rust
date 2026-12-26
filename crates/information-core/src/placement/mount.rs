//! Mount or replace a graph. A changed binding keeps its local override,
//! physical node IDs and external wire endpoints when the member survives.
use super::*;
#[allow(clippy::too_many_arguments)]
pub fn mount(
    id: &mut impl FnMut() -> Id,
    sheet: &mut Sheet,
    object: &str,
    graph: Graph,
    placement: &str,
    x: f64,
    y: f64,
    old: Vec<Id>,
) -> Result<Id> {
    let mut map = Index::new();
    let mut existing = Index::new();
    let mut prior_edges = Index::new();
    let keys: Keys = old.into_iter().collect();
    for key in &keys {
        let p = sheet.pins.remove(key).ok_or(Error::Invalid)?;
        existing.insert(
            p.group.as_ref().ok_or(Error::Invalid)?.member.clone(),
            (key.clone(), p),
        );
    }
    sheet.edges.retain(|key, w| {
        if let Some(edge) = &w.member {
            if keys.contains(&w.edge.source) {
                prior_edges.insert(edge.clone(), key.clone());
                return false;
            }
        }
        true
    });
    for (member, m) in graph.nodes {
        let (node, mut pin) = if let Some((key, pin)) = existing.remove(&member) {
            (key, pin)
        } else {
            (
                id(),
                Pin {
                    card: m.card,
                    added: m.added,
                    x,
                    y,
                    group: None,
                    attributes: Fields::new(),
                },
            )
        };
        pin.group = Some(Use {
            placement: placement.into(),
            graph: object.into(),
            member: member.clone(),
        });
        pin.x = x + m.x;
        pin.y = y + m.y;
        map.insert(member, node.clone());
        sheet.pins.insert(node, pin);
    }
    sheet.edges.retain(|_, w| {
        [&w.edge.source, &w.edge.target]
            .iter()
            .all(|k| sheet.pins.contains_key(*k) || sheet.drawings.contains_key(*k))
    });
    for (member, mut e) in graph.edges {
        e.source = map.get(&e.source).ok_or(Error::Invalid)?.clone();
        e.target = map.get(&e.target).ok_or(Error::Invalid)?.clone();
        sheet.edges.insert(
            prior_edges.remove(&member).unwrap_or_else(&mut *id),
            Wire {
                edge: e,
                member: Some(member),
            },
        );
    }
    sheet.clear_missing_parents();
    sheet.check()?;
    map.remove(&graph.anchor).ok_or(Error::Invalid)
}
