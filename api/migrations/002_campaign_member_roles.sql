-- Restore campaign owners as GMs after older global role changes rewrote their memberships.
-- Campaign role stays independent from the user's global campaign-creation eligibility.
INSERT INTO campaign_members (campaign_id, user_id, role, added_by)
SELECT c.id, c.owner_id, 'GM', c.owner_id
  FROM campaigns c
ON CONFLICT (campaign_id, user_id) DO UPDATE
  SET role = 'GM';
