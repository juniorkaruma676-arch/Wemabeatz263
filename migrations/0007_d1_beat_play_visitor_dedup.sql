CREATE TABLE IF NOT EXISTS beat_play_visitors (
  beat_id TEXT NOT NULL REFERENCES beats(id) ON DELETE CASCADE,
  visitor_id TEXT NOT NULL,
  last_played_at TEXT NOT NULL,
  PRIMARY KEY (beat_id, visitor_id)
);

CREATE INDEX IF NOT EXISTS beat_play_visitors_last_played_idx
  ON beat_play_visitors(last_played_at);
