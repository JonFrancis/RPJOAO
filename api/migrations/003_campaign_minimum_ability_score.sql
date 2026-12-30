ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS minimum_ability_score integer NULL;

DO $$
BEGIN
  ALTER TABLE campaigns
    ADD CONSTRAINT campaigns_minimum_ability_score_check
    CHECK (minimum_ability_score IS NULL OR minimum_ability_score BETWEEN 3 AND 18);
EXCEPTION
  WHEN duplicate_object THEN NULL;
END;
$$;

ALTER TABLE ability_roll_sets
  ADD COLUMN IF NOT EXISTS minimum_ability_score integer NULL;

DO $$
BEGIN
  ALTER TABLE ability_roll_sets
    ADD CONSTRAINT ability_roll_sets_minimum_ability_score_check
    CHECK (minimum_ability_score IS NULL OR minimum_ability_score BETWEEN 3 AND 18);
EXCEPTION
  WHEN duplicate_object THEN NULL;
END;
$$;

UPDATE ability_roll_sets AS roll_set
   SET groups = (
     SELECT jsonb_agg(
       group_data || jsonb_build_object(
         'rerolls',
         CASE
           WHEN jsonb_typeof(group_data -> 'rerolls') = 'number' THEN (group_data ->> 'rerolls')::integer
           ELSE 0
         END
       )
       ORDER BY ordinal
     )
       FROM jsonb_array_elements(roll_set.groups) WITH ORDINALITY AS item(group_data, ordinal)
   )
 WHERE jsonb_typeof(roll_set.groups) = 'array';
