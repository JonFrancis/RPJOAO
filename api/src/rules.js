import { readFile } from 'node:fs/promises';
import path from 'node:path';

const fallback = Object.freeze({
  rulesVersion: 'DND2024',
  dataAvailable: false,
  creationSteps: ['class', 'origin', 'abilities', 'alignment', 'details'],
  abilityScoreMethods: [
    { id: '4d6-drop-lowest', name: 'Rolar 4d6, mantendo os três maiores' },
    { id: 'standard-array', name: 'Matriz padrão' },
    { id: 'point-buy', name: 'Compra de pontos' },
  ],
  classes: [], backgrounds: [], species: [], languages: [], skills: [], originFeats: [], armors: [],
});

let cached = null;
let checkedAt = 0;

export async function getRuleOptions({ force = false } = {}) {
  if (cached && !force && Date.now() - checkedAt < 30_000) return cached;
  checkedAt = Date.now();
  const optionsPath = process.env.RULE_OPTIONS_PATH || path.resolve(process.cwd(), '../data/dnd2024/player-options.json');
  try {
    const raw = await readFile(optionsPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.classes)) throw new Error('Invalid rules options structure');
    cached = { ...fallback, ...parsed, dataAvailable: true };
  } catch (error) {
    cached = fallback;
    if (error.code !== 'ENOENT') console.error('Could not load character options:', error.message);
  }
  return cached;
}

export function findOption(options, collection, id) {
  if (!id || !Array.isArray(options?.[collection])) return null;
  return options[collection].find((entry) => entry.id === id) || null;
}

export const ABILITY_KEYS = Object.freeze(['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA']);
export const STANDARD_ARRAY = Object.freeze([15, 14, 13, 12, 10, 8]);
export const POINT_BUY_COST = Object.freeze({ 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 });
