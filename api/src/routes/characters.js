import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { characterSummary, deriveSheet, summarizeRollSet } from '../character-service.js';
import { ABILITY_KEYS, POINT_BUY_COST, STANDARD_ARRAY, findOption, getRuleOptions } from '../rules.js';
import { asyncRoute, characterAccess, HttpError, notFound, requireAuth } from '../security.js';

export const charactersRouter = Router();
charactersRouter.use(requireAuth);

const characterInputSchema = z.object({
  campaignId: z.string().uuid(),
  name: z.string().trim().min(1).max(100),
  level: z.literal(1).optional().default(1),
  creationData: z.record(z.unknown()).optional().default({}),
}).strict();

const patchSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  creationData: z.record(z.unknown()).optional(),
  completed: z.boolean().optional(),
}).strict();

const alignmentIds = new Set(['lawful-good', 'neutral-good', 'chaotic-good', 'lawful-neutral', 'neutral', 'chaotic-neutral', 'lawful-evil', 'neutral-evil', 'chaotic-evil']);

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

function pointBuyCost(value) {
  return Object.hasOwn(POINT_BUY_COST, value) ? POINT_BUY_COST[value] : null;
}

async function validateCreationData(data, characterId, completed) {
  if (!completed) return;
  const options = await getRuleOptions();
  if (!options.dataAvailable) throw new HttpError(503, 'rules_unavailable', 'As opções da edição 2024 ainda não foram carregadas.');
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
  const classSkillChoice = classOption.skillChoice || {};
  const classSkillCount = Number.isInteger(classSkillChoice.count) ? classSkillChoice.count : 0;
  const classSkillOptions = Array.isArray(classSkillChoice.options)
    ? classSkillChoice.options.map((option) => typeof option === 'string' ? option : option?.id).filter(Boolean)
    : [];
  const classSkillIds = Array.isArray(data.classSkillIds) ? data.classSkillIds : [];
  const backgroundSkillIds = Array.isArray(backgroundOption.skillProficiencies) ? backgroundOption.skillProficiencies : [];
  const fixedClassSkillIds = Array.isArray(classOption.skillProficiencies) ? classOption.skillProficiencies : [];
  const knownSkillIds = new Set((options.skills || []).map((skill) => skill.id));
  const derivedSkillIds = [...new Set([...backgroundSkillIds, ...fixedClassSkillIds, ...classSkillIds])].sort();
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
  } else {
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
}

async function loadCharacterDetail(user, characterId) {
  const { character: access, isOwner } = await characterAccess(user, characterId);
  const result = await pool.query(
    `SELECT ch.id, ch.campaign_id AS "campaignId", ch.owner_id AS "ownerId", ch.name, ch.level, ch.completed,
            ch.creation_data AS "creationData", ch.created_at AS "createdAt", ch.updated_at AS "updatedAt",
            c.name AS "campaignName", owner.display_name AS "ownerDisplayName"
       FROM characters ch JOIN campaigns c ON c.id = ch.campaign_id JOIN users owner ON owner.id = ch.owner_id
      WHERE ch.id = $1`,
    [access.id]
  );
  const row = result.rows[0];
  if (!row) throw notFound();
  const rolls = await pool.query(
    'SELECT id, character_id AS "characterId", method, groups, rolled_at AS "rolledAt" FROM ability_roll_sets WHERE character_id = $1',
    [characterId]
  );
  const abilityRollSet = summarizeRollSet(rolls.rows[0] || null);
  return {
    character: await characterSummary(row),
    creationData: row.creationData || {},
    sheet: await deriveSheet(row, abilityRollSet),
    abilityRollSet,
    isOwner,
  };
}

charactersRouter.get('/', asyncRoute(async (req, res) => {
  const result = await pool.query(
    `SELECT ch.id, ch.campaign_id AS "campaignId", ch.owner_id AS "ownerId", ch.name, ch.level, ch.completed,
            ch.creation_data AS "creationData", ch.updated_at AS "updatedAt", c.name AS "campaignName",
            owner.display_name AS "ownerDisplayName"
       FROM characters ch JOIN campaigns c ON c.id = ch.campaign_id JOIN users owner ON owner.id = ch.owner_id
      WHERE ch.owner_id = $1 AND EXISTS (SELECT 1 FROM campaign_members cm WHERE cm.campaign_id = ch.campaign_id AND cm.user_id = $1) ORDER BY ch.updated_at DESC`,
    [req.user.id]
  );
  res.json({ characters: await Promise.all(result.rows.map(characterSummary)) });
}));

charactersRouter.post('/', asyncRoute(async (req, res) => {
  const parsed = characterInputSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Confira campanha, nome e nível do personagem.');
  const { campaignAccess } = await import('../security.js');
  await campaignAccess(req.user, parsed.data.campaignId);
  const initialData = { rulesVersion: 'DND2024', ...parsed.data.creationData };
  const result = await pool.query(
    `INSERT INTO characters(campaign_id, owner_id, name, level, creation_data)
     VALUES ($1, $2, $3, 1, $4::jsonb)
     RETURNING id, campaign_id AS "campaignId", owner_id AS "ownerId", name, level, completed,
               creation_data AS "creationData", updated_at AS "updatedAt"`,
    [parsed.data.campaignId, req.user.id, parsed.data.name, JSON.stringify(initialData)]
  );
  const detail = await loadCharacterDetail(req.user, result.rows[0].id);
  res.status(201).json(detail);
}));

charactersRouter.post('/ability-rolls', asyncRoute(async (req, res) => {
  const parsed = abilityRollSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Solicitação de rolagem inválida.');
  const { isOwner, character } = await characterAccess(req.user, parsed.data.characterId);
  if (!isOwner) throw new HttpError(403, 'forbidden', 'Somente o dono da ficha pode gerar os atributos.');
  const existing = await pool.query(
    'SELECT id, character_id AS "characterId", method, groups, rolled_at AS "rolledAt" FROM ability_roll_sets WHERE character_id = $1',
    [character.id]
  );
  if (existing.rows[0]) return res.json({ abilityRollSet: summarizeRollSet(existing.rows[0]) });
  const groups = Array.from({ length: 6 }, () => {
    const dice = Array.from({ length: 4 }, () => randomInt(1, 7));
    const sorted = [...dice].sort((a, b) => a - b);
    return { dice, discarded: sorted[0], total: sorted[1] + sorted[2] + sorted[3] };
  });
  const inserted = await pool.query(
    `INSERT INTO ability_roll_sets(character_id, method, groups)
     VALUES ($1, '4d6-drop-lowest', $2::jsonb)
     ON CONFLICT (character_id) DO NOTHING
     RETURNING id, character_id AS "characterId", method, groups, rolled_at AS "rolledAt"`,
    [character.id, JSON.stringify(groups)]
  );
  const result = inserted.rows[0]
    ? inserted
    : await pool.query('SELECT id, character_id AS "characterId", method, groups, rolled_at AS "rolledAt" FROM ability_roll_sets WHERE character_id = $1', [character.id]);
  const abilityRollSet = summarizeRollSet(result.rows[0]);
  await pool.query(
    `UPDATE characters SET creation_data = jsonb_set(
              jsonb_set(creation_data, '{abilityMethod}', '"4d6-drop-lowest"'::jsonb, true),
              '{abilityRollSetId}', to_jsonb($2::text), true
            ),
            updated_at = now()
      WHERE id = $1`,
    [character.id, abilityRollSet.id]
  );
  res.status(201).json({ abilityRollSet });
}));

charactersRouter.get('/:characterId', asyncRoute(async (req, res) => {
  const detail = await loadCharacterDetail(req.user, req.params.characterId);
  delete detail.isOwner;
  res.json(detail);
}));

charactersRouter.patch('/:characterId', asyncRoute(async (req, res) => {
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data || {}).length === 0) throw new HttpError(400, 'invalid_input', 'Não há alterações válidas para salvar.');
  const { character, isOwner, isCampaignManager } = await characterAccess(req.user, req.params.characterId);
  if (!isOwner && !isCampaignManager) throw notFound();
  const currentResult = await pool.query('SELECT name, creation_data AS "creationData", completed FROM characters WHERE id = $1', [character.id]);
  const current = currentResult.rows[0];
  const nextData = parsed.data.creationData ? { ...current.creationData, ...parsed.data.creationData } : current.creationData;
  const nextName = parsed.data.name ?? current.name;
  const nextCompleted = parsed.data.completed ?? current.completed;
  if (parsed.data.creationData || parsed.data.completed !== undefined) {
    await validateCreationData(nextData, character.id, nextCompleted);
  }
  const result = await pool.query(
    `UPDATE characters
        SET name = $2, creation_data = $3::jsonb, completed = $4, updated_at = now()
      WHERE id = $1
      RETURNING id`,
    [character.id, nextName, JSON.stringify(nextData), nextCompleted]
  );
  if (!result.rows[0]) throw notFound();
  const detail = await loadCharacterDetail(req.user, character.id);
  delete detail.isOwner;
  res.json(detail);
}));
