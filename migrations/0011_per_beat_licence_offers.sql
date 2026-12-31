-- Wave 1 add-on: per-beat licence offers with extensible tier codes.
-- The legacy beat_licenses table is retained for historical compatibility.
-- New catalogue/checkout/admin mutations use beat_licence_offers.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS beat_licence_offers (
  id TEXT PRIMARY KEY NOT NULL,
  beat_id TEXT NOT NULL REFERENCES beats(id) ON DELETE RESTRICT,
  tier_code TEXT NOT NULL
    CHECK (tier_code IN ('basic','premium','unlimited','exclusive','free_non_profit')),
  name TEXT NOT NULL,
  price_cents INTEGER CHECK (price_cents IS NULL OR price_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  is_quote_only INTEGER NOT NULL DEFAULT 0 CHECK (is_quote_only IN (0,1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  terms_version TEXT NOT NULL,
  terms_text TEXT NOT NULL CHECK (length(trim(terms_text)) >= 20),
  formats_json TEXT NOT NULL DEFAULT '["mp3"]' CHECK (json_valid(formats_json)),
  permissions_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(permissions_json)),
  royalties_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(royalties_json)),
  restrictions_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(restrictions_json)),
  admin_overrides_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(admin_overrides_json)),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(beat_id,tier_code),
  CHECK ((is_quote_only=1 AND price_cents IS NULL) OR (is_quote_only=0 AND price_cents IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS beat_licence_offers_beat_active_idx
  ON beat_licence_offers(beat_id,is_active,tier_code);
CREATE INDEX IF NOT EXISTS beat_licence_offers_code_idx
  ON beat_licence_offers(tier_code,is_active);

ALTER TABLE licence_versions ADD COLUMN beat_licence_offer_id TEXT REFERENCES beat_licence_offers(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS licence_versions_offer_effective_idx
  ON licence_versions(beat_licence_offer_id,effective_from DESC);

ALTER TABLE order_items ADD COLUMN licence_offer_id TEXT REFERENCES beat_licence_offers(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS order_items_offer_idx ON order_items(licence_offer_id,order_id);
CREATE TRIGGER IF NOT EXISTS order_items_offer_immutable
BEFORE UPDATE OF licence_offer_id ON order_items
BEGIN
  SELECT RAISE(ABORT,'Order item licence offer snapshot is immutable');
END;

-- Preserve existing per-beat prices and written terms as the initial offer versions.
-- Exclusive rows with zero price are represented as quote-only rather than a fake $0 licence.
INSERT OR IGNORE INTO beat_licence_offers(
  id,beat_id,tier_code,name,price_cents,currency,is_quote_only,is_active,terms_version,terms_text,
  formats_json,permissions_json,royalties_json,restrictions_json,admin_overrides_json,created_at,updated_at
)
SELECT bl.id,bl.beat_id,bl.license_code,bl.license_name,
       CASE WHEN bl.license_code='exclusive' AND bl.price_cents=0 THEN NULL ELSE bl.price_cents END,
       'USD',
       CASE WHEN bl.license_code='exclusive' AND bl.price_cents=0 THEN 1 ELSE 0 END,
       bl.is_active,bl.terms_version,bl.terms_text,
       CASE WHEN bl.license_code='basic' THEN '["mp3"]'
            WHEN bl.license_code IN ('premium','unlimited') THEN '["mp3","wav"]'
            ELSE '["mp3","wav"]' END,
       json_object(
         'commercial_audio_streaming',true,'digital_downloads',true,
         'physical_sales',true,'live_performance',true,'monetised_music_video',bl.license_code<>'basic',
         'radio_airplay',bl.license_code<>'basic','sync_licensing',false
       ),
       json_object('master_royalty_points',0,'publishing_split_required',true),
       json_object('standalone_beat_resale',false,'sample_pack_distribution',false,'content_id_claim',false),
       json_object('source','existing_beat_licenses'),
       COALESCE(bl.created_at,strftime('%Y-%m-%dT%H:%M:%fZ','now')),
       strftime('%Y-%m-%dT%H:%M:%fZ','now')
  FROM beat_licenses bl;

-- Link the old licence-version rows to their matching new per-beat offer.
UPDATE licence_versions
   SET beat_licence_offer_id=(
     SELECT o.id FROM beat_licence_offers o
      WHERE o.beat_id=licence_versions.beat_id
        AND o.tier_code=licence_versions.tier_code
      LIMIT 1
   )
 WHERE beat_licence_offer_id IS NULL AND beat_id IS NOT NULL;
