import { ABILITY_KEYS, findOption, getRuleOptions } from './rules.js';

export function modifier(score) {
  return Number.isInteger(score) ? Math.floor((score - 10) / 2) : null;
}

export function abilityScoresBelowMinimum(assignments, minimumAbilityScore) {
  if (!Number.isInteger(minimumAbilityScore) || !assignments || typeof assignments !== 'object' || Array.isArray(assignments)) return [];
  return ABILITY_KEYS.filter((key) => Number.isInteger(assignments[key]) && assignments[key] < minimumAbilityScore);
}

export function proficiencyBonus(level) {
  return 2 + Math.floor((Math.max(1, Number(level) || 1) - 1) / 4);
}

export async function characterSummary(row) {
  const creationData = row.creationData || row.creation_data || {};
  const options = await getRuleOptions(row.providerKey ?? row.systemId ?? row.system_id ?? creationData.systemId ?? 'dnd-2024');
  const classOption = findOption(options, 'classes', creationData.classId);
  const backgroundOption = findOption(options, 'backgrounds', creationData.backgroundId);
  const speciesOption = findOption(options, 'species', creationData.speciesId);
  return {
    id: row.id,
    campaignId: row.campaignId ?? row.campaign_id,
    systemId: row.systemId ?? row.system_id ?? creationData.systemId ?? null,
    campaignName: row.campaignName ?? row.campaign_name ?? null,
    name: row.name,
    owner: { id: row.ownerId ?? row.owner_id, displayName: row.ownerDisplayName ?? row.owner_display_name ?? null },
    level: row.level,
    className: classOption?.name ?? creationData.className ?? null,
    backgroundName: backgroundOption?.name ?? creationData.backgroundName ?? null,
    speciesName: speciesOption?.name ?? creationData.speciesName ?? null,
    completed: Boolean(row.completed),
    updatedAt: row.updatedAt ?? row.updated_at,
  };
}

export async function deriveSheet(row, rollSet = null) {
  const data = row.creationData || row.creation_data || {};
  const options = await getRuleOptions(row.providerKey ?? row.systemId ?? row.system_id ?? data.systemId ?? 'dnd-2024');
  const classOption = findOption(options, 'classes', data.classId);
  const speciesOption = findOption(options, 'species', data.speciesId);
  const backgroundOption = findOption(options, 'backgrounds', data.backgroundId);
  const selectedOriginFeatIds = Array.isArray(data.originFeatIds) ? data.originFeatIds : [data.originFeatId ?? backgroundOption?.originFeatId].filter(Boolean);
  const originFeatOptions = selectedOriginFeatIds.map((id) => findOption(options, 'originFeats', id)).filter(Boolean);
  const originFeatOption = originFeatOptions[0] || findOption(options, 'originFeats', data.originFeatId ?? backgroundOption?.originFeatId);
  const isManualImport = data.abilityMethod === 'manual';
  const preBonus = data.abilityAssignments || {};
  const bonus = isManualImport ? {} : data.abilityIncreases ?? data.abilityBonuses ?? {};
  const abilityScores = {};
  const abilityModifiers = {};
  for (const key of ABILITY_KEYS) {
    const base = Number.isInteger(preBonus[key]) ? preBonus[key] : null;
    const increase = Number.isInteger(bonus[key]) ? bonus[key] : 0;
    const value = base == null ? null : Math.min(20, base + increase);
    abilityScores[key] = value;
    abilityModifiers[key] = modifier(value);
  }
  const profBonus = proficiencyBonus(row.level);
  const conMod = abilityModifiers.CON;
  const hitDieRaw = classOption?.hitDie || data.hitDie || 8;
  const hitDie = Number(String(hitDieRaw).match(/[0-9]+/)?.[0]) || 8;
  const hpBonusPerLevel = Math.max(0, Number(speciesOption?.hitPointBonusPerLevel || 0))
    + originFeatOptions.reduce((sum, feat) => sum + Math.max(0, Number(feat.hitPointBonusPerLevel || 0)), 0);
  const level = Math.max(1, Number(row.level) || 1);
  const averageHpAfterFirst = Math.max(1, Math.floor(hitDie / 2) + 1 + (conMod ?? 0));
  const calculatedHp = conMod == null || isManualImport
    ? null
    : Math.max(1, hitDie + conMod + (level - 1) * averageHpAfterFirst + hpBonusPerLevel * level);
  const baseSpeed = Number(speciesOption?.speed ?? data.speed ?? 30);
  const dexMod = abilityModifiers.DEX;
  const selectedArmor = findOption(options, 'armors', data.armorId);
  const shield = (options.armors || []).find((entry) => String(entry.category || '').toLowerCase().replace(/[^a-z0-9]+/g, '') === 'shield');
  const shieldBonus = data.shieldEquipped ? Number(shield?.shieldBonus ?? shield?.bonus ?? 2) : 0;
  let armorClass = null;
  let armorClassBreakdown = {
    mode: 'unarmored',
    dexModifier: dexMod,
    shieldBonus,
  };
  const manualArmorClass = Number.isInteger(data.manualArmorClass) && data.manualArmorClass >= 1 && data.manualArmorClass <= 50
    ? data.manualArmorClass
    : null;
  if (manualArmorClass !== null) {
    armorClass = manualArmorClass;
    armorClassBreakdown = { mode: 'manual', sourceLabel: 'Definida manualmente', dexModifier: dexMod, shieldBonus, manualValue: manualArmorClass };
  } else if (selectedArmor && selectedArmor.category !== 'shield') {
    const armorBase = Number(selectedArmor.baseAC);
    const category = String(selectedArmor.category || '').toLowerCase();
    const dexCap = category === 'medium' ? Number(selectedArmor.dexCap ?? 2) : category === 'heavy' ? 0 : null;
    const appliedDex = dexMod == null ? null : category === 'heavy' ? 0 : dexCap === null ? dexMod : Math.min(dexMod, dexCap);
    armorClass = Number.isFinite(armorBase) && appliedDex !== null ? armorBase + appliedDex + shieldBonus : null;
    armorClassBreakdown = {
      mode: 'armor',
      sourceLabel: selectedArmor.name,
      armorName: selectedArmor.name,
      armorBase: Number.isFinite(armorBase) ? armorBase : null,
      dexModifier: appliedDex,
      dexCap,
      shieldBonus,
    };
  } else if (classOption?.armorClassRule && Number.isFinite(Number(classOption.armorClassRule.base))) {
    const abilityKeys = (classOption.armorClassRule.abilityKeys || []).map((key) => String(key).toUpperCase());
    const abilityParts = abilityKeys.map((key) => abilityModifiers[key]);
    armorClass = abilityParts.some((value) => value == null)
      ? null
      : Number(classOption.armorClassRule.base) + abilityParts.reduce((sum, value) => sum + value, 0) + shieldBonus;
    armorClassBreakdown = {
      mode: 'class-rule',
      sourceLabel: 'Regra de classe',
      armorBase: Number(classOption.armorClassRule.base),
      abilityKeys,
      abilityModifiers: Object.fromEntries(abilityKeys.map((key) => [key, abilityModifiers[key]])),
      dexModifier: abilityModifiers.DEX,
      shieldBonus,
    };
  } else {
    armorClass = dexMod == null ? null : 10 + dexMod + shieldBonus;
    armorClassBreakdown = { mode: 'unarmored', sourceLabel: 'Sem armadura', armorBase: 10, dexModifier: dexMod, shieldBonus };
  }
  const savingProf = new Set((classOption?.savingThrowProficiencies || data.savingThrowProficiencies || []).map((key) => String(key).toUpperCase()));
  const savingThrows = ABILITY_KEYS.map((id) => ({
    id,
    name: id,
    modifier: abilityModifiers[id] == null ? null : abilityModifiers[id] + (savingProf.has(id) ? profBonus : 0),
    proficient: savingProf.has(id),
  }));
  const chosenSkills = new Set(isManualImport
    ? [
      ...(Array.isArray(data.skillIds) ? data.skillIds : []),
      ...(Array.isArray(data.classSkillIds) ? data.classSkillIds : []),
    ]
    : [
      ...(data.skillIds || []),
      ...(classOption?.skillProficiencies || []),
      ...(backgroundOption?.skillProficiencies || []),
    ]);
  const classChoiceEffects = [];
  const classChoiceBonuses = new Map();
  const classChoices = data.classChoices && typeof data.classChoices === 'object' && !Array.isArray(data.classChoices) ? data.classChoices : {};
  for (const choice of classOption?.levelOneChoices || []) {
    const picked = classChoices[choice.id];
    const pickedIds = Array.isArray(picked) ? picked : typeof picked === 'string' ? [picked] : [];
    for (const option of choice.options || []) {
      if (!option || typeof option !== 'object' || !pickedIds.includes(option.id)) continue;
      for (const effect of option.effects || []) {
        classChoiceEffects.push(effect);
        if (effect.type === 'skillCheckBonus' && Array.isArray(effect.skills)) {
          const rawBonus = abilityModifiers[String(effect.ability || '').toUpperCase()];
          const bonus = Math.max(Number(effect.minimum || 0), Number.isInteger(rawBonus) ? rawBonus : 0);
          for (const skillId of effect.skills) classChoiceBonuses.set(skillId, (classChoiceBonuses.get(skillId) || 0) + bonus);
        }
      }
    }
  }
  const skills = (options.skills || []).map((skill) => {
    const proficient = chosenSkills.has(skill.id);
    const base = abilityModifiers[String(skill.ability || '').toUpperCase()];
    const extra = classChoiceBonuses.get(skill.id) || 0;
    return { id: skill.id, name: skill.name, modifier: base == null ? null : base + (proficient ? profBonus : 0) + extra, proficient };
  });
  const perceptionModifier = skills.find((skill) => skill.id === 'perception')?.modifier;
  const passivePerception = Number.isInteger(perceptionModifier) ? 10 + perceptionModifier : null;
  const alertInitiativeBonus = originFeatOptions.some((feat) => feat.initiativeBonus === 'proficiency' || feat.id === 'alert')
    ? profBonus
    : 0;
  const equipmentSelections = data.equipmentChoices && typeof data.equipmentChoices === 'object' && !Array.isArray(data.equipmentChoices)
    ? data.equipmentChoices
    : {};
  const derivedEquipment = [
    ...((classOption?.equipmentChoices || []).map((choice) => ({ key: `class:${choice.id}`, label: choice.label }))),
    ...((backgroundOption?.equipmentChoices || []).map((choice) => ({ key: `background:${choice.id}`, label: choice.label }))),
  ].flatMap(({ key, label }) => typeof equipmentSelections[key] === 'string'
    ? [{ name: equipmentSelections[key], quantity: 1, notes: label }]
    : []);
  const manualEquipment = Array.isArray(data.equipment)
    ? data.equipment.filter((item) => item && typeof item.name === 'string' && item.name.trim())
      .map((item) => ({
        name: item.name.trim().slice(0, 200),
        quantity: Number.isInteger(item.quantity) && item.quantity > 0 ? Math.min(item.quantity, 999) : 1,
        ...(typeof item.notes === 'string' && item.notes.trim() ? { notes: item.notes.trim().slice(0, 500) } : {}),
      }))
    : [];
  const featureMetadata = (feature, category) => ({
    id: feature.id,
    name: feature.name,
    summary: typeof feature.summary === 'string' ? feature.summary : '',
    sourcePage: Number.isInteger(feature.sourcePage) ? feature.sourcePage : null,
    category,
    ...(category === 'species'
      ? { choiceSummary: typeof feature.choiceSummary === 'string' ? feature.choiceSummary : '' }
      : {}),
  });
  const features = [
    ...((classOption?.levelOneFeatures || []).map((feature) => featureMetadata(feature, 'class'))),
    ...((speciesOption?.traits || []).map((feature) => featureMetadata(feature, 'species'))),
    ...originFeatOptions.map((feature) => featureMetadata(feature, 'origin-feat')),
  ];
  const playHitPoints = row.playState?.hitPoints || row.play_state?.hitPoints || {};

  return {
    abilityScores,
    abilityModifiers,
    savingThrows,
    skills,
    features,
    choiceEffects: classChoiceEffects,
    hitPoints: { current: playHitPoints.current ?? data.hitPoints?.current ?? calculatedHp, maximum: playHitPoints.maximum ?? data.hitPoints?.maximum ?? calculatedHp, temporary: playHitPoints.temporary ?? data.hitPoints?.temporary ?? 0 },
    armorClass,
    armorClassBreakdown,
    initiative: dexMod == null ? null : dexMod + alertInitiativeBonus,
    passivePerception,
    speed: baseSpeed,
    proficiencyBonus: profBonus,
    equipment: isManualImport ? manualEquipment : manualEquipment.length ? manualEquipment : derivedEquipment,
    spellNotes: typeof data.spellNotes === 'string' ? data.spellNotes : '',
    abilityRollSet: rollSet,
  };
}

export function summarizeRollSet(row) {
  if (!row) return null;
  return {
    id: row.id,
    characterId: row.characterId ?? row.character_id,
    method: row.method,
    rolledAt: row.rolledAt ?? row.rolled_at,
    minimumAbilityScore: row.minimumAbilityScore ?? row.minimum_ability_score ?? null,
    groups: (row.groups || []).map((group) => ({
      ...group,
      rerolls: Number.isInteger(group.rerolls) && group.rerolls >= 0 ? group.rerolls : 0,
    })),
  };
}
