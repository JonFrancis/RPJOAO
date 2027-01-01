import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../db.js';
import { asyncRoute, campaignAccess, HttpError, requireAuth, requireCampaignManager } from '../security.js';

export const sessionsRouter = Router();
sessionsRouter.use(requireAuth);

function creatorSummary(user) {
  return { id: user.id, displayName: user.displayName || user.username || 'Mestre' };
}

sessionsRouter.get('/campaigns/:campaignId/sessions', asyncRoute(async (req, res) => {
  const { campaign } = await campaignAccess(req.user, req.params.campaignId);
  const sessionResult = await pool.query(
    `SELECT s.id, s.campaign_id AS "campaignId", s.started_at AS "startedAt", s.ended_at AS "endedAt",
            s.paused_at AS "pausedAt", s.paused_seconds AS "pausedSeconds",
            CASE WHEN s.ended_at IS NULL THEN 'active' ELSE 'ended' END AS status,
            json_build_object('id', u.id, 'displayName', COALESCE(NULLIF(u.display_name, ''), u.username)) AS "createdBy"
       FROM campaign_sessions s
       LEFT JOIN users u ON u.id = s.started_by
      WHERE s.campaign_id = $1 ORDER BY s.started_at DESC LIMIT 100`,
    [campaign.id]
  );
  const ids = sessionResult.rows.map((session) => session.id);
  const eventsResult = ids.length
    ? await pool.query(
        `SELECT e.id, e.session_id AS "sessionId", e.kind, e.text, e.amount,
                json_build_object('id', u.id, 'displayName', COALESCE(NULLIF(u.display_name, ''), u.username)) AS "createdBy",
                e.created_at AS "createdAt"
           FROM session_events e
           LEFT JOIN users u ON u.id = e.created_by
          WHERE e.session_id = ANY($1::uuid[]) ORDER BY e.created_at ASC`,
        [ids]
      )
    : { rows: [] };
  const eventsBySession = new Map();
  for (const event of eventsResult.rows) {
    const list = eventsBySession.get(event.sessionId) || [];
    list.push(event);
    eventsBySession.set(event.sessionId, list);
  }
  res.json({ sessions: sessionResult.rows.map((session) => ({ ...session, events: eventsBySession.get(session.id) || [] })) });
}));

sessionsRouter.post('/campaigns/:campaignId/sessions/start', asyncRoute(async (req, res) => {
  const campaign = await requireCampaignManager(req.user, req.params.campaignId);
  try {
    const result = await pool.query(
      `INSERT INTO campaign_sessions(campaign_id, started_by)
       VALUES ($1, $2)
       RETURNING id, campaign_id AS "campaignId", started_at AS "startedAt", ended_at AS "endedAt",
                 paused_at AS "pausedAt", paused_seconds AS "pausedSeconds", 'active' AS status`,
      [campaign.id, req.user.id]
    );
    res.status(201).json({ session: { ...result.rows[0], createdBy: creatorSummary(req.user), events: [] } });
  } catch (error) {
    if (error.code === '23505') throw new HttpError(409, 'session_active', 'Já existe uma sessão ativa nesta campanha.');
    throw error;
  }
}));

sessionsRouter.post('/campaigns/:campaignId/sessions/:sessionId/pause', asyncRoute(async (req, res) => {
  const campaign = await requireCampaignManager(req.user, req.params.campaignId);
  const result = await pool.query(
    'UPDATE campaign_sessions SET paused_at = now() WHERE id = $1 AND campaign_id = $2 AND ended_at IS NULL AND paused_at IS NULL RETURNING id, campaign_id AS "campaignId", started_at AS "startedAt", ended_at AS "endedAt", paused_at AS "pausedAt", paused_seconds AS "pausedSeconds", \'active\' AS status, started_by AS "startedBy"',
    [req.params.sessionId, campaign.id]
  );
  if (!result.rows[0]) throw new HttpError(409, 'session_not_running', 'A sessão não está em andamento ou já está pausada.');
  const row = result.rows[0];
  const creatorResult = await pool.query(
    "SELECT id, COALESCE(NULLIF(display_name, ''), username, 'Mestre') AS display_name FROM users WHERE id = $1",
    [row.startedBy]
  );
  const creator = creatorResult.rows[0];
  const { startedBy, ...session } = row;
  res.json({ session: { ...session, createdBy: { id: creator?.id ?? startedBy, displayName: creator?.display_name || 'Mestre' }, events: [] } });
}));

sessionsRouter.post('/campaigns/:campaignId/sessions/:sessionId/resume', asyncRoute(async (req, res) => {
  const campaign = await requireCampaignManager(req.user, req.params.campaignId);
  const result = await pool.query(
    'UPDATE campaign_sessions SET paused_seconds = paused_seconds + GREATEST(0, floor(extract(epoch FROM (now() - paused_at)))::integer), paused_at = NULL WHERE id = $1 AND campaign_id = $2 AND ended_at IS NULL AND paused_at IS NOT NULL RETURNING id, campaign_id AS "campaignId", started_at AS "startedAt", ended_at AS "endedAt", paused_at AS "pausedAt", paused_seconds AS "pausedSeconds", \'active\' AS status, started_by AS "startedBy"',
    [req.params.sessionId, campaign.id]
  );
  if (!result.rows[0]) throw new HttpError(409, 'session_not_paused', 'A sessão não está pausada.');
  const row = result.rows[0];
  const creatorResult = await pool.query(
    "SELECT id, COALESCE(NULLIF(display_name, ''), username, 'Mestre') AS display_name FROM users WHERE id = $1",
    [row.startedBy]
  );
  const creator = creatorResult.rows[0];
  const { startedBy, ...session } = row;
  res.json({ session: { ...session, createdBy: { id: creator?.id ?? startedBy, displayName: creator?.display_name || 'Mestre' }, events: [] } });
}));

sessionsRouter.post('/campaigns/:campaignId/sessions/:sessionId/end', asyncRoute(async (req, res) => {
  const campaign = await requireCampaignManager(req.user, req.params.campaignId);
  const result = await pool.query(
    `UPDATE campaign_sessions
          SET ended_at = now(),
              paused_seconds = paused_seconds + CASE
                WHEN paused_at IS NOT NULL THEN GREATEST(0, floor(extract(epoch FROM (now() - paused_at)))::integer)
                ELSE 0
              END,
              paused_at = NULL
        WHERE id = $1 AND campaign_id = $2 AND ended_at IS NULL
        RETURNING id, campaign_id AS "campaignId", started_at AS "startedAt", ended_at AS "endedAt",
                  paused_at AS "pausedAt", paused_seconds AS "pausedSeconds",
                  'ended' AS status, started_by AS "startedBy"`,
    [req.params.sessionId, campaign.id]
  );
  if (!result.rows[0]) throw new HttpError(404, 'not_found', 'Sessão ativa não encontrada.');
  const { startedBy, ...endedSession } = result.rows[0];
  const creatorResult = await pool.query(
    "SELECT id, COALESCE(NULLIF(display_name, ''), username, 'Mestre') AS display_name FROM users WHERE id = $1",
    [startedBy]
  );
  const creator = creatorResult.rows[0];
  res.json({
    session: {
      ...endedSession,
      createdBy: { id: creator?.id ?? startedBy, displayName: creator?.display_name || 'Mestre' },
      events: [],
    },
  });
}));

sessionsRouter.post('/campaigns/:campaignId/sessions/:sessionId/events', asyncRoute(async (req, res) => {
  const campaign = await requireCampaignManager(req.user, req.params.campaignId);
  const parsed = z.object({
    kind: z.enum(['note', 'xp', 'encounter']),
    text: z.string().trim().min(1).max(2000),
    amount: z.number().int().min(0).max(100000).optional(),
  }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Confira o tipo, texto e XP do registro.');
  if (parsed.data.kind === 'xp' && parsed.data.amount === undefined) {
    throw new HttpError(400, 'invalid_input', 'Informe a quantidade de XP.');
  }
  const event = await withTransaction(async (client) => {
    const session = await client.query(
      'SELECT id, ended_at AS "endedAt", paused_at AS "pausedAt" FROM campaign_sessions WHERE id = $1 AND campaign_id = $2 FOR UPDATE',
      [req.params.sessionId, campaign.id]
    );
    if (!session.rowCount) throw new HttpError(404, 'not_found', 'Sessão não encontrada.');
    if (session.rows[0].endedAt) throw new HttpError(409, 'session_ended', 'Não é possível registrar eventos em uma sessão encerrada.');
    if (session.rows[0].pausedAt) throw new HttpError(409, 'session_paused', 'Retome a sessão antes de registrar eventos.');
    const result = await client.query(
      'INSERT INTO session_events(session_id, created_by, kind, text, amount) VALUES ($1, $2, $3, $4, $5) RETURNING id, session_id AS "sessionId", kind, text, amount, created_at AS "createdAt"',
      [req.params.sessionId, req.user.id, parsed.data.kind, parsed.data.text, parsed.data.amount ?? null]
    );
    return result.rows[0];
  });
  res.status(201).json({ event: { ...event, createdBy: creatorSummary(req.user) } });
}));
