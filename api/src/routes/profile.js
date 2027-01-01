import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { pool } from '../db.js';
import { asyncRoute, hashPassword, HttpError, requireAuth, userPublic, verifyPassword } from '../security.js';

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


const passwordChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  keyGenerator: (req) => 'profile-password:' + req.user.id,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: { code: 'rate_limited', message: 'Muitas tentativas. Tente novamente mais tarde.' } },
});

profileRouter.post('/password', passwordChangeLimiter, asyncRoute(async (req, res) => {
  const parsed = z.object({
    currentPassword: z.string().min(1).max(256),
    newPassword: z.string().min(4).max(256),
  }).strict().safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, 'invalid_input', 'Confira a senha ou PIN atual e use pelo menos 4 caracteres na nova senha.');
  }
  if (parsed.data.currentPassword === parsed.data.newPassword) {
    throw new HttpError(400, 'same_password', 'Escolha uma senha ou PIN diferente do atual.');
  }
  if (typeof req.sessionID !== 'string' || !req.sessionID || !req.session || typeof req.session.regenerate !== 'function') {
    throw new HttpError(401, 'unauthenticated', 'Faça login novamente para alterar sua senha ou PIN.');
  }

  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query('BEGIN');
    transactionOpen = true;
    const selected = await client.query(
      'SELECT password_hash AS "passwordHash" FROM users WHERE id = $1 FOR UPDATE',
      [req.user.id]
    );
    const passwordHash = selected.rows[0]?.passwordHash;
    const currentPasswordValid = passwordHash
      ? await verifyPassword(parsed.data.currentPassword, passwordHash)
      : false;
    if (!currentPasswordValid) {
      throw new HttpError(401, 'invalid_credentials', 'A senha ou o PIN atual está incorreto.');
    }

    const nextHash = await hashPassword(parsed.data.newPassword);
    const updated = await client.query(
      'UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1 RETURNING id, username, display_name AS "displayName", role, theme',
      [req.user.id, nextHash]
    );
    const user = updated.rows[0];
    if (!user) throw new HttpError(401, 'unauthenticated', 'Faça login novamente para alterar sua senha ou PIN.');

    await client.query(
      "DELETE FROM web_sessions WHERE sess->>'userId' = $1",
      [req.user.id]
    );
    await client.query('COMMIT');
    transactionOpen = false;

    await new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
    req.session.userId = user.id;
    await new Promise((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
    res.json({ user: userPublic(user) });
  } catch (error) {
    if (transactionOpen) {
      await client.query('ROLLBACK').catch(() => {});
      transactionOpen = false;
    }
    throw error;
  } finally {
    client.release();
  }
}));
