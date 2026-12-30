import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { asyncRoute, HttpError, requireAuth, userPublic } from '../security.js';

export const profileRouter = Router();
profileRouter.use(requireAuth);

profileRouter.patch('/', asyncRoute(async (req, res) => {
  const parsed = z.object({
    displayName: z.string().trim().min(2).max(80).optional(),
    theme: z.enum(['dark', 'medium', 'light']).optional(),
  }).strict().safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data || {}).length === 0) {
    throw new HttpError(400, 'invalid_input', 'Não há alterações válidas para salvar.');
  }
  const result = await pool.query(
    `UPDATE users
        SET display_name = COALESCE($2, display_name),
            theme = COALESCE($3, theme),
            updated_at = now()
      WHERE id = $1
      RETURNING id, username, display_name AS "displayName", role, theme`,
    [req.user.id, parsed.data.displayName ?? null, parsed.data.theme ?? null]
  );
  res.json(userPublic(result.rows[0]));
}));
