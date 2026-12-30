import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../db.js';
import { asyncRoute, HttpError, requireRole, userPublic } from '../security.js';

export const adminRouter = Router();
adminRouter.use(requireRole('ADMIN'));

adminRouter.get('/users', asyncRoute(async (req, res) => {
  const result = await pool.query(
    `SELECT id, username, display_name AS "displayName", role, theme, created_at AS "createdAt"
       FROM users ORDER BY created_at DESC, username`
  );
  res.json({ users: result.rows });
}));

adminRouter.patch('/users/:userId/role', asyncRoute(async (req, res) => {
  const parsed = z.object({ role: z.enum(['ADMIN', 'GM', 'PLAYER']) }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Papel inválido.');
  const updatedUser = await withTransaction(async (client) => {
    // Serialize global administrator changes so concurrent demotions cannot remove the last admin.
    await client.query('SELECT pg_advisory_xact_lock($1)', [7482091]);
    const existing = await client.query(
      'SELECT id, username, role FROM users WHERE id = $1 FOR UPDATE',
      [req.params.userId]
    );
    if (!existing.rows[0]) return null;
    const target = existing.rows[0];
    if (target.role === 'ADMIN' && parsed.data.role !== 'ADMIN') {
      if (target.id === req.user.id) {
        throw new HttpError(409, 'self_admin_protected', 'Você não pode remover seu próprio acesso de administrador.');
      }
      const admins = await client.query("SELECT count(*)::int AS count FROM users WHERE role = 'ADMIN'");
      if (admins.rows[0].count <= 1) {
        throw new HttpError(409, 'last_admin_protected', 'A conta é o último administrador e não pode ser removida.');
      }
    }
    const result = await client.query(
      `UPDATE users SET role = $1, updated_at = now()
        WHERE id = $2
        RETURNING id, username, display_name AS "displayName", role, theme`,
      [parsed.data.role, req.params.userId]
    );
    return result.rows[0] || null;
  });
  if (!updatedUser) throw new HttpError(404, 'not_found', 'Conta não encontrada.');
  res.json({ user: userPublic(updatedUser) });
}));

adminRouter.get('/campaigns', asyncRoute(async (req, res) => {
  const result = await pool.query(
    `SELECT c.id, c.name, c.description, c.system_id AS "systemId", game_system.name AS "systemName",
            c.minimum_ability_score AS "minimumAbilityScore", c.created_at AS "createdAt", json_build_object('id', owner.id, 'displayName', owner.display_name) AS master,
            (SELECT count(*)::int FROM campaign_members cm WHERE cm.campaign_id = c.id) AS "memberCount",
            (SELECT count(*)::int FROM characters ch WHERE ch.campaign_id = c.id) AS "characterCount",
            (SELECT json_build_object('id', s.id, 'startedAt', s.started_at)
               FROM campaign_sessions s WHERE s.campaign_id = c.id AND s.ended_at IS NULL LIMIT 1) AS "activeSession"
       FROM campaigns c JOIN users owner ON owner.id = c.owner_id
       JOIN game_systems game_system ON game_system.id = c.system_id
      ORDER BY c.created_at DESC`
  );
  res.json({ campaigns: result.rows.map((row) => ({ ...row, role: 'GM' })) });
}));
