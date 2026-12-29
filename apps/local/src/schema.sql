CREATE TABLE IF NOT EXISTS spaces(
 id TEXT PRIMARY KEY, title TEXT NOT NULL, owner TEXT NOT NULL, settings TEXT NOT NULL DEFAULT '{}'
);
INSERT OR IGNORE INTO spaces(id,title,owner) VALUES ('personal','个人空间','device');

CREATE TABLE IF NOT EXISTS objects(
 space TEXT NOT NULL REFERENCES spaces(id), id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('card','graph','canvas')),
 title TEXT NOT NULL, revision INTEGER NOT NULL, created INTEGER NOT NULL, parent TEXT, reason TEXT,
 redirect TEXT, archived INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(space,id), FOREIGN KEY(space,redirect) REFERENCES objects(space,id)
);
CREATE INDEX IF NOT EXISTS object_kinds ON objects(space,kind,created,id);
CREATE INDEX IF NOT EXISTS object_variants ON objects(space,parent);
CREATE TABLE IF NOT EXISTS history(
 space TEXT NOT NULL,id TEXT NOT NULL, revision INTEGER NOT NULL,saved INTEGER NOT NULL,snapshot TEXT NOT NULL,
 PRIMARY KEY(space,id,revision), FOREIGN KEY(space,id) REFERENCES objects(space,id)
);
CREATE INDEX IF NOT EXISTS history_saved ON history(space,id,saved);
-- A version, including the current one, owns its payload exactly once.
CREATE VIEW IF NOT EXISTS current_objects AS
 SELECT o.*,h.snapshot FROM objects o JOIN history h
 ON h.space=o.space AND h.id=o.id AND h.revision=o.revision;
CREATE TABLE IF NOT EXISTS favorites(
 space TEXT NOT NULL,id TEXT NOT NULL, PRIMARY KEY(space,id), FOREIGN KEY(space,id) REFERENCES objects(space,id)
);
CREATE TABLE IF NOT EXISTS views(
 space TEXT NOT NULL,id TEXT NOT NULL,object TEXT NOT NULL,revision INTEGER NOT NULL,layout TEXT NOT NULL,
 base_revision INTEGER,
 PRIMARY KEY(space,id),FOREIGN KEY(space,object) REFERENCES objects(space,id),
 FOREIGN KEY(space,object,base_revision) REFERENCES history(space,id,revision)
);
CREATE INDEX IF NOT EXISTS view_objects ON views(space,object);
-- A view may be read in the same transaction after its canvas changed. Pin
-- the exact revision so a concurrent layout update cannot change the input.
CREATE VIEW IF NOT EXISTS view_layouts AS
 SELECT v.space,v.id,v.object,v.revision,CASE WHEN v.base_revision IS NULL THEN v.layout
 ELSE json_extract(h.snapshot,'$.body') END AS layout
 FROM views v LEFT JOIN history h
 ON h.space=v.space AND h.id=v.object AND h.revision=v.base_revision;
CREATE TABLE IF NOT EXISTS refs(
 space TEXT NOT NULL, view TEXT NOT NULL,object TEXT NOT NULL,placement TEXT NOT NULL,node TEXT NOT NULL,
 PRIMARY KEY(space,view,object,placement,node), FOREIGN KEY(space,view) REFERENCES views(space,id) ON DELETE CASCADE,
 FOREIGN KEY(space,object) REFERENCES objects(space,id)
);
CREATE INDEX IF NOT EXISTS locations ON refs(space,object,view,placement);
-- Message text lives only on its editable canvas card. Keep a compact cursor
-- for readers, independent of the delivery receipt and of other views.
CREATE TABLE IF NOT EXISTS canvas_messages(
 space TEXT NOT NULL, view TEXT NOT NULL, seq INTEGER NOT NULL, node TEXT NOT NULL, card TEXT NOT NULL,
 sender TEXT NOT NULL, recipient TEXT, kind TEXT NOT NULL, parent TEXT, sent INTEGER NOT NULL,
 PRIMARY KEY(space,view,seq), FOREIGN KEY(space,view) REFERENCES views(space,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS receipts(
 space TEXT NOT NULL REFERENCES spaces(id),id TEXT NOT NULL,digest TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(space,id)
);
CREATE TABLE IF NOT EXISTS runtime_settings(
 scope TEXT PRIMARY KEY, revision INTEGER NOT NULL, current TEXT NOT NULL, previous TEXT
);
CREATE TABLE IF NOT EXISTS progress(
 space TEXT NOT NULL REFERENCES spaces(id), kind TEXT NOT NULL, id TEXT NOT NULL,
 version INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(space,kind,id)
);
-- Bindings stay in their owner's library, never in the document or its shared device index.
CREATE TABLE IF NOT EXISTS file_links(
 owner TEXT NOT NULL, document TEXT NOT NULL, destination TEXT NOT NULL,
 target TEXT NOT NULL, version INTEGER NOT NULL, synced TEXT NOT NULL,
 PRIMARY KEY(owner,document)
);
-- Only the current account (or guest) can see short preview labels. The
-- shared local_files catalogue remains free of node names and card bodies.
CREATE TABLE IF NOT EXISTS file_preview_titles(
 viewer TEXT NOT NULL, file_key TEXT NOT NULL, saved_revision TEXT NOT NULL, labels TEXT NOT NULL,
 PRIMARY KEY(viewer,file_key)
);
-- File-only metadata and opaque attachment parts belong to an authorized
-- canvas, never to the device-wide recent file catalogue.
CREATE TABLE IF NOT EXISTS graph_documents(
 space TEXT NOT NULL, view TEXT NOT NULL, manifest TEXT NOT NULL, dirty INTEGER NOT NULL,
 PRIMARY KEY(space,view), FOREIGN KEY(space,view) REFERENCES views(space,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS graph_parts(
 space TEXT NOT NULL, view TEXT NOT NULL, digest TEXT NOT NULL, data BLOB NOT NULL, confirmed INTEGER NOT NULL,
 PRIMARY KEY(space,view,digest), FOREIGN KEY(space,view) REFERENCES graph_documents(space,view) ON DELETE CASCADE
);
PRAGMA user_version=5;
