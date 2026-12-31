-- Media reuse is relative to a confirmed view and the same remote stamp.
CREATE TABLE IF NOT EXISTS sync_media(
 view TEXT PRIMARY KEY, stamp TEXT NOT NULL, hashes TEXT NOT NULL
);
-- Only present in an authenticated profile's private SQLite file.
CREATE TABLE IF NOT EXISTS sync_items(
 kind TEXT NOT NULL, remote TEXT NOT NULL, local TEXT NOT NULL,
 stamp TEXT NOT NULL, version INTEGER NOT NULL, clean INTEGER NOT NULL,
 refresh INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(kind,remote),UNIQUE(kind,local)
);
CREATE TABLE IF NOT EXISTS sync_writes(
 kind TEXT NOT NULL,local TEXT NOT NULL,revision INTEGER NOT NULL,body TEXT NOT NULL,
 PRIMARY KEY(kind,local)
);
CREATE TABLE IF NOT EXISTS sync_bindings(
 remote TEXT PRIMARY KEY,local TEXT NOT NULL,star INTEGER
);
CREATE TABLE IF NOT EXISTS sync_copies(
 local TEXT PRIMARY KEY,source TEXT NOT NULL,reason TEXT NOT NULL
);
-- An empty array is a real dashboard, distinct from an older server with no counts.
CREATE TABLE IF NOT EXISTS sync_activity(
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),days TEXT NOT NULL
);

-- Explicit personal-library creations, opt-ins and standalone graph downloads.
-- Canvas-generated members and local conflict copies are not independent uploads.
CREATE TABLE IF NOT EXISTS sync_projects(
 kind TEXT NOT NULL CHECK(kind IN ('card','graph')),local TEXT PRIMARY KEY
);
CREATE INDEX IF NOT EXISTS sync_local_bindings ON sync_bindings(local);
CREATE INDEX IF NOT EXISTS sync_local_items ON sync_items(local);
-- Display metadata only. It never changes a saved revision or grants consent.
CREATE TABLE IF NOT EXISTS sync_privacy(
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), labels TEXT NOT NULL
);
-- A missing baseline denotes a pin created by an older local version.
-- A pending click survives a lost server reply, including a later unpin.
CREATE TABLE IF NOT EXISTS sync_card_pins(
 local TEXT PRIMARY KEY, baseline INTEGER, pending INTEGER NOT NULL DEFAULT 0
);
-- Optional owner-only navigation index. Never a source of editable references.
CREATE TABLE IF NOT EXISTS sync_card_locations(
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), entries TEXT NOT NULL
);
-- Read-only display information belonging to this personal account only.
CREATE TABLE IF NOT EXISTS sync_card_library(
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), data TEXT NOT NULL
);
-- Opening an older standalone project must not scan all saved operations.
CREATE INDEX IF NOT EXISTS sync_creation_receipt ON receipts(space,json_extract(result,'$.object'))
 WHERE json_extract(result,'$.version')=1 AND json_extract(result,'$.view') IS NULL;
-- The object version on the service is independent of its local revisions.
CREATE TABLE IF NOT EXISTS sync_object_versions(
 remote TEXT PRIMARY KEY, version INTEGER NOT NULL
);
-- Only confirmed local placement changes. A failed write keeps them until
-- the exact revision has been acknowledged or a conflict copy is preserved.
CREATE TABLE IF NOT EXISTS sync_scope_changes(
 view TEXT NOT NULL, revision INTEGER NOT NULL, layer TEXT NOT NULL,
 slot TEXT NOT NULL, node TEXT, mode TEXT NOT NULL,
 previous TEXT NOT NULL, target TEXT NOT NULL, parent_version INTEGER,
 PRIMARY KEY(view,revision)
);

-- A date describes a confirmed version, never an import or favorite event.
CREATE TABLE IF NOT EXISTS sync_object_dates(
 local TEXT PRIMARY KEY, kind TEXT NOT NULL, remote TEXT NOT NULL,
 version INTEGER NOT NULL, revision INTEGER NOT NULL,
 created INTEGER NOT NULL, modified INTEGER NOT NULL
);

-- Per-account, one-time metadata backfills. Never a content revision.
CREATE TABLE IF NOT EXISTS sync_repairs(name TEXT PRIMARY KEY);
