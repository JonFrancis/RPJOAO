ALTER TABLE campaign_sessions
  ADD COLUMN IF NOT EXISTS paused_at timestamptz NULL;

ALTER TABLE campaign_sessions
  ADD COLUMN IF NOT EXISTS paused_seconds integer NOT NULL DEFAULT 0
  CHECK (paused_seconds >= 0);
