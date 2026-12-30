import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

const abilityKeySchema = z.enum(['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA']);
const countSchema = z.number().int().min(0).max(100);
const spellIdListSchema = z.array(z.string().min(1).max(120)).max(200);
const freeCastSchema = z.object({
  uses: z.union([z.number().int().min(1).max(20), z.literal('proficiencyBonus')]),
  recovery: z.literal('longRest'),
}).passthrough();
const spellGrantSchema = z.object({
  id: z.string().min(1).max(120),
  requiredLevel: z.number().int().min(1).max(20),
  spellId: z.string().min(1).max(120).optional(),
  spellIds: spellIdListSchema.optional(),
  spellLevel: z.number().int().min(0).max(9).optional(),
  alwaysPrepared: z.boolean(),
  freeCast: freeCastSchema.optional(),
  ability: abilityKeySchema.optional(),
  abilityChoiceId: z.string().min(1).max(120).optional(),
  cantripReplacement: z.literal('longRest').optional(),
  replaceSpellList: z.string().min(1).max(80).optional(),
  choiceKey: z.string().min(1).max(120).optional(),
  choiceValue: z.string().min(1).max(120).optional(),
  sourcePage: z.number().int().positive(),
}).passthrough();
const spellChoiceBlockSchema = z.object({
  id: z.string().min(1).max(120),
  kind: z.enum(['cantrip', 'spell']),
  count: z.number().int().min(1).max(20),
  spellList: z.string().min(1).max(80),
  spellLevel: z.number().int().min(0).max(9),
  alwaysPrepared: z.boolean().optional(),
  freeCast: freeCastSchema.optional(),
  canCastWithSlots: z.boolean().optional(),
  sourcePage: z.number().int().positive(),
}).passthrough();
const spellcastingSchema = z.object({
  ability: z.enum(['INT', 'WIS', 'CHA']),
  cantrips: countSchema,
  preparedSpells: countSchema,
  spellList: z.string().min(1).max(80),
  slots: z.object({
    system: z.enum(['standard', 'pactMagic']),
    byLevel: z.record(z.string(), countSchema),
    recovery: z.array(z.enum(['shortRest', 'longRest'])).min(1),
    progression: z.array(z.object({
      classLevel: z.number().int().min(1).max(20),
      byLevel: z.record(z.string(), countSchema),
      pactSlotLevel: z.number().int().min(1).max(9).optional(),
    }).passthrough()).length(20).optional(),
  }).passthrough(),
  preparation: z.object({
    mode: z.literal('prepared'),
    replaceOnClassLevelUp: z.number().int().min(0).max(20).optional(),
    replaceOnLongRest: z.union([z.literal('any'), z.number().int().min(0).max(20)]).optional(),
    byLevel: z.array(z.object({
      classLevel: z.number().int().min(1).max(20),
      cantrips: countSchema,
      preparedSpells: countSchema,
    }).passthrough()).length(20).optional(),
  }).passthrough(),
  spellbook: z.object({
    startingEntries: z.number().int().min(0).max(100),
    addedPerClassLevel: z.number().int().min(0).max(20),
    preparedSpellsMustComeFromSpellbook: z.boolean().optional(),
    sourcePage: z.number().int().positive().optional(),
  }).passthrough().optional(),
  sourcePage: z.number().int().positive().optional(),
}).passthrough();
const resourceRecoverySchema = z.object({
  fromLevel: z.number().int().min(1).max(20).optional(),
  amount: z.union([z.number().int().min(0).max(100), z.literal('all')]).optional(),
}).passthrough();
const choiceEffectSchema = z.discriminatedUnion('type', [
  z.object({
    id: z.string().min(1).max(120), type: z.literal('spellChoice'), kind: z.enum(['cantrip', 'spell']),
    count: z.number().int().min(1).max(20), spellList: z.string().min(1).max(80),
    spellLevel: z.number().int().min(0).max(9), alwaysPrepared: z.boolean().optional(),
    freeCast: freeCastSchema.optional(), sourcePage: z.number().int().positive(),
  }).passthrough(),
  z.object({
    id: z.string().min(1).max(120), type: z.literal('skillCheckBonus'),
    skills: z.array(z.string().min(1).max(80)).min(1).max(20),
    ability: z.enum(['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA']),
    formula: z.literal('abilityModifier'), minimum: z.number().int().min(0).max(20),
    sourcePage: z.number().int().positive(),
  }).passthrough(),
  z.object({
    id: z.string().min(1).max(120), type: z.literal('weaponProficiency'),
    category: z.string().min(1).max(80), sourcePage: z.number().int().positive(),
  }).passthrough(),
  z.object({
    id: z.string().min(1).max(120), type: z.literal('armorTraining'),
    category: z.string().min(1).max(80), sourcePage: z.number().int().positive(),
  }).passthrough(),
]);
const proficiencyChoiceSchema = z.object({
  id: z.string().min(1).max(120),
  count: z.number().int().min(1).max(20),
  skillIds: z.array(z.string().min(1).max(120)).max(100).optional(),
  toolOptions: z.array(z.object({ id: z.string().min(1).max(120), label: z.string().min(1).max(120) }).passthrough()).max(100).optional(),
  sourcePage: z.number().int().positive().optional(),
}).passthrough();
const repeatabilitySchema = z.object({
  groupId: z.string().min(1).max(120),
  maxSelections: z.number().int().min(1).max(20),
  maxPerValue: z.number().int().min(1).max(20).optional(),
  uniqueBy: z.object({
    choiceId: z.string().min(1).max(120),
    field: z.string().min(1).max(80),
    maxPerValue: z.number().int().min(1).max(20),
  }).passthrough().optional(),
  sourcePage: z.number().int().positive().optional(),
}).passthrough();

const resourceSchema = z.object({
  id: z.string().min(1).max(120),
  max: z.object({
    value: z.number().int().min(0).max(100000).optional(),
    formula: z.string().min(1).max(120).optional(),
    min: z.number().int().min(0).max(100000).optional(),
  }).passthrough(),
  recovery: z.object({
    shortRest: z.union([z.literal('all'), resourceRecoverySchema]).optional(),
    longRest: z.union([z.literal('all'), resourceRecoverySchema]).optional(),
  }).passthrough(),
  sourcePage: z.number().int().positive(),
  spellId: z.string().min(1).max(120).optional(),
  effect: z.record(z.string(), z.unknown()).optional(),
}).passthrough();

function validateRuleSpellMetadata(options) {
  const abilityChoiceSchema = z.object({
    id: z.string().min(1).max(120),
    options: z.array(z.enum(['INT', 'WIS', 'CHA'])).min(1).max(3),
    sourcePage: z.number().int().positive().optional(),
  }).passthrough();
  const validateChoiceFields = (source) => {
    if (source.choiceKey != null && (typeof source.choiceKey !== 'string' || !source.choiceKey)) {
      throw new Error('Invalid spell choice key metadata');
    }
    if (source.choiceOptions != null) {
      const choices = z.array(z.object({ value: z.string().min(1).max(120) }).passthrough()).min(1).safeParse(source.choiceOptions);
      if (!choices.success) throw new Error('Invalid spell choice options metadata');
    }
    if (source.spellcastingAbilityChoice != null
        && !abilityChoiceSchema.safeParse(source.spellcastingAbilityChoice).success) {
      throw new Error('Invalid spellcasting ability choice metadata');
    }
  };
  const validateArray = (entries, schema, label) => {
    if (entries == null) return;
    if (!Array.isArray(entries)) throw new Error('Invalid ' + label + ' metadata');
    for (const entry of entries) {
      const parsed = schema.safeParse(entry);
      if (!parsed.success) throw new Error('Invalid ' + label + ' metadata');
    }
  };
  for (const classOption of options.classes || []) {
    if (classOption.spellcasting != null) {
      const parsed = spellcastingSchema.safeParse(classOption.spellcasting);
      if (!parsed.success) throw new Error('Invalid class spellcasting metadata');
    }
    validateArray(classOption.resources, resourceSchema, 'class resource');
    for (const choice of classOption.levelOneChoices || []) {
      for (const option of choice.options || []) validateArray(option.effects, choiceEffectSchema, 'class choice effect');
    }
    validateArray(classOption.spellGrants, spellGrantSchema, 'class spell grant');
    for (const feature of classOption.levelOneFeatures || []) {
      validateChoiceFields(feature);
      validateArray(feature.spellGrants, spellGrantSchema, 'feature spell grant');
    }
  }
  for (const collection of ['backgrounds', 'species', 'originFeats']) {
    for (const entry of options[collection] || []) {
      validateArray(entry.spellGrants, spellGrantSchema, 'spell grant');
      validateArray(entry.spellChoices, spellChoiceBlockSchema, 'spell choice');
      validateArray(entry.resources, resourceSchema, 'resource');
      validateChoiceFields(entry);
      if (entry.repeatability != null && !repeatabilitySchema.safeParse(entry.repeatability).success) {
        throw new Error('Invalid feat repeatability metadata');
      }
      if (entry.proficiencyChoice != null && !proficiencyChoiceSchema.safeParse(entry.proficiencyChoice).success) {
        throw new Error('Invalid feat proficiency choice metadata');
      }
      for (const feature of [...(entry.traits || []), ...(entry.levelOneFeatures || [])]) {
        validateChoiceFields(feature);
        validateArray(feature.spellGrants, spellGrantSchema, 'feature spell grant');
        validateArray(feature.spellChoices, spellChoiceBlockSchema, 'feature spell choice');
        validateArray(feature.resources, resourceSchema, 'feature resource');
      }
    }
  }
}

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

const providers = Object.freeze({
  'dnd-2024': Object.freeze({
    rulesVersion: 'DND2024',
    optionsPath: () => process.env.RULE_OPTIONS_PATH
      || path.resolve(process.cwd(), '../data/dnd2024/player-options.json'),
    spellsPath: () => process.env.RULE_SPELLS_PATH
      || path.resolve(process.cwd(), '../data/dnd2024/spells.json'),
    spellSelectionProjectionHash: '661bc99e5c07be4e5e21f3f8a13c61b6834521384137aca7a53c7fab4fc09e6a',
  }),
});
const cache = new Map();
const checkedAt = new Map();
const spellCache = new Map();
const spellCheckedAt = new Map();

export function hasRulesProvider(providerKey) {
  return Object.hasOwn(providers, providerKey);
}

export function getRulesProvider(providerKey) {
  return providers[providerKey] || null;
}

export async function getRuleOptions(providerKey = 'dnd-2024', requestOptions = {}) {
  if (providerKey && typeof providerKey === 'object') {
    requestOptions = providerKey;
    providerKey = 'dnd-2024';
  }
  const { force = false } = requestOptions;
  const provider = getRulesProvider(providerKey);
  if (!provider) return { ...fallback, rulesVersion: String(providerKey || ''), providerKey, dataAvailable: false };

  const cached = cache.get(providerKey);
  if (cached && !force && Date.now() - (checkedAt.get(providerKey) || 0) < 30_000) return cached;
  checkedAt.set(providerKey, Date.now());
  try {
    const raw = await readFile(provider.optionsPath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.classes)) throw new Error('Invalid rules options structure');
    validateRuleSpellMetadata(parsed);
    const options = { ...fallback, ...parsed, rulesVersion: provider.rulesVersion, providerKey, dataAvailable: true };
    cache.set(providerKey, options);
  } catch (error) {
    const options = { ...fallback, rulesVersion: provider.rulesVersion, providerKey, dataAvailable: false };
    cache.set(providerKey, options);
    if (error.code !== 'ENOENT') console.error('Could not load character options for ' + providerKey + ': ' + error.message);
  }
  return cache.get(providerKey);
}


const spellFallback = Object.freeze({
  providerKey: null,
  rulesVersion: null,
  dataAvailable: false,
  selectionStatus: 'draft',
  detailsStatus: 'draft',
  spells: [],
});

export async function getSpellOptions(providerKey = 'dnd-2024', requestOptions = {}) {
  if (providerKey && typeof providerKey === 'object') {
    requestOptions = providerKey;
    providerKey = 'dnd-2024';
  }
  const { force = false } = requestOptions;
  const provider = getRulesProvider(providerKey);
  if (!provider) return { ...spellFallback, providerKey, rulesVersion: String(providerKey || '') };
  const cached = spellCache.get(providerKey);
  if (cached && !force && Date.now() - (spellCheckedAt.get(providerKey) || 0) < 30_000) return cached;
  spellCheckedAt.set(providerKey, Date.now());
  try {
    const raw = await readFile(provider.spellsPath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.spells)) {
      throw new Error('Invalid spell catalog structure');
    }
    const selectionProjection = parsed.spells.map((spell) => ({
      id: spell.id,
      name: spell.name,
      level: spell.level,
      school: spell.school,
      classes: spell.classes,
      sourcePage: spell.sourcePage,
    }));
    const projectionShapeIsValid = selectionProjection.every((spell) =>
      typeof spell.id === 'string'
      && typeof spell.name === 'string'
      && Number.isInteger(spell.level) && spell.level >= 0 && spell.level <= 9
      && typeof spell.school === 'string'
      && Array.isArray(spell.classes) && spell.classes.every((classId) => typeof classId === 'string')
      && Number.isInteger(spell.sourcePage) && spell.sourcePage > 0
    );
    const projectionHash = createHash('sha256').update(JSON.stringify(selectionProjection)).digest('hex');
    const selectionApproved = projectionShapeIsValid
      && parsed.spells.length === 391
      && projectionHash === provider.spellSelectionProjectionHash;
    const strings = (value) => Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
    const areaKeys = ['shape', 'radiusMeters', 'radiusFeet', 'diameterMeters', 'lengthMeters', 'widthMeters', 'heightMeters', 'thicknessMeters', 'sideMeters', 'origin', 'position', 'pointMustBeVisible'];
    const areaGeometry = (area) => {
      if (!area || typeof area !== 'object' || Array.isArray(area)) return undefined;
      const result = {};
      for (const key of areaKeys) {
        const value = area[key];
        if (typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) result[key] = value;
      }
      return result;
    };
    const projection = parsed.spells.map((spell) => ({
      id: spell.id,
      name: spell.name,
      level: spell.level,
      school: spell.school,
      classes: spell.classes,
      sourcePage: spell.sourcePage,
      castingTime: typeof spell.castingTime === 'string' ? spell.castingTime : '',
      range: typeof spell.range === 'string' ? spell.range : '',
      components: spell.components && typeof spell.components === 'object' ? {
        verbal: spell.components.verbal === true,
        somatic: spell.components.somatic === true,
        material: spell.components.material === true,
        materialDescription: typeof spell.components.materialDescription === 'string' ? spell.components.materialDescription : null,
        materialConsumed: spell.components.materialConsumed === true,
      } : undefined,
      duration: typeof spell.duration === 'string' ? spell.duration : '',
      concentration: spell.concentration === true,
      ritual: spell.ritual === true,
      attackTypes: strings(spell.attackTypes),
      savingThrows: strings(spell.savingThrows),
      damageTypes: strings(spell.damageTypes),
      damageDice: strings(spell.damageDice),
      healingDice: strings(spell.healingDice),
      healing: spell.healing === true,
      temporaryHitPoints: spell.temporaryHitPoints === true,
      conditionMentions: strings(spell.conditionMentions),
      tags: strings(spell.tags),
      combatSummary: typeof spell.combatSummary === 'string' ? spell.combatSummary : '',
      reviewNeeded: strings(spell.reviewNeeded),
      area: spell.area && typeof spell.area === 'object' ? {
        ...areaGeometry(spell.area),
        options: Array.isArray(spell.area.options) ? spell.area.options.map(areaGeometry).filter((item) => item && Object.keys(item).length) : undefined,
        sourcePage: Number.isInteger(spell.area.sourcePage) ? spell.area.sourcePage : undefined,
      } : undefined,
    }));
    const reviewNeededCount = projection.filter((spell) => spell.reviewNeeded.length > 0).length;
    const options = {
      providerKey,
      rulesVersion: provider.rulesVersion,
      dataAvailable: true,
      selectionStatus: selectionApproved ? 'approved' : 'draft',
      detailsStatus: 'draft',
      reviewNeededCount,
      spells: selectionApproved ? projection : [],
    };
    spellCache.set(providerKey, options);
  } catch (error) {
    const options = { ...spellFallback, providerKey, rulesVersion: provider.rulesVersion };
    spellCache.set(providerKey, options);
    if (error.code !== 'ENOENT') console.error('Could not load spell catalog for ' + providerKey + ': ' + error.message);
  }
  return spellCache.get(providerKey);
}

export function findOption(options, collection, id) {
  if (!id || !Array.isArray(options?.[collection])) return null;
  return options[collection].find((entry) => entry.id === id) || null;
}

export const ABILITY_KEYS = Object.freeze(['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA']);
export const STANDARD_ARRAY = Object.freeze([15, 14, 13, 12, 10, 8]);
export const POINT_BUY_COST = Object.freeze({ 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 });
