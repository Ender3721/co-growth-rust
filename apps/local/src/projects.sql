, page AS (
  SELECT id, title, revision, pinned, favorite, view_id, created, remote_id,
    CASE WHEN online_time>0 THEN online_time WHEN view_id IS NULL THEN saved ELSE
      max(saved,coalesce((SELECT max(h.saved) FROM refs r
        CROSS JOIN timed_objects h ON h.space=r.space AND h.id=r.object
        WHERE r.space=?1 AND r.view=projects.view_id),0)) END AS updated
  FROM projects
  ORDER BY pinned DESC,updated DESC,remote_id DESC,created DESC,id LIMIT ?4 OFFSET ?5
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
ORDER BY p.pinned DESC,p.updated DESC,p.remote_id DESC,p.created DESC,p.id;
