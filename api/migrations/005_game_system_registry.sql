CREATE TABLE game_systems (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9-]{1,80}$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  provider_key text NOT NULL CHECK (provider_key ~ '^[a-z0-9-]{1,80}$'),
  enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO game_systems(id, name, provider_key, enabled)
VALUES ('dnd-2024', 'D&D 5.5 (2024)', 'dnd-2024', true);

ALTER TABLE campaigns ADD COLUMN system_id text;
UPDATE campaigns SET system_id = 'dnd-2024' WHERE system_id IS NULL;
ALTER TABLE campaigns ALTER COLUMN system_id SET NOT NULL;
ALTER TABLE campaigns ALTER COLUMN system_id SET DEFAULT 'dnd-2024';
ALTER TABLE campaigns
  ADD CONSTRAINT campaigns_system_id_fk FOREIGN KEY (system_id) REFERENCES game_systems(id) ON DELETE RESTRICT;
ALTER TABLE campaigns
  ADD CONSTRAINT campaigns_id_system_id_unique UNIQUE (id, system_id);

ALTER TABLE characters ADD COLUMN system_id text;
UPDATE characters ch
   SET system_id = campaign.system_id
  FROM campaigns campaign
 WHERE campaign.id = ch.campaign_id AND ch.system_id IS NULL;
ALTER TABLE characters ALTER COLUMN system_id SET NOT NULL;
ALTER TABLE characters
  ADD CONSTRAINT characters_system_id_fk FOREIGN KEY (system_id) REFERENCES game_systems(id) ON DELETE RESTRICT;
ALTER TABLE characters
  ADD CONSTRAINT characters_campaign_system_fk
  FOREIGN KEY (campaign_id, system_id) REFERENCES campaigns(id, system_id) ON DELETE CASCADE;

ALTER TABLE characters
  ADD COLUMN play_state jsonb NOT NULL DEFAULT '{}'::jsonb
  CHECK (jsonb_typeof(play_state) = 'object' AND pg_column_size(play_state) <= 65536);
