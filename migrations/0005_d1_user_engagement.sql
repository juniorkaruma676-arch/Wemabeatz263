-- Cloudflare D1 user engagement (favorites and likes).
CREATE TABLE IF NOT EXISTS user_beat_engagement (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  beat_id TEXT NOT NULL REFERENCES beats(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('favorite', 'like')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY(user_id, beat_id, kind)
);
CREATE INDEX IF NOT EXISTS user_beat_engagement_user_kind_idx
  ON user_beat_engagement(user_id, kind);
CREATE INDEX IF NOT EXISTS user_beat_engagement_beat_kind_idx
  ON user_beat_engagement(beat_id, kind);
