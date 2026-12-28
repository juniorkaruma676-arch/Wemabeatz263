-- D1 administrator inventory and collaboration records.
ALTER TABLE beats ADD COLUMN is_featured INTEGER NOT NULL DEFAULT 0 CHECK (is_featured IN (0, 1));

CREATE TABLE IF NOT EXISTS collaboration_requests (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  country TEXT,
  request_type TEXT NOT NULL,
  details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','reviewing','responded','closed')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS collaboration_requests_created_idx ON collaboration_requests(created_at DESC);
CREATE INDEX IF NOT EXISTS collaboration_requests_status_idx ON collaboration_requests(status,created_at DESC);
