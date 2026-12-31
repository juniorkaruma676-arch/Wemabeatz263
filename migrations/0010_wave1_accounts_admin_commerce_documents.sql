-- WEMABEATZ263 Wave 1: account profiles, licence versioning, payment verification,
-- immutable document records, download authorisations and administrator audit.
-- Additive only. Existing users, beats, orders and order items are preserved.
PRAGMA foreign_keys = ON;

-- 1. Extend existing identity and beat records without replacing their primary keys.
ALTER TABLE users ADD COLUMN display_name TEXT;
ALTER TABLE users ADD COLUMN last_login_at TEXT;
ALTER TABLE users ADD COLUMN account_status TEXT NOT NULL DEFAULT 'active'
  CHECK (account_status IN ('active', 'suspended'));
ALTER TABLE users ADD COLUMN billing_json TEXT NOT NULL DEFAULT '{}'
  CHECK (json_valid(billing_json));

ALTER TABLE beats ADD COLUMN catalogue_id TEXT;
ALTER TABLE beats ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]'
  CHECK (json_valid(tags_json));
ALTER TABLE beats ADD COLUMN collaborator TEXT;
ALTER TABLE beats ADD COLUMN is_trending INTEGER NOT NULL DEFAULT 0
  CHECK (is_trending IN (0, 1));
ALTER TABLE beats ADD COLUMN workflow_status TEXT NOT NULL DEFAULT 'draft'
  CHECK (workflow_status IN ('draft', 'pending', 'approved', 'published', 'archived'));
ALTER TABLE beats ADD COLUMN admin_overrides_json TEXT NOT NULL DEFAULT '{}'
  CHECK (json_valid(admin_overrides_json));
ALTER TABLE beats ADD COLUMN metadata_source TEXT NOT NULL DEFAULT 'admin'
  CHECK (metadata_source IN ('admin', 'youtube', 'import', 'migration'));

UPDATE users
   SET account_status = CASE WHEN is_suspended = 1 THEN 'suspended' ELSE 'active' END,
       display_name = COALESCE(NULLIF(trim(display_name), ''), full_name);

UPDATE beats
   SET catalogue_id = COALESCE(catalogue_id, 'WBZ-' || upper(substr(replace(id, '-', ''), 1, 10))),
       workflow_status = CASE
         WHEN status = 'published' THEN 'published'
         WHEN status = 'archived' THEN 'archived'
         ELSE 'draft'
       END,
       metadata_source = CASE WHEN youtube_video_id IS NOT NULL THEN 'youtube' ELSE 'admin' END;

CREATE UNIQUE INDEX IF NOT EXISTS beats_catalogue_id_uq ON beats(catalogue_id);
CREATE INDEX IF NOT EXISTS users_status_role_created_idx
  ON users(account_status, role, created_at DESC);
CREATE INDEX IF NOT EXISTS users_last_login_idx ON users(last_login_at DESC);
CREATE INDEX IF NOT EXISTS beats_workflow_status_idx ON beats(workflow_status, created_at DESC);
CREATE INDEX IF NOT EXISTS beats_trending_idx ON beats(is_trending, play_count DESC);

-- 2. A profile row is the writable customer-facing profile. Auth identity/email stays in users.
CREATE TABLE IF NOT EXISTS customer_profiles (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  legal_name TEXT NOT NULL CHECK (length(trim(legal_name)) >= 2),
  display_name TEXT,
  phone TEXT,
  country TEXT NOT NULL DEFAULT 'Zimbabwe',
  billing_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(billing_json)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS customer_profiles_country_idx ON customer_profiles(country);

INSERT OR IGNORE INTO customer_profiles(user_id, legal_name, display_name, phone, country, billing_json, created_at, updated_at)
SELECT id, full_name, COALESCE(NULLIF(trim(display_name), ''), full_name), phone,
       COALESCE(NULLIF(trim(country), ''), 'Zimbabwe'), billing_json, created_at, updated_at
  FROM users;

-- 3. Global licence tiers and immutable versions. beat_licenses remains the live per-beat price source.
CREATE TABLE IF NOT EXISTS licence_tiers (
  code TEXT PRIMARY KEY NOT NULL
    CHECK (code IN ('basic', 'premium', 'unlimited', 'exclusive', 'free_non_profit')),
  name TEXT NOT NULL,
  default_price_cents INTEGER CHECK (default_price_cents IS NULL OR default_price_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  is_quote_only INTEGER NOT NULL DEFAULT 0 CHECK (is_quote_only IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT OR IGNORE INTO licence_tiers(code,name,default_price_cents,currency,is_quote_only,is_active) VALUES
 ('basic','Basic Licence',2999,'USD',0,1),
 ('premium','Premium Licence',4999,'USD',0,1),
 ('unlimited','Unlimited Licence',NULL,'USD',1,0),
 ('exclusive','Exclusive Rights',NULL,'USD',1,1),
 ('free_non_profit','Free Non-Profit Licence',0,'USD',0,0);

CREATE TABLE IF NOT EXISTS licence_versions (
  id TEXT PRIMARY KEY NOT NULL,
  tier_code TEXT NOT NULL REFERENCES licence_tiers(code) ON DELETE RESTRICT,
  beat_id TEXT REFERENCES beats(id) ON DELETE RESTRICT,
  beat_license_id TEXT REFERENCES beat_licenses(id) ON DELETE RESTRICT,
  version_tag TEXT NOT NULL,
  terms_json TEXT NOT NULL CHECK (json_valid(terms_json)),
  effective_from TEXT NOT NULL,
  effective_until TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(tier_code, beat_id, version_tag),
  UNIQUE(beat_license_id, version_tag)
);
CREATE INDEX IF NOT EXISTS licence_versions_lookup_idx
  ON licence_versions(tier_code, beat_id, effective_from DESC);
CREATE INDEX IF NOT EXISTS licence_versions_effective_idx
  ON licence_versions(effective_from, effective_until);

INSERT OR IGNORE INTO licence_versions(
  id, tier_code, beat_id, beat_license_id, version_tag, terms_json, effective_from
)
SELECT 'LV-' || lower(hex(randomblob(16))),
       CASE WHEN bl.license_code IN ('basic','premium','exclusive','free_non_profit')
            THEN bl.license_code ELSE 'basic' END,
       bl.beat_id, bl.id, COALESCE(NULLIF(trim(bl.terms_version), ''), 'legacy-v1'),
       json_object('licence_name', bl.license_name, 'price_cents', bl.price_cents,
                   'currency', 'USD', 'terms_text', bl.terms_text,
                   'source', 'existing beat_licenses'),
       COALESCE(bl.created_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  FROM beat_licenses bl;

-- 4. Explicit file mapping. No filename guessing or inferred Drive IDs is permitted.
CREATE TABLE IF NOT EXISTS beat_file_mappings (
  id TEXT PRIMARY KEY NOT NULL,
  beat_id TEXT NOT NULL REFERENCES beats(id) ON DELETE RESTRICT,
  beat_license_id TEXT NOT NULL REFERENCES beat_licenses(id) ON DELETE RESTRICT,
  media_type TEXT NOT NULL CHECK (media_type IN ('mp3', 'wav', 'stems', 'trackouts')),
  storage_provider TEXT NOT NULL CHECK (storage_provider IN ('cloudflare_r2', 'google_drive')),
  provider_file_id TEXT NOT NULL,
  object_key TEXT,
  mime_type TEXT,
  size_bytes INTEGER CHECK (size_bytes IS NULL OR size_bytes > 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(beat_license_id, media_type, storage_provider, provider_file_id)
);
CREATE INDEX IF NOT EXISTS beat_file_mappings_lookup_idx
  ON beat_file_mappings(beat_id, beat_license_id, media_type, is_active);

-- Mirror existing private R2 object keys as explicit references. This does not expose them publicly.
INSERT OR IGNORE INTO beat_file_mappings(
  id, beat_id, beat_license_id, media_type, storage_provider, provider_file_id, object_key, mime_type, is_active, created_by, created_at
)
SELECT 'BFM-' || lower(hex(randomblob(16))), bm.beat_id, bl.id, bm.media_type,
       'cloudflare_r2', bm.object_key, bm.object_key, bm.content_type, 1, bm.uploaded_by, bm.created_at
  FROM beat_media bm
  JOIN beat_licenses bl ON bl.beat_id = bm.beat_id AND bl.is_active = 1
 WHERE bm.media_type IN ('mp3','wav','stems')
   AND ((bm.media_type = 'mp3' AND bl.license_code IN ('basic','premium','exclusive')) OR
        (bm.media_type = 'wav' AND bl.license_code IN ('premium','exclusive')) OR
        (bm.media_type = 'stems' AND bl.license_code IN ('premium','exclusive')));

-- 5. Add server-authoritative workflow and immutable snapshots while retaining legacy status columns.
ALTER TABLE orders ADD COLUMN workflow_status TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (workflow_status IN ('PENDING','PAYMENT_SUBMITTED','PAYMENT_VERIFIED','ADMIN_REVIEW','APPROVED','COMPLETED','FAILED','CANCELLED','REJECTED','REFUNDED'));
ALTER TABLE orders ADD COLUMN payment_verification_status TEXT NOT NULL DEFAULT 'NOT_SUBMITTED'
  CHECK (payment_verification_status IN ('NOT_SUBMITTED','PENDING','VERIFIED','REJECTED','REFUNDED'));
ALTER TABLE orders ADD COLUMN currency TEXT NOT NULL DEFAULT 'USD';
ALTER TABLE orders ADD COLUMN customer_snapshot_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(customer_snapshot_json));
ALTER TABLE orders ADD COLUMN billing_snapshot_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(billing_snapshot_json));
ALTER TABLE orders ADD COLUMN document_status TEXT NOT NULL DEFAULT 'NOT_ISSUED'
  CHECK (document_status IN ('NOT_ISSUED','PENDING','ISSUED','FAILED','REISSUE_PENDING'));
ALTER TABLE orders ADD COLUMN investigation_flag INTEGER NOT NULL DEFAULT 0 CHECK (investigation_flag IN (0, 1));
ALTER TABLE orders ADD COLUMN investigation_note TEXT;
ALTER TABLE orders ADD COLUMN refunded_at TEXT;
ALTER TABLE orders ADD COLUMN refund_reason TEXT;
ALTER TABLE orders ADD COLUMN updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

ALTER TABLE order_items ADD COLUMN beat_snapshot_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(beat_snapshot_json));
ALTER TABLE order_items ADD COLUMN licence_snapshot_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(licence_snapshot_json));
ALTER TABLE order_items ADD COLUMN customer_snapshot_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(customer_snapshot_json));
ALTER TABLE order_items ADD COLUMN currency TEXT NOT NULL DEFAULT 'USD';

UPDATE orders
   SET workflow_status = CASE status
       WHEN 'pending_payment' THEN 'PENDING'
       WHEN 'pending_approval' THEN 'ADMIN_REVIEW'
       WHEN 'approved' THEN 'APPROVED'
       WHEN 'rejected' THEN 'REJECTED'
       WHEN 'cancelled' THEN 'CANCELLED'
       ELSE 'PENDING' END,
       payment_verification_status = CASE
       WHEN status = 'approved' THEN 'VERIFIED'
       WHEN status = 'pending_approval' THEN 'PENDING'
       WHEN status = 'rejected' THEN 'REJECTED'
       ELSE 'NOT_SUBMITTED' END,
       customer_snapshot_json = (
         SELECT json_object('user_id', u.id, 'legal_name', orders.buyer_name,
                            'display_name', u.display_name, 'email', u.email,
                            'phone', u.phone, 'country', u.country)
           FROM users u WHERE u.id = orders.user_id
       ),
       billing_snapshot_json = COALESCE((SELECT billing_json FROM customer_profiles cp WHERE cp.user_id = orders.user_id), '{}'),
       updated_at = COALESCE(approved_at, submitted_at, created_at);

UPDATE order_items
   SET beat_snapshot_json = json_object('beat_id', beat_id, 'catalogue_id',
       (SELECT catalogue_id FROM beats b WHERE b.id = order_items.beat_id),
       'slug', beat_slug, 'title', beat_title,
       'youtube_video_id', (SELECT youtube_video_id FROM beats b WHERE b.id = order_items.beat_id)),
       licence_snapshot_json = json_object('licence_id', license_id, 'tier', license_code,
       'name', license_name, 'price_cents', unit_price_cents,
       'currency', 'USD', 'version', terms_version, 'terms_text', terms_snapshot),
       customer_snapshot_json = COALESCE((SELECT customer_snapshot_json FROM orders o WHERE o.id = order_items.order_id), '{}');

CREATE INDEX IF NOT EXISTS orders_workflow_created_idx ON orders(workflow_status, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_payment_verification_idx ON orders(payment_verification_status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS orders_investigation_idx ON orders(investigation_flag, updated_at DESC);
CREATE INDEX IF NOT EXISTS order_items_beat_snapshot_idx ON order_items(beat_id, order_id);

-- Order and item commercial snapshots cannot be edited after creation. Workflow/payment columns remain mutable.
CREATE TRIGGER IF NOT EXISTS orders_snapshot_immutable
BEFORE UPDATE OF user_id, total_cents, buyer_name, buyer_signature_name, terms_version, terms_accepted_at,
                 terms_snapshot, customer_snapshot_json, billing_snapshot_json, currency
ON orders
BEGIN
  SELECT RAISE(ABORT, 'Order customer, price and acceptance snapshots are immutable');
END;

CREATE TRIGGER IF NOT EXISTS order_items_snapshot_immutable
BEFORE UPDATE OF beat_id, beat_slug, beat_title, license_id, license_code, license_name,
                 unit_price_cents, terms_version, terms_snapshot, beat_snapshot_json,
                 licence_snapshot_json, customer_snapshot_json, currency
ON order_items
BEGIN
  SELECT RAISE(ABORT, 'Order item beat, licence and price snapshots are immutable');
END;

-- 6. Payment submission and administrator verification are separate, auditable records.
CREATE TABLE IF NOT EXISTS payment_transactions (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL CHECK (provider IN ('ecocash','paypal','western_union','other')),
  provider_transaction_id TEXT,
  reference TEXT NOT NULL,
  reference_normalized TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted','verified','rejected','refunded','investigating')),
  proof_object_key TEXT,
  provider_payload_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(provider_payload_json)),
  submitted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  verified_at TEXT,
  UNIQUE(provider, reference_normalized)
);
CREATE INDEX IF NOT EXISTS payment_transactions_order_idx ON payment_transactions(order_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS payment_transactions_user_idx ON payment_transactions(user_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS payment_transactions_status_idx ON payment_transactions(status, submitted_at DESC);

CREATE TABLE IF NOT EXISTS payment_verification_records (
  id TEXT PRIMARY KEY NOT NULL,
  payment_transaction_id TEXT NOT NULL REFERENCES payment_transactions(id) ON DELETE RESTRICT,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  admin_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  outcome TEXT NOT NULL CHECK (outcome IN ('verified','rejected','investigating','refunded')),
  method TEXT NOT NULL DEFAULT 'manual_admin'
    CHECK (method IN ('manual_admin','provider_api','provider_webhook','other')),
  audit_note TEXT NOT NULL CHECK (length(trim(audit_note)) >= 5),
  evidence_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(evidence_json)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS payment_verification_order_idx ON payment_verification_records(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payment_verification_admin_idx ON payment_verification_records(admin_id, created_at DESC);

INSERT OR IGNORE INTO payment_transactions(
  id, order_id, user_id, provider, reference, reference_normalized, amount_cents, currency,
  status, proof_object_key, submitted_at, verified_at
)
SELECT 'PT-' || lower(hex(randomblob(16))), o.id, o.user_id, o.payment_method,
       o.customer_reference, lower(trim(o.customer_reference)), o.total_cents, 'USD',
       CASE WHEN o.status = 'approved' THEN 'verified'
            WHEN o.status = 'rejected' THEN 'rejected'
            ELSE 'submitted' END,
       o.proof_object_key, COALESCE(o.submitted_at, o.created_at), o.approved_at
  FROM orders o
 WHERE o.payment_method IS NOT NULL
   AND COALESCE(trim(o.customer_reference), '') <> ''
   AND NOT EXISTS (
     SELECT 1 FROM payment_transactions pt
      WHERE pt.order_id = o.id
   );

-- 7. Consent/signatures are separate from immutable order snapshots.
CREATE TABLE IF NOT EXISTS agreement_acceptances (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  order_id TEXT REFERENCES orders(id) ON DELETE RESTRICT,
  order_item_id TEXT REFERENCES order_items(id) ON DELETE RESTRICT,
  agreement_id TEXT NOT NULL,
  agreement_version TEXT NOT NULL,
  accepted_at TEXT NOT NULL,
  acceptance_type TEXT NOT NULL CHECK (acceptance_type IN ('terms_privacy','licence','checkout')),
  metadata_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(metadata_json)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS agreement_acceptances_user_idx ON agreement_acceptances(user_id, accepted_at DESC);
CREATE INDEX IF NOT EXISTS agreement_acceptances_order_idx ON agreement_acceptances(order_id, order_item_id);

CREATE TABLE IF NOT EXISTS electronic_signature_records (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  order_item_id TEXT REFERENCES order_items(id) ON DELETE RESTRICT,
  signature_type TEXT NOT NULL CHECK (signature_type IN ('typed','drawn')),
  typed_signature TEXT,
  drawn_signature_json TEXT CHECK (drawn_signature_json IS NULL OR json_valid(drawn_signature_json)),
  signer_legal_name TEXT NOT NULL,
  signed_at TEXT NOT NULL,
  agreement_version TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(metadata_json)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((signature_type = 'typed' AND length(trim(COALESCE(typed_signature,''))) >= 2)
      OR (signature_type = 'drawn' AND drawn_signature_json IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS electronic_signatures_order_idx ON electronic_signature_records(order_id, order_item_id);

INSERT OR IGNORE INTO agreement_acceptances(
  id,user_id,order_id,agreement_id,agreement_version,accepted_at,acceptance_type,metadata_json
)
SELECT 'AA-' || lower(hex(randomblob(16))), o.user_id, o.id,
       'terms-and-privacy', o.terms_version, COALESCE(o.terms_accepted_at,o.created_at),
       'checkout', json_object('source','existing_order','order_code',o.order_code)
  FROM orders o
 WHERE COALESCE(trim(o.terms_version),'') <> '';

INSERT OR IGNORE INTO electronic_signature_records(
  id,user_id,order_id,signature_type,typed_signature,signer_legal_name,signed_at,agreement_version,metadata_json
)
SELECT 'ES-' || lower(hex(randomblob(16))), o.user_id, o.id, 'typed',
       o.buyer_signature_name, o.buyer_name, COALESCE(o.created_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')),
       o.terms_version, json_object('source','existing_order','order_code',o.order_code)
  FROM orders o
 WHERE length(trim(COALESCE(o.buyer_signature_name,''))) >= 2
   AND length(trim(COALESCE(o.buyer_name,''))) >= 2;

-- 8. Generated document registry. The historical HTML in receipts/license_agreements remains authoritative.
CREATE TABLE IF NOT EXISTS generated_receipts (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  receipt_number TEXT NOT NULL UNIQUE,
  storage_provider TEXT NOT NULL DEFAULT 'database_html'
    CHECK (storage_provider IN ('database_html','cloudflare_r2','google_drive')),
  provider_file_id TEXT,
  object_key TEXT,
  checksum_sha256 TEXT CHECK (checksum_sha256 IS NULL OR length(checksum_sha256) = 64),
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('pending','issued','failed','superseded')),
  payload_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(payload_json)),
  error_log TEXT,
  issued_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(order_id)
);
CREATE INDEX IF NOT EXISTS generated_receipts_user_issued_idx ON generated_receipts(user_id, issued_at DESC);

CREATE TABLE IF NOT EXISTS generated_licence_documents (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  order_item_id TEXT NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  document_number TEXT NOT NULL UNIQUE,
  agreement_version TEXT NOT NULL,
  terms_snapshot TEXT NOT NULL,
  storage_provider TEXT NOT NULL DEFAULT 'database_html'
    CHECK (storage_provider IN ('database_html','cloudflare_r2','google_drive')),
  provider_file_id TEXT,
  object_key TEXT,
  checksum_sha256 TEXT CHECK (checksum_sha256 IS NULL OR length(checksum_sha256) = 64),
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('pending','issued','failed','superseded')),
  payload_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(payload_json)),
  error_log TEXT,
  issued_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(order_item_id, document_number)
);
CREATE INDEX IF NOT EXISTS generated_licences_user_issued_idx ON generated_licence_documents(user_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS generated_licences_order_idx ON generated_licence_documents(order_id, order_item_id);

-- Reissues are append-only records; they never overwrite the original receipt or licence.
CREATE TABLE IF NOT EXISTS generated_document_reissues (
  id TEXT PRIMARY KEY NOT NULL,
  document_type TEXT NOT NULL CHECK (document_type IN ('receipt','licence')),
  original_document_id TEXT NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  order_item_id TEXT REFERENCES order_items(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reissue_number TEXT NOT NULL UNIQUE,
  original_version TEXT NOT NULL,
  immutable_snapshot_json TEXT NOT NULL CHECK (json_valid(immutable_snapshot_json)),
  storage_provider TEXT NOT NULL DEFAULT 'database_html'
    CHECK (storage_provider IN ('database_html','cloudflare_r2','google_drive')),
  provider_file_id TEXT,
  object_key TEXT,
  checksum_sha256 TEXT CHECK (checksum_sha256 IS NULL OR length(checksum_sha256) = 64),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','issued','failed')),
  error_log TEXT,
  issued_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS generated_document_reissues_order_idx
  ON generated_document_reissues(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS generated_document_reissues_user_idx
  ON generated_document_reissues(user_id, created_at DESC);

INSERT OR IGNORE INTO generated_receipts(
  id,order_id,user_id,receipt_number,payload_json,status,issued_at
)
SELECT 'GR-' || lower(hex(randomblob(16))), r.order_id, o.user_id, r.receipt_number,
       r.payload_json, 'issued', r.created_at
  FROM receipts r JOIN orders o ON o.id = r.order_id;

INSERT OR IGNORE INTO generated_licence_documents(
  id,order_id,order_item_id,user_id,document_number,agreement_version,terms_snapshot,payload_json,status,issued_at
)
SELECT 'GL-' || lower(hex(randomblob(16))), la.order_id, la.order_item_id, o.user_id,
       la.licence_number, la.terms_version, la.terms_snapshot,
       json_object('licence_name',la.licence_name,'buyer_name',la.buyer_name,'signed_at',la.signed_at),
       'issued', la.created_at
  FROM license_agreements la JOIN orders o ON o.id = la.order_id
 WHERE la.order_item_id IS NOT NULL;

-- 9. Every private download authorization is recorded against its purchased order item.
CREATE TABLE IF NOT EXISTS download_authorisations (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  order_item_id TEXT NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  media_format TEXT NOT NULL CHECK (media_format IN ('mp3','wav','stems')),
  object_key TEXT NOT NULL,
  authorised_at TEXT NOT NULL,
  expires_at TEXT,
  download_count INTEGER NOT NULL DEFAULT 1 CHECK (download_count >= 0),
  last_download_at TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(metadata_json))
);
CREATE INDEX IF NOT EXISTS download_authorisations_user_idx ON download_authorisations(user_id, authorised_at DESC);
CREATE INDEX IF NOT EXISTS download_authorisations_order_item_idx ON download_authorisations(order_item_id, media_format, authorised_at DESC);

-- 10. A normalized admin audit log complements the established audit_logs table.
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id TEXT PRIMARY KEY NOT NULL,
  admin_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  target_entity TEXT NOT NULL,
  target_id TEXT,
  changed_fields_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(changed_fields_json)),
  ip_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS admin_audit_actor_idx ON admin_audit_logs(admin_id, created_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_target_idx ON admin_audit_logs(target_entity, target_id, created_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_created_idx ON admin_audit_logs(created_at DESC);

INSERT OR IGNORE INTO admin_audit_logs(id,admin_id,action,target_entity,target_id,changed_fields_json,created_at)
SELECT 'AL-' || lower(hex(randomblob(16))), a.actor_user_id, a.action, a.entity, a.entity_id,
       a.details_json, a.created_at
  FROM audit_logs a JOIN users u ON u.id = a.actor_user_id
 WHERE u.role IN ('admin','super_admin');

-- The old audit and order rows are retained. These indexes support the new admin views.
CREATE INDEX IF NOT EXISTS payment_reference_search_idx ON payment_transactions(reference_normalized);
CREATE INDEX IF NOT EXISTS order_code_search_idx ON orders(order_code);
CREATE INDEX IF NOT EXISTS receipt_number_search_idx ON orders(receipt_number);
