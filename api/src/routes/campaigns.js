import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../db.js';
import { asyncRoute, campaignAccess, HttpError, notFound, requireAuth } from '../security.js';
import { characterSummary } from '../character-service.js';
import { getRuleOptions, hasRulesProvider } from '../rules.js';

export const campaignsRouter = Router();
campaignsRouter.use(requireAuth);

async function campaignSummary(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    systemId: row.systemId,
    systemName: row.systemName,
    minimumAbilityScore: row.minimumAbilityScore ?? null,
    role: row.role,
    master: { id: row.masterId, displayName: row.masterDisplayName },
    memberCount: Number(row.memberCount || 0),
    characterCount: Number(row.characterCount || 0),
    activeSession: row.activeSessionId ? { id: row.activeSessionId, startedAt: row.activeSessionStartedAt } : null,
  };
}

campaignsRouter.get('/', asyncRoute(async (req, res) => {
  const result = await pool.query(
    `SELECT c.id, c.name, c.description, c.system_id AS "systemId", game_system.name AS "systemName",
            c.minimum_ability_score AS "minimumAbilityScore", c.owner_id AS "masterId",
            owner.display_name AS "masterDisplayName",
            CASE WHEN $2 = 'ADMIN' THEN 'GM' ELSE cm.role END AS role,
            (SELECT count(*)::int FROM campaign_members m WHERE m.campaign_id = c.id) AS "memberCount",
            (SELECT count(*)::int FROM characters ch
              WHERE ch.campaign_id = c.id AND ($2 = 'ADMIN' OR cm.role = 'GM' OR ch.owner_id = $1)) AS "characterCount",
            (SELECT s.id FROM campaign_sessions s WHERE s.campaign_id = c.id AND s.ended_at IS NULL LIMIT 1) AS "activeSessionId",
            (SELECT s.started_at FROM campaign_sessions s WHERE s.campaign_id = c.id AND s.ended_at IS NULL LIMIT 1) AS "activeSessionStartedAt"
       FROM campaigns c
       JOIN users owner ON owner.id = c.owner_id
       JOIN game_systems game_system ON game_system.id = c.system_id
       LEFT JOIN campaign_members cm ON cm.campaign_id = c.id AND cm.user_id = $1
      WHERE $2 = 'ADMIN' OR cm.user_id IS NOT NULL
      ORDER BY c.updated_at DESC, c.created_at DESC`,
    [req.user.id, req.user.role]
  );
  res.json({ campaigns: await Promise.all(result.rows.map(campaignSummary)) });
}));

campaignsRouter.post('/', asyncRoute(async (req, res) => {
  if (!['GM', 'ADMIN'].includes(req.user.role)) throw new HttpError(403, 'forbidden', 'Ação não permitida.');
  const parsed = z.object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(1200).optional().default(''),
    systemId: z.string().trim().min(1).max(80),
    minimumAbilityScore: z.number().int().min(3).max(18).nullable().optional().default(null),
  }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Confira o nome, a descrição e o sistema da campanha.');
  const systemResult = await pool.query(
    'SELECT id, name, provider_key AS "providerKey" FROM game_systems WHERE id = $1 AND enabled = true',
    [parsed.data.systemId]
  );
  const system = systemResult.rows[0];
  if (!system || !hasRulesProvider(system.providerKey) || !(await getRuleOptions(system.providerKey)).dataAvailable) {
    throw new HttpError(422, 'unsupported_system', 'Este sistema de jogo ainda não está disponível.');
  }
  const campaign = await withTransaction(async (client) => {
    const created = await client.query(
      `INSERT INTO campaigns(name, description, owner_id, minimum_ability_score, system_id) VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, description, owner_id, minimum_ability_score AS "minimumAbilityScore", system_id AS "systemId"`,
      [parsed.data.name, parsed.data.description, req.user.id, parsed.data.minimumAbilityScore, parsed.data.systemId]
    );
    await client.query(
      `INSERT INTO campaign_members(campaign_id, user_id, role, added_by)
       VALUES ($1, $2, 'GM', $2)`,
      [created.rows[0].id, req.user.id]
    );
    return created.rows[0];
  });
  res.status(201).json({ campaign: {
    id: campaign.id, name: campaign.name, description: campaign.description,
    systemId: campaign.systemId, systemName: system.name,
    minimumAbilityScore: campaign.minimumAbilityScore, role: 'GM',
    master: { id: req.user.id, displayName: req.user.displayName }, memberCount: 1, characterCount: 0, activeSession: null,
  } });
}));

campaignsRouter.get('/:campaignId', asyncRoute(async (req, res) => {
  const { campaign, canManage } = await campaignAccess(req.user, req.params.campaignId);
  const membersResult = await pool.query(
    `SELECT u.id, u.username, u.display_name AS "displayName", cm.role
       FROM campaign_members cm JOIN users u ON u.id = cm.user_id
      WHERE cm.campaign_id = $1 ORDER BY CASE WHEN cm.role = 'GM' THEN 0 ELSE 1 END, u.display_name`,
    [campaign.id]
  );
  const characterQuery = canManage
    ? `SELECT ch.*, c.name AS campaign_name, game_system.provider_key AS "providerKey", u.display_name AS owner_display_name
         FROM characters ch JOIN campaigns c ON c.id = ch.campaign_id JOIN game_systems game_system ON game_system.id = ch.system_id JOIN users u ON u.id = ch.owner_id
        WHERE ch.campaign_id = $1 ORDER BY ch.updated_at DESC`
    : `SELECT ch.*, c.name AS campaign_name, game_system.provider_key AS "providerKey", u.display_name AS owner_display_name
         FROM characters ch JOIN campaigns c ON c.id = ch.campaign_id JOIN game_systems game_system ON game_system.id = ch.system_id JOIN users u ON u.id = ch.owner_id
        WHERE ch.campaign_id = $1 AND ch.owner_id = $2 ORDER BY ch.updated_at DESC`;
  const characterParams = canManage ? [campaign.id] : [campaign.id, req.user.id];
  const [characterResult, activeSessionResult, historyResult, shareResult, countResult] = await Promise.all([
    pool.query(characterQuery, characterParams),
    pool.query(
      `SELECT s.id, s.campaign_id AS "campaignId", s.started_at AS "startedAt", s.ended_at AS "endedAt",
              s.paused_at AS "pausedAt", s.paused_seconds AS "pausedSeconds",
              CASE WHEN s.ended_at IS NULL THEN 'active' ELSE 'ended' END AS status,
              json_build_object('id', u.id, 'displayName', COALESCE(NULLIF(u.display_name, ''), u.username)) AS "createdBy"
         FROM campaign_sessions s
         LEFT JOIN users u ON u.id = s.started_by
        WHERE s.campaign_id = $1 AND s.ended_at IS NULL ORDER BY s.started_at DESC LIMIT 1`,
      [campaign.id]
    ),
    pool.query(
      `SELECT s.id, s.campaign_id AS "campaignId", s.started_at AS "startedAt", s.ended_at AS "endedAt",
              s.paused_at AS "pausedAt", s.paused_seconds AS "pausedSeconds",
              CASE WHEN s.ended_at IS NULL THEN 'active' ELSE 'ended' END AS status,
              json_build_object('id', u.id, 'displayName', COALESCE(NULLIF(u.display_name, ''), u.username)) AS "createdBy"
         FROM campaign_sessions s
         LEFT JOIN users u ON u.id = s.started_by
        WHERE s.campaign_id = $1 ORDER BY s.started_at DESC LIMIT 10`,
      [campaign.id]
    ),
    pool.query(
      `SELECT p.id, p.campaign_id AS "campaignId", p.text, p.image_filename AS "imageFilename",
              json_build_object('id', u.id, 'displayName', COALESCE(NULLIF(u.display_name, ''), u.username)) AS "createdBy",
              p.created_at AS "createdAt"
         FROM shared_posts p
         LEFT JOIN users u ON u.id = p.author_id
        WHERE p.campaign_id = $1 ORDER BY p.created_at DESC LIMIT 20`,
      [campaign.id]
    ),
    pool.query(
      `SELECT count(*)::int AS "memberCount",
              (SELECT count(*)::int FROM characters ch WHERE ch.campaign_id = $1 AND ($2 OR ch.owner_id = $3)) AS "characterCount"
         FROM campaign_members WHERE campaign_id = $1`,
      [campaign.id, canManage, req.user.id]
    ),
  ]);
  const shares = shareResult.rows.map((row) => ({
    id: row.id, campaignId: row.campaignId, text: row.text, imageUrl: row.imageFilename ? `/api/shares/${row.id}/image` : null,
    createdBy: row.createdBy, createdAt: row.createdAt,
  }));
  const summary = await campaignSummary({
    ...campaign, masterId: campaign.ownerId, masterDisplayName: membersResult.rows.find((item) => item.id === campaign.ownerId)?.displayName || 'Mestre',
    role: canManage ? 'GM' : 'PLAYER', memberCount: countResult.rows[0]?.memberCount, characterCount: countResult.rows[0]?.characterCount,
    activeSessionId: activeSessionResult.rows[0]?.id, activeSessionStartedAt: activeSessionResult.rows[0]?.startedAt,
  });
  const characters = await Promise.all(characterResult.rows.map(characterSummary));
  const currentSession = activeSessionResult.rows[0] || null;
  res.json({
    campaign: summary,
    members: membersResult.rows,
    characters,
    currentSession,
    sessionHistory: historyResult.rows,
    shares,
  });
}));

campaignsRouter.patch('/:campaignId', asyncRoute(async (req, res) => {
  const { campaign, canManage } = await campaignAccess(req.user, req.params.campaignId);
  if (!canManage) throw new HttpError(403, 'forbidden', 'Ação não permitida.');
  const parsed = z.object({
    minimumAbilityScore: z.number().int().min(3).max(18).nullable().optional(),
  }).strict().safeParse(req.body);
  if (!parsed.success || parsed.data.minimumAbilityScore === undefined) {
    throw new HttpError(400, 'invalid_input', 'Informe um limite de atributo entre 3 e 18 ou null para removê-lo.');
  }
  const result = await pool.query(
    `UPDATE campaigns SET minimum_ability_score = $2, updated_at = now()
      WHERE id = $1
      RETURNING minimum_ability_score AS "minimumAbilityScore"`,
    [campaign.id, parsed.data.minimumAbilityScore]
  );
  if (!result.rows[0]) throw notFound();
  res.json({ campaign: { id: campaign.id, minimumAbilityScore: result.rows[0].minimumAbilityScore } });
}));

campaignsRouter.post('/:campaignId/members', asyncRoute(async (req, res) => {
  const { campaign, canManage } = await campaignAccess(req.user, req.params.campaignId);
  if (!canManage) throw new HttpError(403, 'forbidden', 'Ação não permitida.');
  const parsed = z.object({ username: z.string().trim().min(1).max(32) }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Informe um usuário cadastrado.');
  const target = await pool.query(
    'SELECT id, username, display_name AS "displayName", role FROM users WHERE username = $1',
    [parsed.data.username.toLowerCase()]
  );
  const user = target.rows[0];
  if (!user) throw notFound();
  if (user.id === campaign.ownerId) throw new HttpError(409, 'already_member', 'O mestre já está nesta campanha.');
  await pool.query(
    `INSERT INTO campaign_members(campaign_id, user_id, role, added_by)
     VALUES ($1, $2, 'PLAYER', $3)
     ON CONFLICT (campaign_id, user_id) DO NOTHING`,
    [campaign.id, user.id, req.user.id]
  );
  res.status(201).json({ member: { id: user.id, username: user.username, displayName: user.displayName, role: 'PLAYER' } });
}));

campaignsRouter.patch('/:campaignId/members/:userId/role', asyncRoute(async (req, res) => {
  const { campaign, canManage } = await campaignAccess(req.user, req.params.campaignId);
  if (!canManage) throw new HttpError(403, 'forbidden', 'Ação não permitida.');
  const parsed = z.object({ role: z.enum(['GM', 'PLAYER']) }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Papel inválido.');
  if (req.params.userId === campaign.ownerId && parsed.data.role !== 'GM') {
    throw new HttpError(409, 'owner_member', 'O proprietário da campanha precisa continuar como mestre.');
  }
  const result = await pool.query(
    `UPDATE campaign_members cm
        SET role = $1
      FROM users u
      WHERE cm.campaign_id = $2 AND cm.user_id = $3 AND u.id = cm.user_id
      RETURNING u.id, u.username, u.display_name AS "displayName", cm.role`,
    [parsed.data.role, campaign.id, req.params.userId]
  );
  if (!result.rows[0]) throw notFound();
  res.json({ member: result.rows[0] });
}));

campaignsRouter.delete('/:campaignId/members/:userId', asyncRoute(async (req, res) => {
  const { campaign, canManage } = await campaignAccess(req.user, req.params.campaignId);
  if (!canManage) throw new HttpError(403, 'forbidden', 'Ação não permitida.');
  if (req.params.userId === campaign.ownerId) throw new HttpError(409, 'owner_member', 'O mestre proprietário não pode ser removido.');
  const result = await pool.query(
    'DELETE FROM campaign_members WHERE campaign_id = $1 AND user_id = $2 RETURNING user_id',
    [campaign.id, req.params.userId]
  );
  if (!result.rowCount) throw notFound();
  res.status(204).end();
}));
