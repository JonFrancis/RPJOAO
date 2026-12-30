ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS roll_sequence bigint NOT NULL DEFAULT 0 CHECK (roll_sequence >= 0);
ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS public_roll_sequence bigint NOT NULL DEFAULT 0 CHECK (public_roll_sequence >= 0);

CREATE TABLE IF NOT EXISTS campaign_rolls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NULL,
  event_sequence bigint NULL,
  public_event_sequence bigint NULL,
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  session_id uuid NULL REFERENCES campaign_sessions(id) ON DELETE SET NULL,
  actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_label text NOT NULL CHECK (char_length(actor_label) BETWEEN 1 AND 80),
  character_id uuid NULL REFERENCES characters(id) ON DELETE SET NULL,
  character_label text NULL CHECK (character_label IS NULL OR char_length(character_label) BETWEEN 1 AND 100),
  expression text NOT NULL CHECK (char_length(expression) BETWEEN 3 AND 24),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 200),
  visibility text NOT NULL CHECK (visibility IN ('public', 'gm')),
  mode text NOT NULL CHECK (mode IN ('normal', 'advantage', 'disadvantage')),
  dice jsonb NOT NULL CHECK (jsonb_typeof(dice) = 'object' AND pg_column_size(dice) <= 8192),
  modifier integer NOT NULL CHECK (modifier BETWEEN -999 AND 999),
  total integer NOT NULL CHECK (total BETWEEN -100000 AND 100000),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE campaign_rolls ADD COLUMN IF NOT EXISTS request_id uuid;
ALTER TABLE campaign_rolls ADD COLUMN IF NOT EXISTS event_sequence bigint;
ALTER TABLE campaign_rolls ADD COLUMN IF NOT EXISTS public_event_sequence bigint;

WITH ordered_all_rolls AS (
  SELECT id,
         row_number() OVER (PARTITION BY campaign_id ORDER BY created_at, id) AS sequence
    FROM campaign_rolls
), ordered_public_rolls AS (
  SELECT id,
         row_number() OVER (PARTITION BY campaign_id ORDER BY created_at, id) AS sequence
    FROM campaign_rolls
   WHERE visibility = 'public'
)
UPDATE campaign_rolls AS roll
   SET event_sequence = ordered_all_rolls.sequence,
       public_event_sequence = ordered_public_rolls.sequence
  FROM ordered_all_rolls
  LEFT JOIN ordered_public_rolls ON ordered_public_rolls.id = ordered_all_rolls.id
 WHERE roll.id = ordered_all_rolls.id
   AND roll.event_sequence IS NULL;

UPDATE campaigns AS campaign
   SET roll_sequence = GREATEST(
         campaign.roll_sequence,
         COALESCE((SELECT MAX(roll.event_sequence)
                     FROM campaign_rolls AS roll
                    WHERE roll.campaign_id = campaign.id), 0)
       ),
       public_roll_sequence = GREATEST(
         campaign.public_roll_sequence,
         COALESCE((SELECT MAX(roll.public_event_sequence)
                     FROM campaign_rolls AS roll
                    WHERE roll.campaign_id = campaign.id), 0)
       );

ALTER TABLE campaign_rolls ALTER COLUMN event_sequence SET NOT NULL;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'campaign_rolls_public_event_sequence_consistency'
       AND conrelid = 'campaign_rolls'::regclass
  ) THEN
    ALTER TABLE campaign_rolls
      ADD CONSTRAINT campaign_rolls_public_event_sequence_consistency
      CHECK (
        (visibility = 'public' AND public_event_sequence IS NOT NULL)
        OR (visibility = 'gm' AND public_event_sequence IS NULL)
      );
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS campaign_rolls_campaign_sequence_idx
  ON campaign_rolls(campaign_id, event_sequence);
CREATE UNIQUE INDEX IF NOT EXISTS campaign_rolls_campaign_public_sequence_idx
  ON campaign_rolls(campaign_id, public_event_sequence)
  WHERE public_event_sequence IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS campaign_rolls_request_id_idx
  ON campaign_rolls(request_id);
CREATE INDEX IF NOT EXISTS campaign_rolls_campaign_created_idx
  ON campaign_rolls(campaign_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS campaign_rolls_session_created_idx
  ON campaign_rolls(session_id, created_at, id);
