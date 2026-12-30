import { z } from 'zod';
import { findOption } from './rules.js';
import { HttpError } from './security.js';

const spellChoiceSchema = z.object({
  classCantrips: z.array(z.string().min(1).max(120)).max(100).optional(),
  classPreparedSpells: z.array(z.string().min(1).max(120)).max(100).optional(),
  wizardSpellbook: z.array(z.string().min(1).max(120)).max(100).optional(),
  grants: z.record(z.string().min(1).max(120), z.array(z.string().min(1).max(120)).max(100)).optional(),
  spellcastingAbilities: z.record(z.string().min(1).max(120), z.enum(['INT', 'WIS', 'CHA'])).optional(),
}).strict();

export function classLevelFor(data, level, classId) {
  if (Array.isArray(data?.classLevels)) {
    const entry = data.classLevels.find((item) => item?.classId === classId);
    if (Number.isInteger(entry?.level) && entry.level >= 1 && entry.level <= 20) return entry.level;
  }
  return level;
}

export function collectSpellModel(options, data = {}, characterLevel = 1) {
  const classOption = findOption(options, 'classes', data.classId);
  const backgroundOption = findOption(options, 'backgrounds', data.backgroundId);
  const speciesOption = findOption(options, 'species', data.speciesId);
  const defaultOriginFeatId = data.originFeatId ?? backgroundOption?.originFeatId;
  const selectedOriginFeatIds = Array.isArray(data.originFeatIds) ? data.originFeatIds : (defaultOriginFeatId ? [defaultOriginFeatId] : []);
  const originFeatOptions = selectedOriginFeatIds.map((id) => findOption(options, 'originFeats', id)).filter(Boolean);
  const originFeatOption = originFeatOptions[0] || findOption(options, 'originFeats', defaultOriginFeatId);
  const level = classOption ? classLevelFor(data, characterLevel, classOption.id) : characterLevel;
  const nodes = [];
  const addNode = (node, sourceType, sourceId) => {
    if (node && typeof node === 'object') nodes.push({ node, sourceType, sourceId });
  };
  addNode(classOption, 'class', classOption?.id);
  for (const feature of classOption?.levelOneFeatures || []) addNode(feature, 'class-feature', feature.id);
  addNode(backgroundOption, 'background', backgroundOption?.id);
  addNode(speciesOption, 'species', speciesOption?.id);
  for (const trait of speciesOption?.traits || []) addNode(trait, 'species-trait', trait.id);
  for (const feat of originFeatOptions) addNode(feat, 'origin-feat', feat.id);

  const speciesChoices = data.speciesChoices && typeof data.speciesChoices === 'object' && !Array.isArray(data.speciesChoices)
    ? data.speciesChoices
    : {};
  const choiceDefinitions = new Map();
  const abilityChoices = new Map();
  const choiceBlocks = [];
  const choiceEffects = [];
  const selectedGrants = [];
  const classChoices = data.classChoices && typeof data.classChoices === 'object' && !Array.isArray(data.classChoices) ? data.classChoices : {};
  const resourceDefinitions = [];
  for (const { node, sourceType, sourceId } of nodes) {
    if (node.choiceKey && Array.isArray(node.choiceOptions)) {
      choiceDefinitions.set(node.choiceKey, node.choiceOptions.map((item) => item.value));
    }
    const qualify = (id) => sourceType === 'origin-feat' ? String(sourceId) + ':' + id : id;
    if (node.spellcastingAbilityChoice) {
      abilityChoices.set(qualify(node.spellcastingAbilityChoice.id), node.spellcastingAbilityChoice.options);
    }
    for (const block of node.spellChoices || []) choiceBlocks.push({ block, sourceId, sourceType, choiceId: qualify(block.id) });
    for (const grant of node.spellGrants || []) {
      if (grant.abilityChoiceId && !abilityChoices.has(qualify(grant.abilityChoiceId))) {
        abilityChoices.set(qualify(grant.abilityChoiceId), null);
      }
      const matchesChoice = !grant.choiceKey || speciesChoices[grant.choiceKey] === grant.choiceValue;
      if (matchesChoice && grant.requiredLevel <= level) {
        selectedGrants.push({ grant, sourceId, sourceType });
        if (grant.replaceSpellList) {
          choiceBlocks.push({
            block: { id: grant.id, kind: 'cantrip', count: 1, spellList: grant.replaceSpellList, spellLevel: 0, alwaysPrepared: Boolean(grant.alwaysPrepared) },
            sourceId,
            sourceType: 'spell-grant',
            choiceId: qualify(grant.id),
          });
        }
      }
    }
    if (sourceType === 'class') {
      for (const choice of node.levelOneChoices || []) {
        const picked = classChoices[choice.id];
        const pickedIds = Array.isArray(picked) ? picked : typeof picked === 'string' ? [picked] : [];
        for (const option of choice.options || []) {
          if (!option || typeof option !== 'object' || !pickedIds.includes(option.id)) continue;
          for (const effect of option.effects || []) {
            if (effect.type === 'spellChoice') {
              choiceBlocks.push({ block: { ...effect, alwaysPrepared: Boolean(effect.alwaysPrepared) }, sourceId: effect.id, sourceType: 'class-choice', choiceId: effect.id });
            } else {
              choiceEffects.push({ effect, sourceId: option.id, choiceId: choice.id });
            }
          }
        }
      }
    }
    const nodeLevel = Number.isInteger(node.requiredLevel) ? node.requiredLevel : 1;
    if (nodeLevel <= level) {
      for (const resource of node.resources || []) {
        resourceDefinitions.push({ resource, effects: resource.effects || node.effects || null, sourceId, sourceType, choiceKey: node.choiceKey || null });
      }
    }
  }
  return {
    options, data, level, classOption, backgroundOption, speciesOption, originFeatOption, originFeatOptions, selectedOriginFeatIds,
    nodes, choiceDefinitions, abilityChoices, choiceBlocks, choiceEffects, selectedGrants, resourceDefinitions,
    spellChoices: data.spellChoices || {},
  };
}

function getProgression(model) {
  const profile = model.classOption?.spellcasting;
  if (!profile) return null;
  const slotRow = profile.slots?.progression?.find((row) => row.classLevel === model.level);
  const preparationRow = profile.preparation?.byLevel?.find((row) => row.classLevel === model.level);
  if (!slotRow || !preparationRow) {
    throw new HttpError(503, 'spell_progression_unavailable', 'A progressão de magias deste nível ainda não está disponível.');
  }
  return { profile, slotRow, preparationRow };
}

function spellMapOrFail(catalog) {
  if (catalog?.selectionStatus !== 'approved' || !Array.isArray(catalog.spells)) {
    throw new HttpError(503, 'spell_catalog_pending_review', 'O catálogo de seleção de magias ainda está em revisão.');
  }
  return new Map(catalog.spells.map((spell) => [spell.id, spell]));
}

function blockChoiceValue(choices, item, blocks) {
  if (Object.hasOwn(choices.grants || {}, item.choiceId)) return choices.grants[item.choiceId];
  const matching = blocks.filter(({ block }) => block.id === item.block.id);
  return matching.length === 1 ? choices.grants?.[item.block.id] : undefined;
}

export function validateOriginFeatRepeatability(originFeatIds, options) {
  const groups = new Map();
  const occurrences = new Map();
  for (const featId of originFeatIds || []) {
    const feat = findOption(options, 'originFeats', featId);
    if (!feat) continue;
    const repeatability = feat.repeatability || {};
    const priorOccurrences = occurrences.get(featId) || 0;
    const mayRepeatSameId = Boolean(repeatability.groupId)
      && !repeatability.uniqueBy
      && Number.isInteger(repeatability.maxPerValue)
      && priorOccurrences < repeatability.maxPerValue;
    if (priorOccurrences > 0 && !mayRepeatSameId) {
      throw new HttpError(422, 'duplicate_origin_feat', 'Este Talento de Origem não pode ser escolhido mais de uma vez.');
    }
    occurrences.set(featId, priorOccurrences + 1);
    const groupId = repeatability.groupId || (feat.id.startsWith('magic-initiate-') ? 'magic-initiate' : null);
    if (!groupId) continue;
    const uniqueBy = repeatability.uniqueBy;
    const block = uniqueBy && typeof uniqueBy === 'object'
      ? feat.spellChoices?.find((item) => item.id === uniqueBy.choiceId)
      : feat.spellChoices?.[0];
    const field = typeof uniqueBy === 'object' ? uniqueBy.field : 'spellList';
    const selectionKey = block?.[field] ?? feat.id;
    const selected = groups.get(groupId) || [];
    const maxSelections = Number.isInteger(repeatability.maxSelections) ? repeatability.maxSelections : 3;
    const maxPerValue = Number.isInteger(uniqueBy?.maxPerValue)
      ? uniqueBy.maxPerValue
      : Number.isInteger(repeatability.maxPerValue) ? repeatability.maxPerValue : 1;
    if (selected.length >= maxSelections || selected.filter((value) => value === selectionKey).length >= maxPerValue) {
      throw new HttpError(422, 'duplicate_origin_feat_list', 'Iniciado em Magia só pode ser repetido com uma lista de magias diferente.');
    }
    selected.push(selectionKey);
    groups.set(groupId, selected);
  }
}

function normalizeToolReference(value) {
  return String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function toolIdsGrantedBy(reference, toolOptions) {
  if (typeof reference !== 'string' || !reference.trim()) return [];
  const key = normalizeToolReference(reference).replace(/^tool/, '');
  const aliases = {
    carpentertools: 'artisan-carpenter-tools',
    cartographertools: 'artisan-cartographer-tools',
  };
  const alias = aliases[key];
  return toolOptions
    .filter((option) => alias
      ? option.id === alias
      : normalizeToolReference(option.id) === key || normalizeToolReference(option.label) === key)
    .map((option) => option.id);
}

export function validateOriginFeatChoices(data, options, { required = false } = {}) {
  const background = findOption(options, 'backgrounds', data?.backgroundId);
  const featIds = Array.isArray(data?.originFeatIds)
    ? data.originFeatIds
    : [data?.originFeatId ?? background?.originFeatId].filter(Boolean);
  const expected = featIds
    .map((id) => findOption(options, 'originFeats', id))
    .filter((feat) => feat?.proficiencyChoice);
  const raw = data?.originFeatChoices;
  if (raw === undefined) {
    if (required && expected.length) {
      throw new HttpError(422, 'incomplete_origin_feat_proficiencies', 'Complete as escolhas de proficiência de Habilidoso.');
    }
    return { skillIds: [], toolIds: [] };
  }
  if (!Array.isArray(raw) || raw.length !== expected.length) {
    throw new HttpError(422, 'invalid_origin_feat_proficiencies', 'As escolhas de Habilidoso não correspondem aos talentos selecionados.');
  }
  const skillIds = [];
  const toolIds = [];
  const selectedIds = new Set();
  const toolOptions = (options.originFeats || []).flatMap((item) => item.proficiencyChoice?.toolOptions || []);
  const classOption = findOption(options, 'classes', data?.classId);
  const toolGrantReferences = [
    ...(Array.isArray(background?.toolProficiency) ? background.toolProficiency : [background?.toolProficiency]),
    ...(Array.isArray(classOption?.toolProficiencies) ? classOption.toolProficiencies : []),
    data?.backgroundToolId,
    ...(Array.isArray(data?.backgroundToolIds) ? data.backgroundToolIds : []),
    data?.toolProficiencyId,
    ...(Array.isArray(data?.toolProficiencyIds) ? data.toolProficiencyIds : []),
    ...(Array.isArray(data?.toolIds) ? data.toolIds : []),
    ...(Array.isArray(data?.toolProficiencies) ? data.toolProficiencies : []),
  ];
  const alreadyGrantedToolIds = new Set(toolGrantReferences.flatMap((reference) => toolIdsGrantedBy(reference, toolOptions)));
  for (let index = 0; index < expected.length; index += 1) {
    const feat = expected[index];
    const choice = feat.proficiencyChoice;
    const entry = raw[index];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || entry.featId !== feat.id
        || !Array.isArray(entry.proficiencyIds) || new Set(entry.proficiencyIds).size !== entry.proficiencyIds.length
        || (required ? entry.proficiencyIds.length !== choice.count : entry.proficiencyIds.length > choice.count)) {
      throw new HttpError(422, 'invalid_origin_feat_proficiencies', 'Escolha três proficiências diferentes para cada ocorrência de Habilidoso.');
    }
    const allowed = new Set([
      ...(choice.skillIds || []).map((id) => 'skill:' + id),
      ...(choice.toolOptions || []).map((item) => 'tool:' + item.id),
    ]);
    for (const id of entry.proficiencyIds) {
      if (typeof id !== 'string' || !allowed.has(id) || selectedIds.has(id)) {
        throw new HttpError(422, 'invalid_origin_feat_proficiencies', 'As escolhas de Habilidoso precisam ser opções válidas e distintas.');
      }
      selectedIds.add(id);
      if (id.startsWith('skill:')) skillIds.push(id.slice(6));
      else {
        const toolId = id.slice(5);
        if (alreadyGrantedToolIds.has(toolId)) {
          throw new HttpError(422, 'duplicate_origin_feat_proficiency', 'Habilidoso não pode conceder uma ferramenta que a origem ou a classe já concede.');
        }
        toolIds.push(toolId);
      }
    }
  }
  return { skillIds, toolIds };
}

function validateIds(ids, count, spellList, spellLevel, spellMap, label, allowIncomplete = false) {
  if (ids === undefined && allowIncomplete) return [];
  if (!Array.isArray(ids) || new Set(ids).size !== ids.length
      || (allowIncomplete ? ids.length > count : ids.length !== count)) {
    throw new HttpError(422, 'invalid_spell_choices', 'Confira a quantidade de magias escolhidas em ' + label + '.');
  }
  return ids.map((id) => {
    const spell = spellMap.get(id);
    if (!spell || spell.level !== spellLevel || !spell.classes.includes(spellList)) {
      throw new HttpError(422, 'invalid_spell_choices', 'Uma magia escolhida não pertence à lista ou ao círculo permitido.');
    }
    return spell;
  });
}

function changedSpellCount(previous = [], next = []) {
  const before = new Set(Array.isArray(previous) ? previous : []);
  const after = new Set(Array.isArray(next) ? next : []);
  const removed = [...before].filter((id) => !after.has(id)).length;
  const added = [...after].filter((id) => !before.has(id)).length;
  return Math.min(removed, added);
}

export function validateSpellPreparationChange({ previousData, nextData, previousLevel, nextLevel, playState, options }) {
  if (previousData?.abilityMethod === 'manual' || nextData?.abilityMethod === 'manual') return 0;
  const oldChoices = previousData?.spellChoices || {};
  const newChoices = nextData?.spellChoices || {};
  const oldPrepared = oldChoices.classPreparedSpells || [];
  const newPrepared = newChoices.classPreparedSpells || [];
  let classLongRestChanges = 0;
  const featureReplacementCounts = {};
  const model = collectSpellModel(options, nextData || {}, nextLevel);
  const profile = model.classOption?.spellcasting;
  const replacements = changedSpellCount(oldPrepared, newPrepared);
  if (replacements > 0) {
    const cadence = profile?.preparation || {};
    if (cadence.replaceOnClassLevelUp !== undefined) {
      const oldClassLevel = classLevelFor(previousData || {}, previousLevel, model.classOption?.id);
      const newClassLevel = classLevelFor(nextData || {}, nextLevel, model.classOption?.id);
      const allowance = cadence.replaceOnClassLevelUp * Math.max(0, newClassLevel - oldClassLevel);
      if (replacements > allowance) throw new HttpError(422, 'spell_replacement_not_allowed', 'A classe só permite substituir magias preparadas ao subir de nível.');
    } else if (cadence.replaceOnLongRest !== undefined) {
      if (playState?.lastRestType !== 'long') throw new HttpError(422, 'spell_replacement_not_allowed', 'A troca de magias preparadas fica disponível ao concluir um Descanso Longo.');
      if (cadence.replaceOnLongRest !== 'any') {
        const limit = cadence.replaceOnLongRest;
        if (playState.spellPreparationChangesSinceLongRest + replacements > limit) {
          throw new HttpError(422, 'spell_replacement_limit', 'O limite de substituições após este Descanso Longo já foi atingido.');
        }
        classLongRestChanges += replacements;
      }
    } else {
      throw new HttpError(422, 'spell_replacement_not_allowed', 'Esta classe não pode substituir magias preparadas neste momento.');
    }
  }

  const priorGrants = oldChoices.grants || {};
  const nextGrants = newChoices.grants || {};
  for (const { grant } of model.selectedGrants) {
    if (!grant.cantripReplacement) continue;
    const before = priorGrants[grant.id];
    const after = nextGrants[grant.id];
    if (before === undefined || JSON.stringify(before) === JSON.stringify(after)) continue;
    if (grant.cantripReplacement !== 'longRest' || playState?.lastRestType !== 'long') {
      throw new HttpError(422, 'spell_replacement_not_allowed', 'Este truque só pode ser substituído ao concluir um Descanso Longo.');
    }
    if ((playState.featureReplacementCounts?.[grant.id] || 0) >= 1) {
      throw new HttpError(422, 'spell_replacement_limit', 'O limite de substituições após este Descanso Longo já foi atingido.');
    }
    featureReplacementCounts[grant.id] = (playState.featureReplacementCounts?.[grant.id] || 0) + 1;
  }
  return { classLongRestChanges, featureReplacementCounts };
}

export function validateSpellChoices(data, options, spellCatalog, characterLevel, { required = true } = {}) {
  const model = collectSpellModel(options, data, characterLevel);
  validateOriginFeatRepeatability(model.selectedOriginFeatIds, options);
  const raw = data.spellChoices;
  const parsed = raw === undefined ? { success: true, data: {} } : spellChoiceSchema.safeParse(raw);
  if (!parsed.success) throw new HttpError(422, 'invalid_spell_choices', 'A estrutura das escolhas de magias não é válida.');
  const choices = parsed.data;
  if (required) {
    for (const { node, sourceType } of model.nodes) {
      if (sourceType === 'species-trait' && node.choiceKey && Array.isArray(node.choiceOptions)
          && !node.choiceOptions.some((item) => item.value === data.speciesChoices?.[node.choiceKey])) {
        throw new HttpError(422, 'incomplete_species_choice', 'Escolha uma linhagem ou ancestralidade da espécie.');
      }
    }
  }
  const progression = getProgression(model);
  const hasSpellRules = Boolean(progression) || model.choiceBlocks.length > 0
    || model.nodes.some(({ node }) => (node.spellChoices || []).length || (node.spellGrants || []).length);
  if (!hasSpellRules && raw === undefined) return { model, progression: null, choices, spellMap: new Map() };
  if (raw === undefined && !required) return { model, progression, choices, spellMap: new Map() };
  if (raw === undefined) throw new HttpError(422, 'incomplete_spell_choices', 'Complete as escolhas de magias e concessões da ficha.');

  const spellMap = spellMapOrFail(spellCatalog);
  const allowIncomplete = !required;
  const blocks = model.choiceBlocks;
  const blockIds = new Set(blocks.map((item) => item.choiceId));
  for (const { block } of blocks) if (blocks.filter((item) => item.block.id === block.id).length === 1) blockIds.add(block.id);
  if (Object.keys(choices.grants || {}).some((id) => !blockIds.has(id))) {
    throw new HttpError(422, 'invalid_spell_choices', 'Uma escolha de concessão não pertence a esta ficha.');
  }

  if (progression) {
    const profile = progression.profile;
    const preparedCount = progression.preparationRow.preparedSpells;
    const cantripCount = progression.preparationRow.cantrips;
    validateIds(choices.classCantrips, cantripCount, profile.spellList, 0, spellMap, 'truques de classe', allowIncomplete);
    const classPrepared = choices.classPreparedSpells ?? [];
    if ((!allowIncomplete && classPrepared.length !== preparedCount) || (allowIncomplete && classPrepared.length > preparedCount)
        || new Set(classPrepared).size !== classPrepared.length) {
      throw new HttpError(422, 'invalid_spell_choices', 'Confira a quantidade de magias preparadas da classe.');
    }
    const legalCircles = new Set(Object.entries(progression.slotRow.byLevel)
      .filter(([, count]) => count > 0).map(([circle]) => Number(circle)));
    for (const id of classPrepared) {
      const spell = spellMap.get(id);
      if (!spell || spell.level < 1 || !legalCircles.has(spell.level) || !spell.classes.includes(profile.spellList)) {
        throw new HttpError(422, 'invalid_spell_choices', 'Uma magia preparada não pertence à lista ou aos círculos disponíveis.');
      }
    }
    if (profile.spellbook) {
      const bookCount = profile.spellbook.startingEntries + profile.spellbook.addedPerClassLevel * Math.max(0, model.level - 1);
      const book = choices.wizardSpellbook ?? [];
      if ((!allowIncomplete && book.length !== bookCount) || (allowIncomplete && book.length > bookCount)
          || new Set(book).size !== book.length) {
        throw new HttpError(422, 'invalid_spell_choices', 'Confira a quantidade de magias no grimório.');
      }
      for (const id of book) {
        const spell = spellMap.get(id);
        if (!spell || spell.level < 1 || !legalCircles.has(spell.level) || !spell.classes.includes(profile.spellList)) {
          throw new HttpError(422, 'invalid_spell_choices', 'Uma magia do grimório não pertence à lista ou aos círculos disponíveis.');
        }
      }
      if (profile.spellbook.preparedSpellsMustComeFromSpellbook && classPrepared.some((id) => !book.includes(id))) {
        throw new HttpError(422, 'invalid_spell_choices', 'As magias preparadas pelo mago precisam estar no grimório.');
      }
    } else if (choices.wizardSpellbook?.length) {
      throw new HttpError(422, 'invalid_spell_choices', 'Só o mago pode informar magias de grimório.');
    }
  } else if (choices.classCantrips?.length || choices.classPreparedSpells?.length || choices.wizardSpellbook?.length) {
    throw new HttpError(422, 'invalid_spell_choices', 'A classe selecionada não possui escolhas de magia de classe.');
  }

  for (const { block } of blocks) {
    const item = model.choiceBlocks.find((entry) => entry.block === block);
    const ids = blockChoiceValue(choices, item, blocks);
    if (ids === undefined && allowIncomplete) continue;
    validateIds(ids, block.count, block.spellList, block.spellLevel, spellMap, block.id, allowIncomplete);
  }

  const expectedAbilityIds = new Set(model.abilityChoices.keys());
  const abilityAliases = new Map();
  for (const id of expectedAbilityIds) {
    const alias = id.includes(':') ? id.slice(id.lastIndexOf(':') + 1) : id;
    abilityAliases.set(alias, [...(abilityAliases.get(alias) || []), id]);
  }
  const knownAbilityInputIds = new Set([...expectedAbilityIds, ...[...abilityAliases].filter(([, ids]) => ids.length === 1).map(([alias]) => alias)]);
  if (Object.keys(choices.spellcastingAbilities || {}).some((id) => !knownAbilityInputIds.has(id))) {
    throw new HttpError(422, 'invalid_spell_choices', 'Uma habilidade de conjuração não pertence a esta ficha.');
  }
  for (const [id, allowed] of model.abilityChoices) {
    const alias = id.includes(':') ? id.slice(id.lastIndexOf(':') + 1) : id;
    const selected = choices.spellcastingAbilities?.[id] ?? (abilityAliases.get(alias)?.length === 1 ? choices.spellcastingAbilities?.[alias] : undefined);
    if (selected === undefined && allowIncomplete) continue;
    if (!allowed || !allowed.includes(selected)) {
      throw new HttpError(422, 'invalid_spell_choices', 'Escolha uma habilidade de conjuração permitida.');
    }
  }
  return { model, progression, choices, spellMap };
}

function activeSpellSets(model, choices) {
  const classCantrips = new Set(choices.classCantrips || []);
  const classPrepared = new Set(choices.classPreparedSpells || []);
  const grants = new Set();
  const alwaysPrepared = new Set();
  const freeCasts = new Map();
  const replacementGrantIds = new Set(model.choiceBlocks.filter((item) => item.sourceType === 'spell-grant').map((item) => item.block.id));
  for (const { grant } of model.selectedGrants) {
    const ids = replacementGrantIds.has(grant.id) ? [] : [grant.spellId, ...(grant.spellIds || [])].filter(Boolean);
    for (const id of ids) grants.add(id);
    if (grant.alwaysPrepared) for (const id of ids) alwaysPrepared.add(id);
    if (grant.freeCast) freeCasts.set(grant.id, { ids, freeCast: grant.freeCast });
  }
  for (const item of model.choiceBlocks) {
    const { block, choiceId } = item;
    const ids = blockChoiceValue(choices, item, model.choiceBlocks) || [];
    for (const id of ids) grants.add(id);
    if (block.alwaysPrepared) for (const id of ids) alwaysPrepared.add(id);
    if (block.freeCast) freeCasts.set(choiceId, { ids, freeCast: block.freeCast });
  }
  for (const { resource } of model.resourceDefinitions) {
    if (resource.spellId) {
      grants.add(resource.spellId);
      alwaysPrepared.add(resource.spellId);
      if (!freeCasts.has(resource.id)) freeCasts.set(resource.id, { ids: [resource.spellId], freeCast: { uses: resource.max?.value ?? 1, recovery: 'longRest' } });
    }
  }
  return { classCantrips, classPrepared, grants, alwaysPrepared, freeCasts };
}

export function spellResources(model, choices) {
  const resources = [];
  for (const { resource, effects } of model.resourceDefinitions) {
    resources.push({ id: resource.id, max: resource.max, maxByLevel: resource.maxByLevel || null, recovery: resource.recovery || {}, spellId: resource.spellId || null, effect: resource.effect || null, effects: resource.effects || effects || null, activation: resource.activation || null, durationSeconds: resource.durationSeconds || null, sourcePage: resource.sourcePage || null });
  }
  for (const { grant } of model.selectedGrants) {
    if (grant.freeCast) {
      resources.push({ id: grant.id, max: { value: grant.freeCast.uses }, recovery: { longRest: 'all' }, spellIds: [grant.spellId, ...(grant.spellIds || [])].filter(Boolean) });
    }
  }
  for (const item of model.choiceBlocks) {
    const { block, choiceId } = item;
    if (block.freeCast) {
      resources.push({ id: choiceId, max: { value: block.freeCast.uses }, recovery: { longRest: 'all' }, spellIds: blockChoiceValue(choices, item, model.choiceBlocks) || [] });
    }
  }
  return resources;
}

export function castSpell({ state, creationData, level, options, spellCatalog, input }) {
  const schema = z.object({
    spellId: z.string().min(1).max(120),
    castingLevel: z.number().int().min(0).max(9),
    pool: z.enum(['normal', 'pact', 'free', 'cantrip', 'ritual']),
    grantId: z.string().min(1).max(120).optional(),
  }).strict();
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Confira a magia, o círculo e a fonte de uso.');
  const item = parsed.data;
  const validated = validateSpellChoices(creationData, options, spellCatalog, level, { required: false });
  const spell = spellMapOrFail(spellCatalog).get(item.spellId);
  if (!spell) throw new HttpError(422, 'spell_not_known', 'Esta magia não está no catálogo aprovado.');
  const selected = activeSpellSets(validated.model, validated.choices);
  const next = structuredClone(state);
  let mode;
  let usedSlotLevel = item.castingLevel;
  if (item.pool === 'cantrip') {
    if (spell.level !== 0 || (!selected.classCantrips.has(spell.id) && !selected.grants.has(spell.id))) {
      throw new HttpError(422, 'spell_not_known', 'Este truque não foi escolhido para o personagem.');
    }
    mode = 'cantrip';
    usedSlotLevel = 0;
  } else if (item.pool === 'ritual') {
    const profile = validated.progression?.profile;
    const inSpellbook = Boolean(profile?.spellbook && validated.choices.wizardSpellbook?.includes(spell.id));
    const preparedForRitual = selected.classPrepared.has(spell.id) || selected.alwaysPrepared.has(spell.id);
    if (!spell.ritual || (!inSpellbook && !preparedForRitual) || item.castingLevel !== spell.level || item.grantId !== undefined) {
      throw new HttpError(422, 'ritual_unavailable', 'Conjure como Ritual somente uma magia com marcador Ritual que esteja preparada ou no grimório do Mago.');
    }
    mode = 'ritual';
    usedSlotLevel = spell.level;
  } else if (item.pool === 'free') {
    const freeGrant = item.grantId ? selected.freeCasts.get(item.grantId) : null;
    const use = item.grantId ? next.uses[item.grantId] : null;
    if (spell.level === 0 || item.castingLevel !== spell.level || !freeGrant
        || !freeGrant.ids.includes(spell.id) || !use || use.expended >= use.max) {
      throw new HttpError(409, 'free_cast_unavailable', 'A concessão gratuita não está disponível.');
    }
    next.uses[item.grantId] = { ...use, expended: use.expended + 1 };
    mode = 'free';
  } else {
    if (spell.level < 1 || (!selected.classPrepared.has(spell.id) && !selected.alwaysPrepared.has(spell.id))
        || item.castingLevel < spell.level) {
      throw new HttpError(422, 'spell_not_prepared', 'Esta magia não está preparada ou concedida para uso com espaços.');
    }
    if (item.pool === 'normal') {
      const slot = next.slots.normal[String(item.castingLevel)];
      if (!slot || slot.expended >= slot.max) throw new HttpError(409, 'spell_slot_unavailable', 'Não há espaço normal disponível neste círculo.');
      next.slots.normal[String(item.castingLevel)] = { ...slot, expended: slot.expended + 1 };
    } else {
      const slot = next.slots.pact;
      if (!slot || item.castingLevel !== slot.level || slot.expended >= slot.max) {
        throw new HttpError(409, 'spell_slot_unavailable', 'Não há espaço pactuado disponível neste círculo.');
      }
      next.slots.pact = { ...slot, expended: slot.expended + 1 };
    }
    mode = 'slot';
  }
  const cast = {
    spellId: spell.id,
    castingLevel: item.castingLevel,
    pool: item.pool,
    ...(item.grantId ? { grantId: item.grantId } : {}),
    mode,
    slotLevel: usedSlotLevel,
    at: new Date().toISOString(),
  };
  next.spellCast = [...(Array.isArray(next.spellCast) ? next.spellCast : []), cast].slice(-100);
  return { state: next, cast };
}
