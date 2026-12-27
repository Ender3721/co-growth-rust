-- Build a page of identities first. Read the heavy body only for the visible previews.
-- Materialize the narrow keys once. Pin the inner join to this view so
-- SQLite never scans the space's entire history for every project.
WITH projects AS MATERIALIZED (
  SELECT o.id, o.title, o.revision, o.created,
         p.id IS NOT NULL AS pinned, f.id IS NOT NULL AS favorite,
         COALESCE((SELECT max(h.saved) FROM history h WHERE h.space=o.space AND h.id=o.id),o.created) AS saved,
         CASE WHEN o.kind='canvas' THEN
           (SELECT v.id FROM views v WHERE v.space=o.space AND v.object=o.id
            ORDER BY (v.id=v.object) DESC, v.rowid LIMIT 1) END AS view_id
  FROM objects o
  LEFT JOIN progress p ON p.space=o.space AND p.kind='project-pin' AND p.id=o.id
  LEFT JOIN progress t ON t.space=o.space AND t.kind='project-removed' AND t.id=o.id
  LEFT JOIN favorites f ON f.space=o.space AND f.id=o.id
  WHERE o.space=?1 AND o.kind=?2 AND o.archived=0 AND o.redirect IS NULL
    AND (t.id IS NOT NULL)=(?3='removed')
    AND (?3!='pinned' OR p.id IS NOT NULL)
    AND (?3!='starred' OR f.id IS NOT NULL)
    AND (?3 NOT IN ('placed','unplaced') OR
         (?3='placed')=EXISTS(SELECT 1 FROM refs r WHERE r.space=o.space AND r.object=o.id))
), page AS (
  SELECT id, title, revision, pinned, favorite, view_id, created,
    CASE WHEN view_id IS NULL THEN saved ELSE
      max(saved,coalesce((SELECT max(h.saved) FROM refs r
        CROSS JOIN history h ON h.space=r.space AND h.id=r.object
        WHERE r.space=?1 AND r.view=projects.view_id),0)) END AS updated
  FROM projects
  ORDER BY pinned DESC,updated DESC,created DESC,id LIMIT ?4 OFFSET ?5
)
SELECT p.id,p.title,p.revision,p.pinned,p.favorite,
       (SELECT count(*) FROM (SELECT 1 FROM refs r WHERE r.space=?1 AND r.object=p.id
          GROUP BY r.view,r.placement)) AS locations,p.view_id,p.updated,
       CASE WHEN ?2='card' THEN substr(json_extract(o.snapshot,'$.body.content'),1,280)
            WHEN ?2='canvas' AND v.id IS NOT NULL THEN v.layout
            ELSE json_extract(o.snapshot,'$.body') END AS body,
       totals.n,
       -- Keep image bytes and URLs out of the page. A visible cover can use the
       -- existing, space-authorized document read if an image is stored here.
       CASE WHEN ?2='card' THEN (
         SELECT json_object('name',substr(coalesce(json_extract(m.value,'$.title'),''),1,96),
                            'embedded',coalesce(json_extract(m.value,'$.url') LIKE 'data:image/%',0))
         FROM json_each(o.snapshot,'$.body.media') m
         WHERE m.type='object' AND json_extract(m.value,'$.kind')='image'
         ORDER BY coalesce(json_extract(m.value,'$.url') LIKE 'data:image/%',0) DESC, m.key
         LIMIT 1
       ) END AS image
FROM (SELECT count(*) AS n FROM projects) totals
LEFT JOIN page p ON 1=1
LEFT JOIN history o ON o.space=?1 AND o.id=p.id AND o.revision=p.revision
LEFT JOIN view_layouts v ON v.space=?1 AND v.id=p.view_id
ORDER BY p.pinned DESC,p.updated DESC,p.created DESC,p.id;
