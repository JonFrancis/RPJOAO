import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../db.js';
import { abilityScoresBelowMinimum, characterSummary, deriveSheet, summarizeRollSet } from '../character-service.js';
import { ABILITY_KEYS, POINT_BUY_COST, STANDARD_ARRAY, findOption, getRuleOptions, getSpellOptions } from '../rules.js';
import { asyncRoute, campaignAccess, characterAccess, HttpError, notFound, requireAuth } from '../security.js';
import { castSpell, validateOriginFeatChoices, validateOriginFeatRepeatability, validateSpellChoices, validateSpellPreparationChange } from '../spell-service.js';
import { applyHealing, applyRest, createPlayState, prepareCharacterPatchPlayState, reconcilePlayState, recordDeathSaveRoll, updateCombatState, useResource } from '../play-state.js';

export const charactersRouter = Router();
charactersRouter.use(requireAuth);

const characterInputSchema = z.object({
  campaignId: z.string().uuid(),
  name: z.string().trim().min(1).max(100),
  level: z.number().int().min(1).max(20).optional().default(1),
  completed: z.boolean().optional().default(false),
  creationData: z.record(z.unknown()).optional().default({}),
  playState: z.record(z.unknown()).optional().default({}),
}).strict();

const patchSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  creationData: z.record(z.unknown()).optional(),
  completed: z.boolean().optional(),
  level: z.number().int().min(1).max(20).optional(),
}).strict();

const alignmentIds = new Set(['lawful-good', 'neutral-good', 'chaotic-good', 'lawful-neutral', 'neutral', 'chaotic-neutral', 'lawful-evil', 'neutral-evil', 'chaotic-evil']);
const deathSaveRollInputSchema = z.object({ rollId: z.string().uuid() }).strict();

const abilityRollSchema = z.object({
  characterId: z.string().uuid(),
  method: z.literal('4d6-drop-lowest'),
}).strict();

function multisetMatches(values, expected) {
  if (!Array.isArray(values) || values.length !== expected.length) return false;
  const a = [...values].sort((x, y) => x - y);
  const b = [...expected].sort((x, y) => x - y);
  return a.every((value, index) => value === b[index]);
}

const MAX_ABILITY_GROUP_REROLLS = 10_000;

function rollAbilityGroup(minimumAbilityScore, rerollsBefore = 0) {
  for (let attempt = 0; attempt <= MAX_ABILITY_GROUP_REROLLS; attempt += 1) {
    const dice = Array.from({ length: 4 }, () => randomInt(1, 7));
    const sorted = [...dice].sort((a, b) => a - b);
    const total = sorted[1] + sorted[2] + sorted[3];
    if (minimumAbilityScore == null || total >= minimumAbilityScore) {
      return { dice, discarded: sorted[0], total, rerolls: rerollsBefore + attempt };
    }
  }
  throw new HttpError(503, 'minimum_roll_unavailable', 'Não foi possível gerar um resultado dentro do limite da campanha.');
}

function keepAbilityGroupAtMinimum(group, minimumAbilityScore) {
  const previousRerolls = Number.isInteger(group?.rerolls) && group.rerolls >= 0 ? group.rerolls : 0;
  if (minimumAbilityScore == null || (Number.isInteger(group?.total) && group.total >= minimumAbilityScore)) {
    return { ...group, rerolls: previousRerolls };
  }
  return rollAbilityGroup(minimumAbilityScore, previousRerolls + 1);
}

function pointBuyCost(value) {
  return Object.hasOwn(POINT_BUY_COST, value) ? POINT_BUY_COST[value] : null;
}

const abilityLabels = Object.freeze({ STR: 'Força', DEX: 'Destreza', CON: 'Constituição', INT: 'Inteligência', WIS: 'Sabedoria', CHA: 'Carisma' });
function validateMinimumAbilityScore(assignments, minimumAbilityScore) {
  const below = abilityScoresBelowMinimum(assignments, minimumAbilityScore)
    .map((key) => abilityLabels[key] + ' ' + assignments[key]);
  if (below.length) {
    throw new HttpError(422, 'ability_below_campaign_minimum',
      'A campanha exige pelo menos ' + minimumAbilityScore + ' em cada atributo. Abaixo do mínimo: ' + below.join(', ') + '.');
  }
}

function validateManualImport(data, options) {
  const assignments = data.abilityAssignments;
  if (!assignments || typeof assignments !== 'object' || Array.isArray(assignments)
      || Object.keys(assignments).length !== ABILITY_KEYS.length
      || Object.keys(assignments).some((key) => !ABILITY_KEYS.includes(key))
      || ABILITY_KEYS.some((key) => !Number.isInteger(assignments[key]) || assignments[key] < 1 || assignments[key] > 20)) {
    throw new HttpError(422, 'invalid_ability_scores', 'Informe os seis atributos inteiros entre 1 e 20.');
  }

  if (data.alignment != null && !alignmentIds.has(data.alignment)) {
    throw new HttpError(422, 'invalid_alignment', 'O alinhamento informado não é válido.');
  }

  const optionalIds = [
    ['classId', 'classes'],
    ['backgroundId', 'backgrounds'],
    ['speciesId', 'species'],
    ['originFeatId', 'originFeats'],
  ];
  const hasCatalogReferences = optionalIds.some(([key]) => data[key] != null && data[key] !== '')
    || ['skillIds', 'classSkillIds', 'languageIds', 'originFeatIds'].some((key) => Object.hasOwn(data, key))
    || (data.armorId != null && data.armorId !== '');
  if (hasCatalogReferences && !options.dataAvailable) {
    throw new HttpError(503, 'rules_unavailable', 'O catálogo de opções ainda não foi carregado para validar esta ficha.');
  }
  for (const [key, collection] of optionalIds) {
    const value = data[key];
    if (value != null && value !== '' && (typeof value !== 'string' || !findOption(options, collection, value))) {
      throw new HttpError(422, 'invalid_choice', 'Uma opção informada para a ficha não é válida.');
    }
  }

  if (data.originFeatIds != null) {
    if (!Array.isArray(data.originFeatIds) || data.originFeatIds.length > 3
        || data.originFeatIds.some((id) => typeof id !== 'string' || !findOption(options, 'originFeats', id))) {
      throw new HttpError(422, 'invalid_origin_feat_choice', 'Os talentos de origem informados não são válidos.');
    }
    validateOriginFeatRepeatability(data.originFeatIds, options);
  }
  const originFeatChoiceResult = validateOriginFeatChoices(data, options, { required: false });
  if (originFeatChoiceResult.skillIds.some((id) => !(data.skillIds || []).includes(id))) {
    throw new HttpError(422, 'invalid_origin_feat_proficiencies', 'Registre na ficha as perícias escolhidas por Habilidoso.');
  }

  for (const key of ['skillIds', 'classSkillIds', 'languageIds']) {
    if (!Object.hasOwn(data, key)) continue;
    const ids = data[key];
    const collection = key === 'languageIds' ? 'languages' : 'skills';
    if (!Array.isArray(ids) || new Set(ids).size !== ids.length
        || ids.some((id) => typeof id !== 'string' || !findOption(options, collection, id))) {
      throw new HttpError(422, key === 'languageIds' ? 'invalid_language_choice' : 'invalid_skill_choice', 'Uma opção informada para a ficha não é válida.');
    }
  }

  if (data.armorId != null && data.armorId !== '') {
    const armor = typeof data.armorId === 'string' ? findOption(options, 'armors', data.armorId) : null;
    if (!armor || String(armor.category || '').toLowerCase().replace(/[^a-z0-9]+/g, '') === 'shield') {
      throw new HttpError(422, 'invalid_armor_choice', 'A armadura informada não é válida.');
    }
  }
  if (data.manualArmorClass != null
      && (!Number.isInteger(data.manualArmorClass) || data.manualArmorClass < 1 || data.manualArmorClass > 50)) {
    throw new HttpError(422, 'invalid_armor_class', 'A classe de armadura deve ficar entre 1 e 50.');
  }
  if (data.shieldEquipped != null && typeof data.shieldEquipped !== 'boolean') {
    throw new HttpError(422, 'invalid_armor_choice', 'A escolha de escudo deve ser verdadeira ou falsa.');
  }

  if (data.hitPoints != null) {
    const hp = data.hitPoints;
    const hpKeys = ['current', 'maximum', 'temporary'];
    if (typeof hp !== 'object' || Array.isArray(hp) || Object.keys(hp).some((key) => !hpKeys.includes(key))) {
      throw new HttpError(422, 'invalid_hit_points', 'Os pontos de vida informados não são válidos.');
    }
    for (const key of hpKeys) {
      if (hp[key] == null) continue;
      const minimum = key === 'maximum' ? 1 : 0;
      if (!Number.isInteger(hp[key]) || hp[key] < minimum || hp[key] > 10000) {
        throw new HttpError(422, 'invalid_hit_points', 'Os pontos de vida informados não são válidos.');
      }
    }
    if (Number.isInteger(hp.current) && Number.isInteger(hp.maximum) && hp.current > hp.maximum) {
      throw new HttpError(422, 'invalid_hit_points', 'Os pontos de vida atuais não podem exceder o máximo.');
    }
  }

  if (data.equipment != null) {
    if (!Array.isArray(data.equipment) || data.equipment.length > 50
        || data.equipment.some((item) => !item || typeof item !== 'object' || Array.isArray(item)
          || typeof item.name !== 'string' || !item.name.trim() || item.name.trim().length > 200
          || (item.quantity != null && (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 999))
          || (item.notes != null && (typeof item.notes !== 'string' || item.notes.length > 500)))) {
      throw new HttpError(422, 'invalid_equipment', 'Os equipamentos informados não são válidos.');
    }
  }
}

async function validateCreationData(data, characterId, completed, providerKey = 'dnd-2024', characterLevel = 1, minimumAbilityScore = null) {
  const options = await getRuleOptions(providerKey);
  if (!completed) {
    if (data?.originFeatChoices !== undefined) {
      if (!options.dataAvailable) throw new HttpError(503, 'rules_unavailable', 'O catálogo deste sistema ainda não foi carregado.');
      const selected = validateOriginFeatChoices(data, options, { required: false });
      if (selected.skillIds.some((id) => !(data.skillIds || []).includes(id))) {
        throw new HttpError(422, 'invalid_origin_feat_proficiencies', 'Registre na ficha as perícias escolhidas por Habilidoso.');
      }
    }
    if (data?.spellChoices !== undefined) {
      if (!options.dataAvailable) throw new HttpError(503, 'rules_unavailable', 'O catálogo deste sistema ainda não foi carregado.');
      validateSpellChoices(data, options, await getSpellOptions(providerKey), characterLevel, { required: false });
    }
    const assignments = data?.abilityAssignments;
    if (['manual', 'standard-array', 'point-buy', '4d6-drop-lowest'].includes(data?.abilityMethod)
        && ABILITY_KEYS.every((key) => Number.isInteger(assignments?.[key]))) {
      validateMinimumAbilityScore(assignments, minimumAbilityScore);
    }
    return;
  }
  const spellCatalog = await getSpellOptions(providerKey);
  if (data?.abilityMethod === 'manual') {
    validateManualImport(data, options);
    validateMinimumAbilityScore(data.abilityAssignments, minimumAbilityScore);
    if (data.spellChoices !== undefined) validateSpellChoices(data, options, spellCatalog, characterLevel, { required: false });
    return;
  }
  if (!options.dataAvailable) throw new HttpError(503, 'rules_unavailable', 'O catálogo deste sistema ainda não foi carregado.');
  const required = ['classId', 'backgroundId', 'speciesId', 'abilityMethod'];
  if (required.some((key) => !data[key])) throw new HttpError(422, 'incomplete_character', 'Complete classe, antecedente, espécie e atributos antes de concluir.');
  const classOption = findOption(options, 'classes', data.classId);
  const backgroundOption = findOption(options, 'backgrounds', data.backgroundId);
  const speciesOption = findOption(options, 'species', data.speciesId);
  if (!classOption || !backgroundOption || !speciesOption) {
    throw new HttpError(422, 'invalid_choice', 'Uma das opções de classe, antecedente ou espécie não é válida.');
  }
  if (typeof data.alignment !== 'string' || !alignmentIds.has(data.alignment)) {
    throw new HttpError(422, 'invalid_alignment', 'Escolha um dos nove alinhamentos disponíveis.');
  }
  const backgroundFeatId = backgroundOption.originFeatId || data.originFeatId;
  const originFeatIds = Array.isArray(data.originFeatIds)
    ? data.originFeatIds
    : (backgroundFeatId ? [backgroundFeatId] : []);
  const expectedOriginFeatCount = speciesOption.id === 'human' ? 2 : 1;
  const knownOriginFeatIds = new Set((options.originFeats || []).map((feat) => feat.id));
  if (originFeatIds.length !== expectedOriginFeatCount
      || originFeatIds.some((id) => typeof id !== 'string' || !knownOriginFeatIds.has(id))
      || (backgroundOption.originFeatId && originFeatIds[0] !== backgroundOption.originFeatId)
      || (data.originFeatId && originFeatIds[0] !== data.originFeatId)) {
    throw new HttpError(422, 'invalid_origin_feat_choice', speciesOption.id === 'human'
      ? 'Mantenha o talento do antecedente e escolha um talento adicional para Versátil.'
      : 'O talento de origem precisa corresponder ao antecedente.');
  }
  data.originFeatIds = originFeatIds;
  data.originFeatId = originFeatIds[0];
  validateOriginFeatRepeatability(originFeatIds, options);
  const originFeatChoiceResult = validateOriginFeatChoices(data, options, { required: true });

  const classSkillChoice = classOption.skillChoice || {};
  const classSkillCount = Number.isInteger(classSkillChoice.count) ? classSkillChoice.count : 0;
  const classSkillOptions = Array.isArray(classSkillChoice.options)
    ? classSkillChoice.options.map((option) => typeof option === 'string' ? option : option?.id).filter(Boolean)
    : [];
  const classSkillIds = Array.isArray(data.classSkillIds) ? data.classSkillIds : [];
  const backgroundSkillIds = Array.isArray(backgroundOption.skillProficiencies) ? backgroundOption.skillProficiencies : [];
  const fixedClassSkillIds = Array.isArray(classOption.skillProficiencies) ? classOption.skillProficiencies : [];
  const knownSkillIds = new Set((options.skills || []).map((skill) => skill.id));
  const existingProficientSkills = new Set([...backgroundSkillIds, ...fixedClassSkillIds, ...classSkillIds]);
  if (originFeatChoiceResult.skillIds.some((id) => existingProficientSkills.has(id))) {
    throw new HttpError(422, 'duplicate_origin_feat_proficiency', 'Habilidoso deve conceder perícias diferentes das proficiências já recebidas.');
  }
  const derivedSkillIds = [...new Set([...backgroundSkillIds, ...fixedClassSkillIds, ...classSkillIds, ...originFeatChoiceResult.skillIds])].sort();
  const submittedSkillIds = Array.isArray(data.skillIds) ? data.skillIds : [];
  if (!Array.isArray(data.classSkillIds) || classSkillIds.length !== classSkillCount
      || new Set(classSkillIds).size !== classSkillIds.length
      || classSkillIds.some((id) => !classSkillOptions.includes(id))
      || classSkillIds.some((id) => !knownSkillIds.has(id))
      || !Array.isArray(data.skillIds)
      || new Set(submittedSkillIds).size !== submittedSkillIds.length
      || submittedSkillIds.some((id) => !knownSkillIds.has(id))
      || JSON.stringify([...submittedSkillIds].sort()) !== JSON.stringify(derivedSkillIds)) {
    throw new HttpError(422, 'invalid_skill_choice', 'As perícias devem corresponder às escolhas da classe e do antecedente.');
  }

  const languageIds = data.languageIds;
  const knownLanguageIds = new Set((options.languages || []).map((language) => language.id));
  if (!Array.isArray(languageIds) || new Set(languageIds).size !== languageIds.length
      || languageIds.some((id) => !knownLanguageIds.has(id))) {
    throw new HttpError(422, 'invalid_language_choice', 'Escolha idiomas disponíveis sem repetir.');
  }
  const fixedLanguageIds = (speciesOption.languages || []).filter((id) => knownLanguageIds.has(id));
  const languageRules = [
    ...(backgroundOption.languageChoice ? [backgroundOption.languageChoice] : []),
    ...(Array.isArray(backgroundOption.languageChoices) ? backgroundOption.languageChoices : []),
    ...(speciesOption.languageChoice ? [speciesOption.languageChoice] : []),
  ];
  const explicitLanguageCount = languageRules.reduce((sum, rule) => sum + (Number.isInteger(rule.count) ? rule.count : 0), 0);
  const requiredLanguageCount = explicitLanguageCount || 2;
  const restrictedLanguageIds = languageRules.flatMap((rule) => Array.isArray(rule.options)
    ? rule.options.map((option) => typeof option === 'string' ? option : option?.id).filter(Boolean)
    : []);
  if (languageIds.length !== requiredLanguageCount || languageIds.some((id) => fixedLanguageIds.includes(id))
      || restrictedLanguageIds.length && languageIds.some((id) => !restrictedLanguageIds.includes(id))) {
    throw new HttpError(422, 'invalid_language_choice', 'Escolha a quantidade de idiomas adicionais e siga as opções da origem e da espécie.');
  }

  const choiceOptionId = (option) => typeof option === 'string' ? option : option?.id;
  const equipmentChoices = data.equipmentChoices && typeof data.equipmentChoices === 'object' && !Array.isArray(data.equipmentChoices)
    ? data.equipmentChoices
    : {};
  const expectedEquipmentKeys = new Set();
  for (const [scope, source] of [['class', classOption], ['background', backgroundOption]]) {
    for (const choice of (source.equipmentChoices || [])) {
      const key = `${scope}:${choice.id}`;
      expectedEquipmentKeys.add(key);
      const selected = equipmentChoices[key];
      const allowedItems = Array.isArray(choice.items) ? choice.items.map(choiceOptionId).filter(Boolean) : [];
      if (typeof selected !== 'string' || !allowedItems.includes(selected)) {
        throw new HttpError(422, 'invalid_equipment_choice', 'Complete cada escolha de equipamento da classe e do antecedente.');
      }
    }
  }
  if (Object.keys(equipmentChoices).some((key) => !expectedEquipmentKeys.has(key))) {
    throw new HttpError(422, 'invalid_equipment_choice', 'Uma escolha de equipamento não pertence a este personagem.');
  }

  const classChoices = data.classChoices && typeof data.classChoices === 'object' && !Array.isArray(data.classChoices)
    ? data.classChoices
    : {};
  const expectedClassChoiceIds = new Set();
  for (const choice of (classOption.levelOneChoices || [])) {
    expectedClassChoiceIds.add(choice.id);
    const selected = classChoices[choice.id] ?? [];
    const expectedCount = Number.isInteger(choice.count) ? choice.count : 1;
    const allowedIds = Array.isArray(choice.options) ? choice.options.map(choiceOptionId).filter(Boolean) : [];
    if (!Array.isArray(selected) || selected.length !== expectedCount
        || new Set(selected).size !== selected.length
        || selected.some((id) => !allowedIds.includes(id))) {
      throw new HttpError(422, 'invalid_class_choice', 'Complete as escolhas exigidas pela classe.');
    }
  }
  if (Object.keys(classChoices).some((id) => !expectedClassChoiceIds.has(id))) {
    throw new HttpError(422, 'invalid_class_choice', 'Uma escolha de classe não pertence a este personagem.');
  }
  const assignments = data.abilityAssignments;
  if (!assignments || typeof assignments !== 'object' || ABILITY_KEYS.some((key) => !Number.isInteger(assignments[key]))) {
    throw new HttpError(422, 'incomplete_character', 'Atribua um valor a cada um dos seis atributos.');
  }
  const baseValues = ABILITY_KEYS.map((key) => assignments[key]);
  if (baseValues.some((value) => value < 1 || value > 20)) throw new HttpError(422, 'invalid_ability_score', 'Os valores de atributo devem ficar entre 1 e 20.');
  validateMinimumAbilityScore(assignments, minimumAbilityScore);
  if (data.abilityMethod === 'standard-array') {
    if (!multisetMatches(baseValues, STANDARD_ARRAY)) throw new HttpError(422, 'invalid_ability_scores', 'A matriz padrão deve ser atribuída sem repetir nem alterar valores.');
  } else if (data.abilityMethod === 'point-buy') {
    const costs = baseValues.map(pointBuyCost);
    if (costs.some((cost) => cost === null) || costs.reduce((sum, cost) => sum + cost, 0) !== 27) {
      throw new HttpError(422, 'invalid_ability_scores', 'A compra de pontos exige valores de 8 a 15 e exatamente 27 pontos.');
    }
  } else if (data.abilityMethod === '4d6-drop-lowest') {
    const result = await pool.query('SELECT groups FROM ability_roll_sets WHERE id = $1 AND character_id = $2', [data.abilityRollSetId, characterId]);
    if (!result.rows[0]) throw new HttpError(422, 'invalid_ability_scores', 'Gere os seis resultados antes de distribuí-los.');
    const totals = result.rows[0].groups.map((group) => group.total);
    if (!multisetMatches(baseValues, totals)) throw new HttpError(422, 'invalid_ability_scores', 'A distribuição deve usar os seis resultados gerados pelo servidor.');
  } else if (data.abilityMethod !== 'manual') {
    throw new HttpError(422, 'invalid_ability_method', 'Método de atributos inválido.');
  }
  const increases = Object.hasOwn(data, 'abilityIncreases') ? data.abilityIncreases : data.abilityBonuses;
  const allowedKeys = Array.isArray(backgroundOption.abilityOptions)
    ? backgroundOption.abilityOptions.map((key) => String(key).toUpperCase())
    : [];
  const increaseMap = increases && typeof increases === 'object' && !Array.isArray(increases) ? increases : null;
  const increaseValues = increaseMap ? ABILITY_KEYS.map((key) => increaseMap[key] ?? 0) : [];
  const totalIncrease = increaseValues.reduce((sum, value) => sum + (Number.isInteger(value) ? value : 0), 0);
  const optionSet = new Set(allowedKeys);
  const touchedKeys = increaseMap ? ABILITY_KEYS.filter((key) => (increaseMap[key] ?? 0) !== 0) : [];
  const hasTwoPlusOne = increaseMap && touchedKeys.length === 2
    && touchedKeys.filter((key) => increaseMap[key] === 2).length === 1
    && touchedKeys.filter((key) => increaseMap[key] === 1).length === 1;
  const hasThreeOnes = increaseMap && touchedKeys.length === 3
    && touchedKeys.every((key) => increaseMap[key] === 1);
  const validIncreaseMap = increaseMap
    && allowedKeys.length === 3
    && new Set(allowedKeys).size === 3
    && Object.keys(increaseMap).every((key) => ABILITY_KEYS.includes(key))
    && increaseValues.every((value) => Number.isInteger(value) && value >= 0 && value <= 2)
    && touchedKeys.every((key) => optionSet.has(key))
    && totalIncrease === 3
    && (hasTwoPlusOne || hasThreeOnes);
  if (!validIncreaseMap || ABILITY_KEYS.some((key) => assignments[key] + (increaseMap?.[key] ?? 0) > 20)) {
    throw new HttpError(422, 'invalid_ability_bonus', 'Os aumentos devem usar as opções do antecedente, totalizar +3 e não podem exceder 20.');
  }

  if (Object.hasOwn(data, 'shieldEquipped') && typeof data.shieldEquipped !== 'boolean') {
    throw new HttpError(422, 'invalid_armor_choice', 'A escolha de escudo deve ser verdadeira ou falsa.');
  }
  const manualArmorClass = data.manualArmorClass;
  if (manualArmorClass != null && (!Number.isInteger(manualArmorClass) || manualArmorClass < 1 || manualArmorClass > 50)) {
    throw new HttpError(422, 'invalid_armor_class', 'A classe de armadura manual deve ficar entre 1 e 50.');
  }
  let selectedArmor = null;
  if (Object.hasOwn(data, 'armorId') && data.armorId != null && data.armorId !== '') {
    selectedArmor = findOption(options, 'armors', data.armorId);
    if (!selectedArmor || String(selectedArmor.category || '').toLowerCase().replace(/[^a-z0-9]+/g, '') === 'shield') {
      throw new HttpError(422, 'invalid_armor_choice', 'Escolha uma armadura válida.');
    }
  } else if (Object.hasOwn(data, 'armorId') && data.armorId !== null && data.armorId !== '') {
    throw new HttpError(422, 'invalid_armor_choice', 'Escolha uma armadura válida.');
  }
  const normalizeArmorKey = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const armorProficiencies = Array.isArray(classOption.armorProficiencies)
    ? classOption.armorProficiencies
    : classOption.armorTraining;
  const hasProficiency = (armor) => {
    if (!Array.isArray(armorProficiencies)) return true;
    const rawCategory = String(armor?.category || '').toLowerCase();
    const category = rawCategory.replace(/[^a-z0-9]+/g, '');
    const categoryAliases = {
      light: ['light', 'lightarmor'],
      lightarmor: ['light', 'lightarmor'],
      medium: ['medium', 'mediumarmor'],
      mediumarmor: ['medium', 'mediumarmor'],
      heavy: ['heavy', 'heavyarmor'],
      heavyarmor: ['heavy', 'heavyarmor'],
      shield: ['shield', 'shields'],
      shields: ['shield', 'shields'],
    };
    const acceptable = new Set([
      ...(categoryAliases[category] || [category]),
      normalizeArmorKey(armor?.id),
      normalizeArmorKey(armor?.name),
    ].filter(Boolean));
    return armorProficiencies.some((entry) => acceptable.has(normalizeArmorKey(entry)));
  };
  if (selectedArmor && !hasProficiency(selectedArmor)) {
    throw new HttpError(422, 'unproficient_armor', 'A classe escolhida não tem proficiência nesta armadura.');
  }
  if (data.shieldEquipped === true) {
    const shield = (options.armors || []).find((entry) => String(entry.category || '').toLowerCase().replace(/[^a-z0-9]+/g, '') === 'shield');
    if (!shield || !hasProficiency(shield)) {
      throw new HttpError(422, 'unproficient_shield', 'A classe escolhida não tem proficiência em escudos.');
    }
  }
  validateSpellChoices(data, options, spellCatalog, characterLevel, { required: true });
}

async function loadCharacterDetail(user, characterId) {
  const { character: access, isOwner } = await characterAccess(user, characterId);
  const result = await pool.query(
    'SELECT ch.id, ch.campaign_id AS "campaignId", ch.owner_id AS "ownerId", ch.system_id AS "systemId", game_system.provider_key AS "providerKey", ch.name, ch.level, ch.completed, ch.creation_data AS "creationData", ch.play_state AS "playState", ch.created_at AS "createdAt", ch.updated_at AS "updatedAt", c.name AS "campaignName", owner.display_name AS "ownerDisplayName" FROM characters ch JOIN campaigns c ON c.id = ch.campaign_id JOIN game_systems game_system ON game_system.id = ch.system_id JOIN users owner ON owner.id = ch.owner_id WHERE ch.id = $1',
    [access.id]
  );
  const row = result.rows[0];
  if (!row) throw notFound();
  const rolls = await pool.query(
    'SELECT id, character_id AS "characterId", method, groups, minimum_ability_score AS "minimumAbilityScore", rolled_at AS "rolledAt" FROM ability_roll_sets WHERE character_id = $1',
    [characterId]
  );
  const abilityRollSet = summarizeRollSet(rolls.rows[0] || null);
  const creationData = row.creationData || {};
  const options = await getRuleOptions(row.providerKey);
  const playState = options.dataAvailable
    ? createPlayState({ creationData, level: row.level, options, initialState: row.playState || {} })
    : row.playState || {};
  const detailRow = { ...row, playState };
  return {
    character: await characterSummary(detailRow),
    systemId: row.systemId,
    creationData,
    spellChoices: creationData.spellChoices || {},
    playState,
    sheet: await deriveSheet(detailRow, abilityRollSet),
    abilityRollSet,
    isOwner,
  };
}

charactersRouter.get('/', asyncRoute(async (req, res) => {
  const result = await pool.query(
    'SELECT ch.id, ch.campaign_id AS "campaignId", ch.owner_id AS "ownerId", ch.system_id AS "systemId", game_system.provider_key AS "providerKey", ch.name, ch.level, ch.completed, ch.creation_data AS "creationData", ch.updated_at AS "updatedAt", c.name AS "campaignName", owner.display_name AS "ownerDisplayName" FROM characters ch JOIN campaigns c ON c.id = ch.campaign_id JOIN game_systems game_system ON game_system.id = ch.system_id JOIN users owner ON owner.id = ch.owner_id WHERE ch.owner_id = $1 AND EXISTS (SELECT 1 FROM campaign_members cm WHERE cm.campaign_id = ch.campaign_id AND cm.user_id = $1) ORDER BY ch.updated_at DESC',
    [req.user.id]
  );
  res.json({ characters: await Promise.all(result.rows.map(characterSummary)) });
}));

charactersRouter.post('/', asyncRoute(async (req, res) => {
  const parsed = characterInputSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Confira campanha, nome e nível do personagem.');
  const { campaign } = await campaignAccess(req.user, parsed.data.campaignId);
  const options = await getRuleOptions(campaign.providerKey);
  if (!options.dataAvailable) throw new HttpError(503, 'rules_unavailable', 'O catálogo deste sistema ainda não está disponível.');
  const initialData = {
    ...parsed.data.creationData,
    systemId: campaign.systemId,
    rulesVersion: options.rulesVersion,
  };
  await validateCreationData(initialData, null, parsed.data.completed, campaign.providerKey, parsed.data.level, campaign.minimumAbilityScore);
  if (Object.keys(parsed.data.playState).length && initialData.abilityMethod !== 'manual') {
    throw new HttpError(422, 'invalid_play_state', 'Estado de jogo personalizado só pode ser importado junto com uma ficha manual.');
  }
  const playState = createPlayState({ creationData: initialData, level: parsed.data.level, options, initialState: parsed.data.playState });
  const result = await pool.query(
    'INSERT INTO characters(campaign_id, owner_id, system_id, name, level, completed, creation_data, play_state) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb) RETURNING id, campaign_id AS "campaignId", owner_id AS "ownerId", system_id AS "systemId", name, level, completed, creation_data AS "creationData", play_state AS "playState", updated_at AS "updatedAt"',
    [parsed.data.campaignId, req.user.id, campaign.systemId, parsed.data.name, parsed.data.level, parsed.data.completed, JSON.stringify(initialData), JSON.stringify(playState)]
  );
  const detail = await loadCharacterDetail(req.user, result.rows[0].id);
  res.status(201).json(detail);
}));

charactersRouter.post('/ability-rolls', asyncRoute(async (req, res) => {
  const parsed = abilityRollSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Solicitação de rolagem inválida.');
  const { isOwner, character } = await characterAccess(req.user, parsed.data.characterId);
  if (!isOwner) throw new HttpError(403, 'forbidden', 'Somente o dono da ficha pode gerar os atributos.');
  const campaignResult = await pool.query(
    'SELECT minimum_ability_score AS "minimumAbilityScore" FROM campaigns WHERE id = $1',
    [character.campaignId]
  );
  const minimumAbilityScore = campaignResult.rows[0]?.minimumAbilityScore ?? null;
  const existing = await pool.query(
    'SELECT id, character_id AS "characterId", method, groups, minimum_ability_score AS "minimumAbilityScore", rolled_at AS "rolledAt" FROM ability_roll_sets WHERE character_id = $1',
    [character.id]
  );
  if (existing.rows[0]) {
    const groups = existing.rows[0].groups.map((group) => keepAbilityGroupAtMinimum(group, minimumAbilityScore));
    const updated = await pool.query(
      `UPDATE ability_roll_sets
          SET groups = $2::jsonb, minimum_ability_score = $3
        WHERE id = $1
        RETURNING id, character_id AS "characterId", method, groups,
                  minimum_ability_score AS "minimumAbilityScore", rolled_at AS "rolledAt"`,
      [existing.rows[0].id, JSON.stringify(groups), minimumAbilityScore]
    );
    return res.json({ abilityRollSet: summarizeRollSet(updated.rows[0]) });
  }
  const groups = Array.from({ length: 6 }, () => rollAbilityGroup(minimumAbilityScore));
  const inserted = await pool.query(
    `INSERT INTO ability_roll_sets(character_id, method, groups, minimum_ability_score)
     VALUES ($1, '4d6-drop-lowest', $2::jsonb, $3)
     ON CONFLICT (character_id) DO NOTHING
     RETURNING id, character_id AS "characterId", method, groups,
               minimum_ability_score AS "minimumAbilityScore", rolled_at AS "rolledAt"`,
    [character.id, JSON.stringify(groups), minimumAbilityScore]
  );
  const result = inserted.rows[0]
    ? inserted
    : await pool.query(
      'SELECT id, character_id AS "characterId", method, groups, minimum_ability_score AS "minimumAbilityScore", rolled_at AS "rolledAt" FROM ability_roll_sets WHERE character_id = $1',
      [character.id]
    );
  const rollSetRow = result.rows[0];
  const groupsToPersist = rollSetRow.groups.map((group) => keepAbilityGroupAtMinimum(group, minimumAbilityScore));
  const persisted = await pool.query(
    `UPDATE ability_roll_sets
        SET groups = $2::jsonb, minimum_ability_score = $3
      WHERE id = $1
      RETURNING id, character_id AS "characterId", method, groups,
                minimum_ability_score AS "minimumAbilityScore", rolled_at AS "rolledAt"`,
    [rollSetRow.id, JSON.stringify(groupsToPersist), minimumAbilityScore]
  );
  const abilityRollSet = summarizeRollSet(persisted.rows[0]);
  await pool.query(
    `UPDATE characters SET creation_data = jsonb_set(
              jsonb_set(creation_data, '{abilityMethod}', '"4d6-drop-lowest"'::jsonb, true),
              '{abilityRollSetId}', to_jsonb($2::text), true
            ),
            updated_at = now()
      WHERE id = $1`,
    [character.id, abilityRollSet.id]
  );
  res.status(inserted.rows[0] ? 201 : 200).json({ abilityRollSet });
}));

charactersRouter.get('/:characterId', asyncRoute(async (req, res) => {
  const detail = await loadCharacterDetail(req.user, req.params.characterId);
  delete detail.isOwner;
  res.json(detail);
}));

charactersRouter.patch('/:characterId/combat-state', asyncRoute(async (req, res) => {
  const playState = await withTransaction(async (client) => {
    const row = await lockCharacterForAction(client, req.user, req.params.characterId);
    const options = await getRuleOptions(row.providerKey);
    if (!options.dataAvailable) throw new HttpError(503, 'rules_unavailable', 'O catálogo deste sistema ainda não está disponível.');
    const state = createPlayState({ creationData: row.creationData || {}, level: row.level, options, initialState: row.playState || {} });
    const updated = updateCombatState({
      state,
      input: req.body,
      allowDeadCharacterOverride: row.globalRole === 'ADMIN' || row.memberRole === 'GM',
    });
    await client.query('UPDATE characters SET play_state = $2::jsonb, updated_at = now() WHERE id = $1', [row.id, JSON.stringify(updated)]);
    return updated;
  });
  res.json({ playState });
}));

charactersRouter.post('/:characterId/death-saves', asyncRoute(async (req, res) => {
  const parsed = deathSaveRollInputSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Informe a rolagem pública do teste contra a morte.');
  const result = await withTransaction(async (client) => {
    const character = await lockCharacterForAction(client, req.user, req.params.characterId);
    const options = await getRuleOptions(character.providerKey);
    if (!options.dataAvailable) throw new HttpError(503, 'rules_unavailable', 'O catálogo deste sistema ainda não está disponível.');
    const state = createPlayState({
      creationData: character.creationData || {},
      level: character.level,
      options,
      initialState: character.playState || {},
    });
    const rollResult = await client.query(
      "SELECT dice, expression, reason, visibility, mode FROM campaign_rolls WHERE id = $1 AND campaign_id = $2 AND character_id = $3 AND actor_id = $4 FOR SHARE",
      [parsed.data.rollId, character.campaignId, character.id, req.user.id]
    );
    const roll = rollResult.rows[0];
    if (!roll || roll.expression !== '1d20' || roll.reason !== 'Teste contra a morte'
        || roll.visibility !== 'public' || roll.mode !== 'normal'
        || !Array.isArray(roll.dice?.results) || roll.dice.results.length !== 1) {
      throw new HttpError(422, 'invalid_death_save_roll', 'A rolagem pública não corresponde a um teste contra a morte desta ficha.');
    }
    const recorded = recordDeathSaveRoll({ state, rollId: parsed.data.rollId, natural: roll.dice.results[0] });
    if (!recorded.duplicate) {
      await client.query('UPDATE characters SET play_state = $2::jsonb, updated_at = now() WHERE id = $1', [character.id, JSON.stringify(recorded.state)]);
    }
    return recorded;
  });
  res.json({ playState: result.state, natural: result.natural, outcome: result.outcome ?? 'already-recorded', duplicate: result.duplicate, clearedUnconscious: result.clearedUnconscious });
}));

charactersRouter.patch('/:characterId', asyncRoute(async (req, res) => {
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data || {}).length === 0) throw new HttpError(400, 'invalid_input', 'Não há alterações válidas para salvar.');
  const characterId = req.params.characterId;
  await withTransaction(async (client) => {
    const current = await lockCharacterForAction(client, req.user, characterId);
    const ruleOptions = await getRuleOptions(current.providerKey);
    const nextData = {
      ...(parsed.data.creationData ? { ...current.creationData, ...parsed.data.creationData } : current.creationData),
      systemId: current.systemId,
      rulesVersion: ruleOptions.rulesVersion,
    };
    const nextName = parsed.data.name ?? current.name;
    const nextLevel = parsed.data.level ?? current.level;
    const nextCompleted = parsed.data.completed ?? current.completed;
    let nextPlayState = ruleOptions.dataAvailable
      ? reconcilePlayState({ currentState: current.playState || {}, creationData: nextData, level: nextLevel, options: ruleOptions })
      : current.playState || {};
    if (ruleOptions.dataAvailable) {
      nextPlayState = prepareCharacterPatchPlayState({
        state: nextPlayState,
        wasCompleted: current.completed,
        willBeCompleted: nextCompleted,
        abilityMethod: nextData.abilityMethod,
        allowDeadCharacterOverride: current.globalRole === 'ADMIN' || current.memberRole === 'GM',
      });
    }
    if (parsed.data.creationData || parsed.data.completed !== undefined || parsed.data.level !== undefined) {
      await validateCreationData(nextData, current.id, nextCompleted, current.providerKey, nextLevel, current.minimumAbilityScore);
    }
    if (parsed.data.creationData && current.completed && nextCompleted && ruleOptions.dataAvailable) {
      const cadence = validateSpellPreparationChange({
        previousData: current.creationData || {},
        nextData,
        previousLevel: current.level,
        nextLevel,
        playState: nextPlayState,
        options: ruleOptions,
      });
      nextPlayState.spellPreparationChangesSinceLongRest += cadence.classLongRestChanges;
      nextPlayState.featureReplacementCounts = {
        ...nextPlayState.featureReplacementCounts,
        ...cadence.featureReplacementCounts,
      };
    }
    const saved = await client.query(
      'UPDATE characters SET name = $2, level = $3, creation_data = $4::jsonb, completed = $5, play_state = $6::jsonb, updated_at = now() WHERE id = $1 RETURNING id',
      [current.id, nextName, nextLevel, JSON.stringify(nextData), nextCompleted, JSON.stringify(nextPlayState)]
    );
    if (!saved.rows[0]) throw notFound();
  });
  const detail = await loadCharacterDetail(req.user, characterId);
  delete detail.isOwner;
  res.json(detail);
}));

async function lockCharacterForAction(client, user, characterId) {
  const result = await client.query(
    'SELECT ch.id, ch.campaign_id AS "campaignId", ch.owner_id AS "ownerId", ch.name, ch.level, ch.completed, ch.system_id AS "systemId", ch.creation_data AS "creationData", ch.play_state AS "playState", game_system.provider_key AS "providerKey", c.minimum_ability_score AS "minimumAbilityScore" FROM characters ch JOIN campaigns c ON c.id = ch.campaign_id JOIN game_systems game_system ON game_system.id = ch.system_id WHERE ch.id = $1 FOR UPDATE OF ch',
    [characterId]
  );
  const row = result.rows[0];
  if (!row) throw notFound();
  const actor = await client.query('SELECT role FROM users WHERE id = $1 FOR SHARE', [user.id]);
  const member = await client.query(
    'SELECT role FROM campaign_members WHERE campaign_id = $1 AND user_id = $2 FOR SHARE',
    [row.campaignId, user.id]
  );
  if (!actor.rows[0]) throw notFound();
  row.globalRole = actor.rows[0].role;
  row.memberRole = member.rows[0]?.role ?? null;
  const isAdmin = row.globalRole === 'ADMIN';
  const isMember = Boolean(row.memberRole);
  const isOwner = row.ownerId === user.id && (isMember || isAdmin);
  const isManager = isAdmin || row.memberRole === 'GM';
  if (!isOwner && !isManager) throw notFound();
  return row;
}
charactersRouter.post('/:characterId/spells/use', asyncRoute(async (req, res) => {
  const result = await withTransaction(async (client) => {
    const row = await lockCharacterForAction(client, req.user, req.params.characterId);
    const options = await getRuleOptions(row.providerKey);
    if (!options.dataAvailable) throw new HttpError(503, 'rules_unavailable', 'O catálogo deste sistema ainda não está disponível.');
    const spellCatalog = await getSpellOptions(row.providerKey);
    const state = createPlayState({ creationData: row.creationData || {}, level: row.level, options, initialState: row.playState || {} });
    const cast = castSpell({
      state,
      creationData: row.creationData || {},
      level: row.level,
      options,
      spellCatalog,
      input: req.body,
    });
    await client.query('UPDATE characters SET play_state = $2::jsonb, updated_at = now() WHERE id = $1', [row.id, JSON.stringify(cast.state)]);
    return { playState: cast.state, cast: cast.cast };
  });
  res.json(result);
}));

const restInputSchema = z.object({
  type: z.enum(['short', 'long']),
  hitDiceSpent: z.array(z.union([z.literal(4), z.literal(6), z.literal(8), z.literal(10), z.literal(12)])).max(20).optional().default([]),
}).strict();

charactersRouter.post('/:characterId/rest', asyncRoute(async (req, res) => {
  const parsed = restInputSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Confira o tipo de descanso e os dados de vida escolhidos.');
  if (parsed.data.type === 'long' && parsed.data.hitDiceSpent.length) {
    throw new HttpError(422, 'invalid_rest', 'Dados de vida podem ser gastos apenas durante um descanso curto.');
  }
  const result = await withTransaction(async (client) => {
    const row = await lockCharacterForAction(client, req.user, req.params.characterId);
    const isOwner = row.ownerId === req.user.id;
    const isManager = row.globalRole === 'ADMIN' || row.memberRole === 'GM';
    if (parsed.data.type === 'long' && !isOwner && !isManager) {
      throw new HttpError(403, 'long_rest_requires_owner_or_gm', 'Somente quem possui a ficha, o mestre da campanha ou um administrador pode registrar o descanso longo.');
    }
    const options = await getRuleOptions(row.providerKey);
    if (!options.dataAvailable) throw new HttpError(503, 'rules_unavailable', 'O catálogo deste sistema ainda não está disponível.');
    const state = createPlayState({ creationData: row.creationData || {}, level: row.level, options, initialState: row.playState || {} });
    const applied = applyRest({
      state,
      creationData: row.creationData || {},
      level: row.level,
      options,
      type: parsed.data.type,
      hitDiceSpent: parsed.data.hitDiceSpent,
    });
    const rulesReminder = parsed.data.type === 'long'
      ? {
          minimumHoursSincePreviousLongRest: 16,
          timeBasis: 'in-game',
          confirmedByRole: row.globalRole === 'ADMIN' ? 'ADMIN' : row.memberRole === 'GM' ? 'GM' : 'OWNER',
          message: 'Confirme com a mesa que se passaram pelo menos 16 horas em tempo de jogo desde o descanso longo anterior e que o descanso não foi interrompido.',
        }
      : null;
    await client.query('UPDATE characters SET play_state = $2::jsonb, updated_at = now() WHERE id = $1', [row.id, JSON.stringify(applied.state)]);
    return { rest: { ...applied.rest, ...(rulesReminder ? { rulesReminder } : {}) }, playState: applied.state };
  });
  res.json(result);
}));

charactersRouter.post('/:characterId/resources/use', asyncRoute(async (req, res) => {
  const result = await withTransaction(async (client) => {
    const row = await lockCharacterForAction(client, req.user, req.params.characterId);
    const options = await getRuleOptions(row.providerKey);
    if (!options.dataAvailable) throw new HttpError(503, 'rules_unavailable', 'O catálogo deste sistema ainda não está disponível.');
    const state = createPlayState({ creationData: row.creationData || {}, level: row.level, options, initialState: row.playState || {} });
    const used = useResource({
      state,
      creationData: row.creationData || {},
      level: row.level,
      options,
      input: req.body,
      characterId: row.id,
    });
    const healing = used.resourceUse.healing;
    if (healing && healing.targetCharacterId !== row.id) {
      const targetResult = await client.query(
        'SELECT ch.id, ch.campaign_id AS "campaignId", ch.level, ch.creation_data AS "creationData", ch.play_state AS "playState", game_system.provider_key AS "providerKey" FROM characters ch JOIN game_systems game_system ON game_system.id = ch.system_id WHERE ch.id = $1 AND ch.campaign_id = $2 FOR UPDATE OF ch',
        [healing.targetCharacterId, row.campaignId]
      );
      const target = targetResult.rows[0];
      if (!target) throw notFound();
      const targetOptions = await getRuleOptions(target.providerKey);
      if (!targetOptions.dataAvailable) throw new HttpError(503, 'rules_unavailable', 'O catálogo do alvo ainda não está disponível.');
      const targetState = createPlayState({
        creationData: target.creationData || {},
        level: target.level,
        options: targetOptions,
        initialState: target.playState || {},
      });
      const healed = applyHealing({ state: targetState, amount: healing.amount });
      healing.healingApplied = healed.healingApplied;
      await client.query('UPDATE characters SET play_state = $2::jsonb, updated_at = now() WHERE id = $1', [target.id, JSON.stringify(healed.state)]);
    }
    await client.query('UPDATE characters SET play_state = $2::jsonb, updated_at = now() WHERE id = $1', [row.id, JSON.stringify(used.state)]);
    return { playState: used.state, resourceUse: used.resourceUse };
  });
  res.json(result);
}));

charactersRouter.delete('/:characterId', asyncRoute(async (req, res) => {
  await withTransaction(async (client) => {
    const row = await lockCharacterForAction(client, req.user, req.params.characterId);
    const isManager = row.globalRole === 'ADMIN' || row.memberRole === 'GM';
    const isOwnerDraft = row.ownerId === req.user.id && !row.completed;
    if (!isManager && !isOwnerDraft) {
      throw new HttpError(403, 'character_delete_forbidden', 'Você só pode excluir rascunhos incompletos da sua própria ficha.');
    }
    const deleted = await client.query('DELETE FROM characters WHERE id = $1 RETURNING id', [row.id]);
    if (!deleted.rows[0]) throw notFound();
  });
  res.status(204).end();
}));
