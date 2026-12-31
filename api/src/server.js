import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { isIP } from 'node:net';
import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { pool } from './db.js';
import { runMigrations, seedAdmin } from './migrate.js';
import { systemsRouter } from './routes/systems.js';
import { rollsRouter } from './routes/rolls.js';
import { asyncRoute, enforceOrigin, loadCurrentUser, requireAuth } from './security.js';
import { authRouter } from './routes/auth.js';
import { adminRouter } from './routes/admin.js';
import { profileRouter } from './routes/profile.js';
import { campaignsRouter } from './routes/campaigns.js';
import { charactersRouter } from './routes/characters.js';
import { sessionsRouter } from './routes/sessions.js';
import { sharesRouter } from './routes/shares.js';
import { privateNotesRouter } from './routes/private-notes.js';
import { notebooksRouter } from './routes/notebooks.js';

const PgStore = connectPgSimple(session);

export function createApp() {
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
    throw new Error('SESSION_SECRET must contain at least 32 characters.');
  }
  const app = express();
  const trustedProxyIp = process.env.TRUST_PROXY_IP?.trim();
  if (trustedProxyIp && !isIP(trustedProxyIp)) {
    throw new Error('TRUST_PROXY_IP must be a single IPv4 or IPv6 address.');
  }
  const trustedProxyIps = trustedProxyIp
    ? [trustedProxyIp, ...(isIP(trustedProxyIp) === 4 ? [`::ffff:${trustedProxyIp}`] : [])]
    : false;
  app.set('trust proxy', trustedProxyIps);
  app.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(express.json({ limit: '256kb' }));
  app.use(express.urlencoded({ extended: false, limit: '32kb' }));
  app.use(session({
    name: 'rpjoao.sid',
    secret: process.env.SESSION_SECRET,
    store: new PgStore({ pool, tableName: 'web_sessions', createTableIfMissing: true }),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.COOKIE_SECURE === 'true',
      maxAge: 1000 * 60 * 60 * 24 * 14,
      path: '/',
    },
  }));
  app.use(enforceOrigin);
  app.use(loadCurrentUser);

  app.get('/api/health', asyncRoute(async (req, res) => {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  }));

  const authRateLimit = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false });
  app.use('/api/auth', authRateLimit, authRouter);
  app.use('/api/profile', profileRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/campaigns', campaignsRouter);
  app.use('/api/characters', charactersRouter);
  app.use('/api', sessionsRouter);
  app.use('/api', rollsRouter);
  app.use('/api', sharesRouter);
  app.use('/api', privateNotesRouter);
  app.use('/api', notebooksRouter);
  app.use('/api', systemsRouter);
  app.use('/api', (req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'Rota não encontrada.' } });
  });

  const webDist = path.resolve(process.env.WEB_DIST_DIR || '/app/web/dist');
  app.use(express.static(webDist, { index: false, maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0 }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(webDist, 'index.html'), (error) => {
      if (error && !res.headersSent) next(error);
    });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error?.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: { code: 'file_too_large', message: 'A imagem deve ter até 15 MB.' } });
    }
    if (error?.name === 'MulterError') {
      return res.status(400).json({ error: { code: 'invalid_upload', message: 'Não foi possível receber essa imagem.' } });
    }
    if (error?.code === '23505') {
      return res.status(409).json({ error: { code: 'conflict', message: 'Este registro já existe.' } });
    }
    if (error?.code === '23514' || error?.code === '22P02') {
      return res.status(400).json({ error: { code: 'invalid_input', message: 'Os dados enviados não são válidos.' } });
    }
    const status = Number.isInteger(error?.status) ? error.status : 500;
    if (status >= 500) console.error('Request failed:', error?.message || 'unknown error');
    return res.status(status).json({
      error: {
        code: error?.code && typeof error.code === 'string' && /^[a-z_]+$/.test(error.code) ? error.code : 'internal_error',
        message: status >= 500 ? 'Ocorreu um erro interno. Tente novamente.' : error.message,
      },
    });
  });
  return app;
}

async function start() {
  await runMigrations();
  await seedAdmin();
  await mkdir(path.resolve(process.env.UPLOAD_DIR || '/app/uploads'), { recursive: true, mode: 0o700 });
  const app = createApp();
  const port = Number(process.env.PORT || 3000);
  const server = app.listen(port, '0.0.0.0', () => console.log(`RPJOAO API listening on port ${port}`));
  const shutdown = () => {
    server.close(() => pool.end().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  start().catch((error) => {
    console.error('RPJOAO failed to start:', error.message);
    process.exit(1);
  });
}
