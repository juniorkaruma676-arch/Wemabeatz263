-- WEMABEATZ D1 media associations and commerce sequencing.
ALTER TABLE orders ADD COLUMN approval_nonce TEXT;
ALTER TABLE media_uploads ADD COLUMN beat_id TEXT;
ALTER TABLE media_uploads ADD COLUMN media_type TEXT;

CREATE TABLE IF NOT EXISTS beat_media (
  id TEXT PRIMARY KEY NOT NULL,
  beat_id TEXT NOT NULL REFERENCES beats(id) ON DELETE CASCADE,
  media_type TEXT NOT NULL CHECK (media_type IN ('mp3', 'wav', 'stems', 'cover', 'preview')),
  object_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(beat_id, media_type)
);
CREATE INDEX IF NOT EXISTS beat_media_beat_idx ON beat_media(beat_id);

CREATE TABLE IF NOT EXISTS order_item_media (
  order_item_id TEXT NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  media_type TEXT NOT NULL CHECK (media_type IN ('mp3', 'wav', 'stems')),
  object_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY(order_item_id, media_type)
);

CREATE TABLE IF NOT EXISTS document_sequences (
  document_type TEXT NOT NULL CHECK (document_type IN ('receipt', 'licence')),
  document_year INTEGER NOT NULL,
  last_value INTEGER NOT NULL DEFAULT 0 CHECK (last_value >= 0),
  PRIMARY KEY(document_type, document_year)
);

CREATE TABLE IF NOT EXISTS bulk_packs (
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  beat_count INTEGER NOT NULL CHECK (beat_count > 0),
  license_code TEXT NOT NULL CHECK (license_code IN ('basic', 'premium')),
  price_cents INTEGER NOT NULL CHECK (price_cents > 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

INSERT INTO bulk_packs(code,name,beat_count,license_code,price_cents,is_active) VALUES
 ('starter','Starter Pack',5,'basic',9999,1),
 ('artist','Artist Pack',10,'basic',17499,1),
 ('pro','Pro Pack',20,'premium',29999,1),
 ('label','Label Pack',30,'premium',39999,1),
 ('custom','Custom Pack',50,'premium',59999,1)
ON CONFLICT(code) DO UPDATE SET name=excluded.name,beat_count=excluded.beat_count,
 license_code=excluded.license_code,price_cents=excluded.price_cents,is_active=excluded.is_active;
