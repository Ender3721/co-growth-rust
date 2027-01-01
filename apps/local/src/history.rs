use crate::{db::Store, model::*};
use rusqlite::params;
use serde_json::{json, Value};
impl Store<'_> {
    pub fn history(&self, key: &str, rev: Option<u64>) -> Result<Value> {
        let obj = self.resolve(key)?;
        if obj.kind == "card" && crate::sync::privacy::view_protected(*self, &obj.id)? {
            return Err(Error::Rule("请先解除强隐私锁，再查看或恢复历史版本。"));
        }
        if let Some(rev) = rev {
            let body: String = self.db.query_row(
                "SELECT snapshot FROM history WHERE space=?1 AND id=?2 AND revision=?3",
                params![self.space, obj.id, rev],
                |r| r.get(0),
            )?;
            return Ok(serde_json::to_value(self.decode_object(&body)?)?);
        }
        let mut stmt = self.db.prepare(
            "SELECT revision,saved,json_extract(snapshot,'$.title') FROM history
            WHERE space=?1 AND id=?2 ORDER BY revision DESC LIMIT 100",
        )?;
        let rows = stmt
            .query_map([self.space, &obj.id], |r| {
                Ok(
                    json!({"version":r.get::<_,u64>(0)?,"saved":r.get::<_,u64>(1)?,
            "title":r.get::<_,String>(2)?}),
                )
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(json!(rows))
    }
    pub fn restore_copy(&self, key: &str, version: u64) -> Result<Value> {
        let source: Object = serde_json::from_value(self.history(key, Some(version))?)?;
        let mut copy = source.fork("history");
        copy.title = format!("{} · v{}", source.title, version);
        self.put(&copy)?;
        Ok(json!({"object":copy.id}))
    }
}
