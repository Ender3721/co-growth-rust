-- Build a page of identities first. Read the heavy body only for the visible previews.
-- Materialize the narrow keys once. Pin the inner join to this view so
-- SQLite never scans the space's entire history for every project.
WITH catalog AS MATERIALIZED (
  SELECT json_extract(value,'$[0]') AS local_id,json_extract(value,'$[1]') AS section,
         json_extract(value,'$[2]') AS online_time,json_extract(value,'$[3]') AS remote_id
  FROM json_each(?7)
), projects AS MATERIALIZED (
  SELECT o.id, o.title, o.revision, o.born AS created,
         p.id IS NOT NULL AS pinned, f.id IS NOT NULL AS favorite,
         o.saved,c.online_time,c.remote_id,
         CASE WHEN o.kind='canvas' THEN
           (SELECT v.id FROM views v WHERE v.space=o.space AND v.object=o.id
            ORDER BY (v.id=v.object) DESC, v.rowid LIMIT 1) END AS view_id
  FROM timed_objects o
  LEFT JOIN catalog c ON c.local_id=o.id
  LEFT JOIN progress p ON p.space=o.space AND p.kind='project-pin' AND p.id=o.id
  LEFT JOIN progress t ON t.space=o.space AND t.kind='project-removed' AND t.id=o.id
  LEFT JOIN favorites f ON f.space=o.space AND f.id=o.id
  WHERE o.space=?1 AND o.kind=?2 AND o.archived=0 AND o.redirect IS NULL
    AND (t.id IS NOT NULL)=(?3='removed')
    AND (?3!='pinned' OR p.id IS NOT NULL)
    AND (?3!='starred' OR f.id IS NOT NULL)
    AND (?3 NOT IN ('placed','unplaced') OR
         (?3='placed')=EXISTS(SELECT 1 FROM refs r WHERE r.space=o.space AND r.object=o.id))

    AND (?3!='local' OR c.local_id IS NULL)
    AND (?3 NOT IN ('general','summary','build','conversation','document') OR
         ?3=c.section OR (?7 IS NULL AND ?3=CASE WHEN ?2='canvas' THEN 'general' ELSE 'build' END))
    AND (?6 IS NULL OR o.id IN (SELECT value FROM json_each(?6)))
)
