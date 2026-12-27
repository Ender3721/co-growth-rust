CREATE TABLE IF NOT EXISTS spaces(
 id TEXT PRIMARY KEY, title TEXT NOT NULL, owner TEXT NOT NULL, settings TEXT NOT NULL DEFAULT '{}'
);
INSERT OR IGNORE INTO spaces(id,title,owner) VALUES ('personal','个人空间','device');

CREATE TABLE IF NOT EXISTS objects(
 space TEXT NOT NULL REFERENCES spaces(id), id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('card','graph','canvas')),
 title TEXT NOT NULL, revision INTEGER NOT NULL, created INTEGER NOT NULL, parent TEXT, reason TEXT,
 snapshot TEXT NOT NULL, redirect TEXT, archived INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(space,id), FOREIGN KEY(space,redirect) REFERENCES objects(space,id)
);
CREATE INDEX IF NOT EXISTS object_kinds ON objects(space,kind,created,id);
CREATE INDEX IF NOT EXISTS object_variants ON objects(space,parent);
CREATE TABLE IF NOT EXISTS history(
 space TEXT NOT NULL,id TEXT NOT NULL, revision INTEGER NOT NULL,saved INTEGER NOT NULL,snapshot TEXT NOT NULL,
 PRIMARY KEY(space,id,revision), FOREIGN KEY(space,id) REFERENCES objects(space,id)
);
CREATE INDEX IF NOT EXISTS history_saved ON history(space,id,saved);
CREATE TABLE IF NOT EXISTS favorites(
 space TEXT NOT NULL,id TEXT NOT NULL, PRIMARY KEY(space,id), FOREIGN KEY(space,id) REFERENCES objects(space,id)
);
CREATE TABLE IF NOT EXISTS views(
 space TEXT NOT NULL,id TEXT NOT NULL,object TEXT NOT NULL,revision INTEGER NOT NULL,layout TEXT NOT NULL,
 PRIMARY KEY(space,id),FOREIGN KEY(space,object) REFERENCES objects(space,id)
);
CREATE INDEX IF NOT EXISTS view_objects ON views(space,object);
CREATE TABLE IF NOT EXISTS refs(
 space TEXT NOT NULL, view TEXT NOT NULL,object TEXT NOT NULL,placement TEXT NOT NULL,node TEXT NOT NULL,
 PRIMARY KEY(space,view,object,placement,node), FOREIGN KEY(space,view) REFERENCES views(space,id) ON DELETE CASCADE,
 FOREIGN KEY(space,object) REFERENCES objects(space,id)
);
CREATE INDEX IF NOT EXISTS locations ON refs(space,object,view,placement);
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
PRAGMA user_version=4;
