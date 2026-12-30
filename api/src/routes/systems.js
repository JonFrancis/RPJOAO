import { Router } from 'express';
import { pool } from '../db.js';
import { asyncRoute, HttpError, notFound, requireAuth } from '../security.js';
import { getRuleOptions, getSpellOptions, hasRulesProvider } from '../rules.js';

export const systemsRouter = Router();
systemsRouter.use(requireAuth);

systemsRouter.get('/systems', asyncRoute(async (req, res) => {
  const result = await pool.query(
    'SELECT id, name, provider_key AS "providerKey", enabled FROM game_systems WHERE enabled = true ORDER BY name'
  );
  const systems = (await Promise.all(result.rows.map(async (system) => ({
    system,
    options: hasRulesProvider(system.providerKey) ? await getRuleOptions(system.providerKey) : null,
  }))))
    .filter(({ options }) => options?.dataAvailable)
    .map(({ system }) => system);
  res.json({ systems });
}));

async function optionsForSystem(systemId) {
  const result = await pool.query(
    'SELECT id, provider_key AS "providerKey", enabled FROM game_systems WHERE id = $1',
    [systemId]
  );
  const system = result.rows[0];
  if (!system || !system.enabled || !hasRulesProvider(system.providerKey)) throw notFound();
  const options = await getRuleOptions(system.providerKey);
  if (!options.dataAvailable) throw notFound();
  return options;
}

systemsRouter.get('/rules/systems/:systemId/character-options', asyncRoute(async (req, res) => {
  res.json(await optionsForSystem(req.params.systemId));
}));

systemsRouter.get('/rules/2024/character-options', asyncRoute(async (req, res) => {
  res.json(await optionsForSystem('dnd-2024'));
}));

systemsRouter.get('/rules/systems/:systemId/spells', asyncRoute(async (req, res) => {
  const result = await pool.query(
    'SELECT id, provider_key AS "providerKey", enabled FROM game_systems WHERE id = $1',
    [req.params.systemId]
  );
  const system = result.rows[0];
  if (!system || !system.enabled || !hasRulesProvider(system.providerKey)) throw notFound();
  const catalog = await getSpellOptions(system.providerKey);
  if (!catalog.dataAvailable) throw notFound();
  if (catalog.selectionStatus !== 'approved') {
    throw new HttpError(503, 'spell_catalog_pending_review', 'O catálogo de magias ainda está em revisão independente.');
  }
  res.json({
    systemId: system.id,
    ...catalog,
    detailsStatus: 'draft',
    reviewNeededCount: catalog.spells.filter((spell) => Array.isArray(spell.reviewNeeded) && spell.reviewNeeded.length > 0).length,
  });
}));
