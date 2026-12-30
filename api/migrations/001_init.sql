CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL UNIQUE CHECK (username = lower(username)),
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 80),
  password_hash text NULL,
  role text NOT NULL DEFAULT 'PLAYER' CHECK (role IN ('ADMIN', 'GM', 'PLAYER')),
  theme text NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'medium', 'light')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 1200),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS campaign_members (
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('GM', 'PLAYER')),
  added_by uuid NULL REFERENCES users(id) ON DELETE SET NULL,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, user_id)
);
CREATE INDEX IF NOT EXISTS campaign_members_user_idx ON campaign_members(user_id, campaign_id);

CREATE TABLE IF NOT EXISTS characters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  level integer NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 20),
  completed boolean NOT NULL DEFAULT false,
  creation_data jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(creation_data) <= 65536),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT characters_id_owner_unique UNIQUE (id, owner_id)
);
CREATE INDEX IF NOT EXISTS characters_campaign_idx ON characters(campaign_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS characters_owner_idx ON characters(owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS ability_roll_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  character_id uuid NOT NULL UNIQUE REFERENCES characters(id) ON DELETE CASCADE,
  method text NOT NULL CHECK (method = '4d6-drop-lowest'),
  groups jsonb NOT NULL CHECK (jsonb_array_length(groups) = 6),
  rolled_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS campaign_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  started_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz NULL CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS campaign_sessions_one_active_idx
  ON campaign_sessions(campaign_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS campaign_sessions_campaign_idx ON campaign_sessions(campaign_id, started_at DESC);

CREATE TABLE IF NOT EXISTS session_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES campaign_sessions(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('note', 'xp', 'encounter')),
  text text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 2000),
  amount integer NULL CHECK (amount IS NULL OR amount BETWEEN 0 AND 100000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS session_events_session_idx ON session_events(session_id, created_at);

CREATE TABLE IF NOT EXISTS shared_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  text text NOT NULL DEFAULT '' CHECK (char_length(text) <= 4000),
  image_filename text NULL CHECK (image_filename IS NULL OR image_filename ~ '^[0-9a-f-]+[.](png|jpg|webp)$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (char_length(text) > 0 OR image_filename IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS shared_posts_campaign_idx ON shared_posts(campaign_id, created_at DESC);

CREATE TABLE IF NOT EXISTS private_notes (
  character_id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text text NOT NULL DEFAULT '' CHECK (char_length(text) <= 10000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT private_note_character_owner_fk
    FOREIGN KEY (character_id, owner_id) REFERENCES characters(id, owner_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS schema_migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);
