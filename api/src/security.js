import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { pool } from './db.js';

const scrypt = promisify(scryptCallback);

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const notFound = () => new HttpError(404, 'not_found', 'Registro não encontrado.');

export function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const N = 32768;
  const r = 8;
  const p = 1;
  const derived = await scrypt(password, salt, 64, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64url')}$${Buffer.from(derived).toString('base64url')}`;
}

export async function verifyPassword(password, encoded) {
  if (typeof encoded !== 'string') return false;
  const [scheme, nRaw, rRaw, pRaw, saltRaw, derivedRaw] = encoded.split('$');
  if (scheme !== 'scrypt' || !saltRaw || !derivedRaw) return false;
  const N = Number(nRaw);
  const r = Number(rRaw);
  const p = Number(pRaw);
  if (![N, r, p].every(Number.isInteger) || N < 16384 || N > 65536 || r !== 8 || p < 1 || p > 2) return false;
  const salt = Buffer.from(saltRaw, 'base64url');
  const expected = Buffer.from(derivedRaw, 'base64url');
  if (salt.length !== 16 || expected.length !== 64) return false;
  const actual = Buffer.from(await scrypt(password, salt, expected.length, { N, r, p, maxmem: 64 * 1024 * 1024 }));
  return timingSafeEqual(actual, expected);
}

export async function loadCurrentUser(req, res, next) {
  try {
    const userId = req.session?.userId;
    if (!userId) {
      req.user = null;
      return next();
    }
    const result = await pool.query(
      'SELECT id, username, display_name AS "displayName", role, theme FROM users WHERE id = $1',
      [userId]
    );
    req.user = result.rows[0] || null;
    if (!req.user) req.session.destroy(() => {});
    return next();
  } catch (error) {
    return next(error);
  }
}

export function requireAuth(req, res, next) {
  if (!req.user) return next(new HttpError(401, 'unauthenticated', 'Faça login para continuar.'));
  return next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(new HttpError(401, 'unauthenticated', 'Faça login para continuar.'));
    if (!roles.includes(req.user.role)) return next(new HttpError(403, 'forbidden', 'Ação não permitida.'));
    return next();
  };
}

export function enforceOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  const expected = process.env.APP_ORIGIN;
  if (origin && expected && origin !== new URL(expected).origin) {
    return next(new HttpError(403, 'invalid_origin', 'Origem da solicitação inválida.'));
  }
  if (!origin && req.get('sec-fetch-site') === 'cross-site') {
    return next(new HttpError(403, 'invalid_origin', 'Solicitação entre sites bloqueada.'));
  }
  return next();
}

export async function campaignAccess(user, campaignId) {
  const result = await pool.query(
    `SELECT c.id, c.owner_id AS "ownerId", c.name, c.description,
            c.system_id AS "systemId", game_system.name AS "systemName", game_system.provider_key AS "providerKey",
            c.minimum_ability_score AS "minimumAbilityScore", c.created_at AS "createdAt", cm.role AS "memberRole"
       FROM campaigns c JOIN game_systems game_system ON game_system.id = c.system_id
       LEFT JOIN campaign_members cm ON cm.campaign_id = c.id AND cm.user_id = $2
      WHERE c.id = $1`,
    [campaignId, user.id]
  );
  const campaign = result.rows[0];
  if (!campaign) throw notFound();
  if (user.role !== 'ADMIN' && !campaign.memberRole) throw notFound();
  const canManage = user.role === 'ADMIN' || campaign.memberRole === 'GM';
  return { campaign, canManage };
}

export async function characterAccess(user, characterId) {
  const result = await pool.query(
    `SELECT ch.id, ch.campaign_id AS "campaignId", ch.owner_id AS "ownerId", cm.role AS "memberRole"
       FROM characters ch
       LEFT JOIN campaign_members cm ON cm.campaign_id = ch.campaign_id AND cm.user_id = $2
      WHERE ch.id = $1`,
    [characterId, user.id]
  );
  const character = result.rows[0];
  if (!character) throw notFound();
  const isAdmin = user.role === 'ADMIN';
  const isMember = Boolean(character.memberRole);
  const isOwner = character.ownerId === user.id && (isMember || isAdmin);
  const isCampaignManager = isAdmin || character.memberRole === 'GM';
  if (!isOwner && !isCampaignManager) throw notFound();
  return { character, isOwner, isCampaignManager };
}

export async function requireCampaignManager(user, campaignId) {
  const access = await campaignAccess(user, campaignId);
  if (!access.canManage) throw new HttpError(403, 'forbidden', 'Ação não permitida.');
  return access.campaign;
}

export function userPublic(user) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName ?? user.display_name,
    role: user.role,
    theme: user.theme,
  };
}
