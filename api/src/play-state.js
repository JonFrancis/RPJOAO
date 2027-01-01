import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { ABILITY_KEYS, findOption } from './rules.js';
import { classLevelFor, collectSpellModel, spellResources } from './spell-service.js';
import { HttpError } from './security.js';

export const CONDITION_IDS = Object.freeze([
  'blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated',
  'invisible', 'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained',
  'stunned', 'unconscious',
]);
const conditionIdSchema = z.enum(CONDITION_IDS);
const deathSavesSchema = z.object({
  successes: z.number().int().min(0).max(3),
  failures: z.number().int().min(0).max(3),
}).strict();
const combatStatePatchSchema = z.object({
  hitPoints: z.object({
    current: z.number().int().min(0).max(10000).optional(),
    temporary: z.number().int().min(0).max(10000).optional(),
  }).strict().optional(),
  deathSaves: deathSavesSchema.optional(),
  exhaustion: z.number().int().min(0).max(6).optional(),
  conditions: z.array(conditionIdSchema).max(CONDITION_IDS.length).optional(),
}).strict().superRefine((patch, context) => {
  if (Object.keys(patch).length === 0
      || (patch.hitPoints && Object.keys(patch.hitPoints).length === 0)) {
    context.addIssue({ code: 'custom', message: 'Informe pelo menos uma alteração de combate.' });
  }
  if (patch.conditions && new Set(patch.conditions).size !== patch.conditions.length) {
    context.addIssue({ code: 'custom', path: ['conditions'], message: 'Não repita condições na ficha.' });
  }
});
const reductionShape = Object.fromEntries(ABILITY_KEYS.map((key) => [key, z.number().int().min(0).max(30)]));
const dieSchema = z.union([z.literal(4), z.literal(6), z.literal(8), z.literal(10), z.literal(12)]);
const hpSchema = z.object({ current: z.number().int().min(0).max(10000), maximum: z.number().int().min(1).max(10000), temporary: z.number().int().min(0).max(10000) }).strict();
const hdSchema = z.record(z.string().min(1).max(120), z.object({ die: dieSchema, total: z.number().int().min(0).max(20), spent: z.number().int().min(0).max(20) }).strict());
const slotSchema = z.object({ max: z.number().int().min(0).max(100), expended: z.number().int().min(0).max(100) }).strict();
const pactSchema = z.object({ level: z.number().int().min(1).max(9), max: z.number().int().min(0).max(20), expended: z.number().int().min(0).max(20) }).strict();
const useSchema = z.object({ max: z.number().int().min(0).max(100000), expended: z.number().int().min(0).max(100000) }).strict();
const activeEffectSchema = z.object({
  resourceId: z.string().min(1).max(120), startedAt: z.string().datetime(),
  durationSeconds: z.number().int().positive().max(86400), effects: z.record(z.string(), z.unknown()),
}).strict();
const castSchema = z.object({
  spellId: z.string().min(1).max(120), castingLevel: z.number().int().min(0).max(9),
  pool: z.enum(['normal', 'pact', 'free', 'cantrip', 'ritual']), grantId: z.string().min(1).max(120).optional(),
  mode: z.enum(['slot', 'free', 'cantrip', 'ritual']), slotLevel: z.number().int().min(0).max(9), at: z.string().datetime(),
}).strict().superRefine((cast, context) => {
  if (cast.pool === 'ritual') {
    if (cast.mode !== 'ritual' || cast.castingLevel < 1 || cast.slotLevel !== cast.castingLevel || cast.grantId !== undefined) {
      context.addIssue({ code: 'custom', path: ['pool'], message: 'Um cast ritual deve registrar seu círculo base sem concessão ou gasto de espaço.' });
    }
  } else if (cast.mode === 'ritual') {
    context.addIssue({ code: 'custom', path: ['mode'], message: 'O modo ritual exige a fonte ritual.' });
  }
});
const stateSchema = z.object({
  version: z.literal(1), hitPoints: hpSchema, exhaustion: z.number().int().min(0).max(6),
  deathSaves: deathSavesSchema, deathSaveRollIds: z.array(z.string().uuid()).max(100),
  conditions: z.array(conditionIdSchema).max(CONDITION_IDS.length),
  abilityScoreReductions: z.object(reductionShape).strict(), hitDice: hdSchema,
  slots: z.object({ normal: z.record(z.string().regex(/^[1-9]$/), slotSchema), pact: pactSchema.nullable() }).strict(),
  uses: z.record(z.string().min(1).max(120), useSchema), spellCast: z.array(castSchema).max(100),
  activeEffects: z.array(activeEffectSchema).max(100),
  spellPreparationChangesSinceLongRest: z.number().int().min(0).max(20),
  featureReplacementCounts: z.record(z.string().min(1).max(120), z.number().int().min(0).max(20)),
  lastRestType: z.enum(['short', 'long']).nullable(),
}).strict().superRefine((state, context) => {
  if (new Set(state.conditions).size !== state.conditions.length) {
    context.addIssue({ code: 'custom', path: ['conditions'], message: 'Não repita condições na ficha.' });
  }
  if (state.hitPoints.current > 0 && (state.deathSaves.successes > 0 || state.deathSaves.failures > 0)) {
    context.addIssue({ code: 'custom', path: ['deathSaves'], message: 'PV acima de zero não pode manter marcadores de morte.' });
  }
  if (state.deathSaves.successes === 3 && state.deathSaves.failures === 3) {
    context.addIssue({ code: 'custom', path: ['deathSaves'], message: 'Um personagem não pode estabilizar e morrer ao mesmo tempo.' });
  }
  if (new Set(state.deathSaveRollIds).size !== state.deathSaveRollIds.length) {
    context.addIssue({ code: 'custom', path: ['deathSaveRollIds'], message: 'Uma rolagem de morte não pode ser aplicada mais de uma vez.' });
  }
});

const zeroReductions = () => Object.fromEntries(ABILITY_KEYS.map((key) => [key, 0]));
const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
const abilityMod = (score) => Number.isInteger(score) ? Math.floor((score - 10) / 2) : 0;
const proficiencyBonus = (level) => 2 + Math.floor((Math.max(1, level) - 1) / 4);

function finalAbilities(data) {
  const base = data?.abilityAssignments || {};
  const increases = data?.abilityMethod === 'manual' ? {} : data?.abilityIncreases ?? data?.abilityBonuses ?? {};
  return Object.fromEntries(ABILITY_KEYS.map((key) => [key, Math.min(20,
    (Number.isInteger(base[key]) ? base[key] : 10) + (Number.isInteger(increases?.[key]) ? increases[key] : 0))]));
}

function dieOf(value) {
  const die = Number(String(value ?? '').match(/[0-9]+/)?.[0]);
  return [4, 6, 8, 10, 12].includes(die) ? die : null;
}

function classEntries(options, data, level) {
  if (Array.isArray(data?.classLevels) && data.classLevels.length) {
    return data.classLevels.flatMap((entry) => {
      const klass = findOption(options, 'classes', entry?.classId);
      const classLevel = Number(entry?.level);
      const die = dieOf(klass?.hitDie);
      return klass && die && Number.isInteger(classLevel) && classLevel >= 1 && classLevel <= 20
        ? [{ classId: klass.id, classLevel, die, klass }] : [];
    });
  }
  const klass = findOption(options, 'classes', data?.classId);
  const die = dieOf(klass?.hitDie ?? data?.hitDie ?? 8);
  return die ? [{ classId: klass?.id || 'imported', classLevel: level, die, klass }] : [];
}

function resourceMax(resource, data, characterLevel, classId) {
  const classLevel = classLevelFor(data, characterLevel, classId);
  if (Array.isArray(resource.maxByLevel) && Number.isInteger(resource.maxByLevel[classLevel - 1])) return resource.maxByLevel[classLevel - 1];
  if (Number.isInteger(resource.max?.value)) return resource.max.value;
  const formula = String(resource.max?.formula || '').replace(/\\s+/g, ' ').trim();
  if (formula === 'proficiencyBonus') return proficiencyBonus(characterLevel);
  if (formula === 'max(1, CHA.modifier)') return Math.max(1, abilityMod(finalAbilities(data).CHA));
  if (formula === '5 * paladinLevel' && classId === 'paladin') return 5 * classLevel;
  throw new HttpError(503, 'resource_formula_unavailable', 'A fórmula de um recurso ainda não foi validada pelo provedor de regras.');
}

function baseSlots(model) {
  const profile = model.classOption?.spellcasting;
  const classLevel = classLevelFor(model.data, model.level, model.classOption?.id);
  const row = profile?.slots?.progression?.find((item) => item.classLevel === classLevel);
  const normal = {};
  let pact = null;
  if (row && profile.slots.system === 'standard') {
    for (const [slotLevel, max] of Object.entries(row.byLevel || {})) if (max > 0) normal[slotLevel] = { max, expended: 0 };
  } else if (row && profile.slots.system === 'pactMagic') {
    const max = Object.values(row.byLevel || {}).reduce((sum, count) => sum + count, 0);
    if (max > 0 && Number.isInteger(row.pactSlotLevel)) pact = { level: row.pactSlotLevel, max, expended: 0 };
  }
  return { normal, pact };
}

function baselineHp(data, options, level) {
  const entries = classEntries(options, data, level);
  const die = entries[0]?.die || 8;
  const totalLevel = entries.reduce((sum, item) => sum + item.classLevel, 0) || level;
  const con = abilityMod(finalAbilities(data).CON);
  const species = findOption(options, 'species', data?.speciesId);
  const background = findOption(options, 'backgrounds', data?.backgroundId);
  const featIds = Array.isArray(data?.originFeatIds) ? data.originFeatIds : [data?.originFeatId ?? background?.originFeatId].filter(Boolean);
  const feats = featIds.map((id) => findOption(options, 'originFeats', id)).filter(Boolean);
  const bonus = Math.max(0, Number(species?.hitPointBonusPerLevel || 0)) + feats.reduce((sum, feat) => sum + Math.max(0, Number(feat.hitPointBonusPerLevel || 0)), 0);
  const calculated = Math.max(1, die + con + Math.max(0, totalLevel - 1) * Math.max(1, Math.floor(die / 2) + 1 + con) + bonus * totalLevel);
  const hp = object(data?.hitPoints) ? data.hitPoints : {};
  const maximum = Number.isInteger(hp.maximum) ? hp.maximum : calculated;
  return { current: Math.min(Number.isInteger(hp.current) ? hp.current : maximum, maximum), maximum, temporary: Number.isInteger(hp.temporary) ? hp.temporary : 0 };
}

function baselineState(data, level, options) {
  const model = collectSpellModel(options, data || {}, level);
  const hitDice = Object.fromEntries(classEntries(options, data || {}, level)
    .map(({ classId, classLevel, die }) => [classId, { die, total: classLevel, spent: 0 }]));
  const uses = {};
  for (const resource of spellResources(model, data?.spellChoices || {})) {
    const max = resource.max?.value === 'proficiencyBonus'
      ? proficiencyBonus(level)
      : resourceMax(resource, data || {}, level, model.classOption?.id);
    if (uses[resource.id] && uses[resource.id].max !== max) throw new HttpError(503, 'duplicate_resource_metadata', 'O catálogo contém um recurso duplicado.');
    uses[resource.id] = { max, expended: 0 };
  }
  return {
    version: 1,
    hitPoints: baselineHp(data || {}, options, level),
    exhaustion: 0,
    deathSaves: { successes: 0, failures: 0 },
    deathSaveRollIds: [],
    conditions: [],
    abilityScoreReductions: zeroReductions(),
    hitDice,
    slots: baseSlots(model),
    uses,
    spellCast: [],
    activeEffects: [],
    spellPreparationChangesSinceLongRest: 0,
    featureReplacementCounts: {},
    lastRestType: null,
  };
}

function normalizeState(base, incoming) {
  if (!object(incoming)) throw new HttpError(422, 'invalid_play_state', 'O estado de jogo informado não é válido.');
  const allowed = new Set(['version', 'hitPoints', 'exhaustion', 'deathSaves', 'deathSaveRollIds', 'conditions', 'abilityScoreReductions', 'hitDice', 'slots', 'uses', 'spellCast', 'activeEffects', 'spellPreparationChangesSinceLongRest', 'featureReplacementCounts', 'lastRestType']);
  if (Object.keys(incoming).some((key) => !allowed.has(key)) || incoming.version !== 1) {
    throw new HttpError(422, 'invalid_play_state', 'O estado contém campos ou versão não suportados.');
  }
  const next = structuredClone(base);
  if (incoming.hitPoints !== undefined) next.hitPoints = { ...next.hitPoints, ...incoming.hitPoints };
  if (incoming.exhaustion !== undefined) next.exhaustion = incoming.exhaustion;
  if (incoming.deathSaves !== undefined) next.deathSaves = { ...next.deathSaves, ...incoming.deathSaves };
  if (incoming.deathSaveRollIds !== undefined) next.deathSaveRollIds = incoming.deathSaveRollIds;
  if (incoming.conditions !== undefined) next.conditions = incoming.conditions;
  if (incoming.abilityScoreReductions !== undefined) next.abilityScoreReductions = { ...next.abilityScoreReductions, ...incoming.abilityScoreReductions };
  if (incoming.hitDice !== undefined) {
    if (!object(incoming.hitDice) || Object.keys(incoming.hitDice).some((id) => !Object.hasOwn(next.hitDice, id))) throw new HttpError(422, 'invalid_hit_dice', 'Os dados de vida não correspondem às classes informadas.');
    for (const [id, value] of Object.entries(incoming.hitDice)) next.hitDice[id] = { ...next.hitDice[id], ...value };
  }
  if (incoming.slots !== undefined) {
    if (!object(incoming.slots)) throw new HttpError(422, 'invalid_spell_slots', 'Os espaços de magia não são válidos.');
    if (incoming.slots.normal !== undefined) {
      if (!object(incoming.slots.normal) || Object.keys(incoming.slots.normal).some((id) => !Object.hasOwn(next.slots.normal, id))) throw new HttpError(422, 'invalid_spell_slots', 'Os espaços não correspondem à progressão da classe.');
      for (const [id, value] of Object.entries(incoming.slots.normal)) next.slots.normal[id] = { ...next.slots.normal[id], ...value };
    }
    if (incoming.slots.pact !== undefined) {
      if ((next.slots.pact === null) !== (incoming.slots.pact === null)) throw new HttpError(422, 'invalid_spell_slots', 'Os espaços pactuados não correspondem à classe.');
      if (next.slots.pact && incoming.slots.pact) next.slots.pact = { ...next.slots.pact, ...incoming.slots.pact };
    }
  }
  if (incoming.uses !== undefined) {
    if (!object(incoming.uses) || Object.keys(incoming.uses).some((id) => !Object.hasOwn(next.uses, id))) throw new HttpError(422, 'invalid_resource_uses', 'Os recursos não correspondem às escolhas da ficha.');
    for (const [id, value] of Object.entries(incoming.uses)) next.uses[id] = { ...next.uses[id], ...value };
  }
  if (incoming.spellCast !== undefined) next.spellCast = incoming.spellCast;
  if (incoming.activeEffects !== undefined) next.activeEffects = incoming.activeEffects;
  if (incoming.spellPreparationChangesSinceLongRest !== undefined) next.spellPreparationChangesSinceLongRest = incoming.spellPreparationChangesSinceLongRest;
  if (incoming.featureReplacementCounts !== undefined) next.featureReplacementCounts = incoming.featureReplacementCounts;
  if (incoming.lastRestType !== undefined) next.lastRestType = incoming.lastRestType;
  const parsed = stateSchema.safeParse(next);
  if (!parsed.success || parsed.data.hitPoints.current > parsed.data.hitPoints.maximum) throw new HttpError(422, 'invalid_play_state', 'Confira valores e limites do estado de jogo.');
  for (const [id, dice] of Object.entries(parsed.data.hitDice)) if (dice.die !== base.hitDice[id]?.die || dice.total !== base.hitDice[id]?.total || dice.spent > dice.total) throw new HttpError(422, 'invalid_hit_dice', 'A quantidade ou o tipo de dado de vida não é permitido.');
  for (const [id, slot] of Object.entries(parsed.data.slots.normal)) if (slot.max !== base.slots.normal[id]?.max || slot.expended > slot.max) throw new HttpError(422, 'invalid_spell_slots', 'A quantidade de espaços normais não corresponde à classe.');
  if (parsed.data.slots.pact && (!base.slots.pact || parsed.data.slots.pact.level !== base.slots.pact.level || parsed.data.slots.pact.max !== base.slots.pact.max || parsed.data.slots.pact.expended > parsed.data.slots.pact.max)) throw new HttpError(422, 'invalid_spell_slots', 'A quantidade de espaços pactuados não corresponde à classe.');
  for (const [id, use] of Object.entries(parsed.data.uses)) if (use.max !== base.uses[id]?.max || use.expended > use.max) throw new HttpError(422, 'invalid_resource_uses', 'O uso de recurso excede o máximo permitido.');
  return parsed.data;
}

export function createPlayState({ creationData = {}, level = 1, options, initialState = {} }) {
  const base = baselineState(creationData, level, options);
  return object(initialState) && Object.keys(initialState).length ? normalizeState(base, initialState) : base;
}

export function reconcilePlayState({ currentState, creationData = {}, level = 1, options }) {
  const next = baselineState(creationData, level, options);
  if (!object(currentState) || !Object.keys(currentState).length) return next;
  if (object(currentState.hitPoints)) {
    next.hitPoints.current = Math.min(next.hitPoints.maximum, Math.max(0, Number(currentState.hitPoints.current) || 0));
    next.hitPoints.temporary = Math.max(0, Number(currentState.hitPoints.temporary) || 0);
  }
  next.exhaustion = Number.isInteger(currentState.exhaustion) ? Math.min(6, Math.max(0, currentState.exhaustion)) : next.exhaustion;
  if (object(currentState.deathSaves)) {
    next.deathSaves = {
      successes: Number.isInteger(currentState.deathSaves.successes) ? Math.min(3, Math.max(0, currentState.deathSaves.successes)) : 0,
      failures: Number.isInteger(currentState.deathSaves.failures) ? Math.min(3, Math.max(0, currentState.deathSaves.failures)) : 0,
    };
  }
  if (Array.isArray(currentState.deathSaveRollIds)) {
    next.deathSaveRollIds = [...new Set(currentState.deathSaveRollIds.filter((id) => z.string().uuid().safeParse(id).success))].slice(-100);
  }
  if (Array.isArray(currentState.conditions)) {
    next.conditions = [...new Set(currentState.conditions.filter((condition) => CONDITION_IDS.includes(condition)))];
  }
  if (object(currentState.abilityScoreReductions)) for (const key of ABILITY_KEYS) next.abilityScoreReductions[key] = Number.isInteger(currentState.abilityScoreReductions[key]) ? Math.min(30, Math.max(0, currentState.abilityScoreReductions[key])) : 0;
  next.lastRestType = currentState.lastRestType === 'short' || currentState.lastRestType === 'long' ? currentState.lastRestType : null;
  if (Array.isArray(currentState.spellCast)) next.spellCast = currentState.spellCast.slice(-100);
  if (Array.isArray(currentState.activeEffects)) next.activeEffects = currentState.activeEffects.slice(-100);
  if (Number.isInteger(currentState.spellPreparationChangesSinceLongRest)) next.spellPreparationChangesSinceLongRest = Math.max(0, Math.min(20, currentState.spellPreparationChangesSinceLongRest));
  if (currentState.featureReplacementCounts && typeof currentState.featureReplacementCounts === 'object' && !Array.isArray(currentState.featureReplacementCounts)) next.featureReplacementCounts = currentState.featureReplacementCounts;
  for (const [id, dice] of Object.entries(next.hitDice)) if (currentState.hitDice?.[id]?.die === dice.die) dice.spent = Math.min(dice.total, Math.max(0, Number(currentState.hitDice[id].spent) || 0));
  for (const [id, slot] of Object.entries(next.slots.normal)) if (currentState.slots?.normal?.[id]) slot.expended = Math.min(slot.max, Math.max(0, Number(currentState.slots.normal[id].expended) || 0));
  if (next.slots.pact && currentState.slots?.pact) next.slots.pact.expended = Math.min(next.slots.pact.max, Math.max(0, Number(currentState.slots.pact.expended) || 0));
  for (const [id, use] of Object.entries(next.uses)) if (currentState.uses?.[id]) use.expended = Math.min(use.max, Math.max(0, Number(currentState.uses[id].expended) || 0));
  return normalizeState(baselineState(creationData, level, options), next);
}

function conMod(data) { return abilityMod(finalAbilities(data || {}).CON); }

function recoveryAmount(rule, classLevel) {
  if (!rule) return 0;
  if (Number.isInteger(rule.fromLevel) && classLevel < rule.fromLevel) return 0;
  const amount = rule.amount ?? 'all';
  return amount === 'all' ? 'all' : Number.isInteger(amount) && amount > 0 ? amount : 0;
}

export function applyHealing({ state, amount }) {
  if (!Number.isInteger(amount) || amount < 0) {
    throw new HttpError(422, 'invalid_healing_amount', 'A quantidade de cura não é válida.');
  }
  if (state.hitPoints.current === 0 && state.deathSaves.failures === 3) {
    throw new HttpError(409, 'dead_character_cannot_be_healed', 'Um personagem morto não pode receber cura comum.');
  }
  const next = structuredClone(state);
  const wasAtZeroHitPoints = next.hitPoints.current === 0;
  const healingApplied = Math.min(amount, next.hitPoints.maximum - next.hitPoints.current);
  next.hitPoints.current += healingApplied;
  if (wasAtZeroHitPoints && next.hitPoints.current > 0) {
    next.deathSaves = { successes: 0, failures: 0 };
    next.conditions = next.conditions.filter((condition) => condition !== 'unconscious');
  }
  return { state: next, healingApplied };
}

export function prepareCharacterPatchPlayState({
  state,
  wasCompleted,
  willBeCompleted,
  abilityMethod,
  allowDeadCharacterOverride = false,
}) {
  const next = structuredClone(state);
  const isDead = next.hitPoints.current === 0 && next.deathSaves.failures === 3;
  if (isDead && !allowDeadCharacterOverride && willBeCompleted !== wasCompleted) {
    throw new HttpError(403, 'dead_character_override_forbidden', 'Somente o mestre pode alterar o estado de um personagem morto.');
  }
  if (!wasCompleted && abilityMethod !== 'manual') {
    if (isDead && !allowDeadCharacterOverride) {
      throw new HttpError(403, 'dead_character_override_forbidden', 'Somente o mestre pode alterar o estado de um personagem morto.');
    }
    next.hitPoints.current = next.hitPoints.maximum;
    if (isDead) {
      next.deathSaves = { successes: 0, failures: 0 };
      next.conditions = next.conditions.filter((condition) => condition !== 'unconscious');
    }
  }
  const parsed = stateSchema.safeParse(next);
  if (!parsed.success || parsed.data.hitPoints.current > parsed.data.hitPoints.maximum) {
    throw new HttpError(422, 'invalid_play_state', 'Confira valores e limites do estado de jogo.');
  }
  return parsed.data;
}

export function updateCombatState({ state, input, allowDeadCharacterOverride = false }) {
  const parsed = combatStatePatchSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(422, 'invalid_combat_state', 'Confira PV, testes contra a morte, exaustão e condições.');
  const patch = parsed.data;
  const isDead = state.hitPoints.current === 0 && state.deathSaves.failures === 3;
  const attemptsToRecoverDeadCharacter = patch.deathSaves !== undefined
    || (patch.hitPoints?.current !== undefined && patch.hitPoints.current > 0);
  if (isDead && attemptsToRecoverDeadCharacter && !allowDeadCharacterOverride) {
    throw new HttpError(403, 'dead_character_override_forbidden', 'Somente o mestre pode alterar o estado de um personagem morto.');
  }
  const next = structuredClone(state);
  if (patch.hitPoints) {
    next.hitPoints = { ...next.hitPoints, ...patch.hitPoints };
    if (next.hitPoints.current > next.hitPoints.maximum) {
      throw new HttpError(422, 'invalid_hit_points', 'Os pontos de vida atuais não podem exceder o máximo.');
    }
    if (patch.hitPoints.current !== undefined && patch.hitPoints.current !== state.hitPoints.current) {
      next.deathSaves = { successes: 0, failures: 0 };
      if (state.hitPoints.current === 0 && next.hitPoints.current > 0) {
        next.conditions = next.conditions.filter((condition) => condition !== 'unconscious');
      }
    }
  }
  if (patch.deathSaves !== undefined) {
    if (next.hitPoints.current !== 0) {
      throw new HttpError(422, 'death_saves_require_zero_hp', 'Os testes contra a morte só podem ser marcados com 0 pontos de vida.');
    }
    next.deathSaves = patch.deathSaves;
  }
  if (patch.exhaustion !== undefined) next.exhaustion = patch.exhaustion;
  if (patch.conditions !== undefined) next.conditions = patch.conditions;
  const parsedState = stateSchema.safeParse(next);
  if (!parsedState.success) throw new HttpError(422, 'invalid_combat_state', 'Confira PV, testes contra a morte, exaustão e condições.');
  return parsedState.data;
}

export function recordDeathSaveRoll({ state, rollId, natural }) {
  if (!z.string().uuid().safeParse(rollId).success || !Number.isInteger(natural) || natural < 1 || natural > 20) {
    throw new HttpError(422, 'invalid_death_save_roll', 'A rolagem de morte informada não é válida.');
  }
  if (state.deathSaveRollIds.includes(rollId)) return { state, duplicate: true, natural, clearedUnconscious: false };
  if (state.hitPoints.current !== 0) throw new HttpError(409, 'death_save_requires_zero_hp', 'O personagem precisa estar com 0 pontos de vida para fazer o teste contra a morte.');
  if (state.deathSaves.successes === 3 || state.deathSaves.failures === 3) {
    throw new HttpError(409, 'death_save_finished', 'O personagem já estabilizou ou morreu; não pode fazer outro teste contra a morte.');
  }
  const next = structuredClone(state);
  let outcome;
  let clearedUnconscious = false;
  if (natural === 20) {
    next.hitPoints.current = 1;
    next.deathSaves = { successes: 0, failures: 0 };
    clearedUnconscious = next.conditions.includes('unconscious');
    next.conditions = next.conditions.filter((condition) => condition !== 'unconscious');
    outcome = 'critical-success';
  } else if (natural === 1) {
    next.deathSaves.failures = Math.min(3, next.deathSaves.failures + 2);
    outcome = 'critical-failure';
  } else if (natural >= 10) {
    next.deathSaves.successes = Math.min(3, next.deathSaves.successes + 1);
    outcome = next.deathSaves.successes === 3 ? 'stabilized' : 'success';
  } else {
    next.deathSaves.failures = Math.min(3, next.deathSaves.failures + 1);
    outcome = next.deathSaves.failures === 3 ? 'dead' : 'failure';
  }
  next.deathSaveRollIds = [...next.deathSaveRollIds, rollId].slice(-100);
  const parsedState = stateSchema.safeParse(next);
  if (!parsedState.success) throw new HttpError(422, 'invalid_combat_state', 'Confira PV e marcadores de morte.');
  return { state: parsedState.data, duplicate: false, natural, outcome, clearedUnconscious };
}

export function applyRest({ state, creationData, level, options, type, hitDiceSpent = [] }) {
  const next = structuredClone(state);
  const model = collectSpellModel(options, creationData || {}, level);
  const hitDiceRolls = [];
  let hitPointsRecovered = 0;
  if (type === 'short') {
    if (next.hitPoints.current < 1) throw new HttpError(409, 'rest_requires_hit_point', 'É preciso começar o descanso curto com pelo menos 1 ponto de vida.');
    const modifier = conMod(creationData);
    for (const die of hitDiceSpent) {
      const available = Object.entries(next.hitDice).find(([, pool]) => pool.die === die && pool.spent < pool.total);
      if (!available) throw new HttpError(409, 'hit_dice_unavailable', 'Não há mais dados de vida desse tipo para gastar.');
      const [classId, pool] = available;
      pool.spent += 1;
      const roll = randomInt(1, die + 1);
      const restored = Math.min(Math.max(1, roll + modifier), next.hitPoints.maximum - next.hitPoints.current);
      next.hitPoints.current += restored;
      hitPointsRecovered += restored;
      hitDiceRolls.push({ classId, die, roll, constitutionModifier: modifier, healing: restored });
    }
  } else if (type === 'long') {
    if (next.hitPoints.current < 1) throw new HttpError(409, 'long_rest_requires_hit_point', 'É preciso começar o descanso longo com pelo menos 1 ponto de vida.');
    hitPointsRecovered = next.hitPoints.maximum - next.hitPoints.current;
    next.hitPoints.current = next.hitPoints.maximum;
    for (const pool of Object.values(next.hitDice)) pool.spent = 0;
    next.exhaustion = Math.max(0, next.exhaustion - 1);
    next.deathSaves = { successes: 0, failures: 0 };
    next.abilityScoreReductions = zeroReductions();
    next.hitPoints.temporary = 0;
    next.spellPreparationChangesSinceLongRest = 0;
    next.featureReplacementCounts = {};
  } else throw new HttpError(400, 'invalid_rest', 'O tipo de descanso não é válido.');

  const recoveredSlots = [];
  const profile = model.classOption?.spellcasting;
  const recovery = new Set(profile?.slots?.recovery || []);
  if (next.slots.pact && ((type === 'long' && recovery.has('longRest')) || (type === 'short' && recovery.has('shortRest')))) {
    const count = next.slots.pact.expended;
    next.slots.pact.expended = 0;
    if (count) recoveredSlots.push({ pool: 'pact', level: next.slots.pact.level, count });
  }
  if (type === 'long' && recovery.has('longRest')) for (const [slotLevel, slot] of Object.entries(next.slots.normal)) {
    const count = slot.expended;
    slot.expended = 0;
    if (count) recoveredSlots.push({ pool: 'normal', level: Number(slotLevel), count });
  }

  const resourcesRecovered = [];
  for (const resource of spellResources(model, creationData?.spellChoices || {})) {
    const use = next.uses[resource.id];
    const classLevel = classLevelFor(creationData, level, model.classOption?.id);
    const rule = type === 'short' ? resource.recovery?.shortRest : resource.recovery?.longRest;
    const amount = recoveryAmount(rule === 'all' ? { amount: 'all' } : rule, classLevel);
    if (!use || !amount) continue;
    const count = amount === 'all' ? use.expended : Math.min(use.expended, amount);
    use.expended -= count;
    if (count) resourcesRecovered.push({ id: resource.id, count, expended: use.expended, max: use.max });
  }
  if (type === "long") next.activeEffects = [];
  next.lastRestType = type;
  return { state: next, rest: { type, hitDiceRolls, hitPointsRecovered, slotsRecovered: recoveredSlots, resourcesRecovered, completedAt: new Date().toISOString() } };
}

export function useResource({ state, creationData, level, options, input, characterId = null }) {
  const parsed = z.object({
    resourceId: z.string().min(1).max(120),
    slotLevels: z.array(z.number().int().min(1).max(9)).min(1).max(20).optional(),
    targetCharacterId: z.string().uuid().optional(),
    choiceValue: z.string().min(1).max(120).optional(),
    replaceTemporaryHitPoints: z.boolean().optional(),
    notKilledInstantly: z.boolean().optional(),
  }).strict().safeParse(input);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Confira o recurso e as opções da ação.');
  const item = parsed.data;
  const model = collectSpellModel(options, creationData || {}, level);
  const resource = spellResources(model, creationData?.spellChoices || {}).find((entry) => entry.id === item.resourceId);
  if (!resource) throw new HttpError(404, 'resource_not_found', 'Esse recurso não pertence à ficha.');
  const use = state.uses[resource.id];
  if (!use || use.expended >= use.max) throw new HttpError(409, 'resource_unavailable', 'Este recurso já foi gasto até o próximo descanso.');
  const next = structuredClone(state);

  if (resource.effect?.totalSlotLevels === 'ceil(wizardLevel/2)' && resource.effect?.maxSlotLevel === 5) {
    if (!Array.isArray(item.slotLevels) || next.lastRestType !== 'short') {
      throw new HttpError(409, 'resource_unavailable', 'A Recuperação Arcana só pode ser usada após um descanso curto.');
    }
    const maximumTotal = Math.ceil(classLevelFor(creationData, level, model.classOption?.id) / 2);
    const total = item.slotLevels.reduce((sum, slotLevel) => sum + slotLevel, 0);
    if (total > maximumTotal || item.slotLevels.some((slotLevel) => slotLevel > resource.effect.maxSlotLevel)) {
      throw new HttpError(422, 'invalid_slot_recovery', 'A soma dos círculos excede o limite da Recuperação Arcana.');
    }
    const counts = new Map();
    for (const slotLevel of item.slotLevels) counts.set(slotLevel, (counts.get(slotLevel) || 0) + 1);
    for (const [slotLevel, count] of counts) {
      const slot = next.slots.normal[String(slotLevel)];
      if (!slot || slot.expended < count) throw new HttpError(409, 'spell_slot_unavailable', 'A Recuperação Arcana só restaura espaços gastos.');
      slot.expended -= count;
    }
    next.uses[resource.id].expended += 1;
    return {
      state: next,
      resourceUse: { resourceId: resource.id, slotLevels: item.slotLevels, totalSlotLevels: total, at: new Date().toISOString() },
    };
  }
  if (item.slotLevels !== undefined) throw new HttpError(422, 'invalid_resource_use', 'Este recurso não restaura espaços de magia.');

  const effects = resource.effects || {};
  if (item.targetCharacterId && !effects.healing) throw new HttpError(422, 'invalid_resource_target', 'Este recurso não recebe alvo de cura.');
  if (item.notKilledInstantly !== undefined && effects.requiresNotKilledInstantly !== true) throw new HttpError(422, 'invalid_resource_use', 'Este recurso não usa a condição de morte instantânea.');
  if (item.replaceTemporaryHitPoints !== undefined && !effects.temporaryHitPoints) throw new HttpError(422, 'invalid_resource_use', 'Este recurso não concede pontos de vida temporários.');
  const typeChoices = effects.extraDamage?.typeChoice;
  let resolvedEffects = { ...effects };
  if (typeChoices && typeof typeChoices === 'object') {
    if (!item.choiceValue || !Object.hasOwn(typeChoices, item.choiceValue)) {
      throw new HttpError(422, 'invalid_resource_choice', 'Escolha uma forma válida para a Revelação Celestial.');
    }
    resolvedEffects.extraDamage = {
      formula: effects.extraDamage.formula,
      damageType: typeChoices[item.choiceValue],
      frequency: effects.extraDamage.frequency,
    };
    for (const key of ['save', 'flight', 'radiantAura']) {
      if (effects[key]?.choiceValue === item.choiceValue) resolvedEffects[key] = effects[key];
      else delete resolvedEffects[key];
    }
  } else if (item.choiceValue !== undefined) {
    throw new HttpError(422, 'invalid_resource_choice', 'Este recurso não possui uma escolha de forma.');
  }

  const resourceUse = { resourceId: resource.id, at: new Date().toISOString(), effects: resolvedEffects };
  if (effects.healing?.dice) {
    const dice = effects.healing.dice;
    const count = dice.countFormula === 'proficiencyBonus'
      ? proficiencyBonus(level)
      : Number.isInteger(dice.count) ? dice.count : null;
    if (!Number.isInteger(count) || count < 1 || !Number.isInteger(dice.die) || dice.die < 2 || dice.die > 20) {
      throw new HttpError(503, 'resource_effect_unavailable', 'A regra de cura deste recurso ainda não foi validada.');
    }
    const rolls = Array.from({ length: count }, () => randomInt(1, dice.die + 1));
    const amount = rolls.reduce((sum, value) => sum + value, 0);
    const targetCharacterId = item.targetCharacterId || characterId;
    if (!targetCharacterId) throw new HttpError(422, 'invalid_resource_target', 'Escolha quem recebe a cura.');
    resourceUse.healing = { rolls, amount, targetCharacterId, target: effects.healing.target || null };
    if (targetCharacterId === characterId) {
      const healing = applyHealing({ state: next, amount });
      Object.assign(next, healing.state);
      resourceUse.healing.healingApplied = healing.healingApplied;
    }
  }
  if (effects.temporaryHitPoints?.formula === 'proficiencyBonus') {
    const amount = proficiencyBonus(level);
    if (next.hitPoints.temporary === 0 || item.replaceTemporaryHitPoints === true) next.hitPoints.temporary = amount;
    resourceUse.temporaryHitPoints = { amount, current: next.hitPoints.temporary, replaced: next.hitPoints.temporary === amount && item.replaceTemporaryHitPoints === true };
  }
  if (effects.trigger === 'reducedToZeroHitPoints' && effects.requiresNotKilledInstantly === true) {
    if (next.hitPoints.current !== 0 || item.notKilledInstantly !== true || next.deathSaves.failures > 0 || next.deathSaves.successes > 0) {
      throw new HttpError(409, 'resource_trigger_not_met', 'Vigor Implacável só pode ser usado ao chegar a 0 pontos de vida sem morte instantânea.');
    }
    next.hitPoints.current = effects.setHitPoints;
    resourceUse.hitPoints = { current: next.hitPoints.current };
  }
  next.uses[resource.id] = { ...use, expended: use.expended + 1 };
  if (Number.isInteger(resource.durationSeconds) && resource.durationSeconds > 0) {
    next.activeEffects = [...next.activeEffects, {
      resourceId: resource.id,
      startedAt: resourceUse.at,
      durationSeconds: resource.durationSeconds,
      effects: resolvedEffects,
    }].slice(-100);
  }
  if (next.hitPoints.current > 0) {
    next.deathSaves = { successes: 0, failures: 0 };
    if (state.hitPoints.current === 0) {
      next.conditions = next.conditions.filter((condition) => condition !== 'unconscious');
    }
  }
  if (item.targetCharacterId) resourceUse.targetCharacterId = item.targetCharacterId;
  return { state: next, resourceUse };
}
