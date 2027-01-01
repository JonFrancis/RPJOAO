import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { pool } from '../db.js';
import { asyncRoute, hashPassword, HttpError, userPublic, verifyPassword } from '../security.js';
import { createLoginRateLimiters } from '../login-rate-limits.js';

export const authRouter = Router();

const usernameSchema = z.string().trim().min(3).max(32).regex(/^[a-zA-Z0-9_.-]+$/);
const passwordSchema = z.string().min(4).max(256);
const registerSchema = z.object({
  username: usernameSchema,
  displayName: z.string().trim().min(2).max(80),
  password: passwordSchema,
});

const loginSchema = z.object({
  username: z.string().trim().min(1).max(32),
  password: z.string().min(1).max(256),
});

const bootstrapSchema = z.object({ password: passwordSchema });

const loginRateLimiters = createLoginRateLimiters();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: { code: 'rate_limited', message: 'Muitas tentativas. Tente novamente mais tarde.' } },
});

async function createLoginSession(req, userId) {
  await new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
  req.session.userId = userId;
  await new Promise((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
}

authRouter.get('/bootstrap-status', asyncRoute(async (req, res) => {
  const result = await pool.query("SELECT password_hash IS NULL AS available FROM users WHERE username = 'admin' AND role = 'ADMIN'");
  res.json({ available: Boolean(result.rows[0]?.available) });
}));

authRouter.post('/bootstrap', authLimiter, asyncRoute(async (req, res) => {
  const parsed = bootstrapSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Defina uma senha com pelo menos 4 caracteres.');
  const passwordHash = await hashPassword(parsed.data.password);
  const result = await pool.query(
    `UPDATE users SET password_hash = $1, updated_at = now()
      WHERE username = 'admin' AND role = 'ADMIN' AND password_hash IS NULL
      RETURNING id, username, display_name AS "displayName", role, theme`,
    [passwordHash]
  );
  const user = result.rows[0];
  if (!user) throw new HttpError(409, 'bootstrap_closed', 'A configuração inicial já foi concluída.');
  await createLoginSession(req, user.id);
  res.status(201).json({ user: userPublic(user) });
}));

authRouter.post('/register', authLimiter, asyncRoute(async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Confira usuário, nome e senha. A senha deve ter pelo menos 4 caracteres.');
  const username = parsed.data.username.toLowerCase();
  if (username === 'admin') throw new HttpError(409, 'username_reserved', 'Esse nome de usuário não está disponível.');
  const passwordHash = await hashPassword(parsed.data.password);
  try {
    const result = await pool.query(
      `INSERT INTO users(username, display_name, password_hash, role)
       VALUES ($1, $2, $3, 'PLAYER')
       RETURNING id, username, display_name AS "displayName", role, theme`,
      [username, parsed.data.displayName, passwordHash]
    );
    await createLoginSession(req, result.rows[0].id);
    res.status(201).json({ user: userPublic(result.rows[0]) });
  } catch (error) {
    if (error.code === '23505') throw new HttpError(409, 'username_unavailable', 'Esse nome de usuário não está disponível.');
    throw error;
  }
}));

authRouter.post('/login', loginRateLimiters.coarse, loginRateLimiters.account, asyncRoute(async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Usuário ou senha inválidos.');
  const result = await pool.query(
    'SELECT id, username, display_name AS "displayName", password_hash AS "passwordHash", role, theme FROM users WHERE username = $1',
    [parsed.data.username.toLowerCase()]
  );
  const user = result.rows[0];
  const valid = user?.passwordHash ? await verifyPassword(parsed.data.password, user.passwordHash) : false;
  if (!valid) throw new HttpError(401, 'invalid_credentials', 'Usuário ou senha inválidos.');
  await createLoginSession(req, user.id);
  res.json({ user: userPublic(user) });
}));

authRouter.post('/logout', asyncRoute(async (req, res) => {
  if (req.session) {
    await new Promise((resolve) => req.session.destroy(() => resolve()));
  }
  res.clearCookie('rpjoao.sid', { path: '/', sameSite: 'lax', httpOnly: true, secure: process.env.COOKIE_SECURE === 'true' });
  res.status(204).end();
}));

authRouter.get('/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: { code: 'unauthenticated', message: 'Faça login para continuar.' } });
  return res.json(userPublic(req.user));
});
