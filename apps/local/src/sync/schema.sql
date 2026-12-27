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
-- Opening an older standalone project must not scan all saved operations.
CREATE INDEX IF NOT EXISTS sync_creation_receipt ON receipts(space,json_extract(result,'$.object'))
 WHERE json_extract(result,'$.version')=1 AND json_extract(result,'$.view') IS NULL;
