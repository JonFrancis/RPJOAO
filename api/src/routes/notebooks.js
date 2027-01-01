import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../db.js';
import { createNotebookItem, assertNotebookCardSnapshot, lockNotebookCharacter, updateNotebookCardPositions } from '../notebook-service.js';
import { asyncRoute, HttpError, notFound, requireAuth } from '../security.js';

export const notebooksRouter = Router();
notebooksRouter.use(requireAuth);

const noteColumns = `id, character_id AS "characterId", kind, title, content,
  sort_order AS "sortOrder", x, y, created_at AS "createdAt", updated_at AS "updatedAt"`;

function formatNote(row, owner = null) {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    content: row.content,
    sortOrder: row.sortOrder,
    x: row.x,
    y: row.y,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(owner ? { owner } : {}),
  };
}

async function getCharacter(characterId) {
  const result = await pool.query(
    `SELECT ch.id, ch.owner_id AS "ownerId", ch.campaign_id AS "campaignId",
            ch.name, campaign.name AS "campaignName",
            owner.display_name AS "ownerDisplayName"
       FROM characters ch
       JOIN campaigns campaign ON campaign.id = ch.campaign_id
       JOIN users owner ON owner.id = ch.owner_id
      WHERE ch.id = $1`,
    [characterId]
  );
  if (!result.rows[0]) throw notFound();
  return result.rows[0];
}

async function requireOwner(character, userId) {
  if (character.ownerId !== userId) throw notFound();
}

async function getCampaignMember(campaignId, userId) {
  const result = await pool.query(
    `SELECT u.id, u.username, u.display_name AS "displayName", cm.role
       FROM campaign_members cm JOIN users u ON u.id = cm.user_id
      WHERE cm.campaign_id = $1 AND cm.user_id = $2`,
    [campaignId, userId]
  );
  if (!result.rows[0]) throw notFound();
  return result.rows[0];
}

const noteCreateSchema = z.object({
  kind: z.enum(['page', 'card']),
  title: z.string().trim().min(1).max(200),
  content: z.string().max(50000).optional().default(''),
  sortOrder: z.number().int().min(-100000).max(100000).optional().default(0),
  x: z.number().int().min(-10000).max(10000).optional().default(0),
  y: z.number().int().min(-10000).max(10000).optional().default(0),
  expectedPositions: z.array(z.object({
    id: z.string().uuid(),
    x: z.number().int().min(-10000).max(10000).nullable(),
    y: z.number().int().min(-10000).max(10000).nullable(),
  }).strict()).optional(),
  reflowPositions: z.array(z.object({
    id: z.string().uuid(),
    x: z.number().int().min(-10000).max(10000),
    y: z.number().int().min(-10000).max(10000),
  }).strict()).optional(),
}).strict();

const notePatchSchema = z.object({
  kind: z.enum(['page', 'card']).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  content: z.string().max(50000).optional(),
  sortOrder: z.number().int().min(-100000).max(100000).optional(),
  x: z.number().int().min(-10000).max(10000).optional(),
  y: z.number().int().min(-10000).max(10000).optional(),
}).strict();

notebooksRouter.get('/characters/:characterId/notes', asyncRoute(async (req, res) => {
  const character = await getCharacter(req.params.characterId);
  const characterSummary = {
    id: character.id,
    name: character.name,
    campaignId: character.campaignId,
    campaignName: character.campaignName,
  };
  if (character.ownerId === req.user.id) {
    const [itemsResult, sharesResult] = await Promise.all([
      pool.query(
        `SELECT ${noteColumns} FROM character_notebook_items
          WHERE character_id = $1 AND owner_id = $2
          ORDER BY sort_order, created_at, id`,
        [character.id, req.user.id]
      ),
      pool.query(
        `SELECT share.id, share.scope, share.note_id AS "noteId",
                share.created_at AS "createdAt",
                recipient.id AS "userId", recipient.username,
                recipient.display_name AS "displayName",
                item.title AS "noteTitle"
           FROM character_notebook_shares share
           JOIN users recipient ON recipient.id = share.recipient_id
           LEFT JOIN character_notebook_items item ON item.id = share.note_id
          WHERE share.character_id = $1 AND share.owner_id = $2
          ORDER BY share.created_at DESC`,
        [character.id, req.user.id]
      ),
    ]);
    const shareRows = sharesResult.rows;
    return res.json({
      character: characterSummary,
      access: 'owner',
      items: itemsResult.rows.map((row) => formatNote(row)),
      notebookShares: shareRows.filter((share) => share.scope === 'notebook'),
      pageShares: shareRows.filter((share) => share.scope === 'page'),
    });
  }

  await getCampaignMember(character.campaignId, req.user.id);
  const sharesResult = await pool.query(
    `SELECT 1
       FROM character_notebook_shares
      WHERE character_id = $1 AND owner_id = $2 AND recipient_id = $3
      LIMIT 1`,
    [character.id, character.ownerId, req.user.id]
  );
  if (!sharesResult.rows[0]) throw notFound();
  const itemsResult = await pool.query(
    `SELECT ${noteColumns}
       FROM character_notebook_items item
      WHERE item.character_id = $1 AND item.owner_id = $2
        AND (
          EXISTS (
            SELECT 1 FROM character_notebook_shares whole
             WHERE whole.character_id = $1 AND whole.owner_id = $2
               AND whole.recipient_id = $3 AND whole.scope = 'notebook'
          )
          OR EXISTS (
            SELECT 1 FROM character_notebook_shares page
             WHERE page.character_id = $1 AND page.owner_id = $2
               AND page.recipient_id = $3 AND page.scope = 'page'
               AND page.note_id = item.id
          )
        )
      ORDER BY item.sort_order, item.created_at, item.id`,
    [character.id, character.ownerId, req.user.id]
  );
  const owner = { id: character.ownerId, displayName: character.ownerDisplayName };
  res.json({
    character: characterSummary,
    access: 'shared',
    items: itemsResult.rows.map((row) => formatNote(row, owner)),
  });
}));

notebooksRouter.post('/characters/:characterId/notes', asyncRoute(async (req, res) => {
  const character = await getCharacter(req.params.characterId);
  await requireOwner(character, req.user.id);
  const parsed = noteCreateSchema.safeParse(req.body);
  if (!parsed.success
      || (parsed.data?.kind === 'card' && (!parsed.data.expectedPositions || !parsed.data.reflowPositions))
      || (parsed.data?.kind === 'page' && (parsed.data.expectedPositions || parsed.data.reflowPositions))) {
    throw new HttpError(400, 'invalid_input', 'Confira tipo, título, conteúdo e posição da anotação.');
  }
  const result = await withTransaction((client) => createNotebookItem(client, {
    characterId: character.id,
    ownerId: req.user.id,
    ...parsed.data,
  }));
  res.status(201).json({
    item: formatNote(result.item),
    items: result.items.map((item) => formatNote(item)),
  });
}));

notebooksRouter.patch('/characters/:characterId/notes/positions', asyncRoute(async (req, res) => {
  const character = await getCharacter(req.params.characterId);
  await requireOwner(character, req.user.id);
  const coordinate = z.number().int().min(-10000).max(10000);
  const snapshotPosition = z.object({
    id: z.string().uuid(),
    x: coordinate.nullable(),
    y: coordinate.nullable(),
  }).strict();
  const parsed = z.object({
    positions: z.array(z.object({
      id: z.string().uuid(),
      x: coordinate,
      y: coordinate,
    }).strict()).min(1).max(2),
    expectedPositions: z.array(snapshotPosition),
  }).strict().safeParse(req.body);
  if (!parsed.success || new Set(parsed.data?.positions.map((position) => position.id)).size !== parsed.data?.positions.length) {
    throw new HttpError(400, 'invalid_input', 'Informe um ou dois cartões diferentes para reorganizar.');
  }

  const rows = await withTransaction((client) => updateNotebookCardPositions(client, {
    characterId: character.id,
    ownerId: req.user.id,
    expectedPositions: parsed.data.expectedPositions,
    positions: parsed.data.positions,
  }));
  res.json({ items: rows.map((row) => formatNote(row)) });
}));

notebooksRouter.patch('/characters/:characterId/notes/:noteId', asyncRoute(async (req, res) => {
  const character = await getCharacter(req.params.characterId);
  await requireOwner(character, req.user.id);
  const coordinate = z.number().int().min(-10000).max(10000);
  const parsed = notePatchSchema.extend({
    expectedPosition: z.object({ x: coordinate.nullable(), y: coordinate.nullable() }).strict().optional(),
    expectedPositions: z.array(z.object({
      id: z.string().uuid(),
      x: coordinate.nullable(),
      y: coordinate.nullable(),
    }).strict()).optional(),
  }).strict().safeParse(req.body);
  const hasX = parsed.success && Object.hasOwn(parsed.data, 'x');
  const hasY = parsed.success && Object.hasOwn(parsed.data, 'y');
  if (!parsed.success || Object.keys(parsed.data || {}).length === 0
      || hasX !== hasY
      || (hasX && !parsed.data.expectedPosition)
      || (!hasX && (parsed.data.expectedPosition || parsed.data.expectedPositions))) {
    throw new HttpError(400, 'invalid_input', 'Informe ao menos um campo válido para atualizar e a posição esperada quando mover um item.');
  }

  const result = await withTransaction(async (client) => {
    await lockNotebookCharacter(client, character.id, req.user.id);
    if (hasX) {
      const current = await client.query(
        `SELECT id, kind, x, y FROM character_notebook_items
          WHERE id = $1 AND character_id = $2 AND owner_id = $3
          FOR UPDATE`,
        [req.params.noteId, character.id, req.user.id]
      );
      if (!current.rows[0]) throw notFound();
      const item = current.rows[0];
      if (item.x !== parsed.data.expectedPosition.x || item.y !== parsed.data.expectedPosition.y) {
        throw new HttpError(409, 'notebook_positions_conflict', 'O quadro mudou em outra aba. Recarregue as anotações antes de mover os cartões.');
      }
      if (item.kind === 'card') {
        await assertNotebookCardSnapshot(client, {
          characterId: character.id,
          ownerId: req.user.id,
          expectedPositions: parsed.data.expectedPositions,
        });
      }
    }

    const updated = await client.query(
      `UPDATE character_notebook_items
          SET kind = COALESCE($4, kind),
              title = COALESCE($5, title),
              content = COALESCE($6, content),
              sort_order = COALESCE($7, sort_order),
              x = COALESCE($8, x),
              y = COALESCE($9, y),
              updated_at = now()
        WHERE id = $1 AND character_id = $2 AND owner_id = $3
        RETURNING ${noteColumns}`,
      [
        req.params.noteId, character.id, req.user.id,
        parsed.data.kind ?? null, parsed.data.title ?? null, parsed.data.content ?? null,
        parsed.data.sortOrder ?? null, parsed.data.x ?? null, parsed.data.y ?? null,
      ]
    );
    if (!updated.rows[0]) throw notFound();
    return updated;
  });
  res.json({ item: formatNote(result.rows[0]) });
}));

notebooksRouter.delete('/characters/:characterId/notes/:noteId', asyncRoute(async (req, res) => {
  const character = await getCharacter(req.params.characterId);
  await requireOwner(character, req.user.id);
  const result = await withTransaction(async (client) => {
    await lockNotebookCharacter(client, character.id, req.user.id);
    return client.query(
      'DELETE FROM character_notebook_items WHERE id = $1 AND character_id = $2 AND owner_id = $3 RETURNING id',
      [req.params.noteId, character.id, req.user.id]
    );
  });
  if (!result.rows[0]) throw notFound();
  res.status(204).end();
}));

notebooksRouter.get('/characters/:characterId/notes/members', asyncRoute(async (req, res) => {
  const character = await getCharacter(req.params.characterId);
  await requireOwner(character, req.user.id);
  const result = await pool.query(
    `SELECT u.id, u.username, u.display_name AS "displayName", cm.role
       FROM campaign_members cm JOIN users u ON u.id = cm.user_id
      WHERE cm.campaign_id = $1 AND cm.user_id <> $2
      ORDER BY u.display_name, u.username`,
    [character.campaignId, req.user.id]
  );
  res.json({ members: result.rows });
}));

notebooksRouter.post('/characters/:characterId/notes/shares', asyncRoute(async (req, res) => {
  const character = await getCharacter(req.params.characterId);
  await requireOwner(character, req.user.id);
  const parsed = z.object({
    scope: z.enum(['notebook', 'page']),
    noteId: z.string().uuid().optional(),
    userId: z.string().uuid(),
  }).strict().safeParse(req.body);
  if (!parsed.success
      || (parsed.data.scope === 'page' && !parsed.data.noteId)
      || (parsed.data.scope === 'notebook' && parsed.data.noteId)) {
    throw new HttpError(400, 'invalid_input', 'Informe a pessoa e escolha o caderno inteiro ou uma página.');
  }
  if (parsed.data.userId === req.user.id) {
    throw new HttpError(409, 'self_share', 'O caderno já pertence a esta conta.');
  }
  await getCampaignMember(character.campaignId, req.user.id);
  const recipient = await getCampaignMember(character.campaignId, parsed.data.userId);
  let noteId = null;
  if (parsed.data.scope === 'page') {
    const target = await pool.query(
      `SELECT id, kind FROM character_notebook_items
        WHERE id = $1 AND character_id = $2 AND owner_id = $3`,
      [parsed.data.noteId, character.id, req.user.id]
    );
    if (!target.rows[0]) throw notFound();
    if (target.rows[0].kind !== 'page') {
      throw new HttpError(422, 'invalid_share_scope', 'Só é possível compartilhar uma página individualmente.');
    }
    noteId = target.rows[0].id;
  }
  const result = await pool.query(
    `INSERT INTO character_notebook_shares(character_id, owner_id, recipient_id, scope, note_id)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT DO NOTHING
     RETURNING id, scope, note_id AS "noteId", created_at AS "createdAt"`,
    [character.id, req.user.id, recipient.id, parsed.data.scope, noteId]
  );
  const share = result.rows[0] || (await pool.query(
    `SELECT id, scope, note_id AS "noteId", created_at AS "createdAt"
       FROM character_notebook_shares
      WHERE character_id = $1 AND owner_id = $2 AND recipient_id = $3
        AND scope = $4 AND note_id IS NOT DISTINCT FROM $5
      LIMIT 1`,
    [character.id, req.user.id, recipient.id, parsed.data.scope, noteId]
  )).rows[0];
  if (!share) throw new HttpError(409, 'share_conflict', 'Não foi possível salvar este compartilhamento.');
  res.status(result.rows[0] ? 201 : 200).json({
    share: {
      ...share,
      user: { id: recipient.id, username: recipient.username, displayName: recipient.displayName },
    },
  });
}));

notebooksRouter.delete('/characters/:characterId/notes/shares', asyncRoute(async (req, res) => {
  const character = await getCharacter(req.params.characterId);
  await requireOwner(character, req.user.id);
  const parsed = z.object({ shareId: z.string().uuid() }).strict().safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Informe o compartilhamento que deseja revogar.');
  const result = await pool.query(
    'DELETE FROM character_notebook_shares WHERE id = $1 AND character_id = $2 AND owner_id = $3 RETURNING id',
    [parsed.data.shareId, character.id, req.user.id]
  );
  if (!result.rows[0]) throw notFound();
  res.status(204).end();
}));

notebooksRouter.get('/notes/shared', asyncRoute(async (req, res) => {
  const result = await pool.query(
    `SELECT share.id, share.scope, share.created_at AS "sharedAt",
            share.note_id AS "noteId", character.id AS "characterId",
            character.name AS "characterName", character.campaign_id AS "campaignId",
            campaign.name AS "campaignName", owner.id AS "ownerId",
            owner.display_name AS "ownerDisplayName", item.title AS title
       FROM character_notebook_shares share
       JOIN characters character ON character.id = share.character_id AND character.owner_id = share.owner_id
       JOIN campaigns campaign ON campaign.id = character.campaign_id
       JOIN users owner ON owner.id = share.owner_id
       JOIN campaign_members member ON member.campaign_id = character.campaign_id AND member.user_id = share.recipient_id
       LEFT JOIN character_notebook_items item ON item.id = share.note_id
      WHERE share.recipient_id = $1
      ORDER BY share.created_at DESC`,
    [req.user.id]
  );
  res.json({
    notes: result.rows.map((row) => ({
      id: row.id,
      characterId: row.characterId,
      characterName: row.characterName,
      campaignId: row.campaignId,
      campaignName: row.campaignName,
      ownerId: row.ownerId,
      ownerDisplayName: row.ownerDisplayName,
      noteId: row.noteId,
      title: row.scope === 'notebook' ? 'Caderno inteiro' : row.title,
      scope: row.scope,
      sharedAt: row.sharedAt,
    })),
  });
}));
