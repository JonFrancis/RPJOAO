import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../db.js';
import { asyncRoute, campaignAccess, HttpError, notFound, requireAuth } from '../security.js';

export const rollsRouter = Router();
rollsRouter.use(requireAuth);

const rollSchema = z.object({
  expression: z.string().trim().min(3).max(24),
  reason: z.string().trim().min(1).max(200),
  visibility: z.enum(['public', 'gm']).optional().default('public'),
  characterId: z.string().uuid().optional(),
  requestId: z.string().uuid().optional(),
  mode: z.enum(['normal', 'advantage', 'disadvantage']).optional().default('normal'),
}).strict();

function parseExpression(expression, mode) {
  const normalized = expression.replace(/\s+/g, '').toLowerCase();
  const match = /^([1-9]\d{0,2})d(4|6|8|10|12|20|100)([+-]\d{1,3})?$/.exec(normalized);
  if (!match) throw new HttpError(400, 'invalid_dice_expression', 'Use uma expressão segura como 1d20+3.');
  const count = Number(match[1]);
  const sides = Number(match[2]);
  const modifier = match[3] ? Number(match[3]) : 0;
  if (count > 100 || Math.abs(modifier) > 999) {
    throw new HttpError(400, 'invalid_dice_expression', 'A rolagem excede os limites permitidos.');
  }
  if (mode !== 'normal' && (count !== 1 || sides !== 20)) {
    throw new HttpError(400, 'invalid_roll_mode', 'Vantagem e desvantagem exigem uma rolagem de 1d20.');
  }
  return { normalized, count, sides, modifier };
}

function rollDice(parsed, mode) {
  const count = mode === 'normal' ? parsed.count : 2;
  const results = Array.from({ length: count }, () => randomInt(1, parsed.sides + 1));
  let kept = results;
  if (mode === 'advantage') kept = [Math.max(...results)];
  if (mode === 'disadvantage') kept = [Math.min(...results)];
  const total = kept.reduce((sum, value) => sum + value, 0) + parsed.modifier;
  return {
    dice: { count, sides: parsed.sides, results, kept, mode },
    results,
    kept,
    modifier: parsed.modifier,
    total,
  };
}

function parseSequenceCursor(value) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,18})$/.test(value)) return null;
  if (value.length === 19 && value > '9223372036854775807') return null;
  return value;
}

function rollCursorKeys() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error('SESSION_SECRET is not configured for roll cursors.');
  return {
    encryptionKey: createHmac('sha256', secret).update('rpjoao:roll-cursor:encryption:v1').digest(),
    signingKey: createHmac('sha256', secret).update('rpjoao:roll-cursor:signature:v1').digest(),
  };
}

function rollCursorMac(signingKey, payload, body) {
  return createHmac('sha256', signingKey)
    .update('rpjoao-roll-cursor-v1\n')
    .update(payload.campaignId).update('\n')
    .update(payload.userId).update('\n')
    .update(payload.space).update('\n')
    .update(payload.sequence).update('\n')
    .update(body)
    .digest();
}

function createRollCursor(campaignId, userId, space, sequence) {
  const { encryptionKey, signingKey } = rollCursorKeys();
  const payload = { version: 1, campaignId, userId, space, sequence: String(sequence) };
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const body = [iv, ciphertext, tag].map((part) => part.toString('base64url')).join('.');
  const signature = rollCursorMac(signingKey, payload, body).toString('base64url');
  return 'rc1.' + body + '.' + signature;
}

function readRollCursor(token, expectedCampaignId, expectedUserId) {
  if (typeof token !== 'string' || token.length < 80 || token.length > 512) return null;
  const parts = token.split('.');
  if (parts.length !== 5 || parts[0] !== 'rc1') return null;
  const [, ivText, ciphertextText, tagText, signatureText] = parts;
  if (!/^[A-Za-z0-9_-]{16}$/.test(ivText)
    || !/^[A-Za-z0-9_-]{1,384}$/.test(ciphertextText)
    || !/^[A-Za-z0-9_-]{22}$/.test(tagText)
    || !/^[A-Za-z0-9_-]{43}$/.test(signatureText)) return null;
  try {
    const iv = Buffer.from(ivText, 'base64url');
    const ciphertext = Buffer.from(ciphertextText, 'base64url');
    const tag = Buffer.from(tagText, 'base64url');
    const providedSignature = Buffer.from(signatureText, 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || providedSignature.length !== 32) return null;
    const { encryptionKey, signingKey } = rollCursorKeys();
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const payload = JSON.parse(plaintext);
    if (!payload || payload.version !== 1
      || typeof payload.campaignId !== 'string'
      || typeof payload.userId !== 'string'
      || typeof payload.space !== 'string'
      || typeof payload.sequence !== 'string') return null;
    const body = [ivText, ciphertextText, tagText].join('.');
    const expectedSignature = rollCursorMac(signingKey, payload, body);
    if (!timingSafeEqual(providedSignature, expectedSignature)) return null;
    if (payload.campaignId !== expectedCampaignId || payload.userId !== expectedUserId
      || (payload.space !== 'g' && payload.space !== 'p')) return null;
    const sequence = parseSequenceCursor(payload.sequence);
    if (sequence === null) return null;
    return { space: payload.space, sequence };
  } catch {
    return null;
  }
}

function formatRoll(row, canManage) {
  const dice = row.dice || {};
  const eventSequence = canManage ? row.eventSequence : row.publicEventSequence;
  return {
    id: row.id,
    requestId: row.requestId ?? row.request_id ?? null,
    eventSequence: String(eventSequence),
    campaignId: row.campaignId,
    sessionId: row.sessionId ?? null,
    actor: { id: row.actorId, displayName: row.actorLabel },
    character: row.characterId ? { id: row.characterId, name: row.characterLabel } : null,
    characterId: row.characterId ?? null,
    characterLabel: row.characterLabel ?? null,
    expression: row.expression,
    reason: row.reason,
    visibility: row.visibility,
    mode: row.mode,
    dice,
    results: Array.isArray(dice.results) ? dice.results : [],
    kept: Array.isArray(dice.kept) ? dice.kept : [],
    modifier: row.modifier,
    total: row.total,
    createdAt: row.createdAt,
  };
}
const rollSelect = 'id, request_id AS "requestId", event_sequence AS "eventSequence", public_event_sequence AS "publicEventSequence", campaign_id AS "campaignId", session_id AS "sessionId", actor_id AS "actorId", actor_label AS "actorLabel", character_id AS "characterId", character_label AS "characterLabel", expression, reason, visibility, mode, dice, modifier, total, created_at AS "createdAt"';

rollsRouter.post('/campaigns/:campaignId/rolls', asyncRoute(async (req, res) => {
  const { campaign, canManage } = await campaignAccess(req.user, req.params.campaignId);
  const parsedInput = rollSchema.safeParse(req.body);
  if (!parsedInput.success) throw new HttpError(400, 'invalid_input', 'Confira a expressão, o motivo e a visibilidade da rolagem.');
  const input = parsedInput.data;
  if (input.visibility === 'gm' && !canManage) {
    throw new HttpError(403, 'secret_roll_forbidden', 'Somente o mestre pode fazer uma rolagem visível apenas para mestres.');
  }
  const parsedExpression = parseExpression(input.expression, input.mode);
  let character = null;
  if (input.characterId) {
    const result = await pool.query(
      'SELECT id, name, owner_id AS "ownerId" FROM characters WHERE id = $1 AND campaign_id = $2',
      [input.characterId, campaign.id]
    );
    character = result.rows[0] || null;
    if (!character || (!canManage && character.ownerId !== req.user.id)) throw notFound();
  }
  const rolled = rollDice(parsedExpression, input.mode);
  const row = await withTransaction(async (client) => {
    const activeSession = await client.query(
      'SELECT id, paused_at AS "pausedAt" FROM campaign_sessions WHERE campaign_id = $1 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1 FOR UPDATE',
      [campaign.id]
    );
    if (activeSession.rows[0]?.pausedAt) {
      throw new HttpError(409, 'session_paused', 'Retome a sessão antes de fazer rolagens compartilhadas.');
    }
    const sequenceResult = await client.query(
      'UPDATE campaigns SET roll_sequence = roll_sequence + 1, public_roll_sequence = public_roll_sequence + CASE WHEN $2::boolean THEN 1 ELSE 0 END WHERE id = $1 RETURNING roll_sequence AS "eventSequence", public_roll_sequence AS "publicEventSequence"',
      [campaign.id, input.visibility === 'public']
    );
    if (sequenceResult.rowCount !== 1) throw notFound();
    const { eventSequence, publicEventSequence } = sequenceResult.rows[0];
    const inserted = await client.query(
      'INSERT INTO campaign_rolls(campaign_id, session_id, actor_id, actor_label, character_id, character_label, expression, reason, visibility, mode, dice, modifier, total, request_id, event_sequence, public_event_sequence) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14, $15, $16) RETURNING ' + rollSelect,
      [campaign.id, activeSession.rows[0]?.id ?? null, req.user.id, req.user.displayName,
        character?.id ?? null, character?.name ?? null, parsedExpression.normalized, input.reason,
        input.visibility, input.mode, JSON.stringify(rolled.dice), rolled.modifier, rolled.total, input.requestId ?? null,
        eventSequence, input.visibility === 'public' ? publicEventSequence : null]
    );
    await client.query('SELECT pg_notify($1, $2)', ['campaign_rolls', JSON.stringify({
      campaignId: campaign.id,
      rollId: inserted.rows[0].id,
      eventSequence: inserted.rows[0].eventSequence,
      publicEventSequence: inserted.rows[0].publicEventSequence,
      ...(inserted.rows[0].requestId ? { requestId: inserted.rows[0].requestId } : {}),
    })]);
    return inserted.rows[0];
  });
  const eventSequence = canManage ? row.eventSequence : row.publicEventSequence;
  res.status(201).json({
    roll: formatRoll(row, canManage),
    eventSequence: String(eventSequence),
    ...(row.requestId ? { requestId: row.requestId } : {}),
  });
}));

rollsRouter.get('/campaigns/:campaignId/rolls', asyncRoute(async (req, res) => {
  const { campaign, canManage } = await campaignAccess(req.user, req.params.campaignId);
  const parsed = z.coerce.number().int().min(1).max(200).optional().default(100).safeParse(req.query.limit);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'O limite deve ficar entre 1 e 200.');
  const result = await pool.query(
    'SELECT ' + rollSelect + ' FROM campaign_rolls WHERE campaign_id = $1 AND ($2::boolean OR visibility = \'public\') ORDER BY (CASE WHEN $2::boolean THEN event_sequence ELSE public_event_sequence END) DESC LIMIT $3',
    [campaign.id, canManage, parsed.data]
  );
  res.json({ rolls: result.rows.reverse().map((row) => formatRoll(row, canManage)) });
}));

rollsRouter.get('/campaigns/:campaignId/rolls/stream', asyncRoute(async (req, res) => {
  const { campaign, canManage: canManageStream } = await campaignAccess(req.user, req.params.campaignId);
  const client = await pool.connect();
  let closed = false;
  let heartbeat = null;
  let accessCheck = null;
  let accessCheckRunning = false;
  let replaying = true;
  const bufferedRollIds = new Map();
  const sentRollIds = new Set();
  const pendingRollIds = new Set();
  let deliveryQueue = Promise.resolve();
  const rememberRollId = (id) => {
    sentRollIds.add(id);
    if (sentRollIds.size > 2000) sentRollIds.delete(sentRollIds.values().next().value);
  };
  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (heartbeat) clearInterval(heartbeat);
    if (accessCheck) clearInterval(accessCheck);
    client.removeListener('notification', onNotification);
    client.query('UNLISTEN campaign_rolls')
      .catch(() => {})
      .finally(() => client.release());
  };
  const closeForAccessChange = () => {
    if (!res.writableEnded) {
      res.write('event: access_changed\ndata: {}\n\n');
      res.end();
    }
    cleanup();
  };
  const sendRoll = async (rollId, requestedRequestId) => {
    if (closed || sentRollIds.has(rollId) || pendingRollIds.has(rollId)) return;
    pendingRollIds.add(rollId);
    try {
      const result = await pool.query(
        'WITH current_access AS (SELECT actor.role AS "userRole", member.role AS "memberRole" FROM users actor LEFT JOIN campaign_members member ON member.campaign_id = $2 AND member.user_id = actor.id WHERE actor.id = $3), event_roll AS (SELECT ' + rollSelect + ' FROM campaign_rolls WHERE id = $1 AND campaign_id = $2) SELECT current_access."userRole", current_access."memberRole", event_roll.* FROM current_access LEFT JOIN event_roll ON current_access."userRole" = \'ADMIN\' OR current_access."memberRole" IS NOT NULL',
        [rollId, campaign.id, req.user.id]
      );
      const access = result.rows[0];
      if (!access || (access.userRole !== 'ADMIN' && !access.memberRole)) {
        closeForAccessChange();
        return;
      }
      if (access.id && !res.writableEnded) {
        rememberRollId(access.id);
        const canManageRoll = access.userRole === 'ADMIN' || access.memberRole === 'GM';
        if (Boolean(canManageRoll) !== canManageStream) {
          closeForAccessChange();
          return;
        }
        if (access.visibility === 'gm' && !canManageRoll) return;
        const eventSequence = String(canManageRoll ? access.eventSequence : access.publicEventSequence);
        const eventCursor = createRollCursor(campaign.id, req.user.id, canManageRoll ? 'g' : 'p', eventSequence);
        const roll = formatRoll(access, canManageRoll);
        const requestId = access.requestId || requestedRequestId || bufferedRollIds.get(rollId);
        const payload = { roll, eventSequence, ...(requestId ? { requestId } : {}) };
        res.write('id: ' + eventCursor + '\nevent: roll\ndata: ' + JSON.stringify(payload) + '\n\n');
      }
    } catch {
      if (!res.writableEnded) res.end();
      cleanup();
    } finally {
      pendingRollIds.delete(rollId);
    }
  };
  const enqueueRoll = (rollId, requestId) => {
    deliveryQueue = deliveryQueue
      .then(() => sendRoll(rollId, requestId))
      .catch(() => {});
  };
  const onNotification = (message) => {
    try {
      const payload = JSON.parse(message.payload || '{}');
      if (payload.campaignId !== campaign.id || typeof payload.rollId !== 'string') return;
      const parsedRequestId = z.string().uuid().safeParse(payload.requestId);
      const requestId = parsedRequestId.success ? parsedRequestId.data : undefined;
      if (replaying) bufferedRollIds.set(payload.rollId, requestId);
      else enqueueRoll(payload.rollId, requestId);
    } catch {
      // Ignore malformed notifications; roll rows remain available from the feed endpoint.
    }
  };
  const mapCursorToCurrentSpace = async (fromSpace, sequence) => {
    const currentSpace = canManageStream ? 'g' : 'p';
    if (fromSpace === currentSpace) return sequence;
    if (fromSpace === 'g') {
      const mapped = await pool.query(
        'SELECT MAX(public_event_sequence) AS sequence FROM campaign_rolls WHERE campaign_id = $1 AND public_event_sequence IS NOT NULL AND event_sequence <= $2::bigint',
        [campaign.id, sequence]
      );
      return mapped.rows[0]?.sequence == null ? '0' : String(mapped.rows[0].sequence);
    }
    const mapped = await pool.query(
      'SELECT event_sequence AS sequence FROM campaign_rolls WHERE campaign_id = $1 AND public_event_sequence IS NOT NULL AND public_event_sequence <= $2::bigint ORDER BY public_event_sequence DESC LIMIT 1',
      [campaign.id, sequence]
    );
    return mapped.rows[0]?.sequence == null ? '0' : String(mapped.rows[0].sequence);
  };
  const verifyCurrentAccess = async () => {
    if (closed || accessCheckRunning) return;
    accessCheckRunning = true;
    try {
      const result = await pool.query(
        'SELECT actor.role AS "userRole", member.role AS "memberRole" FROM users actor LEFT JOIN campaign_members member ON member.campaign_id = $1 AND member.user_id = actor.id WHERE actor.id = $2',
        [campaign.id, req.user.id]
      );
      const current = result.rows[0];
      const stillMember = current && (current.userRole === 'ADMIN' || current.memberRole != null);
      const canManageNow = current && (current.userRole === 'ADMIN' || current.memberRole === 'GM');
      if (!stillMember || Boolean(canManageNow) !== canManageStream) closeForAccessChange();
    } catch {
      // A transient access-check failure leaves the stream open for the next check.
    } finally {
      accessCheckRunning = false;
    }
  };
  const replayRecent = async () => {
    const rawLastEventId = req.get('last-event-id') || '';
    let cursor = readRollCursor(rawLastEventId, campaign.id, req.user.id);
    if (!cursor) {
      const legacyRollId = z.string().uuid().safeParse(rawLastEventId);
      if (legacyRollId.success) {
        const result = await pool.query(
          'SELECT event_sequence AS "eventSequence", public_event_sequence AS "publicEventSequence" FROM campaign_rolls WHERE id = $1 AND campaign_id = $2',
          [legacyRollId.data, campaign.id]
        );
        const row = result.rows[0];
        if (row) {
          if (canManageStream) {
            cursor = { space: 'g', sequence: String(row.eventSequence) };
          } else if (row.publicEventSequence != null) {
            cursor = { space: 'p', sequence: String(row.publicEventSequence) };
          } else {
            cursor = { space: 'g', sequence: String(row.eventSequence) };
          }
        }
      }
    }
    let cursorSequence = cursor
      ? await mapCursorToCurrentSpace(cursor.space, cursor.sequence)
      : null;
    if (cursorSequence === null) {
      const recent = await pool.query(
        'SELECT id FROM campaign_rolls WHERE campaign_id = $1 AND ($2::boolean OR public_event_sequence IS NOT NULL) ORDER BY (CASE WHEN $2::boolean THEN event_sequence ELSE public_event_sequence END) DESC LIMIT 100',
        [campaign.id, canManageStream]
      );
      for (const row of recent.rows.reverse()) {
        if (closed) return;
        await sendRoll(row.id);
      }
      return;
    }
    let sequence = cursorSequence;
    while (!closed) {
      const page = await pool.query(
        'SELECT id, (CASE WHEN $2::boolean THEN event_sequence ELSE public_event_sequence END) AS "eventSequence" FROM campaign_rolls WHERE campaign_id = $1 AND ($2::boolean OR public_event_sequence IS NOT NULL) AND (CASE WHEN $2::boolean THEN event_sequence ELSE public_event_sequence END) > $3::bigint ORDER BY (CASE WHEN $2::boolean THEN event_sequence ELSE public_event_sequence END) LIMIT 500',
        [campaign.id, canManageStream, sequence]
      );
      for (const row of page.rows) {
        if (closed) return;
        await sendRoll(row.id);
      }
      if (page.rows.length < 500) return;
      sequence = String(page.rows[page.rows.length - 1].eventSequence);
    }
  };
  try {
    client.on('notification', onNotification);
    await client.query('LISTEN campaign_rolls');
    res.status(200);
    res.set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    res.write(': conectado\n\n');
    heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(': ping\n\n');
    }, 25_000);
    heartbeat.unref?.();
    accessCheck = setInterval(() => { void verifyCurrentAccess(); }, 5_000);
    accessCheck.unref?.();
    res.on('close', cleanup);
    await replayRecent();
    while (!closed && bufferedRollIds.size) {
      const replayBatch = [...bufferedRollIds.entries()];
      bufferedRollIds.clear();
      for (const [rollId, requestId] of replayBatch) {
        if (closed) break;
        await sendRoll(rollId, requestId);
      }
    }
    replaying = false;
  } catch (error) {
    cleanup();
    throw error;
  }
}));
