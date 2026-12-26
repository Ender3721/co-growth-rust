//! The local heatmap counts saved object revisions, including imported versions.
//! Timestamps are UTC milliseconds, grouped the same way as the shared UI.
use crate::{db::Store, model::*};
use serde_json::{json, Value};

impl Store<'_> {
    pub fn activity(&self) -> Result<Vec<Value>> {
        self.require("home.timeline")?;
        let mut stmt = self.db.prepare(
            "SELECT date(saved/1000,'unixepoch'),count(*) FROM history
             WHERE space=?1 AND saved>=unixepoch('now','start of day','-364 days')*1000
             GROUP BY 1 ORDER BY 1",
        )?;
        let result = stmt
            .query_map([self.space], |row| {
                Ok(json!({"day":row.get::<_,String>(0)?,"count":row.get::<_,u64>(1)?}))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(result)
    }
}
