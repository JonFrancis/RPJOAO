import { useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest, jsonBody } from '../lib/api';
import { formatSpeedMeters, ruleDescriptionPtBr, sentenceCasePtBr, translateEquipmentChoicePtBr, translateProficiencyListPtBr, translateRuleTermPtBr, translateSizePtBr } from '../lib/format';
import './SpellFlow.css';
import type { AbilityKey, AbilityRollSet, CampaignSummary, CharacterDetail, CharacterSummary, ChoiceGroup, CreationData, CreatedCharacter, RuleOption, RulesOptions, SpellCatalog, SpellChoices, SpellOption } from '../lib/types';

const abilities: Array<{ key: AbilityKey; label: string }> = [
  { key: 'STR', label: 'Força' }, { key: 'DEX', label: 'Destreza' },
  { key: 'CON', label: 'Constituição' }, { key: 'INT', label: 'Inteligência' },
  { key: 'WIS', label: 'Sabedoria' }, { key: 'CHA', label: 'Carisma' },
];
const alignments = [
  { id: 'lawful-good', label: 'Leal e bom' },
  { id: 'neutral-good', label: 'Neutro e bom' },
  { id: 'chaotic-good', label: 'Caótico e bom' },
  { id: 'lawful-neutral', label: 'Leal e neutro' },
  { id: 'neutral', label: 'Neutro' },
  { id: 'chaotic-neutral', label: 'Caótico e neutro' },
  { id: 'lawful-evil', label: 'Leal e mau' },
  { id: 'neutral-evil', label: 'Neutro e mau' },
  { id: 'chaotic-evil', label: 'Caótico e mau' },
];
const arrayScores = [15, 14, 13, 12, 10, 8];
const costs: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
type Step = 0 | 1 | 2 | 3 | 4;
type BoostMode = 'two-one' | 'three-one';
interface Props { campaignId?: string; characterId?: string; manual?: boolean; onCancel: () => void; onDone: (id: string) => void }
interface ManualEquipmentDraft { name: string; quantity: string; notes: string; }

function blank(): Record<AbilityKey, number | null> { return { STR: null, DEX: null, CON: null, INT: null, WIS: null, CHA: null }; }
function blankManualScores(): Record<AbilityKey, string> { return { STR: '', DEX: '', CON: '', INT: '', WIS: '', CHA: '' }; }
function rollMethod(id: string) { return id === '4d6-drop-lowest' || /4d6/i.test(id); }
function pointMethod(id: string) { return id === 'point-buy' || /point buy|compra de pontos/i.test(id); }
function idOf(value: CreatedCharacter | CharacterSummary) { return 'character' in value ? value.character?.id ?? value.id : value.id; }
function stringList(value: unknown): string[] { return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []; }
function boostMap(slots: Array<AbilityKey | ''>, mode: BoostMode): Partial<Record<AbilityKey, number>> {
  const result: Partial<Record<AbilityKey, number>> = {};
  if (mode === 'two-one') {
    if (slots[0]) result[slots[0]] = 2;
    if (slots[1]) result[slots[1]] = (result[slots[1]] ?? 0) + 1;
  } else slots.slice(0, 3).forEach((key) => { if (key) result[key] = (result[key] ?? 0) + 1; });
  return result;
}
function hasStandardArray(values: Record<AbilityKey, number | null>) {
  const assigned = abilities.map(({ key }) => values[key]).filter((value): value is number => typeof value === 'number');
  const expected = [...arrayScores].sort((a, b) => a - b);
  return assigned.length === expected.length
    && [...assigned].sort((a, b) => a - b).every((value, index) => value === expected[index]);
}
function minimumScoreMessage(minimum: number | null | undefined, scores: Partial<Record<AbilityKey, number>>) {
  if (minimum == null || !Number.isInteger(minimum)) return '';
  const below = abilities
    .filter(({ key }) => Number.isInteger(scores[key]) && (scores[key] as number) < minimum)
    .map(({ key, label }) => label + ' ' + scores[key]);
  return below.length
    ? 'A campanha exige pelo menos ' + minimum + ' em cada atributo. Abaixo do mínimo: ' + below.join(', ') + '.'
    : '';
}
function displayedOptionName(options: Array<{ id: string; name: string }>, id: string) {
  const name = options.find((item) => item.id === id)?.name;
  return name ? sentenceCasePtBr(name) : id;
}
function equipmentChoiceFullLabel(group: ChoiceGroup, value: string) {
  const index = group.items.indexOf(value);
  return index >= 0 ? group.itemLabels?.[index]?.trim() || translateEquipmentChoicePtBr(value) : translateEquipmentChoicePtBr(value);
}
function equipmentChoiceOptionLabel(group: ChoiceGroup, index: number) {
  const fullLabel = equipmentChoiceFullLabel(group, group.items[index] ?? '');
  const packageLabel = /^(Pacote\s+[A-Z0-9]+)/u.exec(fullLabel)?.[1];
  if (packageLabel) return packageLabel;
  return fullLabel.length > 58 ? fullLabel.slice(0, 55).trimEnd() + '…' : fullLabel;
}
function originLabel(rules: RulesOptions, id?: string) { const name = id ? rules.originFeats.find((item) => item.id === id)?.name : ''; return name ? sentenceCasePtBr(name) : ''; }
function normalizeToolReference(value: string) {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}
function toolIdsGrantedBy(reference: string | undefined, toolOptions: Array<{ id: string; label: string }>) {
  if (!reference?.trim()) return [];
  const key = normalizeToolReference(reference).replace(/^tool/, '');
  const aliases: Record<string, string> = { carpentertools: 'artisan-carpenter-tools', cartographertools: 'artisan-cartographer-tools' };
  const alias = aliases[key];
  return toolOptions.filter((option) => alias ? option.id === alias : normalizeToolReference(option.id) === key || normalizeToolReference(option.label) === key).map((option) => option.id);
}

const choiceOptionLabels: Record<string, string> = {
  high: 'Alto Elfo', drow: 'Drow', wood: 'Elfo Silvestre',
  forest: 'Gnomo do Bosque', rock: 'Gnomo das Rochas',
  abyssal: 'Abissal', chthonic: 'Ctônico', infernal: 'Infernal',
};
interface WizardSpellBlock { key: string; label: string; spellList: string; spellLevel: number; count: number; sourcePage?: number; }
interface WizardSpellAbility { key: string; label: string; options: AbilityKey[]; }
interface WizardGrantedSpell { spellId: string; sourceId: string; sourceName: string; level: number; freeCast?: { uses: number | 'proficiencyBonus'; recovery: 'longRest' }; alwaysPrepared: boolean; }
function spellDetailLabel(spell: SpellOption) {
  const checks = spell.savingThrows?.length ? 'Salvaguarda de ' + spell.savingThrows.join('/') : '';
  const attacks = spell.attackTypes?.length ? 'Ataque ' + spell.attackTypes.join('/') : '';
  const effect = spell.healing ? 'Cura' : spell.temporaryHitPoints ? 'PV temporários' : spell.damageTypes?.length ? 'Dano ' + spell.damageTypes.join('/') : '';
  return [spell.level === 0 ? 'Truque' : spell.level + 'º círculo', spell.school, spell.castingTime, spell.range, attacks || checks, effect].filter(Boolean).join(' · ');
}

export function CharacterWizard({ campaignId, characterId, manual = false, onCancel, onDone }: Props) {
  const [rules, setRules] = useState<RulesOptions | null>(null);
  const [rulesLoading, setRulesLoading] = useState(false);
  const rulesRequestRef = useRef(0);
  const [manualMode, setManualMode] = useState(manual);
  const [manualLevel, setManualLevel] = useState(1);
  const [manualScores, setManualScores] = useState(blankManualScores);
  const [manualHitPoints, setManualHitPoints] = useState({ current: '', maximum: '', temporary: '' });
  const [manualHitPointsTouched, setManualHitPointsTouched] = useState(false);
  const [manualArmorClass, setManualArmorClass] = useState('');
  const [manualArmorClassTouched, setManualArmorClassTouched] = useState(false);
  const [manualEquipment, setManualEquipment] = useState<ManualEquipmentDraft[]>([{ name: '', quantity: '1', notes: '' }]);
  const actionErrorRef = useRef<HTMLDivElement>(null);
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [campaign, setCampaign] = useState(campaignId ?? '');
  const [draftId, setDraftId] = useState(characterId ?? '');
  const [step, setStep] = useState<Step>(0);
  const [name, setName] = useState('');
  const [alignment, setAlignment] = useState('');
  const [classId, setClassId] = useState('');
  const [backgroundId, setBackgroundId] = useState('');
  const [speciesId, setSpeciesId] = useState('');
  const [speciesChoices, setSpeciesChoices] = useState<Record<string, string>>({});
  const [humanFeatId, setHumanFeatId] = useState('');
  const [originFeatChoices, setOriginFeatChoices] = useState<Array<{ featId: string; proficiencyIds: string[] }>>([]);
  const [spellChoices, setSpellChoices] = useState<SpellChoices>({});
  const [spellCatalog, setSpellCatalog] = useState<SpellCatalog | null>(null);
  const [spellCatalogLoading, setSpellCatalogLoading] = useState(false);
  const [spellCatalogError, setSpellCatalogError] = useState('');
  const [method, setMethod] = useState('standard-array');
  const [values, setValues] = useState(blank);
  const [pointScores, setPointScores] = useState<Record<AbilityKey, number>>({ STR: 8, DEX: 8, CON: 8, INT: 8, WIS: 8, CHA: 8 });
  const [rollSet, setRollSet] = useState<AbilityRollSet | null>(null);
  const [selectedRollIndex, setSelectedRollIndex] = useState<number | null>(null);
  const [rollingDice, setRollingDice] = useState(false);
  const [boostMode, setBoostMode] = useState<BoostMode>('two-one');
  const [boosts, setBoosts] = useState<Array<AbilityKey | ''>>(['', '', '']);
  const [skills, setSkills] = useState<string[]>([]);
  const [skillSelectionMessage, setSkillSelectionMessage] = useState('');
  const [languages, setLanguages] = useState<string[]>([]);
  const [gear, setGear] = useState<Record<string, string>>({});
  const [armorId, setArmorId] = useState('');
  const [shieldEquipped, setShieldEquipped] = useState(false);
  const [choices, setChoices] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!error) return;
    const node = actionErrorRef.current;
    if (!node) return;
    node.focus({ preventScroll: true });
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  useEffect(() => {
    let live = true;
    async function load() {
      setLoading(true);
      try {
        const camps = await apiRequest<{ campaigns: CampaignSummary[] }>('/campaigns');
        if (!live) return;
        setCampaigns(camps.campaigns);
        let existingDetail: CharacterDetail | null = null;
        if (characterId) existingDetail = await apiRequest<CharacterDetail>(`/characters/${characterId}`);
        if (!live) return;
        const selectedCampaignId = existingDetail?.character.campaignId ?? campaignId ?? camps.campaigns[0]?.id ?? '';
        const selectedCampaign = camps.campaigns.find((item) => item.id === selectedCampaignId);
        if (!selectedCampaign?.systemId) throw new Error('Escolha uma campanha com sistema de regras definido.');
        const opts = await apiRequest<RulesOptions>(`/rules/systems/${encodeURIComponent(selectedCampaign.systemId)}/character-options`);
        if (!live) return;
        const defaultAbilityMethod = opts.abilityScoreMethods.find((item) => item.id === 'standard-array')?.id ?? opts.abilityScoreMethods[0]?.id ?? '';
        setRules(opts); setCampaign(selectedCampaignId); setMethod(defaultAbilityMethod);
        if (characterId && existingDetail) {
          const detail = existingDetail;
          setDraftId(detail.character.id); setCampaign(detail.character.campaignId); setName(detail.character.name);
          const loadedManualMode = manual || detail.creationData.abilityMethod === 'manual';
          setManualMode(loadedManualMode);
          setManualLevel(detail.character.level);
          setManualScores(Object.fromEntries(abilities.map(({ key }) => [key, typeof detail.creationData.abilityAssignments?.[key] === 'number' ? String(detail.creationData.abilityAssignments[key]) : ''])) as Record<AbilityKey, string>);
          setManualHitPointsTouched(false);
          setManualHitPoints({
            current: detail.creationData.hitPoints?.current == null ? '' : String(detail.creationData.hitPoints.current),
            maximum: detail.creationData.hitPoints?.maximum == null ? '' : String(detail.creationData.hitPoints.maximum),
            temporary: detail.creationData.hitPoints?.temporary == null ? '' : String(detail.creationData.hitPoints.temporary),
          });
          setManualArmorClass(detail.creationData.manualArmorClass == null ? '' : String(detail.creationData.manualArmorClass));
          setManualArmorClassTouched(false);
          setManualEquipment(detail.creationData.equipment?.length
            ? detail.creationData.equipment.map((item) => ({ name: item.name, quantity: String(item.quantity), notes: item.notes ?? '' }))
            : [{ name: '', quantity: '1', notes: '' }]);
          setClassId(detail.creationData.classId ?? ''); setBackgroundId(detail.creationData.backgroundId ?? '');
          const savedMethod = detail.creationData.abilityMethod ?? '';
          setSpeciesId(detail.creationData.speciesId ?? ''); setSpeciesChoices(detail.creationData.speciesChoices ?? {}); setSpellChoices(detail.creationData.spellChoices ?? {}); setHumanFeatId(detail.creationData.speciesId === 'human' ? detail.creationData.originFeatIds?.[1] ?? '' : ''); setOriginFeatChoices(detail.creationData.originFeatChoices ?? []); setMethod(savedMethod === 'manual' || opts.abilityScoreMethods.some((item) => item.id === savedMethod) ? savedMethod : defaultAbilityMethod);
          setAlignment(detail.creationData.alignment ?? '');
          const savedBackground = opts.backgrounds.find((item) => item.id === detail.creationData.backgroundId);
          setSkills(detail.creationData.classSkillIds ?? (detail.creationData.skillIds ?? []).filter((id) => !savedBackground?.skillProficiencies.includes(id)));
          setLanguages(detail.creationData.languageIds ?? []);
          setGear(Object.fromEntries(Object.entries(detail.creationData.equipmentChoices ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string')));
          setArmorId(detail.creationData.armorId ?? '');
          setShieldEquipped(Boolean(detail.creationData.shieldEquipped));
          const savedChoices = detail.creationData.classChoices;
          if (savedChoices && typeof savedChoices === 'object') setChoices(Object.fromEntries(Object.entries(savedChoices as Record<string, unknown>).map(([key, value]) => [key, stringList(value)])));
          setRollSet(detail.abilityRollSet ?? null);
          const saved = detail.creationData.abilityAssignments ?? {};
          if (rollMethod(savedMethod) && detail.abilityRollSet) {
            const used = new Set<number>(); const restored = blank();
            abilities.forEach(({ key }) => {
              const score = saved[key]; if (typeof score !== 'number') return;
              const index = detail.abilityRollSet!.groups.findIndex((group, ix) => !used.has(ix) && group.total === score);
              if (index >= 0) { restored[key] = index; used.add(index); }
            });
            setValues(restored);
          } else {
            const restored = blank(); abilities.forEach(({ key }) => { if (typeof saved[key] === 'number') restored[key] = saved[key] ?? null; });
            setValues(restored);
            if (pointMethod(detail.creationData.abilityMethod ?? '')) setPointScores({ STR: saved.STR ?? 8, DEX: saved.DEX ?? 8, CON: saved.CON ?? 8, INT: saved.INT ?? 8, WIS: saved.WIS ?? 8, CHA: saved.CHA ?? 8 });
          }
          const origin = detail.creationData.abilityIncreases as Record<string, unknown> | undefined;
          if (origin) {
            const twos = abilities.filter(({ key }) => origin[key] === 2).map(({ key }) => key);
            const ones = abilities.filter(({ key }) => origin[key] === 1).map(({ key }) => key);
            const total = abilities.reduce((sum, { key }) => sum + (Number.isInteger(origin[key]) ? Number(origin[key]) : 0), 0);
            if (twos.length === 1 && ones.length === 1 && total === 3) {
              setBoostMode('two-one');
              setBoosts([twos[0] ?? '', ones[0] ?? '', '']);
            } else if (twos.length === 0 && ones.length === 3 && total === 3) {
              setBoostMode('three-one');
              setBoosts([ones[0] ?? '', ones[1] ?? '', ones[2] ?? '']);
            }
          }
          setStep(detail.character.completed ? 3 : 0);
        }
      } catch (cause) { if (live) setError(cause instanceof Error ? cause.message : 'Não foi possível carregar a criação.'); }
      finally { if (live) setLoading(false); }
    }
    void load(); return () => { live = false; };
  }, [campaignId, characterId]);

  useEffect(() => {
    let live = true;
    const selectedCampaign = campaigns.find((item) => item.id === campaign);
    if (!selectedCampaign?.systemId) {
      setSpellCatalog(null); setSpellCatalogError(''); setSpellCatalogLoading(false);
      return () => { live = false; };
    }
    setSpellCatalogLoading(true); setSpellCatalogError('');
    apiRequest<SpellCatalog>('/rules/systems/' + encodeURIComponent(selectedCampaign.systemId) + '/spells')
      .then((catalog) => { if (live) setSpellCatalog(catalog); })
      .catch((cause) => { if (live) setSpellCatalogError(cause instanceof Error ? cause.message : 'Não foi possível carregar o catálogo de magias.'); })
      .finally(() => { if (live) setSpellCatalogLoading(false); });
    return () => { live = false; };
  }, [campaign, campaigns]);

  const cls = useMemo(() => rules?.classes.find((item) => item.id === classId), [rules, classId]);
  const background = useMemo(() => rules?.backgrounds.find((item) => item.id === backgroundId), [rules, backgroundId]);
  const species = useMemo(() => rules?.species.find((item) => item.id === speciesId), [rules, speciesId]);
  const originFeat = useMemo(() => rules?.originFeats.find((item) => item.id === background?.originFeatId), [rules, background?.originFeatId]);
  const originFeats = useMemo(() => {
    if (!rules) return [];
    const ids = [...(background?.originFeatId ? [background.originFeatId] : []), ...(species?.id === 'human' && humanFeatId ? [humanFeatId] : [])];
    return ids.map((id) => rules.originFeats.find((feat) => feat.id === id)).filter((feat): feat is RuleOption => Boolean(feat));
  }, [rules, background?.originFeatId, species?.id, humanFeatId]);
  const originFeatChoiceSelections = useMemo(() => originFeats.filter((feat) => feat.proficiencyChoice).map((feat, index) => {
    const saved = originFeatChoices[index];
    return { featId: feat.id, proficiencyIds: saved?.featId === feat.id ? saved.proficiencyIds : [] };
  }), [originFeats, originFeatChoices]);
  const originFeatSkillIds = originFeatChoiceSelections.flatMap((entry) => entry.proficiencyIds.filter((id) => id.startsWith('skill:')).map((id) => id.slice(6)));
  const originFeatToolLabels = originFeatChoiceSelections.flatMap((entry, index) => {
    const feat = originFeats.filter((item) => item.proficiencyChoice)[index];
    return entry.proficiencyIds.filter((id) => id.startsWith('tool:')).map((id) =>
      feat?.proficiencyChoice?.toolOptions?.find((tool) => tool.id === id.slice(5))?.label ?? id.slice(5));
  });
  const useRolls = rollMethod(method);
  const usePoints = pointMethod(method);
  const originBoosts = boostMap(boosts, boostMode);
  const spend = abilities.reduce((sum, item) => sum + (costs[pointScores[item.key]] ?? 99), 0);
  const magicModel = useMemo(() => {
    const blocks: WizardSpellBlock[] = [];
    const abilityChoices: WizardSpellAbility[] = [];
    const granted: WizardGrantedSpell[] = [];
    const effectiveLevel = manualMode ? manualLevel : 1;
    const addAbility = (id: string, label: string, options: AbilityKey[], prefix = '') => {
      abilityChoices.push({ key: prefix ? prefix + ':' + id : id, label, options });
    };
    const addBlock = (id: string, label: string, spellList: unknown, spellLevel: unknown, count: unknown, sourcePage?: number) => {
      if (typeof spellList !== 'string' || !Number.isInteger(spellLevel) || !Number.isInteger(count)) return;
      blocks.push({ key: id, label, spellList, spellLevel: Number(spellLevel), count: Number(count), sourcePage });
    };
    const addNode = (node: RuleOption | null | undefined, sourceName: string, prefix = '') => {
      if (!node || typeof node !== 'object') return;
      if (node.spellcastingAbilityChoice) addAbility(node.spellcastingAbilityChoice.id, sourceName, node.spellcastingAbilityChoice.options ?? [], prefix);
      for (const block of node.spellChoices ?? []) addBlock(prefix ? prefix + ':' + block.id : block.id, sourceName, block.spellList, block.spellLevel, block.count, block.sourcePage);
      for (const grant of node.spellGrants ?? []) {
        if ((grant.requiredLevel ?? 1) > effectiveLevel) continue;
        if (grant.choiceKey && speciesChoices[grant.choiceKey] !== grant.choiceValue) continue;
        if (grant.replaceSpellList) {
          addBlock(grant.id, sourceName + ' · truque à escolha', grant.replaceSpellList, 0, 1, grant.sourcePage);
          continue;
        }
        for (const spellId of [grant.spellId, ...(grant.spellIds ?? [])].filter((item): item is string => typeof item === 'string')) {
          granted.push({ spellId, sourceId: grant.id, sourceName, level: grant.spellLevel ?? 0, freeCast: grant.freeCast, alwaysPrepared: grant.alwaysPrepared });
        }
      }
      for (const resource of node.resources ?? []) {
        if (!resource.spellId) continue;
        granted.push({ spellId: resource.spellId, sourceId: resource.id, sourceName: resource.name ?? sourceName, level: 1,
          freeCast: { uses: typeof resource.max?.value === 'number' ? resource.max.value : 1, recovery: 'longRest' }, alwaysPrepared: true });
      }
    };

    if (cls) {
      addNode(cls, sentenceCasePtBr(cls.name));
      for (const feature of cls.levelOneFeatures ?? []) addNode(feature, sentenceCasePtBr(feature.name));
      for (const choice of cls.levelOneChoices ?? []) {
        for (const selectedId of choices[choice.id] ?? []) {
          const option = choice.options.find((item) => item.id === selectedId);
          for (const effect of option?.effects ?? []) {
            if (effect.type === 'spellChoice') {
              addBlock(String(effect.id), sentenceCasePtBr(option?.name ?? choice.label), effect.spellList, effect.spellLevel, effect.count, typeof effect.sourcePage === 'number' ? effect.sourcePage : cls.sourcePage);
            }
          }
        }
      }
    }
    for (const feat of originFeats) addNode(feat, 'Talento de origem · ' + sentenceCasePtBr(feat.name), feat.id);
    for (const trait of species?.traits ?? []) {
      if (trait.choiceKey && !speciesChoices[trait.choiceKey]) continue;
      addNode(trait, sentenceCasePtBr(trait.name));
    }
    const profile = cls?.spellcasting ?? null;
    const preparationRow = profile?.preparation.byLevel?.filter((row) => row.classLevel <= effectiveLevel).at(-1);
    const slotRow = profile?.slots.progression?.filter((row) => row.classLevel <= effectiveLevel).at(-1);
    const legalCircles = slotRow ? Object.entries(slotRow.byLevel).filter(([, count]) => count > 0).map(([circle]) => Number(circle)) : [];
    const spellbookCount = profile?.spellbook
      ? profile.spellbook.startingEntries + profile.spellbook.addedPerClassLevel * Math.max(0, effectiveLevel - 1)
      : 0;
    return { blocks, abilityChoices, granted, profile, legalCircles,
      classCantripCount: preparationRow?.cantrips ?? profile?.cantrips ?? 0,
      classPreparedCount: preparationRow?.preparedSpells ?? profile?.preparedSpells ?? 0,
      spellbookCount };
  }, [cls, originFeats, species, speciesChoices, choices, manualMode, manualLevel]);

  function data(): CreationData {
    if (manualMode) {
      const assigned: Partial<Record<AbilityKey, number | null>> = {};
      abilities.forEach(({ key }) => {
        const raw = manualScores[key].trim();
        assigned[key] = raw ? Number(raw) : null;
      });
      const hitPoints: NonNullable<CreationData['hitPoints']> = {};
      (['current', 'maximum', 'temporary'] as const).forEach((key) => {
        const raw = manualHitPoints[key].trim();
        if (raw) hitPoints[key] = Number(raw);
        else if (manualHitPointsTouched) hitPoints[key] = null;
      });
      const equipment = manualEquipment
        .filter((item) => item.name.trim())
        .map((item) => ({ name: item.name.trim(), quantity: Number(item.quantity) || 1, ...(item.notes.trim() ? { notes: item.notes.trim() } : {}) }));
      return {
        rulesVersion: rules?.rulesVersion ?? '',
        abilityMethod: 'manual',
        abilityAssignments: assigned,
        abilityIncreases: { STR: 0, DEX: 0, CON: 0, INT: 0, WIS: 0, CHA: 0 },
        classId: classId || null,
        backgroundId: backgroundId || null,
        speciesId: speciesId || null,
        alignment: alignment || null,
        languageIds: [],
        skillIds: originFeatSkillIds,
        classSkillIds: [],
        equipmentChoices: {},
        classChoices: {},
        ...(manualArmorClassTouched ? { manualArmorClass: manualArmorClass.trim() ? Number(manualArmorClass) : null } : {}),
        ...(manualHitPointsTouched ? { hitPoints } : {}),
        equipment,
        speciesChoices,
        originFeatIds: originFeats.map((feat) => feat.id),
        originFeatChoices: originFeatChoiceSelections,
        spellChoices: Object.keys(spellChoices).length ? spellChoices : undefined,
      };
    }
    const assigned: Partial<Record<AbilityKey, number>> = {};
    abilities.forEach(({ key }) => {
      const value = usePoints ? pointScores[key] : useRolls ? values[key] === null ? undefined : rollSet?.groups[values[key] as number]?.total : values[key] ?? undefined;
      if (typeof value === 'number') assigned[key] = value;
    });
    return {
      rulesVersion: rules?.rulesVersion ?? '', abilityMethod: method, abilityRollSetId: rollSet?.id,
      abilityAssignments: assigned, classId: classId || undefined, backgroundId: backgroundId || undefined,
      speciesId: speciesId || undefined, alignment: alignment || undefined, languageIds: languages,
      skillIds: Array.from(new Set([...(background?.skillProficiencies ?? []), ...skills, ...originFeatSkillIds])), classSkillIds: skills,
      equipmentChoices: gear, classChoices: choices, abilityIncreases: originBoosts,
      speciesChoices, originFeatIds: originFeats.map((feat) => feat.id), originFeatChoices: originFeatChoiceSelections,
      spellChoices: Object.keys(spellChoices).length ? spellChoices : undefined,
      armorId: armorId || undefined, shieldEquipped,
    };
  }

  async function save(completed = false) {
    if (!campaign) throw new Error('Escolha uma campanha.');
    if (!rules) throw new Error('Aguarde o carregamento das regras da campanha.');
    if (!name.trim()) throw new Error('Informe o nome do personagem.');
    const creationData = data();
    if (!draftId) {
      const created = await apiRequest<CreatedCharacter | CharacterSummary>('/characters', {
        method: 'POST', body: jsonBody({ campaignId: campaign, name: name.trim(), level: manualMode ? manualLevel : 1, creationData }),
      });
      const id = idOf(created);
      if (!id) throw new Error('O servidor não retornou o identificador da ficha.');
      if (completed) {
        await apiRequest<void>('/characters/' + id, { method: 'PATCH', body: jsonBody({ completed: true }) });
      }
      setDraftId(id); return id;
    }
    await apiRequest<void>(`/characters/${draftId}`, { method: 'PATCH', body: jsonBody({ name: name.trim(), ...(manualMode ? { level: manualLevel } : {}), creationData, completed }) });
    return draftId;
  }

  async function saveDraft() {
    setError(''); setNotice(''); setBusy(true);
    try { await save(false); setNotice('Rascunho salvo. Você pode continuar depois.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível salvar.'); }
    finally { setBusy(false); }
  }

  async function next() {
    setError(''); setNotice('');
    if (manualMode && step === 0 && (!campaign || !name.trim())) {
      setError(!campaign ? 'Escolha a campanha.' : 'Informe o nome do personagem.');
      return;
    }
    if (manualMode && step === 1) {
      if (!Number.isInteger(manualLevel) || manualLevel < 1 || manualLevel > 20) {
        setError('Informe um nível entre 1 e 20.');
        return;
      }
      const invalidScore = abilities.some(({ key }) => {
        const raw = manualScores[key].trim();
        const value = Number(raw);
        return !raw || !Number.isInteger(value) || value < 1 || value > 20;
      });
      if (invalidScore) {
        setError('Preencha os seis atributos com valores inteiros entre 1 e 20.');
        return;
      }
      const minimumError = minimumScoreMessage(minimumAbilityScore, Object.fromEntries(
        abilities.map(({ key }) => [key, Number(manualScores[key])])
      ) as Record<AbilityKey, number>);
      if (minimumError) { setError(minimumError); return; }
    }
    if (!manualMode && step === 0 && (!classId || !backgroundId || !speciesId)) { setError('Escolha uma classe, um antecedente e uma espécie.'); return; }
    if (!manualMode && step === 1 && !rules?.abilityScoreMethods.some((item) => item.id === method)) { setError('Escolha um método válido para os atributos.'); return; }
    if (!manualMode && step === 0 && species?.id === 'human' && !humanFeatId) { setError('Escolha o talento adicional do traço Versátil.'); return; }
    if (!manualMode && step === 0 && (species?.traits ?? []).some((trait) => trait.choiceKey && trait.choiceOptions?.length && !speciesChoices[trait.choiceKey])) { setError('Conclua as escolhas de linhagem da espécie.'); return; }
    if (!manualMode && step === 1) {
      if (useRolls && !rollSet) { setError('Gere os resultados antes de continuar.'); return; }
      if (!usePoints && abilities.some(({ key }) => values[key] === null)) { setError('Distribua um valor para cada atributo.'); return; }
      if (usePoints && spend > 27) { setError('A prévia ultrapassou os 27 pontos.'); return; }
      const minimumError = minimumScoreMessage(minimumAbilityScore, Object.fromEntries(abilities.map(({ key }) => [
        key,
        usePoints
          ? pointScores[key]
          : useRolls
            ? rollSet?.groups[values[key] as number]?.total
            : values[key] ?? undefined,
      ])) as Partial<Record<AbilityKey, number>>);
      if (minimumError) { setError(minimumError); return; }
      const count = boostMode === 'two-one' ? 2 : 3;
      if (background?.abilityOptions.length && (boosts.slice(0, count).some((key) => !key) || new Set(boosts.slice(0, count)).size !== count)) { setError('Escolha as melhorias do antecedente.'); return; }
    }
    if (!manualMode && step === 4 && !alignment) { setError('Escolha um alinhamento para concluir a ficha.'); return; }
    if (!manualMode && step === 2) {
      const requiredLanguageCount = background?.languageChoice?.count ?? 2;
      if (languages.length !== requiredLanguageCount) { setError('Escolha exatamente ' + requiredLanguageCount + ' idiomas além dos idiomas fixos da espécie.'); return; }
      const fixed = new Set(background?.skillProficiencies ?? []);
      if (skills.filter((id) => !fixed.has(id)).length !== (cls?.skillChoice.count ?? 0)) { setError(`Escolha ${cls?.skillChoice.count ?? 0} perícias da classe.`); return; }
      if ([...(cls?.equipmentChoices.map((group) => `class:${group.id}`) ?? []), ...(background?.equipmentChoices.map((group) => `background:${group.id}`) ?? [])].some((key) => !gear[key])) { setError('Complete as escolhas de equipamento.'); return; }
      if (originFeats.filter((feat) => feat.proficiencyChoice).some((feat, index) => originFeatChoiceSelections[index]?.proficiencyIds.length !== feat.proficiencyChoice?.count)) { setError('Escolha três perícias ou ferramentas para cada vez que selecionou Habilidoso.'); return; }
      if ((cls?.levelOneChoices ?? []).some((choice) => (choices[choice.id] ?? []).length < Math.max(1, choice.count ?? 1))) { setError('Complete as escolhas de classe de nível 1.'); return; }
    }
    if (!manualMode && step === 3) {
      if (spellCatalogLoading) { setError('Aguarde o carregamento do catálogo de magias.'); return; }
      if (spellCatalogError || !spellCatalog || spellCatalog.selectionStatus !== 'approved') { setError(spellCatalogError || 'O catálogo de seleção de magias ainda está em revisão.'); return; }
      const ids = new Set(spellCatalog.spells.map((spell) => spell.id));
      if (magicModel.profile) {
        if ((spellChoices.classCantrips?.length ?? 0) !== magicModel.classCantripCount) { setError('Escolha exatamente ' + magicModel.classCantripCount + ' truques da classe.'); return; }
        if ((spellChoices.classPreparedSpells?.length ?? 0) !== magicModel.classPreparedCount) { setError('Escolha exatamente ' + magicModel.classPreparedCount + ' magias preparadas da classe.'); return; }
        if (magicModel.spellbookCount && (spellChoices.wizardSpellbook?.length ?? 0) !== magicModel.spellbookCount) { setError('Complete a quantidade de magias do grimório.'); return; }
      }
      if (magicModel.blocks.some((block) => (spellChoices.grants?.[block.key]?.length ?? 0) !== block.count)) { setError('Complete as escolhas de magia dos talentos e traços.'); return; }
      if (magicModel.abilityChoices.some((choice) => !spellChoices.spellcastingAbilities?.[choice.key])) { setError('Escolha o atributo de conjuração indicado pelos traços.'); return; }
      const selectedIds = [...(spellChoices.classCantrips ?? []), ...(spellChoices.classPreparedSpells ?? []), ...(spellChoices.wizardSpellbook ?? []), ...Object.values(spellChoices.grants ?? {}).flat()];
      if (selectedIds.some((id) => !ids.has(id))) { setError('Uma escolha de magia não está no catálogo aprovado.'); return; }
    }
    setBusy(true);
    try {
      if (manualMode && step === 3) { const id = await save(true); onDone(id); }
      else if (!manualMode && step === 4) { const id = await save(true); onDone(id); }
      else { await save(false); setStep((step + 1) as Step); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível salvar esta etapa.'); }
    finally { setBusy(false); }
  }

  async function generateRolls() {
    setError(''); setNotice('');
    if (!draftId) { setError('Salve o rascunho antes de gerar os atributos.'); return; }
    setBusy(true);
    setRollingDice(true);
    try {
      const result = await apiRequest<{ abilityRollSet: AbilityRollSet }>('/characters/ability-rolls', { method: 'POST', body: jsonBody({ characterId: draftId, method: '4d6-drop-lowest' }) });
      await new Promise<void>((resolve) => window.setTimeout(resolve, 900));
      setRollSet(result.abilityRollSet); setValues(blank()); setSelectedRollIndex(null);
      const totalRerolls = result.abilityRollSet.groups.reduce((sum, group) => sum + (group.rerolls ?? 0), 0);
      const rerolledScores = result.abilityRollSet.groups.filter((group) => (group.rerolls ?? 0) > 0).length;
      setNotice(totalRerolls > 0
        ? 'Os seis resultados foram salvos. O mínimo da campanha rerrolou automaticamente ' + totalRerolls + ' vez(es) em ' + rerolledScores + ' resultado(s).'
        : 'Os seis resultados foram salvos neste rascunho.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível gerar a rolagem.'); }
    finally { setRollingDice(false); setBusy(false); }
  }

  function assignRollToAbility(index: number, key: AbilityKey) {
    if (!rollSet || !Number.isInteger(index) || index < 0 || index >= rollSet.groups.length) return;
    setValues((previous) => {
      const currentIndex = previous[key];
      const occupiedKey = abilities.find((ability) => ability.key !== key && previous[ability.key] === index)?.key;
      const next = { ...previous, [key]: index };
      if (occupiedKey) next[occupiedKey] = currentIndex;
      return next;
    });
    setSelectedRollIndex(null);
  }

  function toggleSkill(id: string) {
    if (background?.skillProficiencies.includes(id)) return;
    if (originFeatSkillIds.includes(id)) {
      setSkillSelectionMessage('Essa perícia já foi escolhida por Habilidoso.');
      return;
    }
    const count = cls?.skillChoice.count ?? 0;
    const selected = skills.filter((value) => !background?.skillProficiencies.includes(value));
    if (selected.includes(id)) {
      setSkills((previous) => previous.filter((value) => value !== id));
      setSkillSelectionMessage('');
      return;
    }
    if (selected.length >= count) {
      setSkillSelectionMessage(`Você já escolheu o máximo de ${count} perícias.`);
      return;
    }
    setSkillSelectionMessage('');
    setSkills((previous) => [...previous.filter((value) => !background?.skillProficiencies.includes(value)), id]);
  }

  const gearGroups = [
    ...(cls?.equipmentChoices ?? []).map((group) => ({ group, key: `class:${group.id}` })),
    ...(background?.equipmentChoices ?? []).map((group) => ({ group, key: `background:${group.id}` })),
  ];
  const gearGroupLabel = (group: { label: string }, key: string) => {
    if (/^escolha um pacote inicial$/i.test(group.label.trim())) {
      const isClassPackage = key.startsWith('class:');
      const sourceName = isClassPackage ? cls?.name : background?.name;
      const source = isClassPackage ? 'Pacote da classe' : 'Pacote do antecedente';
      return sourceName ? source + ' · ' + sentenceCasePtBr(sourceName) : source;
    }
    return sentenceCasePtBr(group.label);
  };
  const languageChoiceCount = background?.languageChoice?.count ?? 2;

  const allowedLanguageIds = background?.languageChoice?.options
    ?? rules?.languages.filter((item) => item.common === true && item.id !== 'common').map((item) => item.id) ?? [];
  const selectableLanguages = rules?.languages.filter((item) =>
    allowedLanguageIds.includes(item.id) && item.common === true && item.id !== 'common'
    && !(species?.languages ?? []).includes(item.id)) ?? [];
  const selectedCampaignName = campaigns.find((item) => item.id === campaign)?.name ?? 'Campanha';
  const minimumAbilityScore = campaigns.find((item) => item.id === campaign)?.minimumAbilityScore ?? null;
  const steps = manualMode ? ['Identidade', 'Atributos', 'Magias (opcional)', 'Revisão'] : ['Identidade', 'Atributos', 'Escolhas', 'Magias', 'Revisão'];

  async function selectCampaign(nextId: string) {
    setCampaign(nextId);
    setRules(null);
    setRulesLoading(true);
    setError('');
    setClassId(''); setBackgroundId(''); setSpeciesId(''); setMethod('');
    setValues(blank()); setPointScores({ STR: 8, DEX: 8, CON: 8, INT: 8, WIS: 8, CHA: 8 });
    setSkills([]); setLanguages([]); setGear({}); setChoices({}); setSpeciesChoices({}); setSpellChoices({}); setHumanFeatId(''); setOriginFeatChoices([]); setArmorId(''); setShieldEquipped(false);
    const requestId = ++rulesRequestRef.current;
    const nextCampaign = campaigns.find((item) => item.id === nextId);
    try {
      if (!nextCampaign?.systemId) throw new Error('Esta campanha não tem um sistema de regras disponível.');
      const nextRules = await apiRequest<RulesOptions>('/rules/systems/' + encodeURIComponent(nextCampaign.systemId) + '/character-options');
      if (requestId === rulesRequestRef.current) {
        const defaultAbilityMethod = nextRules.abilityScoreMethods.find((item) => item.id === 'standard-array')?.id ?? nextRules.abilityScoreMethods[0]?.id ?? '';
        setRules(nextRules);
        setMethod(defaultAbilityMethod);
      }
    } catch (cause) {
      if (requestId === rulesRequestRef.current) setError(cause instanceof Error ? cause.message : 'Não foi possível carregar as regras deste sistema.');
    } finally {
      if (requestId === rulesRequestRef.current) setRulesLoading(false);
    }
  }

  if (loading) return <div className="loading-card">Preparando a criação…</div>;
  if (!rules && rulesLoading) return <div className="loading-card">Carregando regras do sistema selecionado…</div>;
  if (!rules) return <section className="card error-state"><h2 className="serif">Opções indisponíveis</h2><p className="muted">{error || 'Tente novamente.'}</p><button className="button button-secondary" onClick={() => void selectCampaign(campaign)}>Tentar novamente</button> <button className="button button-quiet" onClick={onCancel}>Voltar</button></section>;

  return <main className="wizard-page">
    <div className="page-toolbar"><button className="back-link" onClick={onCancel}>← Voltar</button></div>
    <section className="wizard-intro card"><div><p className="eyebrow">Ficha · {campaigns.find((item) => item.id === campaign)?.systemName || 'Sistema de regras'}</p><h1 className="serif">{manualMode ? characterId ? 'Continue a importação' : 'Adicione personagem existente' : characterId ? 'Continue sua ficha' : 'Crie seu personagem'}</h1><p className="muted">{manualMode ? 'Informe os dados que você já conhece. A importação fica salva como rascunho para revisão.' : 'Escolhas estruturadas com validação do servidor.'}</p></div><span className="rules-badge">Regras {rules.rulesVersion}</span></section>
    <div className="wizard-workspace">
      <nav className="wizard-progress" aria-label="Etapas da criação">{steps.map((label, index) => <div className={index === step ? 'wizard-step is-active' : index < step ? 'wizard-step is-done' : 'wizard-step'} key={label}><span className="wizard-step-number">{index < step ? '✓' : index + 1}</span><span>{label}</span></div>)}</nav>
      <div className="wizard-workspace-content">
        {notice && <div className="inline-alert is-success" role="status">{notice}</div>}
        <section className="wizard-card card">
      {step === 0 && <>
        <div className="wizard-section-heading"><div><p className="eyebrow">Etapa 1</p><h2 className="serif">{manualMode ? 'Dados conhecidos do personagem' : 'Identidade e origem'}</h2></div><p className="source-note">Conteúdo breve · páginas de referência</p></div>
        <div className="wizard-fields-grid">
          <label className="field"><span>Campanha</span><select value={campaign} onChange={(event) => void selectCampaign(event.target.value)}><option value="">Escolha uma campanha</option>{campaigns.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          {manualMode && <label className="field"><span>Nível do personagem</span><input type="number" min="1" max="20" value={manualLevel} onChange={(event) => setManualLevel(Number(event.target.value))} /></label>}
          <label className="field"><span>Nome do personagem</span><input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Ex.: Lyra Voss" /></label>
          <label className="field"><span>Classe</span><select value={classId} onChange={(event) => { setClassId(event.target.value); setSkills([]); setSkillSelectionMessage(''); setChoices({}); setSpellChoices({}); setGear({}); setOriginFeatChoices([]); }}><option value="">Selecione uma classe</option>{rules.classes.map((item) => <option value={item.id} key={item.id}>{sentenceCasePtBr(item.name)}</option>)}</select>{cls && <small>d{cls.hitDie} · p. {cls.sourcePage}</small>}</label>
          <label className="field"><span>Antecedente</span><select value={backgroundId} onChange={(event) => { setBackgroundId(event.target.value); setBoosts(['', '', '']); setLanguages([]); setSpellChoices({}); setHumanFeatId(''); setOriginFeatChoices([]); }}><option value="">Selecione um antecedente</option>{rules.backgrounds.map((item) => <option value={item.id} key={item.id}>{sentenceCasePtBr(item.name)}</option>)}</select>{background && <small>p. {background.sourcePage}</small>}</label>
          <label className="field"><span>Espécie</span><select value={speciesId} onChange={(event) => { setSpeciesId(event.target.value); setSpeciesChoices({}); setSpellChoices({}); setHumanFeatId(''); setOriginFeatChoices([]); }}><option value="">Selecione uma espécie</option>{rules.species.map((item) => <option value={item.id} key={item.id}>{sentenceCasePtBr(item.name)}</option>)}</select>{species && <small>{translateSizePtBr(species.size)} · {formatSpeedMeters(species.speed)} · p. {species.sourcePage}</small>}</label>
          {species?.id === 'human' && <label className="field"><span>Talento adicional · Versátil</span><select value={humanFeatId} onChange={(event) => { setHumanFeatId(event.target.value); setSpellChoices({}); setOriginFeatChoices([]); }}><option value="">Escolha um Talento de Origem</option>{rules.originFeats.filter((feat) => feat.id !== background?.originFeatId || Boolean(feat.repeatability && !feat.repeatability.uniqueBy && (feat.repeatability.maxPerValue ?? 1) > 1)).map((feat) => <option value={feat.id} key={feat.id}>{sentenceCasePtBr(feat.name)} · p. {feat.sourcePage}</option>)}</select><small>O talento do antecedente continua valendo; Versátil concede mais um. Iniciado em Magia pode ser escolhido com outra lista de classe.</small></label>}
          {originFeatChoiceSelections.map((entry, featIndex) => {
            const feat = originFeats.filter((item) => item.proficiencyChoice)[featIndex];
            const choice = feat?.proficiencyChoice;
            if (!feat || !choice) return null;
            const skillIdsAlreadyGranted = new Set([...(background?.skillProficiencies ?? []), ...skills]);
            const toolIdsAlreadyGranted = new Set([...(background?.toolProficiency ? toolIdsGrantedBy(background.toolProficiency, choice.toolOptions ?? []) : []), ...(cls?.toolProficiencies ?? []).flatMap((reference) => toolIdsGrantedBy(reference, choice.toolOptions ?? []))]);
            const otherFeatChoices = new Set(originFeatChoiceSelections.flatMap((other, otherIndex) => otherIndex === featIndex ? [] : other.proficiencyIds));
            const proficiencyOptions = [
              ...(choice.skillIds ?? []).map((id) => ({ id: 'skill:' + id, label: displayedOptionName(rules.skills, id) })),
              ...(choice.toolOptions ?? []).map((tool) => ({ id: 'tool:' + tool.id, label: sentenceCasePtBr(tool.label) })),
            ];
            return <section className="spell-flow__section" key={feat.id + ':' + featIndex}><h3>{sentenceCasePtBr(feat.name)} · proficiências</h3><p>{manualMode ? 'Opcional: registre as perícias ou ferramentas conhecidas desta ficha. Cada ocorrência do talento tem escolhas próprias.' : 'Escolha ' + choice.count + ' perícias ou ferramentas. Se escolheu o talento duas vezes, cada ocorrência tem escolhas próprias.'} · p. {choice.sourcePage ?? feat.sourcePage}</p>{Array.from({ length: choice.count }, (_, slotIndex) => {
              const currentId = entry.proficiencyIds[slotIndex] ?? '';
              const selectedElsewhere = new Set([...otherFeatChoices, ...entry.proficiencyIds.filter((_, index) => index !== slotIndex)]);
              return <label className="field" key={slotIndex}><span>Escolha {slotIndex + 1}</span><select value={currentId} disabled={slotIndex > entry.proficiencyIds.length} onChange={(event) => {
                const nextRows = originFeatChoiceSelections.map((row) => ({ featId: row.featId, proficiencyIds: [...row.proficiencyIds] }));
                const nextValues = [...nextRows[featIndex].proficiencyIds];
                if (event.target.value) nextValues[slotIndex] = event.target.value;
                else nextValues.splice(slotIndex, 1);
                nextRows[featIndex].proficiencyIds = nextValues.filter(Boolean);
                setOriginFeatChoices(nextRows);
              }}><option value="">Selecione perícia ou ferramenta</option>{proficiencyOptions.map((option) => {
                const skillId = option.id.startsWith('skill:') ? option.id.slice(6) : '';
                const toolId = option.id.startsWith('tool:') ? option.id.slice(5) : '';
                const alreadyGranted = skillId ? skillIdsAlreadyGranted.has(skillId) : toolIdsAlreadyGranted.has(toolId);
                return <option value={option.id} key={option.id} disabled={option.id !== currentId && (alreadyGranted || selectedElsewhere.has(option.id))}>{option.label}{option.id.startsWith('skill:') ? ' · perícia' : ' · ferramenta'}</option>;
              })}</select></label>;
            })}<small className="field-hint">Selecionadas: {entry.proficiencyIds.length} / {choice.count}</small></section>;
          })}
        </div>
        {(species?.traits ?? []).some((trait) => trait.choiceKey && trait.choiceOptions?.length) && <section className="spell-flow__section"><h3>Escolhas da espécie</h3><p className="muted">Opcional. Alguns traços definem linhagens e opções de magia.</p>{species?.traits.filter((trait) => trait.choiceKey && trait.choiceOptions?.length).map((trait) => <label className="field" key={trait.id}><span>{sentenceCasePtBr(trait.name)}</span>{trait.choiceSummary && <small>{sentenceCasePtBr(trait.choiceSummary)}</small>}<select value={speciesChoices[trait.choiceKey!] ?? ''} onChange={(event) => { const value = event.target.value; setSpeciesChoices((previous) => ({ ...previous, [trait.choiceKey!]: value })); setSpellChoices({}); }}><option value="">Escolha uma opção</option>{trait.choiceOptions?.map((option) => <option value={option.value} key={option.value}>{choiceOptionLabels[option.value] ?? sentenceCasePtBr((option.label ?? option.value).replace(/-/g, ' '))}</option>)}</select></label>)}</section>}
        {manualMode && <p className="field-hint">Preencha classe, antecedente e espécie se souber. Os valores de atributo serão tratados como valores finais, sem aplicar bônus do antecedente.</p>}
        {cls && !manualMode && <div className="wizard-info-grid"><article className="info-panel"><h3>Proficiências</h3><p><strong>Salvaguardas:</strong> {translateProficiencyListPtBr(cls.savingThrowProficiencies)}</p>{cls.armorProficiencies?.length ? <p><strong>Armaduras:</strong> {translateProficiencyListPtBr(cls.armorProficiencies)}</p> : null}{cls.weaponProficiencies?.length ? <p><strong>Armas:</strong> {translateProficiencyListPtBr(cls.weaponProficiencies)}</p> : null}{cls.toolProficiencies?.length ? <p><strong>Ferramentas:</strong> {sentenceCasePtBr(cls.toolProficiencies.join(', '))}</p> : null}</article>{cls.levelOneFeatures?.some((feature) => ruleDescriptionPtBr(feature)) ? <article className="info-panel"><h3>Características de nível 1</h3><ul className="compact-list">{cls.levelOneFeatures.filter((feature) => ruleDescriptionPtBr(feature)).map((feature) => <li key={feature.id}><details className="wizard-rule-detail"><summary><strong>{sentenceCasePtBr(feature.name)}</strong><small>p. {feature.sourcePage}</small></summary><span>{ruleDescriptionPtBr(feature)}</span></details></li>)}</ul></article> : null}</div>}
        {species?.traits.some((trait) => ruleDescriptionPtBr(trait)) ? <section className="feature-strip"><h3>Traços de {sentenceCasePtBr(species.name)}</h3><div className="feature-list">{species.traits.filter((trait) => ruleDescriptionPtBr(trait)).map((trait) => <details className="wizard-rule-detail" key={trait.id}><summary><strong>{sentenceCasePtBr(trait.name)}</strong><small>p. {trait.sourcePage}</small></summary><p>{ruleDescriptionPtBr(trait)}</p>{trait.choiceSummary?.trim() && <p className="rule-choice-summary"><strong>Escolha:</strong> {sentenceCasePtBr(trait.choiceSummary)}</p>}</details>)}</div></section> : null}
        {originFeat && ruleDescriptionPtBr(originFeat) && <section className="feature-strip"><details className="wizard-rule-detail"><summary><strong>Talento de origem: {sentenceCasePtBr(originFeat.name)}</strong><small>p. {originFeat.sourcePage}</small></summary><p>{ruleDescriptionPtBr(originFeat)}</p></details></section>}
      </>}

      {step === 1 && manualMode && <>
        <div className="wizard-section-heading"><div><p className="eyebrow">Etapa 2</p><h2 className="serif">Atributos conhecidos</h2></div><p className="source-note">Sem rolagem ou bônus automáticos</p></div>
        <p className="muted">Digite os valores finais que aparecem na ficha atual. O assistente não rola dados nem reaplica os bônus do antecedente.</p>
        {minimumAbilityScore != null && <p className="field-hint">Esta campanha exige pelo menos {minimumAbilityScore} em cada atributo importado.</p>}
        <div className="ability-editor manual-ability-editor">{abilities.map(({ key, label }) => <label className="ability-editor-row" key={key}><span className="ability-editor-label"><strong>{label}</strong><span>{key}</span></span><input type="number" min="1" max="20" step="1" value={manualScores[key]} onChange={(event) => setManualScores((previous) => ({ ...previous, [key]: event.target.value }))} aria-label={`Valor de ${label}`} placeholder="—" /></label>)}</div>
        <div className="manual-values-grid">
          <label className="field"><span>PV atuais (opcional)</span><input type="number" min="0" max="999" value={manualHitPoints.current} onChange={(event) => { setManualHitPointsTouched(true); setManualHitPoints((previous) => ({ ...previous, current: event.target.value })); }} placeholder="Desconhecido" /></label>
          <label className="field"><span>PV máximos (opcional)</span><input type="number" min="0" max="999" value={manualHitPoints.maximum} onChange={(event) => { setManualHitPointsTouched(true); setManualHitPoints((previous) => ({ ...previous, maximum: event.target.value })); }} placeholder="Desconhecido" /></label>
          <label className="field"><span>PV temporários (opcional)</span><input type="number" min="0" max="999" value={manualHitPoints.temporary} onChange={(event) => { setManualHitPointsTouched(true); setManualHitPoints((previous) => ({ ...previous, temporary: event.target.value })); }} placeholder="Desconhecido" /></label>
          <label className="field"><span>CA manual (opcional)</span><input type="number" min="1" max="50" value={manualArmorClass} onChange={(event) => { setManualArmorClass(event.target.value); setManualArmorClassTouched(true); }} placeholder="Usar cálculo automático" /></label>
        </div>
        <section className="manual-equipment-section"><div className="section-heading"><div><h3 className="serif">Equipamento conhecido</h3><p className="muted">Opcional. Esses itens são registrados sem exigir escolhas do assistente.</p></div><button type="button" className="button button-secondary" onClick={() => setManualEquipment((previous) => [...previous, { name: '', quantity: '1', notes: '' }])}>Adicionar item</button></div>
          {manualEquipment.map((item, index) => <div className="manual-equipment-row" key={index}><label className="field"><span>Nome do item</span><input value={item.name} onChange={(event) => setManualEquipment((previous) => previous.map((entry, ix) => ix === index ? { ...entry, name: event.target.value } : entry))} placeholder="Ex.: espada longa" /></label><label className="field"><span>Quantidade</span><input type="number" min="1" max="999" value={item.quantity} onChange={(event) => setManualEquipment((previous) => previous.map((entry, ix) => ix === index ? { ...entry, quantity: event.target.value } : entry))} /></label><label className="field"><span>Observações (opcional)</span><input value={item.notes} onChange={(event) => setManualEquipment((previous) => previous.map((entry, ix) => ix === index ? { ...entry, notes: event.target.value } : entry))} /></label>{manualEquipment.length > 1 && <button type="button" className="button button-quiet" aria-label={`Remover item ${index + 1}`} onClick={() => setManualEquipment((previous) => previous.filter((_, ix) => ix !== index))}>Remover</button>}</div>)}
        </section>
      </>}
      {step === 1 && !manualMode && <>
        <div className="wizard-section-heading"><div><p className="eyebrow">Etapa 2</p><h2 className="serif">Valores de atributo</h2></div><p className="source-note">Ajustes do antecedente ficam separados.</p></div>
        <div className="method-options">{rules.abilityScoreMethods.map((item) => <label className={method === item.id ? 'method-card is-selected' : 'method-card'} key={item.id}><input type="radio" name="ability-method" checked={method === item.id} onChange={() => {
          if (method !== item.id && item.id === 'standard-array') {
            setValues((previous) => hasStandardArray(previous)
              ? previous
              : { STR: 15, DEX: 14, CON: 13, INT: 12, WIS: 10, CHA: 8 });
          } else if (method !== item.id && rollMethod(item.id)) {
            setValues(blank());
          }
          setMethod(item.id);
        }} /><span className="method-card-title">{sentenceCasePtBr(item.name)}</span>{ruleDescriptionPtBr(item) && <span className="method-card-summary">{ruleDescriptionPtBr(item)}</span>}<small>p. {item.sourcePage}</small></label>)}</div>
        {minimumAbilityScore != null && <p className="field-hint">Esta campanha exige pelo menos {minimumAbilityScore} em cada atributo-base.</p>}
        {useRolls && <section className="ability-roll-panel"><div className="roll-panel-heading"><div><h3>4d6, descartando o menor</h3><p className="muted">O conjunto é salvo uma vez por rascunho.</p></div><button className="button button-secondary" onClick={() => void generateRolls()} disabled={busy || !draftId}>{busy ? 'Gerando…' : rollSet ? 'Carregar rolagem salva' : 'Gerar seis resultados'}</button></div>{rollingDice && <div className="ability-roll-animation" role="status" aria-live="polite"><div className="rolling-dice-cups" aria-hidden="true">{['⚄', '⚂', '⚅', '⚁', '⚄', '⚃'].map((face, index) => <span key={index} style={{ animationDelay: (index * 65) + 'ms' }}>{face}</span>)}</div><strong>Rolando seis dados…</strong><small>Os resultados aparecem quando a rolagem do servidor termina.</small></div>}{rollSet && !rollingDice && <><div className="roll-results">{rollSet.groups.map((group, index) => <button type="button" className={selectedRollIndex === index ? 'roll-result is-selected' : 'roll-result'} key={index} draggable aria-pressed={selectedRollIndex === index} aria-label={`Resultado ${index + 1}: total ${group.total}, dados ${group.dice.join(', ')}, descarta ${group.discarded}. Toque para selecionar e depois escolha um atributo.`} style={{ animationDelay: `${index * 70}ms` }} onClick={() => setSelectedRollIndex((current) => current === index ? null : index)} onDragStart={(event) => { event.dataTransfer.setData('text/plain', String(index)); event.dataTransfer.setData('application/x-rpjoao-roll-index', String(index)); event.dataTransfer.effectAllowed = 'move'; }}><span>{index + 1}</span><span>{group.dice.join(' · ')} <small>(descarta {group.discarded})</small></span><strong>{group.total}</strong></button>)}</div><p className="field-hint roll-assignment-help" role="status" aria-live="polite">{selectedRollIndex === null ? 'Arraste um total para um atributo ou toque no resultado e use Atribuir. Os seletores também funcionam por teclado.' : `Resultado ${selectedRollIndex + 1} selecionado. Escolha um atributo e toque em Atribuir.`}</p></>}</section>}
        {usePoints && <div className={spend > 27 ? 'budget-pill is-over' : 'budget-pill'}>Compra de pontos · prévia {spend} / 27</div>}
        <div className="ability-editor">{abilities.map(({ key, label }) => {const used = new Set(abilities.filter((item) => item.key !== key).map((item) => values[item.key]).filter((value): value is number => value !== null));return <div className="ability-editor-row" key={key} onDragOver={(event) => { if (useRolls && rollSet) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; } }} onDrop={(event) => { if (!useRolls || !rollSet) return; event.preventDefault(); const raw = event.dataTransfer.getData('application/x-rpjoao-roll-index') || event.dataTransfer.getData('text/plain'); const index = Number(raw); if (Number.isInteger(index)) assignRollToAbility(index, key); }}><div className="ability-editor-label"><strong>{label}</strong><span>{key}</span></div>{usePoints ? <select value={pointScores[key]} onChange={(event) => setPointScores((prev) => ({ ...prev, [key]: Number(event.target.value) }))}>{Array.from({ length: 8 }, (_, ix) => ix + 8).map((score) => <option value={score} key={score}>{score} · {costs[score]} pts</option>)}</select> : <select value={values[key] ?? ''} onChange={(event) => setValues((prev) => ({ ...prev, [key]: event.target.value === '' ? null : Number(event.target.value) }))} disabled={useRolls && !rollSet}><option value="">Escolha um valor</option>{useRolls ? rollSet?.groups.map((group, index) => <option key={index} value={index} disabled={used.has(index)}>Resultado {index + 1}: {group.total}</option>) : arrayScores.map((score) => <option value={score} key={score} disabled={used.has(score)}>{score}</option>)}</select>}{useRolls && rollSet && <button type="button" className="roll-assign-button" disabled={selectedRollIndex === null} onClick={() => selectedRollIndex !== null && assignRollToAbility(selectedRollIndex, key)} aria-label={selectedRollIndex === null ? `Selecione um resultado para atribuir a ${label}` : `Atribuir resultado ${selectedRollIndex + 1} a ${label}`}>Atribuir</button>}<span className="score-preview">{usePoints ? `Base ${pointScores[key]}` : values[key] === null ? 'Sem valor' : useRolls ? `Base ${rollSet?.groups[values[key] as number]?.total}` : `Base ${values[key]}`}{originBoosts[key] ? ` · +${originBoosts[key]} antecedente` : ''}</span></div>;})}</div>
        {background?.abilityOptions.length ? <section className="boost-panel"><div className="roll-panel-heading"><div><h3>Melhorias de atributo</h3><p className="muted">Escolha opções concedidas pelo antecedente.</p></div><select value={boostMode} onChange={(event) => { setBoostMode(event.target.value as BoostMode); setBoosts(['', '', '']); }}><option value="two-one">+2 e +1</option><option value="three-one">+1 em três</option></select></div><div className="boost-slots">{(boostMode === 'two-one' ? [0, 1] : [0, 1, 2]).map((ix) => <label className="field" key={ix}><span>{boostMode === 'two-one' ? ix === 0 ? '+2 em' : '+1 em' : `+1 em · opção ${ix + 1}`}</span><select value={boosts[ix]} onChange={(event) => setBoosts((prev) => prev.map((value, index) => index === ix ? event.target.value as AbilityKey | '' : value))}><option value="">Escolha</option>{background.abilityOptions.map((key) => <option key={key} value={key} disabled={boosts.some((value, index) => index !== ix && value === key)}>{abilities.find((item) => item.key === key)?.label ?? key}</option>)}</select></label>)}</div></section> : null}
      </>}

      {step === 3 && manualMode && <>
        <div className="wizard-section-heading"><div><p className="eyebrow">Etapa 4</p><h2 className="serif">Revise a importação</h2></div><p className="source-note">Ficha importada pronta para a mesa</p></div>
        <div className="review-header"><h3 className="serif">{name || 'Personagem sem nome'}</h3><p>Nível {manualLevel}{cls?.name ? ` · ${sentenceCasePtBr(cls.name)}` : ''}{species?.name ? ` · ${sentenceCasePtBr(species.name)}` : ''}</p><p className="muted">{background?.name ? sentenceCasePtBr(background.name) : 'Antecedente não informado'}</p></div>
        <div className="review-grid"><section className="info-panel"><h3>Atributos finais</h3><div className="review-abilities">{abilities.map(({ key, label }) => <div className="review-ability" key={key}><span>{label}</span><strong>{manualScores[key] || '—'}</strong></div>)}</div><p className="field-hint">Os valores foram importados como estão; nenhum bônus do antecedente será aplicado.</p></section>
          <section className="info-panel"><h3>Recursos conhecidos</h3><p><strong>PV:</strong> {manualHitPoints.current || '—'} / {manualHitPoints.maximum || '—'} · Temporários {manualHitPoints.temporary || '—'}</p><p><strong>CA:</strong> {manualArmorClass || '—'}</p></section>
          <section className="info-panel"><h3>Equipamento informado</h3>{manualEquipment.some((item) => item.name.trim()) ? <ul className="compact-list">{manualEquipment.filter((item) => item.name.trim()).map((item, index) => <li key={index}><strong>{sentenceCasePtBr(item.name)}</strong><small>Quantidade: {item.quantity || 1}{item.notes.trim() ? ` · ${item.notes}` : ''}</small></li>)}</ul> : <p className="muted">Nenhum item informado.</p>}</section>
        </div>
      </>}
      {step === 2 && !manualMode && <>
        <div className="wizard-section-heading"><div><p className="eyebrow">Etapa 3</p><h2 className="serif">Proficiências e escolhas</h2></div><p className="source-note">Perícias, idiomas e equipamento inicial</p></div>
        <div className="wizard-info-grid"><section className="info-panel"><h3>Perícias</h3><p className="muted">Escolha {cls?.skillChoice.count ?? 0} da classe. As do antecedente são incluídas.</p><div className="choice-list">{(cls?.skillChoice.options ?? []).map((id) => {const skill = rules.skills.find((item) => item.id === id);const backgroundFixed = background?.skillProficiencies.includes(id) ?? false;const featFixed = originFeatSkillIds.includes(id);const fixed = backgroundFixed || featFixed;return <label className={fixed ? 'choice-row is-locked' : 'choice-row'} key={id}><input type="checkbox" checked={fixed || skills.includes(id)} disabled={fixed} onChange={() => toggleSkill(id)} /><span>{skill ? sentenceCasePtBr(skill.name) : id}</span>{backgroundFixed && <small>Antecedente</small>}{featFixed && <small>Habilidoso</small>}</label>;})}</div>{skillSelectionMessage && <p className="field-hint is-error-text" role="alert">{skillSelectionMessage}</p>}<p className="field-hint">Selecionadas: {skills.filter((id) => !background?.skillProficiencies.includes(id)).length} / {cls?.skillChoice.count ?? 0}</p></section><section className="info-panel"><h3>Idiomas à escolha</h3><p className="muted"><strong>Fixos da espécie:</strong> {(species?.languages ?? []).map((id) => displayedOptionName(rules.languages, id)).join(', ') || 'nenhum'}</p><p className="field-hint">Escolha exatamente {languageChoiceCount} idiomas adicionais · selecionados: {languages.length} / {languageChoiceCount}</p><div className="choice-list choice-list-two">{selectableLanguages.map((item) => <label className="choice-row" key={item.id}><input type="checkbox" checked={languages.includes(item.id)} disabled={!languages.includes(item.id) && languages.length >= languageChoiceCount} onChange={() => setLanguages((prev) => prev.includes(item.id) ? prev.filter((id) => id !== item.id) : prev.length >= languageChoiceCount ? prev : [...prev, item.id])} /><span>{sentenceCasePtBr(item.name)}</span></label>)}</div></section></div>
        {gearGroups.length > 0 && <section className="info-panel choice-section"><h3>Equipamento inicial</h3><div className="wizard-info-grid">{gearGroups.map(({ group, key }) => { const selected = gear[key] ?? ''; return <label className="field" key={key}><span>{gearGroupLabel(group, key)}</span><select value={selected} onChange={(event) => setGear((prev) => ({ ...prev, [key]: event.target.value }))}><option value="">Escolha uma opção</option>{group.items.map((item, ix) => <option key={ix} value={item}>{equipmentChoiceOptionLabel(group, ix)}</option>)}</select><small>{selected ? equipmentChoiceFullLabel(group, selected) : 'Selecione uma opção para ver os itens incluídos.'}</small></label>; })}</div></section>}
        {rules.armors.length > 0 && <section className="info-panel choice-section"><h3>Armadura e escudo</h3><div className="wizard-info-grid"><label className="field"><span>Armadura equipada</span><select value={armorId} onChange={(event) => setArmorId(event.target.value)}><option value="">Sem armadura selecionada</option>{rules.armors.filter((item) => item.category.toLowerCase() !== 'shield').map((item) => <option value={item.id} key={item.id}>{sentenceCasePtBr(item.name)} · CA {item.baseAC}</option>)}</select><small>O servidor calcula CA com armadura, Destreza e demais bônus.</small></label><label className="choice-row"><input type="checkbox" checked={shieldEquipped} onChange={(event) => setShieldEquipped(event.target.checked)} /><span>Escudo equipado</span></label></div></section>}
        {cls?.levelOneChoices?.length ? <section className="info-panel choice-section"><h3>Escolhas da classe no nível 1</h3><div className="wizard-info-grid">{cls.levelOneChoices.map((choice) => <fieldset className="choice-fieldset" key={choice.id}><legend>{sentenceCasePtBr(choice.label)}</legend>{choice.options.map((option) => {const checked = (choices[choice.id] ?? []).includes(option.id);const single = (choice.count ?? 1) === 1;return <label className="choice-row" key={option.id}><input type={single ? 'radio' : 'checkbox'} name={`choice-${choice.id}`} checked={checked} onChange={(event) => setChoices((prev) => {const current = prev[choice.id] ?? [];if (!event.target.checked) return { ...prev, [choice.id]: current.filter((id) => id !== option.id) };if (current.includes(option.id) || current.length >= (choice.count ?? 1)) return prev;return { ...prev, [choice.id]: [...current, option.id] };})} /><span>{sentenceCasePtBr(option.name)}{ruleDescriptionPtBr(option) && <small className="choice-summary">{ruleDescriptionPtBr(option)}</small>}</span></label>;})}<small className="field-hint">Escolha {choice.count ?? 1} · p. {cls.sourcePage}</small></fieldset>)}</div></section> : null}
        {cls?.levelOneFeatures?.some((feature) => ruleDescriptionPtBr(feature)) ? <section className="feature-strip"><h3>Características de nível 1</h3><div className="feature-list">{cls.levelOneFeatures.filter((feature) => ruleDescriptionPtBr(feature)).map((feature) => <details className="wizard-rule-detail" key={feature.id}><summary><strong>{sentenceCasePtBr(feature.name)}</strong><small>p. {feature.sourcePage}</small></summary><p>{ruleDescriptionPtBr(feature)}</p></details>)}</div></section> : null}
      </>}

      {((step === 3 && !manualMode) || (step === 2 && manualMode)) && <>
        <div className="wizard-section-heading"><div><p className="eyebrow">Etapa {manualMode ? 3 : 4}</p><h2 className="serif">Truques e magias</h2></div><p className="source-note">{manualMode ? 'Opcional · ficha importada de nível ' + manualLevel : 'Escolhas válidas para ' + sentenceCasePtBr(cls?.name ?? 'a classe selecionada')}</p></div>
        <div className="spell-flow">
          <p className="spell-flow__intro">{manualMode ? 'Opcional: registre as magias já conhecidas ou preparadas nesta ficha. Você pode continuar sem selecionar nenhuma.' : 'Escolha os truques e as magias que sua ficha exige. As opções vêm do sistema da campanha; magias concedidas por talentos e traços aparecem separadas.'}</p>
          {spellCatalogLoading && <p className="muted" role="status">Carregando o catálogo de magias…</p>}
          {spellCatalogError && <p className="inline-alert is-error" role="alert">{spellCatalogError}</p>}
          {spellCatalog && spellCatalog.selectionStatus !== 'approved' && <p className="spell-catalog-warning" role="status">O catálogo de escolhas ainda está em revisão. Confira estas opções com o mestre antes de concluir a ficha.</p>}
          {magicModel.profile && <>
            <section className="spell-flow__section"><h3>Conjuração de classe</h3><p>{magicModel.classCantripCount} truques e {magicModel.classPreparedCount} magias preparadas no nível {manualMode ? manualLevel : 1} · atributo {(abilities.find((item) => item.key === magicModel.profile?.ability)?.label ?? magicModel.profile.ability)} · círculos disponíveis: {magicModel.legalCircles.join(', ') || 'nenhum'}.</p></section>
            {magicModel.profile.spellbook && <SpellPicker title={'Grimório · ' + magicModel.spellbookCount + ' magias'} spellList={magicModel.profile.spellList} spellLevel={magicModel.legalCircles} requiredCount={magicModel.spellbookCount} selectedIds={spellChoices.wizardSpellbook ?? []} spells={spellCatalog?.spells ?? []} onSelectionChange={(selected) => setSpellChoices((previous) => ({ ...previous, ...(selected.length ? { wizardSpellbook: selected } : { wizardSpellbook: undefined }) }))} />}
            <SpellPicker title={'Truques · ' + magicModel.classCantripCount} spellList={magicModel.profile.spellList} spellLevel={0} requiredCount={magicModel.classCantripCount} selectedIds={spellChoices.classCantrips ?? []} spells={spellCatalog?.spells ?? []} onSelectionChange={(selected) => setSpellChoices((previous) => ({ ...previous, ...(selected.length ? { classCantrips: selected } : { classCantrips: undefined }) }))} />
            <SpellPicker title={'Magias preparadas · ' + magicModel.classPreparedCount} spellList={magicModel.profile.spellList} spellLevel={magicModel.legalCircles} requiredCount={magicModel.classPreparedCount} selectedIds={spellChoices.classPreparedSpells ?? []} spells={spellCatalog?.spells ?? []} allowedIds={magicModel.profile.spellbook?.preparedSpellsMustComeFromSpellbook ? spellChoices.wizardSpellbook ?? [] : undefined} onSelectionChange={(selected) => setSpellChoices((previous) => ({ ...previous, ...(selected.length ? { classPreparedSpells: selected } : { classPreparedSpells: undefined }) }))} />
          </>}
          {magicModel.abilityChoices.map((choice) => <label className="spell-ability-choice field" key={choice.key}><span>{choice.label} · atributo de conjuração</span><select value={spellChoices.spellcastingAbilities?.[choice.key] ?? ''} onChange={(event) => setSpellChoices((previous) => { const next = { ...previous.spellcastingAbilities }; if (event.target.value) next[choice.key] = event.target.value as AbilityKey; else delete next[choice.key]; return { ...previous, spellcastingAbilities: Object.keys(next).length ? next : undefined }; })}><option value="">Escolha um atributo</option>{choice.options.map((ability) => <option key={ability} value={ability}>{abilities.find((item) => item.key === ability)?.label ?? ability}</option>)}</select></label>)}
          {magicModel.blocks.length > 0 && <section className="spell-flow__section"><h3>Talentos e traços</h3><div className="spell-choice-list">{magicModel.blocks.map((block) => <SpellPicker key={block.key} title={block.label} spellList={block.spellList} spellLevel={block.spellLevel} requiredCount={block.count} selectedIds={spellChoices.grants?.[block.key] ?? []} spells={spellCatalog?.spells ?? []} onSelectionChange={(selected) => setSpellChoices((previous) => { const grants = { ...(previous.grants ?? {}) }; if (selected.length) grants[block.key] = selected; else delete grants[block.key]; return { ...previous, grants: Object.keys(grants).length ? grants : undefined }; })} />)}</div></section>}
          {magicModel.granted.length > 0 && <section className="spell-flow__section"><h3>Magias concedidas automaticamente</h3>{magicModel.granted.map((grant, index) => { const spell = spellCatalog?.spells.find((item) => item.id === grant.spellId); return <div className="spell-grant-row" key={grant.sourceId + ':' + grant.spellId + ':' + index}><span>{spell?.name ?? grant.spellId}</span><small>{grant.sourceName}{grant.freeCast ? ' · conjuração gratuita disponível' : grant.alwaysPrepared ? ' · sempre preparada' : ' · concedida'}</small></div>; })}</section>}
          {!magicModel.profile && !magicModel.blocks.length && !magicModel.abilityChoices.length && !magicModel.granted.length && <p className="muted">Esta classe e as escolhas atuais não exigem truques nem magias. Você pode continuar.</p>}
          {spellCatalog?.detailsStatus === 'draft' && <small className="spell-rest-note">Os resumos das magias são referências rápidas e permanecem em revisão. Consulte o livro da campanha quando a mesa precisar de um detalhe não exibido.</small>}
        </div>
      </>}
      {step === 4 && <>
        <div className="wizard-section-heading"><div><p className="eyebrow">Etapa 5</p><h2 className="serif">Revise sua ficha</h2></div><p className="source-note">Campanha: {selectedCampaignName}</p></div>
        <div className="review-header"><h3 className="serif">{name}</h3><p>{cls?.name ? sentenceCasePtBr(cls.name) : ''} · nível 1 · {species?.name ? sentenceCasePtBr(species.name) : ''}</p><p className="muted">{background?.name ? sentenceCasePtBr(background.name) : ''}</p></div>
        <div className="review-grid"><section className="info-panel"><h3>Alinhamento</h3><label className="field"><span>Escolha o alinhamento</span><select value={alignment} onChange={(event) => setAlignment(event.target.value)}><option value="">Selecione o alinhamento</option>{alignments.map((option) => <option key={option.id} value={option.id}>{sentenceCasePtBr(option.label)}</option>)}</select><small className="field-hint">Esta escolha é necessária para concluir a ficha.</small></label></section><section className="info-panel"><h3>Atributos-base</h3><div className="review-abilities">{abilities.map(({ key, label }) => <div className="review-ability" key={key}><span>{label}</span><strong>{usePoints ? pointScores[key] : values[key] === null ? '—' : useRolls ? rollSet?.groups[values[key] as number]?.total : values[key]}{originBoosts[key] ? ` +${originBoosts[key]}` : ''}</strong></div>)}</div></section><section className="info-panel"><h3>Perícias e idiomas</h3><p><strong>Perícias:</strong> {[...new Set([...(background?.skillProficiencies ?? []), ...skills, ...originFeatSkillIds])].map((id) => displayedOptionName(rules.skills, id)).join(', ') || '—'}</p>{originFeatToolLabels.length > 0 && <p><strong>Ferramentas de Habilidoso:</strong> {originFeatToolLabels.join(', ')}</p>}<p><strong>Idiomas:</strong> {languages.map((id) => displayedOptionName(rules.languages, id)).join(', ') || '—'}</p><p><strong>Talento de origem:</strong> {originLabel(rules, background?.originFeatId) || '—'}{species?.id === 'human' ? ' · Versátil: ' + (originLabel(rules, humanFeatId) || '—') : ''}</p>{originFeat && ruleDescriptionPtBr(originFeat) && <p>{ruleDescriptionPtBr(originFeat)}</p>}</section><section className="info-panel"><h3>Proficiências</h3><p><strong>Salvaguardas:</strong> {translateProficiencyListPtBr(cls?.savingThrowProficiencies)}</p><p><strong>Armaduras:</strong> {translateProficiencyListPtBr(cls?.armorProficiencies)}</p><p><strong>Armas:</strong> {translateProficiencyListPtBr(cls?.weaponProficiencies)}</p><p><strong>Ferramentas:</strong> {sentenceCasePtBr(cls?.toolProficiencies?.join(', ') || '—')}</p></section><section className="info-panel"><h3>Equipamento</h3><ul className="compact-list">{gearGroups.map(({ group, key }) => <li key={key}><strong>{gearGroupLabel(group, key)}</strong><span>{gear[key] ? equipmentChoiceFullLabel(group, gear[key]) : '—'}</span></li>)}</ul></section></div>
      </>}
      {error && <div ref={actionErrorRef} tabIndex={-1} className="inline-alert is-error wizard-action-error" role="alert">{error}</div>}
      <div className="wizard-actions"><button className="button button-secondary" onClick={() => step === 0 ? onCancel() : setStep((step - 1) as Step)}>{step === 0 ? 'Cancelar' : 'Voltar'}</button><div className="action-group"><button className="button button-secondary" onClick={() => void saveDraft()} disabled={busy}>Salvar rascunho</button><button className="button button-primary" onClick={() => void next()} disabled={busy}>{busy ? 'Salvando…' : manualMode ? step === 3 ? 'Salvar personagem importado' : 'Salvar e continuar' : step === 4 ? 'Concluir ficha' : 'Salvar e continuar'}</button></div></div>
        </section>
      </div>
    </div>
  </main>;
}


function SpellPicker({ title, spellList, spellLevel, requiredCount, selectedIds, spells, allowedIds, onSelectionChange }: {
  title: string; spellList: string; spellLevel: number | number[]; requiredCount: number; selectedIds: string[];
  spells: SpellOption[]; allowedIds?: string[]; onSelectionChange: (selected: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const levels = Array.isArray(spellLevel) ? spellLevel : [spellLevel];
  const listName = translateRuleTermPtBr(spellList);
  const normalized = query.trim().toLocaleLowerCase('pt-BR');
  const visible = spells.filter((spell) => spell.classes.includes(spellList) && levels.includes(spell.level)
    && (!allowedIds || allowedIds.includes(spell.id))
    && (!normalized || (spell.name + ' ' + spell.school + ' ' + (spell.combatSummary ?? '')).toLocaleLowerCase('pt-BR').includes(normalized)));
  function toggle(spellId: string, checked: boolean) {
    if (!checked) { onSelectionChange(selectedIds.filter((id) => id !== spellId)); return; }
    if (selectedIds.length >= requiredCount || selectedIds.includes(spellId)) return;
    onSelectionChange([...selectedIds, spellId]);
  }
  return <section className="spell-choice-block">
    <div className="spell-choice-heading"><strong>{title}</strong><span className="spell-choice-count" aria-live="polite">{selectedIds.length} / {requiredCount} · {listName}</span></div>
    <input className="spell-choice-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Pesquisar por nome, escola ou resumo" aria-label={'Pesquisar em ' + title} />
    <div className="spell-choice-results" role="group" aria-label={title}>
      {visible.length ? visible.map((spell) => <label className="spell-choice-row" key={spell.id}>
        <input type="checkbox" checked={selectedIds.includes(spell.id)} disabled={!selectedIds.includes(spell.id) && selectedIds.length >= requiredCount} onChange={(event) => toggle(spell.id, event.target.checked)} />
        <span><strong>{sentenceCasePtBr(spell.name)}</strong><small>{spellDetailLabel(spell)}</small></span>
        <small>p. {spell.sourcePage}</small>
      </label>) : <p className="spell-choice-empty">Nenhuma magia corresponde a estes filtros.</p>}
    </div>
  </section>;
}
