import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { asyncRoute, characterAccess, HttpError, notFound, requireAuth } from '../security.js';

export const privateNotesRouter = Router();
privateNotesRouter.use(requireAuth);

privateNotesRouter.get('/characters/:characterId/private-note', asyncRoute(async (req, res) => {
  const { character, isOwner } = await characterAccess(req.user, req.params.characterId);
  if (!isOwner) throw notFound();
  const result = await pool.query(
    'SELECT text, updated_at AS "updatedAt" FROM private_notes WHERE character_id = $1 AND owner_id = $2',
    [character.id, req.user.id]
  );
  res.json({ text: result.rows[0]?.text ?? '', updatedAt: result.rows[0]?.updatedAt ?? null });
}));

privateNotesRouter.put('/characters/:characterId/private-note', asyncRoute(async (req, res) => {
  const { character, isOwner } = await characterAccess(req.user, req.params.characterId);
  if (!isOwner) throw notFound();
  const parsed = z.object({ text: z.string().max(10000) }).strict().safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'A anotação pode ter até 10.000 caracteres.');
  const result = await pool.query(
    `INSERT INTO private_notes(character_id, owner_id, text)
     VALUES ($1, $2, $3)
     ON CONFLICT (character_id) DO UPDATE
       SET text = EXCLUDED.text, updated_at = now()
       WHERE private_notes.owner_id = EXCLUDED.owner_id
     RETURNING text, updated_at AS "updatedAt"`,
    [character.id, req.user.id, parsed.data.text]
  );
  if (!result.rows[0]) throw notFound();
  res.json({ text: result.rows[0].text, updatedAt: result.rows[0].updatedAt });
}));
