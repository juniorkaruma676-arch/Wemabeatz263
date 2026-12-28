CREATE TABLE IF NOT EXISTS d1_schema_migrations (
  version TEXT PRIMARY KEY NOT NULL,
  migration_name TEXT NOT NULL,
  applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS d1_schema_migrations_applied_idx ON d1_schema_migrations(applied_at);
INSERT OR IGNORE INTO d1_schema_migrations(version,migration_name) VALUES
 ('0001','wemabeatz_auth'),
 ('0002','d1_auth_orders_storage'),
 ('0003','d1_media_and_commerce');
