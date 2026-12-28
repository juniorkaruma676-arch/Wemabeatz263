-- WEMABEATZ263 D1 identity, commerce and media schema.
-- Apply once to the production D1 database after 0001_wemabeatz_auth.sql.

ALTER TABLE users ADD COLUMN avatar_url TEXT;
ALTER TABLE users ADD COLUMN artist_name TEXT;
ALTER TABLE users ADD COLUMN must_reset_password INTEGER NOT NULL DEFAULT 0 CHECK (must_reset_password IN (0, 1));
ALTER TABLE users ADD COLUMN password_changed_at TEXT;

CREATE TABLE IF NOT EXISTS auth_tokens (
  token_hash TEXT PRIMARY KEY NOT NULL CHECK (length(token_hash) = 64),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
  expires_at INTEGER NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS auth_tokens_user_purpose_idx ON auth_tokens(user_id, purpose, consumed_at);
CREATE INDEX IF NOT EXISTS auth_tokens_expiry_idx ON auth_tokens(expires_at);

CREATE TABLE IF NOT EXISTS oauth_accounts (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  provider_email TEXT COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(provider, provider_user_id)
);
CREATE INDEX IF NOT EXISTS oauth_accounts_user_idx ON oauth_accounts(user_id);

CREATE TABLE IF NOT EXISTS beats (
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  youtube_video_id TEXT UNIQUE,
  title TEXT NOT NULL,
  producer TEXT,
  featured_artist TEXT,
  genre TEXT,
  bpm INTEGER,
  musical_key TEXT,
  description TEXT NOT NULL DEFAULT '',
  cover_url TEXT,
  preview_url TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  bulk_eligible INTEGER NOT NULL DEFAULT 1 CHECK (bulk_eligible IN (0, 1)),
  exclusive_sold INTEGER NOT NULL DEFAULT 0 CHECK (exclusive_sold IN (0, 1)),
  play_count INTEGER NOT NULL DEFAULT 0,
  like_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS beats_status_published_idx ON beats(status, created_at DESC);

CREATE TABLE IF NOT EXISTS beat_licenses (
  id TEXT PRIMARY KEY NOT NULL,
  beat_id TEXT NOT NULL REFERENCES beats(id) ON DELETE CASCADE,
  license_code TEXT NOT NULL CHECK (license_code IN ('basic', 'premium', 'exclusive', 'free_non_profit')),
  license_name TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  terms_version TEXT NOT NULL,
  terms_text TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(beat_id, license_code)
);
CREATE INDEX IF NOT EXISTS beat_licenses_beat_active_idx ON beat_licenses(beat_id, is_active);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY NOT NULL,
  order_code TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending_payment'
    CHECK (status IN ('pending_payment', 'pending_approval', 'approved', 'rejected', 'cancelled')),
  payment_method TEXT CHECK (payment_method IN ('ecocash', 'paypal', 'western_union')),
  customer_reference TEXT,
  proof_object_key TEXT,
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  buyer_name TEXT NOT NULL,
  buyer_signature_name TEXT NOT NULL,
  terms_version TEXT NOT NULL,
  terms_snapshot TEXT NOT NULL,
  bulk_pack_code TEXT,
  rejection_reason TEXT,
  receipt_number TEXT UNIQUE,
  licence_number TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  submitted_at TEXT,
  approved_at TEXT,
  approved_by TEXT REFERENCES users(id),
  rejected_at TEXT
);
CREATE INDEX IF NOT EXISTS orders_user_created_idx ON orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_status_created_idx ON orders(status, created_at);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  beat_id TEXT NOT NULL,
  beat_slug TEXT NOT NULL,
  beat_title TEXT NOT NULL,
  license_id TEXT NOT NULL,
  license_code TEXT NOT NULL,
  license_name TEXT NOT NULL,
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  terms_version TEXT NOT NULL,
  terms_snapshot TEXT NOT NULL,
  exclusive_rights INTEGER NOT NULL DEFAULT 0 CHECK (exclusive_rights IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items(order_id);

CREATE TABLE IF NOT EXISTS receipts (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  receipt_number TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  html_document TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS license_agreements (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  order_item_id TEXT REFERENCES order_items(id) ON DELETE SET NULL,
  licence_number TEXT NOT NULL,
  licence_name TEXT NOT NULL,
  terms_version TEXT NOT NULL,
  terms_snapshot TEXT NOT NULL,
  buyer_name TEXT NOT NULL,
  buyer_signature_name TEXT NOT NULL,
  signed_at TEXT NOT NULL,
  html_document TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(order_id, order_item_id)
);

CREATE TABLE IF NOT EXISTS inbox_messages (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
  message_type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  html_document TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS inbox_messages_user_created_idx ON inbox_messages(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  target_path TEXT NOT NULL DEFAULT '/account#inbox',
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS media_uploads (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id TEXT REFERENCES orders(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL UNIQUE,
  upload_id TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('beat-masters', 'beat-stems', 'payment-proofs', 'wema-documents', 'beat-artwork', 'beat-previews')),
  content_type TEXT NOT NULL,
  file_name TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  status TEXT NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading', 'completed', 'aborted', 'failed')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS media_uploads_user_status_idx ON media_uploads(user_id, status);

CREATE TABLE IF NOT EXISTS media_upload_parts (
  upload_id TEXT NOT NULL REFERENCES media_uploads(id) ON DELETE CASCADE,
  part_number INTEGER NOT NULL CHECK (part_number BETWEEN 1 AND 10000),
  etag TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY(upload_id, part_number)
);

CREATE TABLE IF NOT EXISTS storage_download_tokens (
  token_hash TEXT PRIMARY KEY NOT NULL CHECK (length(token_hash) = 64),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_item_id TEXT NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS storage_download_token_expiry_idx ON storage_download_tokens(expires_at);

INSERT INTO site_settings(setting_key, value_json, is_public)
VALUES ('payment_instructions', '{"ecocash":{"enabled":true,"instructions":"Contact WEMABEATZ for the current EcoCash merchant details."},"paypal":{"enabled":true,"instructions":"Contact WEMABEATZ for the current PayPal payment details."},"western_union":{"enabled":true,"instructions":"Contact WEMABEATZ for the current Western Union recipient details."}}', 1)
ON CONFLICT(setting_key) DO NOTHING;
