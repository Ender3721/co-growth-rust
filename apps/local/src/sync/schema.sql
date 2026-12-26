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

CREATE INDEX IF NOT EXISTS sync_local_bindings ON sync_bindings(local);
