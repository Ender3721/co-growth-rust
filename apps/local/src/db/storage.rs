//! Persist structural edges by placement and version. A previous revision
//! must still render after a graph split, a merge or a local override.
use super::*;
use information_core::placement::Wire;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Serialize, Deserialize)]
struct Layout {
    #[serde(flatten)]
    sheet: Sheet,
    // Canvas edge id -> (placement id, graph revision, graph edge id).
    structure: Index<(Id, u64, Id)>,
}

impl Store<'_> {
    fn pack(&self, mut sheet: Sheet) -> Result<Layout> {
        sheet.check()?;
        let mut graphs = Index::new();
        let mut structure = Index::new();
        for (key, wire) in &sheet.edges {
            let Some(member) = &wire.member else { continue };
            let group = |id: &str| sheet.pins.get(id)?.group.as_ref();
            let (Some(a), Some(b)) = (group(&wire.edge.source), group(&wire.edge.target)) else {
                continue;
            };
            if a.graph != b.graph || a.placement != b.placement {
                continue;
            }
            if !graphs.contains_key(&a.graph) {
                let (version, body): (u64, String) = self
                    .db
                    .prepare_cached(
                        "SELECT revision,json_extract(snapshot,'$.body') FROM current_objects
                     WHERE space=? AND id=? AND kind='graph'",
                    )?
                    .query_row([self.space, &a.graph], |r| Ok((r.get(0)?, r.get(1)?)))?;
                let graph: Graph = serde_json::from_str(&body)?;
                graphs.insert(a.graph.clone(), (version, graph));
            }
            let (version, graph) = &graphs[&a.graph];
            // Keep distinct local overrides and unmatched historical wires intact.
            if graph.edges.get(member).is_some_and(|w| {
                w.source == a.member
                    && w.target == b.member
                    && w.label == wire.edge.label
                    && w.description == wire.edge.description
                    && w.directed == wire.edge.directed
            }) {
                structure.insert(key.clone(), (a.placement.clone(), *version, member.clone()));
            }
        }
        sheet.edges.retain(|key, _| !structure.contains_key(key));
        Ok(Layout { sheet, structure })
    }

    fn unpack(&self, layout: Layout) -> Result<Sheet> {
        let Layout {
            mut sheet,
            structure,
        } = layout;
        let mut graphs = BTreeMap::new();
        let mut members = BTreeMap::new();
        for (key, pin) in &sheet.pins {
            let Some(g) = &pin.group else { continue };
            let (id, nodes) = members
                .entry(&g.placement)
                .or_insert((&g.graph, BTreeMap::new()));
            if *id != &g.graph || nodes.insert(&g.member, key).is_some() {
                return Err(Error::Invalid);
            }
        }
        for (key, (placement, version, member)) in structure {
            let &(graph, ref nodes) = members.get(&placement).ok_or(Error::Missing)?;
            let addr = (graph, version);
            if let std::collections::btree_map::Entry::Vacant(entry) = graphs.entry(addr) {
                let data:String=self.db.prepare_cached(
                    "SELECT json_extract(snapshot,'$.body') FROM history WHERE space=? AND id=? AND revision=?")?
                    .query_row(params![self.space,graph,version],|row|row.get(0))?;
                entry.insert(serde_json::from_str::<Graph>(&data)?);
            }
            let mut edge = graphs[&addr]
                .edges
                .get(&member)
                .ok_or(Error::Missing)?
                .clone();
            edge.source = (*nodes.get(&edge.source).ok_or(Error::Missing)?).clone();
            edge.target = (*nodes.get(&edge.target).ok_or(Error::Missing)?).clone();
            if sheet
                .edges
                .insert(
                    key,
                    Wire {
                        edge,
                        member: Some(member),
                    },
                )
                .is_some()
            {
                return Err(Error::Invalid);
            }
        }
        sheet.check()?;
        Ok(sheet)
    }

    pub(super) fn encode_object(&self, obj: &Object) -> Result<String> {
        if obj.kind != "canvas" {
            return Ok(serde_json::to_string(obj)?);
        }
        let mut saved = obj.clone();
        saved.body = serde_json::to_value(self.pack(obj.sheet()?)?)?;
        Ok(serde_json::to_string(&saved)?)
    }
    pub(crate) fn decode_object(&self, raw: &str) -> Result<Object> {
        let mut obj: Object = serde_json::from_str(raw)?;
        if obj.kind == "canvas" {
            obj.body = serde_json::to_value(self.unpack(serde_json::from_value(obj.body)?)?)?;
        }
        Ok(obj)
    }
    pub(super) fn encode_view(&self, canvas: &str, sheet: &Sheet) -> Result<(String, Option<u64>)> {
        let (version,layout):(u64,String)=self.db.prepare_cached(
            "SELECT revision,json_extract(snapshot,'$.body') FROM current_objects WHERE space=? AND id=? AND kind='canvas'")?
            .query_row([self.space,canvas],|r|Ok((r.get(0)?,r.get(1)?)))?;
        if self.decode_layout(&layout)? == *sheet {
            Ok((String::new(), Some(version)))
        } else {
            Ok((serde_json::to_string(&self.pack(sheet.clone())?)?, None))
        }
    }
    pub(crate) fn decode_layout(&self, raw: &str) -> Result<Sheet> {
        self.unpack(serde_json::from_str(raw)?)
    }
}
