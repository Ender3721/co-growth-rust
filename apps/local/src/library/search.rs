//! Search navigation is read-only. In particular, a source knowledge card must
//! never acquire the editing permissions or link actions of a placed copy.
use crate::{db::Store, model::Result, sync};
use serde_json::{json, Value};
use std::collections::BTreeMap;

pub(super) fn attach(s: Store<'_>, items: &mut [Value]) -> Result<()> {
    let ids = items.iter().map(|i| &i["id"]).collect::<Vec<_>>();
    let origins = sync::locations::sources(s, &serde_json::to_string(&ids)?)?;
    // [result id, local object id, exact kind, target id, target node].
    // Direct hits can navigate to every current placement. For imported
    // references only allow the original view AND original node.
    let mut query = ids.iter().map(|id| json!([id, id])).collect::<Vec<_>>();
    query.extend(origins.iter().map(|row| json!(row)));
    let mut statement=s.db.prepare_cached(
        "WITH wanted AS MATERIALIZED (
           SELECT json_extract(value,'$[0]') AS source,json_extract(value,'$[1]') AS obj,
                  json_extract(value,'$[2]') AS kind,json_extract(value,'$[3]') AS target,
                  json_extract(value,'$[4]') AS node FROM json_each(?2)
         )
         SELECT w.source,'canvas' AS dest,r.view AS target,c.title AS title,min(r.node) AS node
         FROM wanted w JOIN refs r ON r.space=?1 AND r.object=w.obj
         JOIN views v ON v.space=r.space AND v.id=r.view
         JOIN objects c ON c.space=v.space AND c.id=v.object AND c.archived=0 AND c.redirect IS NULL
         WHERE w.kind IS NULL OR (w.kind='canvas' AND r.view=w.target AND r.node=w.node)
         GROUP BY w.source,r.view,r.placement
         UNION
         SELECT w.source,'graph',g.id,g.title,n.key
         FROM current_objects g JOIN json_each(g.snapshot,'$.body.nodes') n
         JOIN wanted w ON w.obj=json_extract(n.value,'$.card')
         WHERE g.space=?1 AND g.kind='graph' AND g.archived=0 AND g.redirect IS NULL
           AND (w.kind IS NULL OR (w.kind='graph' AND g.id=w.target AND n.key=w.node))
           AND (w.kind='graph' OR NOT EXISTS(SELECT 1 FROM refs r WHERE r.space=g.space AND r.object=g.id))
         ORDER BY 2,4,3,5")?;
    let mut rows = statement.query([s.space, &serde_json::to_string(&query)?])?;
    let mut map: BTreeMap<String, Vec<Value>> = BTreeMap::new();
    while let Some(row) = rows.next()? {
        let mut target = json!({"kind":row.get::<_,String>(1)?,"id":row.get::<_,String>(2)?,
            "title":row.get::<_,String>(3)?});
        let node: String = row.get(4)?;
        if !node.is_empty() {
            target["node"] = json!(node);
        }
        map.entry(row.get(0)?).or_default().push(target);
    }
    for item in items {
        item["targets"] = json!(map
            .remove(item["id"].as_str().unwrap_or_default())
            .unwrap_or_default());
    }
    Ok(())
}
