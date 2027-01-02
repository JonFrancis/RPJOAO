import { useEffect, useRef, useState } from 'react';
import { ApiError, apiRequest, jsonBody } from '../lib/api';
import { PlayerLiveTablePanel } from './PlayerLiveTablePanel';
import './SpellFlow.css';
import { formatSpeedMeters, sentenceCasePtBr, translateEquipmentChoicePtBr, translateProficiencyPtBr, translateRuleTermPtBr } from '../lib/format';
import type { AbilityKey, ArmorClassBreakdown, CampaignDetail, CampaignRoll, CharacterDetail, CharacterPlayState, ConditionId, EquipmentEntry, RuleOption, RuleResource, RulesOptions, SessionClock, SpellCatalog, SpellChoices, SpellOption, StatEntry, User } from '../lib/types';


type SheetTab = 'summary' | 'skills' | 'combat' | 'spells' | 'equipment';
type CombatStatePatch = {
  hitPoints?: Partial<CharacterPlayState['hitPoints']>;
  deathSaves?: CharacterPlayState['deathSaves'];
  exhaustion?: number;
  conditions?: CharacterPlayState['conditions'];
};
interface Props {
  characterId: string;
  tab: SheetTab;
  user: User;
  onTab: (tab: SheetTab) => void;
  onBack: () => void;
  onContinueDraft: (manual?: boolean) => void;
  onOpenNotebook: () => void;
  onOpenSession: (campaignId: string) => void;
  onActiveSessionChange: (session: SessionClock | null) => void;
}

const tabs: Array<{ id: SheetTab; label: string }> = [
  { id: 'summary', label: 'Resumo' }, { id: 'skills', label: 'Atributos e perícias' },
  { id: 'combat', label: 'Combate' }, { id: 'spells', label: 'Magias' },
  { id: 'equipment', label: 'Equipamento' },
];
const conditionLabels: Record<ConditionId, string> = {
  blinded: 'Cego', charmed: 'Enfeitiçado', deafened: 'Surdo', frightened: 'Amedrontado',
  grappled: 'Agarrado', incapacitated: 'Incapacitado', invisible: 'Invisível',
  paralyzed: 'Paralisado', petrified: 'Petrificado', poisoned: 'Envenenado',
  prone: 'Caído', restrained: 'Contido', stunned: 'Atordoado', unconscious: 'Inconsciente',
};
const conditionIds = Object.keys(conditionLabels) as ConditionId[];
const abilityLabels: Record<AbilityKey, string> = {
  STR: 'Força', DEX: 'Destreza', CON: 'Constituição',
  INT: 'Inteligência', WIS: 'Sabedoria', CHA: 'Carisma',
};
const abilities: Array<{ key: AbilityKey; label: string }> = (Object.keys(abilityLabels) as AbilityKey[]).map((key) => ({ key, label: abilityLabels[key] }));
function signed(value: number | null | undefined) { return typeof value === 'number' && Number.isFinite(value) ? value >= 0 ? `+${value}` : String(value) : '—'; }
function displayNumber(value: number | null | undefined): number | string { return typeof value === 'number' && Number.isFinite(value) ? value : '—'; }
function featureCategoryLabel(category: string) {
  const labels: Record<string, string> = { class: 'Classe', species: 'Espécie', origin: 'Talento de origem', originFeat: 'Talento de origem', background: 'Antecedente' };
  return labels[category] ?? sentenceCasePtBr(category);
}
function armorClassExplanation(breakdown: ArmorClassBreakdown, modifiers: Record<AbilityKey, number | null>, armorClass: number | null) {
  if (breakdown.mode === 'manual') return 'Ajuste manual: CA ' + displayNumber(breakdown.manualValue ?? armorClass) + '.';
  if (breakdown.mode === 'class-rule' && breakdown.abilityKeys?.length) {
    const parts = breakdown.abilityKeys.map((key) => abilityLabels[key] + ' ' + signed(breakdown.abilityModifiers?.[key] ?? modifiers[key]));
    return sentenceCasePtBr(breakdown.sourceLabel ?? 'Regra de classe') + ': base ' + (breakdown.armorBase ?? '?') + ' + ' + parts.join(' + ') + ' + escudo ' + signed(breakdown.shieldBonus) + '.';
  }
  return sentenceCasePtBr(breakdown.armorName || 'Base da classe') + (breakdown.armorBase != null ? ' (base ' + breakdown.armorBase + ')' : '') + ' + Destreza ' + signed(breakdown.dexModifier) + (breakdown.dexCap != null ? ' (limite +' + breakdown.dexCap + ')' : '') + ' + escudo ' + signed(breakdown.shieldBonus) + '.';
}
interface ActiveSpell { spellId: string; cantrip: boolean; prepared: boolean; inSpellbook: boolean; freeGrantIds: string[]; sources: string[]; }
function collectActiveSpells(data: CharacterDetail['creationData'], rules: RulesOptions, catalog: SpellOption[], level: number): ActiveSpell[] {
  const choices = data.spellChoices ?? {};
  const classRule = rules.classes.find((item) => item.id === data.classId);
  const background = rules.backgrounds.find((item) => item.id === data.backgroundId);
  const originIds = Array.isArray(data.originFeatIds) ? data.originFeatIds : [background?.originFeatId].filter((id): id is string => Boolean(id));
  const species = rules.species.find((item) => item.id === data.speciesId);
  const access = new Map<string, { cantrip: boolean; prepared: boolean; inSpellbook: boolean; freeGrantIds: Set<string>; sources: Set<string> }>();
  const add = (spellId: string, source: string, config: { cantrip?: boolean; prepared?: boolean; inSpellbook?: boolean; freeGrantId?: string } = {}) => {
    const entry = access.get(spellId) ?? { cantrip: false, prepared: false, inSpellbook: false, freeGrantIds: new Set<string>(), sources: new Set<string>() };
    entry.cantrip ||= Boolean(config.cantrip);
    entry.prepared ||= Boolean(config.prepared);
    entry.inSpellbook ||= Boolean(config.inSpellbook);
    if (config.freeGrantId) entry.freeGrantIds.add(config.freeGrantId);
    entry.sources.add(source);
    access.set(spellId, entry);
  };
  for (const id of choices.classCantrips ?? []) add(id, sentenceCasePtBr(classRule?.name ?? 'Classe'), { cantrip: true });
  for (const id of choices.classPreparedSpells ?? []) add(id, sentenceCasePtBr(classRule?.name ?? 'Classe'), { prepared: true });
  for (const id of choices.wizardSpellbook ?? []) add(id, 'Grimório', { inSpellbook: true });

  const nodes: Array<{ node: RuleOption; originFeat: boolean }> = [];
  if (classRule) {
    nodes.push({ node: classRule, originFeat: false });
    for (const feature of classRule.levelOneFeatures ?? []) nodes.push({ node: feature, originFeat: false });
  }
  if (background) nodes.push({ node: background, originFeat: false });
  for (const id of originIds) {
    const feat = rules.originFeats.find((item) => item.id === id);
    if (feat) nodes.push({ node: feat, originFeat: true });
  }
  if (species) {
    nodes.push({ node: species, originFeat: false });
    for (const trait of species.traits ?? []) {
      const selected = trait.choiceKey ? data.speciesChoices?.[trait.choiceKey] : undefined;
      if (trait.choiceKey && (!selected || !trait.choiceOptions?.some((item) => item.value === selected))) continue;
      nodes.push({ node: trait, originFeat: false });
    }
  }
  for (const { node, originFeat } of nodes) {
    const prefix = originFeat ? node.id + ':' : '';
    for (const block of node.spellChoices ?? []) {
      const key = prefix + block.id;
      for (const spellId of choices.grants?.[key] ?? []) add(spellId, sentenceCasePtBr(node.name), {
        cantrip: block.kind === 'cantrip', prepared: Boolean(block.alwaysPrepared),
        freeGrantId: block.freeCast ? key : undefined,
      });
    }
    for (const grant of node.spellGrants ?? []) {
      if (grant.requiredLevel > level || (grant.choiceKey && data.speciesChoices?.[grant.choiceKey] !== grant.choiceValue)) continue;
      const replacementIds = grant.replaceSpellList ? choices.grants?.[grant.id] ?? [] : [];
      for (const spellId of replacementIds) add(spellId, sentenceCasePtBr(node.name), { cantrip: true });
      for (const spellId of [grant.spellId, ...(grant.spellIds ?? [])].filter((id): id is string => typeof id === 'string')) {
        add(spellId, sentenceCasePtBr(node.name), {
          cantrip: grant.spellLevel === 0, prepared: Boolean(grant.alwaysPrepared),
          freeGrantId: grant.freeCast ? grant.id : undefined,
        });
      }
    }
    for (const resource of node.resources ?? []) {
      if (resource.spellId) add(resource.spellId, resource.name ?? sentenceCasePtBr(node.name), { prepared: true, freeGrantId: resource.id });
    }
  }
  for (const choice of classRule?.levelOneChoices ?? []) {
    for (const selectedId of data.classChoices?.[choice.id] ? Array.isArray(data.classChoices[choice.id]) ? data.classChoices[choice.id] as string[] : [String(data.classChoices[choice.id])] : []) {
      const option = choice.options.find((item) => item.id === selectedId);
      for (const effect of option?.effects ?? []) {
        if (effect.type !== 'spellChoice' || typeof effect.id !== 'string') continue;
        for (const spellId of choices.grants?.[effect.id] ?? []) add(spellId, sentenceCasePtBr(option?.name ?? choice.label), {
          cantrip: effect.kind === 'cantrip', prepared: effect.alwaysPrepared === true,
          freeGrantId: effect.freeCast ? effect.id : undefined,
        });
      }
    }
  }
  return catalog.flatMap((spell) => {
    const found = access.get(spell.id);
    return found ? [{ spellId: spell.id, cantrip: found.cantrip || spell.level === 0, prepared: found.prepared, inSpellbook: found.inSpellbook, freeGrantIds: [...found.freeGrantIds], sources: [...found.sources] }] : [];
  });
}
function collectCharacterResources(data: CharacterDetail['creationData'], rules: RulesOptions, level: number): RuleResource[] {
  const klass = rules.classes.find((item) => item.id === data.classId);
  const background = rules.backgrounds.find((item) => item.id === data.backgroundId);
  const originIds = Array.isArray(data.originFeatIds) ? data.originFeatIds : [background?.originFeatId].filter((id): id is string => Boolean(id));
  const species = rules.species.find((item) => item.id === data.speciesId);
  const nodes: RuleOption[] = [];
  if (klass) { nodes.push(klass, ...(klass.levelOneFeatures ?? [])); }
  if (background) nodes.push(background);
  for (const id of originIds) { const feat = rules.originFeats.find((item) => item.id === id); if (feat) nodes.push(feat); }
  if (species) {
    nodes.push(species);
    for (const trait of species.traits ?? []) {
      const selected = trait.choiceKey ? data.speciesChoices?.[trait.choiceKey] : undefined;
      if (trait.choiceKey && (!selected || !trait.choiceOptions?.some((item) => item.value === selected))) continue;
      nodes.push(trait);
    }
  }
  const result = new Map<string, RuleResource>();
  for (const node of nodes) {
    if (typeof node.requiredLevel === 'number' && node.requiredLevel > level) continue;
    for (const resource of node.resources ?? []) {
      result.set(resource.id, { ...resource, effects: resource.effects ?? (node.effects && !Array.isArray(node.effects) ? node.effects as Record<string, unknown> : undefined) });
    }
  }
  return [...result.values()];
}
function reconcileRecoverySlotLevels(selected: number[], slots: NonNullable<CharacterDetail['playState']>['slots']['normal'], maxTotal: number) {
  const counts: Record<number, number> = {};
  const kept: number[] = [];
  let remaining = maxTotal;
  for (const level of selected) {
    const slot = slots[String(level)];
    if (!Number.isInteger(level) || level < 1 || level > 5 || !slot || (counts[level] ?? 0) >= slot.expended || level > remaining) continue;
    counts[level] = (counts[level] ?? 0) + 1;
    kept.push(level);
    remaining -= level;
  }
  return kept;
}
function spellUseOptions(entry: ActiveSpell, spell: SpellOption, playState: CharacterDetail['playState']) {
  const options: Array<{ value: string; label: string; pool: 'cantrip' | 'free' | 'normal' | 'pact' | 'ritual'; castingLevel: number; grantId?: string }> = [];
  if (spell.level === 0 && entry.cantrip) options.push({ value: 'cantrip', label: 'Truque · sem espaço', pool: 'cantrip', castingLevel: 0 });
  if (spell.level > 0 && spell.ritual && (entry.prepared || entry.inSpellbook)) {
    options.push({ value: 'ritual', label: entry.inSpellbook && !entry.prepared ? 'Ritual do grimório · +10 min · sem espaço' : 'Ritual · +10 min · sem espaço', pool: 'ritual', castingLevel: spell.level });
  }
  for (const grantId of entry.freeGrantIds) {
    const use = playState?.uses?.[grantId];
    if (use && use.expended < use.max) options.push({ value: 'free:' + grantId, label: 'Conjuração gratuita · ' + (use.max - use.expended) + ' restante(s)', pool: 'free', castingLevel: spell.level, grantId });
  }
  if (spell.level > 0 && entry.prepared) {
    for (const [circle, slot] of Object.entries(playState?.slots?.normal ?? {})) {
      const slotLevel = Number(circle);
      if (slotLevel >= spell.level && slot.expended < slot.max) options.push({ value: 'normal:' + circle, label: 'Espaço de ' + circle + 'º · ' + (slot.max - slot.expended) + ' restante(s)', pool: 'normal', castingLevel: slotLevel });
    }
    const pact = playState?.slots?.pact;
    if (pact && pact.level >= spell.level && pact.expended < pact.max) options.push({ value: 'pact:' + pact.level, label: 'Pacto de ' + pact.level + 'º · ' + (pact.max - pact.expended) + ' restante(s)', pool: 'pact', castingLevel: pact.level });
  }
  return options;
}
const areaShapeLabels: Record<string, string> = { emanation: 'Emanação', sphere: 'Esfera', cylinder: 'Cilindro', cube: 'Cubo', line: 'Linha', circle: 'Círculo' };
function spellUnavailableMessage(entry: ActiveSpell, spell: SpellOption, state: CharacterDetail['playState']) {
  const freeUseAvailable = entry.freeGrantIds.some((id) => {
    const use = state?.uses?.[id];
    return use && use.expended < use.max;
  });
  if (spell.level === 0 && !entry.cantrip) return 'Este truque não foi selecionado como truque conhecido.';
  if (entry.inSpellbook && !entry.prepared && !spell.ritual) return 'Esta magia está no grimório, mas não está preparada para conjurar com um espaço.';
  if (!entry.prepared && !freeUseAvailable) return entry.freeGrantIds.length
    ? 'A conjuração gratuita desta magia já foi gasta.'
    : 'Esta magia não está preparada para conjurar com um espaço.';
  if (entry.prepared) {
    const normalAvailable = Object.entries(state?.slots.normal ?? {}).some(([circle, slot]) => Number(circle) >= spell.level && slot.expended < slot.max);
    const pact = state?.slots.pact;
    const pactAvailable = Boolean(pact && pact.level >= spell.level && pact.expended < pact.max);
    if (!normalAvailable && !pactAvailable && !freeUseAvailable) return 'Todos os espaços compatíveis já foram gastos.';
  }
  return 'Nenhuma forma de conjuração está disponível agora.';
}
function spellAreaGeometryLabel(area: NonNullable<SpellOption['area']>) {
  const parts: string[] = [];
  if (area.shape) parts.push(areaShapeLabels[area.shape] ?? sentenceCasePtBr(area.shape));
  const dimensions: Array<[keyof typeof area, string, string]> = [
    ['radiusMeters', 'Raio', 'm'], ['radiusFeet', 'Raio', 'pés'], ['diameterMeters', 'Diâmetro', 'm'],
    ['lengthMeters', 'Comprimento', 'm'], ['widthMeters', 'Largura', 'm'], ['heightMeters', 'Altura', 'm'],
    ['thicknessMeters', 'Espessura', 'm'], ['sideMeters', 'Lado', 'm'],
  ];
  for (const [key, label, unit] of dimensions) {
    const value = area[key];
    if (typeof value === 'number') parts.push(label + ' ' + value.toLocaleString('pt-BR') + ' ' + unit);
  }
  if (area.origin) parts.push('Origem: ' + (area.origin === 'caster' ? 'conjurador' : sentenceCasePtBr(area.origin)));
  if (area.position) parts.push(area.position === 'aboveCaster' ? 'Acima do conjurador' : sentenceCasePtBr(area.position));
  if (area.pointMustBeVisible) parts.push('O ponto de origem precisa estar visível');
  return parts.join(' · ');
}
function spellAreaLabel(area?: SpellOption['area']) {
  if (!area) return '';
  const options = (area.options ?? []).map((option) => spellAreaGeometryLabel(option)).filter(Boolean);
  const main = spellAreaGeometryLabel(area);
  const shape = options.length ? 'Opções: ' + options.join(' ou ') : main;
  return shape ? 'Área: ' + shape : '';
}
function resourceActionLabel(resource: RuleResource) {
  const labels: Record<string, string> = { bonusAction: 'Ação bônus', magicAction: 'Ação Usar Magia', afterShortRest: 'Após descanso curto', replaceAttack: 'Substitui um ataque', whenReducedToZero: 'Ao chegar a 0 PV' };
  return resource.activation ? labels[resource.activation] ?? sentenceCasePtBr(resource.activation) : '';
}

export function CharacterSheetView({ characterId, tab, user, onTab, onBack, onContinueDraft, onOpenNotebook, onOpenSession, onActiveSessionChange }: Props) {
  const [detail, setDetail] = useState<CharacterDetail | null>(null);
  const [rules, setRules] = useState<RulesOptions | null>(null);
  const [campaignDetail, setCampaignDetail] = useState<CampaignDetail | null>(null);
  useEffect(() => {
    onActiveSessionChange(null);
  }, [characterId, onActiveSessionChange]);
  useEffect(() => {
    const activeSession = campaignDetail?.currentSession
      ?? campaignDetail?.sessionHistory.find((item) => item.status.toLowerCase() === 'active')
      ?? null;
    onActiveSessionChange(activeSession ? {
      startedAt: activeSession.startedAt,
      endedAt: activeSession.endedAt,
      pausedAt: activeSession.pausedAt ?? null,
      pausedSeconds: activeSession.pausedSeconds ?? 0,
    } : null);
  }, [campaignDetail, onActiveSessionChange]);
  const campaignAccessSequence = useRef(0);
  const characterDetailSequence = useRef(0);
  const [spellCatalog, setSpellCatalog] = useState<SpellCatalog | null>(null);
  const [spellCatalogError, setSpellCatalogError] = useState('');
  const [spellActionBusy, setSpellActionBusy] = useState(false);
  const [spellActionMessage, setSpellActionMessage] = useState('');
  const [spellActionError, setSpellActionError] = useState('');
  const [hitDiceSpend, setHitDiceSpend] = useState<Record<string, number>>({});
  const [resourceChoiceValues, setResourceChoiceValues] = useState<Record<string, string>>({});
  const [resourceSlotLevels, setResourceSlotLevels] = useState<Record<string, number[]>>({});
  const [replaceTemporaryHitPoints, setReplaceTemporaryHitPoints] = useState<Record<string, boolean>>({});
  const [castSelections, setCastSelections] = useState<Record<string, string>>({});
  const [spellPreparationEditorOpen, setSpellPreparationEditorOpen] = useState(false);
  const [spellPreparationDraft, setSpellPreparationDraft] = useState<string[]>([]);
  const [spellPreparationFilter, setSpellPreparationFilter] = useState('');
  const [spellPreparationSaving, setSpellPreparationSaving] = useState(false);
  const [spellPreparationError, setSpellPreparationError] = useState('');
  const [spellPreparationMessage, setSpellPreparationMessage] = useState('');
  const [manualAcDraft, setManualAcDraft] = useState('');
  const [acSaving, setAcSaving] = useState(false);
  const [acError, setAcError] = useState('');
  const [currentHpDraft, setCurrentHpDraft] = useState('');
  const [temporaryHpDraft, setTemporaryHpDraft] = useState('');
  const [exhaustionDraft, setExhaustionDraft] = useState('0');
  const [combatStateSaving, setCombatStateSaving] = useState(false);
  const [combatStateError, setCombatStateError] = useState('');
  const [combatStateMessage, setCombatStateMessage] = useState('');
  const [rollMessage, setRollMessage] = useState('');
  const [rollMessageError, setRollMessageError] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  function clearCharacterAccess() {
    campaignAccessSequence.current += 1;
    characterDetailSequence.current += 1;
    setDetail(null);
    setCampaignDetail(null);
    setRules(null);
    setSpellCatalog(null);
    setSpellCatalogError('');
    setError('Você não tem mais acesso a esta ficha ou campanha.');
    setLoading(false);
  }

  useEffect(() => {
    let live = true;
    const sequence = ++campaignAccessSequence.current;
    const detailSequence = ++characterDetailSequence.current;
    async function load() {
      setLoading(true); setError('');
      try {
        const character = await apiRequest<CharacterDetail>('/characters/' + characterId);
        const campaign = await apiRequest<CampaignDetail>('/campaigns/' + character.character.campaignId);
        const ruleData = await apiRequest<RulesOptions>('/rules/systems/' + encodeURIComponent(campaign.campaign.systemId) + '/character-options');
        let spellData: SpellCatalog | null = null;
        let spellFailure = '';
        try { spellData = await apiRequest<SpellCatalog>('/rules/systems/' + encodeURIComponent(campaign.campaign.systemId) + '/spells'); }
        catch (cause) { spellFailure = cause instanceof Error ? cause.message : 'Catálogo de magias indisponível.'; }
        if (!live || sequence !== campaignAccessSequence.current || detailSequence !== characterDetailSequence.current) return;
        setDetail(character); setCampaignDetail(campaign); setRules(ruleData); setSpellCatalog(spellData); setSpellCatalogError(spellFailure); setManualAcDraft(character.creationData.manualArmorClass == null ? '' : String(character.creationData.manualArmorClass));
      } catch (cause) {
        if (live && sequence === campaignAccessSequence.current && detailSequence === characterDetailSequence.current) {
          if (cause instanceof ApiError && (cause.status === 403 || cause.status === 404)) clearCharacterAccess();
          else setError(cause instanceof Error ? cause.message : 'Não foi possível abrir a ficha.');
        }
      } finally { if (live && sequence === campaignAccessSequence.current && detailSequence === characterDetailSequence.current) setLoading(false); }
    }
    void load();
    return () => {
      live = false;
      if (detailSequence === characterDetailSequence.current) characterDetailSequence.current += 1;
    };
  }, [characterId]);

  useEffect(() => {
    if (!detail) return;
    setCurrentHpDraft(String(detail.playState?.hitPoints.current ?? detail.sheet.hitPoints.current ?? 0));
    setTemporaryHpDraft(String(detail.playState?.hitPoints.temporary ?? detail.sheet.hitPoints.temporary ?? 0));
    setExhaustionDraft(String(detail.playState?.exhaustion ?? 0));
  }, [detail?.character.id, detail?.playState?.hitPoints.current, detail?.playState?.hitPoints.temporary, detail?.playState?.exhaustion]);

  async function refreshCampaignAccess(): Promise<CampaignDetail | null> {
    const currentDetail = detail;
    const targetCampaignId = currentDetail?.character.campaignId;
    if (!targetCampaignId) return null;
    const previousRole = campaignDetail?.campaign.role;
    const sequence = ++campaignAccessSequence.current;
    try {
      const refreshed = await apiRequest<CampaignDetail>('/campaigns/' + targetCampaignId);
      if (sequence !== campaignAccessSequence.current) return null;
      if (refreshed.campaign.role === 'PLAYER' && currentDetail && !currentDetail.isOwner) {
        if (previousRole === 'GM') {
          clearCharacterAccess();
          return null;
        }
        const detailSequence = ++characterDetailSequence.current;
        setLoading(true);
        setError('');
        try {
          const verified = await apiRequest<CharacterDetail>('/characters/' + currentDetail.character.id);
          if (sequence !== campaignAccessSequence.current || detailSequence !== characterDetailSequence.current) return null;
          setDetail(verified);
          setManualAcDraft(verified.creationData.manualArmorClass == null ? '' : String(verified.creationData.manualArmorClass));
        } catch (cause) {
          if (sequence === campaignAccessSequence.current && detailSequence === characterDetailSequence.current) {
            if (cause instanceof ApiError && (cause.status === 403 || cause.status === 404)) clearCharacterAccess();
            else {
              setError(cause instanceof Error ? cause.message : 'Não foi possível confirmar o acesso à ficha.');
              setLoading(false);
            }
          }
          throw cause;
        } finally {
          if (sequence === campaignAccessSequence.current && detailSequence === characterDetailSequence.current) setLoading(false);
        }
      }
      if (sequence !== campaignAccessSequence.current) return null;
      setCampaignDetail(refreshed);
      return refreshed;
    } catch (cause) {
      if (sequence === campaignAccessSequence.current && cause instanceof ApiError && (cause.status === 403 || cause.status === 404)) {
        clearCharacterAccess();
      }
      throw cause;
    }
  }


  if (loading) return <div className="loading-card">Abrindo a ficha…</div>;
  if (error || !detail) return <section className="card error-state"><h2 className="serif">Ficha indisponível</h2><p className="muted">{error}</p><button className="button button-secondary" onClick={onBack}>Voltar</button></section>;

  const { character, sheet } = detail;
  const playState = detail.playState;
  const characterResources = rules ? collectCharacterResources(detail.creationData, rules, character.level) : [];
  const activeSpellEntries = rules && spellCatalog?.selectionStatus === 'approved'
    ? collectActiveSpells(detail.creationData, rules, spellCatalog.spells, character.level)
      .map((entry) => ({ ...entry, spell: spellCatalog.spells.find((spell) => spell.id === entry.spellId)! }))
    : [];
  const selectedOriginFeatTools = (detail.creationData.originFeatChoices ?? []).flatMap((choice) => {
    const feat = rules?.originFeats.find((item) => item.id === choice.featId);
    return choice.proficiencyIds.filter((id) => id.startsWith('tool:')).map((id) =>
      feat?.proficiencyChoice?.toolOptions?.find((tool) => tool.id === id.slice(5))?.label ?? id.slice(5));
  });
  const mayManageCharacter = Boolean(detail.isOwner || user.id === character.owner.id || campaignDetail?.campaign.role === 'GM');
  const hitDiceByDie = Object.entries(playState?.hitDice ?? {}).reduce<Record<string, number>>((counts, [, die]) => {
    const available = Math.max(0, die.total - die.spent);
    if (available) counts[String(die.die)] = (counts[String(die.die)] ?? 0) + available;
    return counts;
  }, {});
  const healthMaximum = sheet.hitPoints.maximum ?? 0;
  const healthCurrent = sheet.hitPoints.current ?? 0;
  const healthPercent = healthMaximum > 0 ? Math.max(0, Math.min(100, (healthCurrent / healthMaximum) * 100)) : 0;
  const classRule = rules?.classes.find((item) => item.id === detail.creationData.classId);
  const savedWizardLevel = detail.creationData.classLevels?.find((entry) => entry.classId === 'wizard')?.level;
  const wizardClassLevel = classRule?.id === 'wizard'
    ? Number.isInteger(savedWizardLevel) && savedWizardLevel! >= 1 && savedWizardLevel! <= 20 ? savedWizardLevel! : character.level
    : 0;
  const spellPreparationProfile = classRule?.spellcasting;
  const spellPreparationRule = spellPreparationProfile?.preparation;
  const spellPreparationClassLevel = detail.creationData.classLevels?.find((entry) => entry.classId === classRule?.id)?.level ?? character.level;
  const spellPreparationRow = spellPreparationProfile?.preparation.byLevel?.find((entry) => entry.classLevel === spellPreparationClassLevel);
  const spellSlotProgressionRow = spellPreparationProfile?.slots.progression?.find((entry) => entry.classLevel === spellPreparationClassLevel);
  const classPreparedSpellCount = spellPreparationRow?.preparedSpells ?? spellPreparationProfile?.preparedSpells ?? 0;
  const legalPreparedSpellLevels = new Set(Object.entries(spellSlotProgressionRow?.byLevel ?? {}).filter(([, count]) => count > 0).map(([circle]) => Number(circle)));
  const currentPreparedSpellIds = detail.creationData.spellChoices?.classPreparedSpells ?? [];
  const spellbookIds = new Set(detail.creationData.spellChoices?.wizardSpellbook ?? []);
  const manualSpellPreparationMode = detail.creationData.abilityMethod === 'manual';
  const allowedPreparedSpellIds = new Set((spellCatalog?.spells ?? []).filter((spell) => spellPreparationProfile
    && spell.level > 0 && legalPreparedSpellLevels.has(spell.level)
    && spell.classes.includes(spellPreparationProfile.spellList)
    && (!spellPreparationProfile.spellbook?.preparedSpellsMustComeFromSpellbook || spellbookIds.has(spell.id))).map((spell) => spell.id));
  const preparedSpellOptions = (spellCatalog?.spells ?? []).filter((spell) => allowedPreparedSpellIds.has(spell.id) || currentPreparedSpellIds.includes(spell.id))
    .sort((left, right) => left.level - right.level || left.name.localeCompare(right.name, 'pt-BR'));
  const hasSpellPreparationEditor = Boolean(spellPreparationProfile && classPreparedSpellCount > 0
    && spellCatalog?.selectionStatus === 'approved');
  const spellPreparationLimit = typeof spellPreparationRule?.replaceOnLongRest === 'number' ? spellPreparationRule.replaceOnLongRest : null;
  const spellPreparationChangesRemaining = spellPreparationLimit == null ? null
    : Math.max(0, spellPreparationLimit - (playState?.spellPreparationChangesSinceLongRest ?? 0));
  const spellPreparationChangeCount = Math.min(
    currentPreparedSpellIds.filter((id) => !spellPreparationDraft.includes(id)).length,
    spellPreparationDraft.filter((id) => !currentPreparedSpellIds.includes(id)).length,
  );
  const spellPreparationChangesDetected = currentPreparedSpellIds.length !== spellPreparationDraft.length
    || currentPreparedSpellIds.some((id) => !spellPreparationDraft.includes(id))
    || spellPreparationDraft.some((id) => !currentPreparedSpellIds.includes(id));
  const spellPreparationAllowed = Boolean(mayManageCharacter && (manualSpellPreparationMode
    || (spellPreparationRule?.replaceOnLongRest !== undefined && playState?.lastRestType === 'long'
      && (spellPreparationChangesRemaining == null || spellPreparationChangesRemaining > 0))));
  const spellPreparationAvailabilityMessage = !mayManageCharacter
    ? 'Somente o dono da ficha, o mestre da campanha ou um administrador pode alterar o preparo.'
    : manualSpellPreparationMode
      ? ''
      : spellPreparationRule?.replaceOnLongRest !== undefined
      ? playState?.lastRestType !== 'long'
        ? 'Registre um Descanso Longo antes de trocar as magias preparadas.'
        : spellPreparationChangesRemaining === 0
          ? 'O limite de trocas de magias preparadas após este Descanso Longo foi atingido.'
          : ''
      : spellPreparationRule?.replaceOnClassLevelUp !== undefined
        ? 'Esta classe só permite trocar magias preparadas ao subir de nível.'
        : 'A regra desta classe não permite trocar as magias preparadas durante a ficha.';
  const backgroundRule = rules?.backgrounds.find((item) => item.id === detail.creationData.backgroundId);
  const equipmentChoiceLabels = new Set([
    ...(classRule?.equipmentChoices ?? []),
    ...(backgroundRule?.equipmentChoices ?? []),
  ].map((choice) => choice.label));
  const isManualEquipment = Boolean(detail.creationData.equipment?.length);
  const describedFeatures = (sheet.features ?? []).filter((feature) => Boolean(feature.summary?.trim()));
  function displayEquipmentName(item: EquipmentEntry) {
    return !isManualEquipment && item.notes && equipmentChoiceLabels.has(item.notes)
      ? translateEquipmentChoicePtBr(item.name)
      : item.name;
  }
  function displayEquipmentNotes(item: EquipmentEntry) {
    return !isManualEquipment && item.notes && equipmentChoiceLabels.has(item.notes) ? '' : item.notes ?? '';
  }
  async function saveManualArmorClass(value: string) {
    if (!detail) return;
    const detailSequence = characterDetailSequence.current;
    setAcError(''); setAcSaving(true);
    try {
      const nextData = { ...detail.creationData, manualArmorClass: value.trim() ? Number(value) : null };
      await apiRequest<void>(`/characters/${characterId}`, { method: 'PATCH', body: jsonBody({ creationData: nextData }) });
      if (detailSequence !== characterDetailSequence.current) return;
      const refreshed = await apiRequest<CharacterDetail>(`/characters/${characterId}`);
      if (detailSequence !== characterDetailSequence.current) return;
      setDetail(refreshed); setManualAcDraft(refreshed.creationData.manualArmorClass == null ? '' : String(refreshed.creationData.manualArmorClass));
    } catch (cause) {
      if (detailSequence !== characterDetailSequence.current) return;
      if (cause instanceof ApiError && (cause.status === 403 || cause.status === 404)) clearCharacterAccess();
      else setAcError(cause instanceof Error ? cause.message : 'Não foi possível salvar a CA.');
    } finally {
      if (detailSequence === characterDetailSequence.current) setAcSaving(false);
    }
  }

  async function refreshDetail() {
    const detailSequence = characterDetailSequence.current;
    try {
      const refreshed = await apiRequest<CharacterDetail>('/characters/' + characterId);
      if (detailSequence === characterDetailSequence.current) setDetail(refreshed);
      return refreshed;
    } catch (cause) {
      if (detailSequence === characterDetailSequence.current && cause instanceof ApiError && (cause.status === 403 || cause.status === 404)) clearCharacterAccess();
      throw cause;
    }
  }

  async function saveCombatState(patch: CombatStatePatch, message: string) {
    if (!detail || !mayManageCharacter || combatStateSaving) return;
    setCombatStateSaving(true); setCombatStateError(''); setCombatStateMessage('');
    try {
      await apiRequest<{ playState: CharacterPlayState }>('/characters/' + characterId + '/combat-state', {
        method: 'PATCH', body: jsonBody(patch),
      });
      await refreshDetail();
      setCombatStateMessage(message);
    } catch (cause) {
      if (cause instanceof ApiError && (cause.status === 403 || cause.status === 404)) clearCharacterAccess();
      else setCombatStateError(cause instanceof Error ? cause.message : 'Não foi possível atualizar o estado de combate.');
    } finally { setCombatStateSaving(false); }
  }

  function saveCombatVitals(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const current = Number(currentHpDraft);
    const temporary = Number(temporaryHpDraft);
    const exhaustion = Number(exhaustionDraft);
    if ([currentHpDraft, temporaryHpDraft, exhaustionDraft].some((value) => value.trim() === '')
      || !Number.isInteger(current) || current < 0 || current > healthMaximum
      || !Number.isInteger(temporary) || temporary < 0 || temporary > 10000
      || !Number.isInteger(exhaustion) || exhaustion < 0 || exhaustion > 6) {
      setCombatStateError('Confira os PV atuais, PV temporários e o nível de exaustão.');
      return;
    }
    void saveCombatState({ hitPoints: { current, temporary }, exhaustion }, 'PV e exaustão atualizados.');
  }

  function toggleCondition(condition: ConditionId, checked: boolean) {
    const next = new Set(playState?.conditions ?? []);
    if (checked) next.add(condition);
    else next.delete(condition);
    void saveCombatState({ conditions: [...next] }, 'Condições atualizadas.');
  }

  function changeDeathSave(field: 'successes' | 'failures', amount: number) {
    const current = playState?.deathSaves ?? { successes: 0, failures: 0 };
    const next = { ...current, [field]: Math.min(3, Math.max(0, current[field] + amount)) };
    void saveCombatState({ deathSaves: next }, 'Testes contra a morte atualizados.');
  }

  async function rollDeathSave() {
    if (!detail || !mayManageCharacter || healthCurrent !== 0 || rolling || combatStateSaving) return;
    const current = playState?.deathSaves ?? { successes: 0, failures: 0 };
    if (current.successes >= 3 || current.failures >= 3) return;
    setRolling(true); setRollMessage(''); setRollMessageError(false);
    setCombatStateError(''); setCombatStateMessage('');
    try {
      const result = await apiRequest<{ roll: CampaignRoll }>('/campaigns/' + character.campaignId + '/rolls', {
        method: 'POST',
        body: jsonBody({ expression: '1d20', reason: 'Teste contra a morte', visibility: 'public', characterId: character.id, mode: 'normal' }),
      });
      const natural = result.roll.dice.results[0];
      if (!Number.isInteger(natural) || natural < 1 || natural > 20) throw new Error('A rolagem retornou um resultado inválido.');
      const recorded = await apiRequest<{
        playState: CharacterPlayState; outcome: string; duplicate: boolean; clearedUnconscious: boolean;
      }>('/characters/' + characterId + '/death-saves', {
        method: 'POST', body: jsonBody({ rollId: result.roll.id }),
      });
      await refreshDetail();
      const outcomeLabels: Record<string, string> = {
        'critical-success': '20 natural: recuperou 1 PV.',
        'critical-failure': '1 natural: duas falhas.',
        stabilized: 'Sucesso: personagem estabilizado.',
        dead: 'Falha: personagem morreu.',
        success: 'Sucesso.',
        failure: 'Falha.',
        'already-recorded': 'Essa rolagem já tinha sido registrada.',
      };
      const outcome = (recorded.duplicate ? outcomeLabels['already-recorded'] : outcomeLabels[recorded.outcome] ?? 'Resultado registrado.')
        + (recorded.clearedUnconscious ? ' A condição Inconsciente foi removida.' : '');
      setRollMessage('Teste contra a morte: ' + natural + ' · ' + result.roll.expression + '. ' + outcome);
    } catch (cause) {
      if (cause instanceof ApiError && (cause.status === 403 || cause.status === 404)) clearCharacterAccess();
      else {
        setRollMessage(cause instanceof Error ? cause.message : 'Não foi possível registrar o teste contra a morte.');
        setRollMessageError(true);
      }
    } finally { setRolling(false); }
  }

  async function savePreparedSpells() {
    if (!detail || !spellPreparationAllowed
      || (manualSpellPreparationMode ? spellPreparationDraft.length > classPreparedSpellCount : spellPreparationDraft.length !== classPreparedSpellCount)
      || !spellPreparationChangesDetected
      || (!manualSpellPreparationMode && (spellPreparationChangeCount < 1
        || (spellPreparationChangesRemaining != null && spellPreparationChangeCount > spellPreparationChangesRemaining)))) return;
    const spellChoices: SpellChoices = { ...(detail.creationData.spellChoices ?? {}), classPreparedSpells: [...spellPreparationDraft] };
    setSpellPreparationSaving(true); setSpellPreparationError(''); setSpellPreparationMessage('');
    try {
      const updated = await apiRequest<CharacterDetail>('/characters/' + characterId, {
        method: 'PATCH', body: jsonBody({ creationData: { spellChoices } }),
      });
      setDetail((current) => current ? { ...current, ...updated } : current);
      setSpellPreparationDraft(updated.creationData.spellChoices?.classPreparedSpells ?? spellPreparationDraft);
      setSpellPreparationEditorOpen(false);
      setSpellPreparationMessage('Magias preparadas atualizadas na ficha.');
    } catch (cause) {
      setSpellPreparationError(cause instanceof Error ? cause.message : 'Não foi possível atualizar as magias preparadas.');
    } finally { setSpellPreparationSaving(false); }
  }

  async function castSpell(spell: SpellOption, selection: string) {
    const [pool, selectionValue] = selection.split(':');
    if (!pool) return;
    const castingLevel = pool === 'cantrip' ? 0 : pool === 'ritual' || pool === 'free' ? spell.level : Number(selectionValue);
    const grantId = pool === 'free' ? selectionValue : undefined;
    setSpellActionBusy(true); setSpellActionError(''); setSpellActionMessage('');
    try {
      await apiRequest<{ cast: { mode?: string } }>('/characters/' + characterId + '/spells/use', {
        method: 'POST', body: jsonBody({ spellId: spell.id, castingLevel, pool, ...(grantId ? { grantId } : {}) }),
      });
      await refreshDetail();
      setResourceSlotLevels({});
      setSpellActionMessage(pool === 'ritual'
        ? sentenceCasePtBr(spell.name) + ' registrada como Ritual; não gastou espaço e leva 10 minutos adicionais de conjuração.'
        : sentenceCasePtBr(spell.name) + ' registrada; o espaço ou uso correspondente foi atualizado.');
    } catch (cause) { setSpellActionError(cause instanceof Error ? cause.message : 'Não foi possível conjurar a magia.'); }
    finally { setSpellActionBusy(false); }
  }

  async function applySheetResource(resource: RuleResource) {
    const effects = resource.effects ?? {};
    const body: Record<string, unknown> = { resourceId: resource.id };
    const isArcaneRecovery = Boolean(resource.effect?.totalSlotLevels);
    const selectedSlotLevels = resourceSlotLevels[resource.id] ?? [];
    if (isArcaneRecovery) {
      const safeSlotLevels = reconcileRecoverySlotLevels(selectedSlotLevels, playState?.slots.normal ?? {}, Math.ceil(wizardClassLevel / 2));
      if (!safeSlotLevels.length) {
        setSpellActionError('Selecione espaços de magia gastos que ainda possam ser recuperados.');
        return;
      }
      body.slotLevels = safeSlotLevels;
      if (safeSlotLevels.length !== selectedSlotLevels.length) {
        setResourceSlotLevels((previous) => ({ ...previous, [resource.id]: safeSlotLevels }));
      }
    }
    const typeChoices = effects.extraDamage && typeof effects.extraDamage === 'object'
      ? (effects.extraDamage as Record<string, unknown>).typeChoice as Record<string, unknown> | undefined
      : undefined;
    if (typeChoices) body.choiceValue = resourceChoiceValues[resource.id];
    if (effects.temporaryHitPoints && replaceTemporaryHitPoints[resource.id]) body.replaceTemporaryHitPoints = true;
    if (effects.requiresNotKilledInstantly === true) {
      if (playState?.hitPoints.current !== 0 || !window.confirm('Confirma que o personagem chegou a 0 PV sem sofrer morte instantânea e vai usar este recurso?')) return;
      body.notKilledInstantly = true;
    }
    setSpellActionBusy(true); setSpellActionError(''); setSpellActionMessage('');
    try {
      const result = await apiRequest<{ resourceUse: { healing?: { amount: number; healingApplied?: number }; temporaryHitPoints?: { amount: number }; hitPoints?: { current: number } } }>(
        '/characters/' + characterId + '/resources/use',
        { method: 'POST', body: jsonBody(body) },
      );
      await refreshDetail();
      if (isArcaneRecovery) setResourceSlotLevels((previous) => ({ ...previous, [resource.id]: [] }));
      const parts = [translateRuleTermPtBr(resource.name ?? resource.id) + ' usado.'];
      if (result.resourceUse.healing) parts.push('Cura rolada ' + result.resourceUse.healing.amount + ' PV' + (result.resourceUse.healing.healingApplied != null ? '; aplicada ' + result.resourceUse.healing.healingApplied + '.' : '.'));
      if (result.resourceUse.temporaryHitPoints) parts.push(result.resourceUse.temporaryHitPoints.amount + ' PV temporários.');
      if (result.resourceUse.hitPoints) parts.push('PV atuais: ' + result.resourceUse.hitPoints.current + '.');
      setSpellActionMessage(parts.join(' '));
    } catch (cause) { setSpellActionError(cause instanceof Error ? cause.message : 'Não foi possível usar o recurso.'); }
    finally { setSpellActionBusy(false); }
  }

  async function recordRest(type: 'short' | 'long') {
    const hitDiceSpent = type === 'short'
      ? Object.entries(hitDiceSpend).flatMap(([die, count]) => Array.from({ length: Math.max(0, Number(count) || 0) }, () => Number(die)))
      : [];
    setSpellActionBusy(true); setSpellActionError(''); setSpellActionMessage('');
    try {
      const result = await apiRequest<{ rest: { type: string; hitPointsRecovered: number; hitDiceRolls: Array<{ die: number; roll: number; constitutionModifier: number; healing: number }>; slotsRecovered: Array<{ pool: string; level: number; count: number }>; resourcesRecovered: Array<{ id: string; count: number }> ; rulesReminder?: { message: string } } }>(
        '/characters/' + characterId + '/rest',
        { method: 'POST', body: jsonBody({ type, hitDiceSpent }) },
      );
      setHitDiceSpend({});
      setResourceSlotLevels({});
      await refreshDetail();
      setResourceSlotLevels({});
      const name = type === 'short' ? 'Descanso curto' : 'Descanso longo';
      const recovered = [
        result.rest.hitPointsRecovered > 0 ? result.rest.hitPointsRecovered + ' PV recuperados' : '',
        result.rest.hitDiceRolls.length ? result.rest.hitDiceRolls.length + ' dado(s) de vida gasto(s)' : '',
        result.rest.slotsRecovered.length ? result.rest.slotsRecovered.map((slot) => slot.count + ' espaço(s) de ' + slot.level + 'º').join(', ') + ' recuperado(s)' : '',
        result.rest.resourcesRecovered.length ? result.rest.resourcesRecovered.map((resource) => resource.count + ' uso(s) de ' + translateRuleTermPtBr(resource.id)).join(', ') + ' recuperado(s)' : '',
      ].filter(Boolean);
      setSpellActionMessage(name + ' concluído.' + (recovered.length ? ' ' + recovered.join(' · ') + '.' : '') + (result.rest.rulesReminder ? ' ' + result.rest.rulesReminder.message : ''));
    } catch (cause) { setSpellActionError(cause instanceof Error ? cause.message : 'Não foi possível registrar o descanso.'); }
    finally { setSpellActionBusy(false); }
  }

  function openLiveTable() {
    if (detail) onOpenSession(detail.character.campaignId);
  }

  async function quickRoll(reason: string, modifier: number | null) {
    if (!detail || modifier == null) return;
    const expression = '1d20' + (modifier >= 0 ? '+' + modifier : String(modifier));
    setRolling(true); setRollMessage(''); setRollMessageError(false);
    try {
      const result = await apiRequest<{ roll: CampaignRoll }>('/campaigns/' + character.campaignId + '/rolls', {
        method: 'POST',
        body: jsonBody({ expression, reason, visibility: 'public', characterId: character.id, mode: 'normal' }),
      });
      setRollMessage(reason + ': ' + result.roll.total + ' · ' + result.roll.expression);
    } catch (cause) {
      setRollMessage(cause instanceof Error ? cause.message : 'Não foi possível rolar.');
      setRollMessageError(true);
    } finally { setRolling(false); }
  }

  return <main className="sheet-page player-sheet">
    <div className="player-sheet__workspace">
      <aside className="player-sheet__rail" aria-label="Navegação principal">
        <div>
          <p className="player-sheet__rail-label">Ficha</p>
          <nav className="player-sheet__nav" aria-label="Seções da ficha">
            {tabs.map((item) => <button type="button" key={item.id} className={tab === item.id ? 'player-sheet__nav-item is-active' : 'player-sheet__nav-item'} aria-current={tab === item.id ? 'page' : undefined} onClick={() => onTab(item.id)}><span aria-hidden="true">{item.id === 'summary' ? '◈' : item.id === 'skills' ? '◎' : item.id === 'combat' ? '⚔' : item.id === 'spells' ? '✦' : '▤'}</span>{item.label === 'Resumo' ? 'Visão geral' : item.label}</button>)}
            <button type="button" className="player-sheet__nav-item" onClick={onOpenNotebook}><span aria-hidden="true">✎</span>Anotações</button>
          </nav>
        </div>
        <div className="player-sheet__rail-divider" aria-hidden="true" />
        <div>
          <p className="player-sheet__rail-label">Mesa</p>
          <button type="button" className="player-sheet__nav-item" onClick={onBack}><span aria-hidden="true">←</span>Campanhas</button>
        </div>
        <div className="player-sheet__rail-footer">
          <button type="button" className="player-sheet__rail-link" onClick={openLiveTable}>Ir para Mesa ao vivo</button>
          <span>{detail.character.campaignName}</span>
        </div>
      </aside>
      <section className="player-sheet__main" id="player-sheet-main">
        <nav className="player-sheet__mobile-nav" aria-label="Navegação da ficha">
          {tabs.map((item) => <button type="button" key={item.id} className={tab === item.id ? 'is-active' : ''} aria-current={tab === item.id ? 'page' : undefined} onClick={() => onTab(item.id)}><span aria-hidden="true">{item.id === 'summary' ? '◈' : item.id === 'skills' ? '◎' : item.id === 'combat' ? '⚔' : item.id === 'spells' ? '✦' : '▤'}</span><span>{item.id === 'summary' ? 'Geral' : item.id === 'skills' ? 'Perícias' : item.id === 'combat' ? 'Combate' : item.id === 'spells' ? 'Magias' : 'Itens'}</span></button>)}
          <button type="button" className="player-sheet__mobile-note" onClick={onOpenNotebook}><span aria-hidden="true">✎</span><span>Notas</span></button>
        </nav>
        <div className="player-sheet__mobile-actions" aria-label="Atalhos da ficha">
          <button type="button" className="button button-secondary" onClick={onBack}>← Campanhas</button>
          <button type="button" className="button button-secondary player-sheet__mobile-live-link" onClick={openLiveTable}>Mesa ao vivo</button>
        </div>{rollMessage && <div className={rollMessageError ? 'inline-alert is-error sheet-roll-message' : 'inline-alert is-success sheet-roll-message'} role={rollMessageError ? 'alert' : 'status'} aria-live="polite">{rolling ? 'Rolando…' : rollMessage}</div>}
    <header className="sheet-hero card">
      <div><p className="eyebrow">{character.campaignName} · Nível {character.level}</p><h1 className="serif">{character.name}</h1><p className="muted">{character.speciesName ? sentenceCasePtBr(character.speciesName) : 'Espécie pendente'} · {character.className ? sentenceCasePtBr(character.className) : 'Classe pendente'} · {character.backgroundName ? sentenceCasePtBr(character.backgroundName) : 'Antecedente pendente'}</p></div>
      <div className="sheet-hero-meta"><span className="small-status is-ready">{character.completed ? 'Ficha ativa' : 'Rascunho'}</span>{!character.completed && <button className="button button-secondary player-sheet__continue-draft" onClick={() => onContinueDraft(detail.creationData.abilityMethod === 'manual')}>Continuar criação</button>}</div>
    </header>
    <nav className="sheet-nav" aria-label="Seções da ficha">{tabs.map((item) => <button key={item.id} className={tab === item.id ? 'sheet-nav__item sheet-nav__item--active' : 'sheet-nav__item'} aria-current={tab === item.id ? 'page' : undefined} onClick={() => onTab(item.id)}>{item.label}</button>)}</nav>

    {tab === 'summary' && <div className="player-sheet__summary">
      <div className="vitals-strip player-sheet__vitals" aria-label="Resumo de combate da visão geral">
        <div className="vital-box player-sheet__health-vital">
          <span className="vital-label">Pontos de vida</span>
          <strong className="vital-value">{displayNumber(sheet.hitPoints.current)} <span>/ {displayNumber(sheet.hitPoints.maximum)}</span></strong>
          <div className="player-sheet__hp-meter" role="meter" aria-label="Pontos de vida" aria-valuemin={0} aria-valuemax={sheet.hitPoints.maximum ?? 0} aria-valuenow={sheet.hitPoints.current ?? 0}><span style={{ width: healthPercent + '%' }} /></div>
        </div>
        <Vital label="Classe de armadura" value={displayNumber(sheet.armorClass)} />
        <Vital label="Iniciativa" value={signed(sheet.initiative)} />
        <Vital label="Deslocamento" value={sheet.speed == null ? '—' : formatSpeedMeters(sheet.speed)} />
      </div>

      <section className="player-sheet__overview-section" aria-labelledby="player-sheet-abilities">
        <div className="player-sheet__section-head"><h2 id="player-sheet-abilities">Atributos</h2><small>Bônus de proficiência {signed(sheet.proficiencyBonus)}</small></div>
        <div className="abilities-row player-sheet__abilities">
          {abilities.map(({ key, label }) => <div className="ability-box" key={key}>
            <span className="ability-abbr">{label}</span>
            <span className="ability-mod">{signed(sheet.abilityModifiers[key])}</span>
            <span className="ability-score">{displayNumber(sheet.abilityScores[key])}</span>
            <button type="button" className="ability-roll-button" onClick={() => void quickRoll('Teste de ' + label, sheet.abilityModifiers[key])} disabled={rolling || sheet.abilityModifiers[key] == null} aria-label={'Rolar teste de ' + label}>Rolar d20</button>
          </div>)}
        </div>
      </section>

      <div className="player-sheet__overview-split">
        <section className="player-sheet__overview-section">
          <div className="player-sheet__section-head"><h2>Perícias em destaque</h2><small>Toque para rolar</small></div>
          <div className="player-sheet__flat-list">
            {sheet.skills.slice(0, 5).map((entry) => <div className="player-sheet__flat-row" key={entry.id}>
              <div><strong>{sentenceCasePtBr(entry.name)}</strong><small>{entry.expertise ? 'Especialidade' : entry.proficient ? 'Proficiente' : 'Sem proficiência'}</small></div>
              <button type="button" className="player-sheet__roll-chip" onClick={() => void quickRoll('Perícia: ' + entry.name, entry.modifier)} disabled={rolling || entry.modifier == null}>{signed(entry.modifier)} · d20</button>
            </div>)}
            {!sheet.skills.length && <p className="muted">Nenhuma perícia registrada.</p>}
          </div>
          {sheet.skills.length > 5 && <button type="button" className="button button-quiet player-sheet__section-link" onClick={() => onTab('skills')}>Ver todas as perícias</button>}
        </section>
        <section className="player-sheet__overview-section">
          <div className="player-sheet__section-head"><h2>Equipamento pronto</h2><button type="button" className="button button-quiet player-sheet__section-link" onClick={() => onTab('equipment')}>Ver tudo</button></div>
          <div className="player-sheet__flat-list">
            {sheet.equipment.slice(0, 4).map((item, index) => <div className="player-sheet__flat-row player-sheet__equipment-row" key={item.name + '-' + index}>
              <div><strong>{displayEquipmentName(item)}</strong>{displayEquipmentNotes(item) && <small>{displayEquipmentNotes(item)}</small>}</div><span>×{item.quantity}</span>
            </div>)}
            {!sheet.equipment.length && <p className="muted">Nenhum equipamento registrado.</p>}
          </div>
          <button type="button" className="button button-quiet player-sheet__section-link" onClick={onOpenNotebook}>Abrir caderno do personagem</button>
        </section>
      </div>
    </div>}
    {tab === 'summary' && describedFeatures.length > 0 && <section className="card rule-feature-card" aria-labelledby="rule-features-heading"><div className="section-heading"><div><p className="eyebrow">Referência rápida</p><h2 id="rule-features-heading" className="serif">Características e traços</h2></div></div><div className="rule-feature-list">{describedFeatures.map((feature) => <details className="rule-feature-entry" key={feature.id}><summary><span>{featureCategoryLabel(feature.category)}</span><strong>{sentenceCasePtBr(feature.name)}</strong>{feature.sourcePage && <small>p. {feature.sourcePage}</small>}</summary><div className="rule-feature-detail"><p>{sentenceCasePtBr(feature.summary)}</p>{feature.choiceSummary?.trim() && <p className="rule-feature-choice"><strong>Escolha:</strong> {sentenceCasePtBr(feature.choiceSummary)}</p>}</div></details>)}</div></section>}

    {tab === 'skills' && <div className="sheet-content-grid">
      <section className="card"><h2 className="panel-title">Atributos e modificadores</h2><div className="abilities-detail-grid">{abilities.map(({ key, label }) => <article className="stat-card" key={key}><span>{label}</span><strong>{displayNumber(sheet.abilityScores[key])}</strong><em>{signed(sheet.abilityModifiers[key])}</em></article>)}</div><p className="field-hint">Modificadores calculados a partir dos valores da ficha.</p></section>
      <StatList title="Salvaguardas" entries={sheet.savingThrows.map((entry) => ({ ...entry, name: translateProficiencyPtBr(entry.name) }))} rolling={rolling} onRoll={(entry) => void quickRoll('Salvaguarda de ' + entry.name, entry.modifier)} />
      <StatList title="Perícias" entries={sheet.skills} rolling={rolling} onRoll={(entry) => void quickRoll('Perícia: ' + entry.name, entry.modifier)} />
      {selectedOriginFeatTools.length > 0 && <section className="card"><h2 className="panel-title">Ferramentas de Habilidoso</h2><p>{selectedOriginFeatTools.map(sentenceCasePtBr).join(', ')}</p></section>}
    </div>}

    {tab === 'combat' && <div className="sheet-content-grid">
      <section className="card"><p className="eyebrow">Combate</p><h2 className="serif">Valores de combate</h2><div className="combat-resource-grid"><Vital label="PV temporários" value={displayNumber(sheet.hitPoints.temporary)} /><Vital label="Bônus de proficiência" value={signed(sheet.proficiencyBonus)} /></div><div className="calculation-note"><strong>Origem da CA</strong><p>{armorClassExplanation(sheet.armorClassBreakdown, sheet.abilityModifiers, sheet.armorClass)}</p><strong>Origem dos PV máximos</strong><p>Dado de vida d{classRule?.hitDie ?? '?'} e modificador de Constituição {signed(sheet.abilityModifiers.CON)} por nível, além de bônus registrados. PV atuais e temporários ficam sob controle do jogador.</p></div><form className="ac-override" onSubmit={(event) => { event.preventDefault(); void saveManualArmorClass(manualAcDraft); }}><label className="field"><span>CA manual (opcional)</span><input type="number" min="1" max="50" value={manualAcDraft} onChange={(event) => setManualAcDraft(event.target.value)} placeholder="Usar valor calculado" /></label><div className="action-group"><button className="button button-primary" type="submit" disabled={acSaving}>{acSaving ? 'Salvando…' : 'Salvar CA manual'}</button><button className="button button-secondary" type="button" onClick={() => { setManualAcDraft(''); void saveManualArmorClass(''); }} disabled={acSaving}>Usar cálculo automático</button></div>{acError && <p className="form-message is-error" role="alert">{acError}</p>}</form></section>
      <section className="card combat-state-card" aria-labelledby="combat-state-heading">
        <p className="eyebrow">Estado atual</p><h2 id="combat-state-heading" className="serif">PV, morte e condições</h2>
        <p className="field-hint">O dono da ficha e o mestre da campanha podem atualizar estes valores.</p>
        <form className="combat-vitals-form" onSubmit={saveCombatVitals}>
          <label className="field"><span>PV atuais</span><input aria-label="PV atuais" type="number" min="0" max={healthMaximum} step="1" value={currentHpDraft} onChange={(event) => setCurrentHpDraft(event.target.value)} disabled={!mayManageCharacter || combatStateSaving} /></label>
          <label className="field"><span>PV temporários</span><input aria-label="PV temporários" type="number" min="0" max="10000" step="1" value={temporaryHpDraft} onChange={(event) => setTemporaryHpDraft(event.target.value)} disabled={!mayManageCharacter || combatStateSaving} /></label>
          <label className="field"><span>Exaustão (0–6)</span><input aria-label="Exaustão" type="number" min="0" max="6" step="1" value={exhaustionDraft} onChange={(event) => setExhaustionDraft(event.target.value)} disabled={!mayManageCharacter || combatStateSaving} /></label>
          <button className="button button-primary" type="submit" disabled={!mayManageCharacter || combatStateSaving}>{combatStateSaving ? 'Salvando…' : 'Salvar estado'}</button>
        </form>
        {combatStateError && <p className="form-message is-error" role="alert">{combatStateError}</p>}
        {combatStateMessage && <p className="inline-alert is-success" role="status">{combatStateMessage}</p>}
        <section className="death-save-panel" aria-labelledby="death-save-heading">
          <div className="player-sheet__section-head"><h3 id="death-save-heading">Testes contra a morte</h3><small>{healthCurrent === 0 ? 'Personagem com 0 PV' : 'Disponível quando os PV chegarem a 0'}</small></div>
          {healthCurrent === 0 ? <>
            <button type="button" className="button button-primary" onClick={() => void rollDeathSave()} disabled={!mayManageCharacter || rolling || combatStateSaving || (playState?.deathSaves?.successes ?? 0) >= 3 || (playState?.deathSaves?.failures ?? 0) >= 3}>Rolar teste de morte</button>
            <div className="death-save-tracks">
              {(['successes', 'failures'] as const).map((field) => {
                const count = playState?.deathSaves?.[field] ?? 0;
                const label = field === 'successes' ? 'Sucessos' : 'Falhas';
                return <div className="death-save-track" key={field}>
                  <strong>{label} <span>{count}/3</span></strong>
                  <div className="death-save-marks" aria-label={label + ': ' + count + ' de 3'}>{Array.from({ length: 3 }, (_, index) => <span key={index} className={index < count ? 'is-marked' : ''} />)}</div>
                  <div className="action-group">
                    <button type="button" className="button button-secondary" onClick={() => changeDeathSave(field, -1)} disabled={!mayManageCharacter || combatStateSaving || count === 0} aria-label={'Remover uma ' + (field === 'successes' ? 'marca de sucesso' : 'marca de falha')}>−</button>
                    <button type="button" className="button button-secondary" onClick={() => changeDeathSave(field, 1)} disabled={!mayManageCharacter || combatStateSaving || count === 3 || playState?.deathSaves?.successes === 3 || playState?.deathSaves?.failures === 3} aria-label={'Adicionar uma ' + (field === 'successes' ? 'marca de sucesso' : 'marca de falha')}>+</button>
                  </div>
                </div>;
              })}
            </div>
            <p className="field-hint">{(playState?.deathSaves?.successes ?? 0) >= 3 ? 'Três sucessos: personagem estabilizado.' : (playState?.deathSaves?.failures ?? 0) >= 3 ? 'Três falhas: personagem morreu.' : 'Marque os sucessos e as falhas após cada teste de morte.'}</p>
            <button type="button" className="button button-quiet" onClick={() => void saveCombatState({ deathSaves: { successes: 0, failures: 0 } }, 'Marcadores de morte zerados.')} disabled={!mayManageCharacter || combatStateSaving || (!playState?.deathSaves?.successes && !playState?.deathSaves?.failures)}>Zerar marcadores</button>
          </> : <p className="field-hint">Os marcadores de morte são reiniciados quando os PV mudam de 0 para outro valor.</p>}
        </section>
        <section className="condition-panel" aria-labelledby="conditions-heading">
          <div className="player-sheet__section-head"><h3 id="conditions-heading">Condições</h3><small>{playState?.conditions?.length ?? 0} ativas</small></div>
          <div className="condition-grid">
            {conditionIds.map((condition) => <label className="condition-option" key={condition}>
              <input type="checkbox" checked={playState?.conditions?.includes(condition) ?? false} onChange={(event) => toggleCondition(condition, event.target.checked)} disabled={!mayManageCharacter || combatStateSaving} />
              <span>{conditionLabels[condition]}</span>
            </label>)}
          </div>
        </section>
      </section>
    </div>}

    {tab === 'spells' && <div className="spell-sheet-flow">
      <div className="spell-sheet-grid">
        <section className="spell-sheet-section player-sheet__overview-section">
          <div className="player-sheet__section-head"><h2>Magias conhecidas e preparadas</h2><div className="spell-preparation-heading"><small>{activeSpellEntries.length} registradas</small>{hasSpellPreparationEditor && <button type="button" className="button button-secondary spell-preparation-toggle" aria-expanded={spellPreparationEditorOpen} aria-controls="spell-preparation-editor" disabled={!spellPreparationAllowed || spellPreparationSaving} onClick={() => { setSpellPreparationDraft([...currentPreparedSpellIds]); setSpellPreparationError(''); setSpellPreparationMessage(''); setSpellPreparationEditorOpen((open) => !open); }}>{spellPreparationEditorOpen ? 'Fechar preparo' : 'Gerenciar preparo'}</button>}</div></div>
          {hasSpellPreparationEditor && !spellPreparationAllowed && <p className="spell-preparation-note">{spellPreparationAvailabilityMessage}</p>}
          {hasSpellPreparationEditor && spellPreparationMessage && <p className="inline-alert is-success spell-action-message" role="status">{spellPreparationMessage}</p>}
          {hasSpellPreparationEditor && spellPreparationEditorOpen && <form id="spell-preparation-editor" className="spell-preparation-editor" onSubmit={(event) => { event.preventDefault(); void savePreparedSpells(); }}>
            <p>{manualSpellPreparationMode ? 'Selecione até ' + classPreparedSpellCount + ' magia(s) permitidas pela classe.' : 'Selecione exatamente ' + classPreparedSpellCount + ' magia(s) da lista da classe. A troca segue a regra de preparo desta classe.'}</p>
            <label className="spell-preparation-search"><span>Filtrar magias</span><input type="search" value={spellPreparationFilter} onChange={(event) => setSpellPreparationFilter(event.target.value)} placeholder="Buscar por nome" /></label>
            <div className="spell-preparation-list" role="group" aria-label="Magias preparadas da classe">
              {preparedSpellOptions.filter((spell) => spell.name.toLocaleLowerCase('pt-BR').includes(spellPreparationFilter.trim().toLocaleLowerCase('pt-BR'))).map((spell) => {
                const checked = spellPreparationDraft.includes(spell.id);
                const allowed = allowedPreparedSpellIds.has(spell.id);
                return <label className="spell-preparation-option" key={spell.id}>
                  <input type="checkbox" checked={checked} disabled={spellPreparationSaving || (!checked && (!allowed || spellPreparationDraft.length >= classPreparedSpellCount))} onChange={(event) => {
                    setSpellPreparationError('');
                    setSpellPreparationDraft((current) => event.target.checked
                      ? current.includes(spell.id) || current.length >= classPreparedSpellCount ? current : [...current, spell.id]
                      : current.filter((id) => id !== spell.id));
                  }} />
                  <span><strong>{sentenceCasePtBr(spell.name)}</strong><small>{spell.level}º círculo · {sentenceCasePtBr(spell.school)}{!allowed ? ' · Incompatível com a regra atual; remova para substituir' : spell.ritual ? ' · Ritual' : ''}</small></span>
                </label>;
              })}
              {!preparedSpellOptions.length && <p className="spell-preparation-note">Não há magias de classe disponíveis para o nível atual.</p>}
            </div>
            <div className="spell-preparation-footer"><span>{spellPreparationDraft.length} / {classPreparedSpellCount} selecionadas</span>
              {spellPreparationError && <p className="form-message is-error" role="alert">{spellPreparationError}</p>}
              <div className="spell-preparation-actions"><button type="submit" className="button button-primary" disabled={spellPreparationSaving || !spellPreparationAllowed || (manualSpellPreparationMode ? spellPreparationDraft.length > classPreparedSpellCount : spellPreparationDraft.length !== classPreparedSpellCount) || !spellPreparationChangesDetected || (!manualSpellPreparationMode && (spellPreparationChangeCount < 1 || (spellPreparationChangesRemaining != null && spellPreparationChangeCount > spellPreparationChangesRemaining)))}>{spellPreparationSaving ? 'Salvando…' : 'Salvar magias preparadas'}</button><button type="button" className="button button-secondary" disabled={spellPreparationSaving} onClick={() => { setSpellPreparationEditorOpen(false); setSpellPreparationError(''); }}>Cancelar</button></div>
            </div>
          </form>}
          <p className="spell-flow__intro">Toque em conjurar para registrar a forma escolhida. A ficha gasta automaticamente o espaço ou uso selecionado; truques não gastam espaços.</p>
          {classRule?.id === 'wizard' && <p className="spell-rest-note">Rituais marcados no grimório do Mago podem ser conjurados sem preparo. É preciso ler o grimório; a versão Ritual leva 10 minutos a mais e não gasta espaço.</p>}
          {spellCatalogError && <p className="spell-catalog-warning" role="status"><strong>Catálogo indisponível.</strong> {spellCatalogError}</p>}
          {spellCatalog?.spells.some((spell) => spell.reviewNeeded?.length) && <p className="spell-catalog-warning" role="status">Alguns resumos de magia ainda estão em revisão. Confirme os detalhes com o mestre antes de usar.</p>}
          {spellActionError && <p className="inline-alert is-error spell-action-message" role="alert">{spellActionError}</p>}
          {spellActionMessage && <p className="inline-alert is-success spell-action-message" role="status" aria-live="polite">{spellActionMessage}</p>}
          <div className="spell-sheet-list">
            {activeSpellEntries.map((entry) => {
              const spell = entry.spell;
              const options = spellUseOptions(entry, spell, playState);
              const selectedValue = options.some((option) => option.value === castSelections[spell.id]) ? castSelections[spell.id] : options[0]?.value ?? '';
              const selected = options.find((option) => option.value === selectedValue);
              const detailParts = [
                spell.savingThrows?.length ? 'Salvaguarda: ' + spell.savingThrows.join(', ') : '',
                spell.attackTypes?.length ? 'Ataque: ' + spell.attackTypes.join(', ') : '',
                spell.damageDice?.length ? 'Dados de dano: ' + spell.damageDice.join(', ') : '',
                spell.damageTypes?.length ? 'Tipo de dano: ' + spell.damageTypes.join(', ') : '',
                spell.healingDice?.length ? 'Dados de cura: ' + spell.healingDice.join(', ') : '',
                spellAreaLabel(spell.area),
                spell.components ? 'Componentes: ' + [spell.components.verbal ? 'V' : '', spell.components.somatic ? 'S' : '', spell.components.material ? 'M' : ''].filter(Boolean).join(', ') : '',
                spell.components?.materialDescription ? 'Material: ' + spell.components.materialDescription + (spell.components.materialConsumed ? ' (consumido)' : '') : '',
              ].filter(Boolean);
              return <article className="spell-entry" key={spell.id}>
                <div className="spell-entry-head">
                  <div className="spell-entry-title"><strong>{sentenceCasePtBr(spell.name)}</strong><div className="spell-entry-meta"><span>{spell.level === 0 ? 'Truque' : spell.level + 'º círculo'}</span><span>{sentenceCasePtBr(spell.school)}</span><span className="spell-entry-access">{entry.cantrip ? 'Truque conhecido' : entry.prepared ? entry.inSpellbook ? 'Preparada · grimório' : 'Preparada/Conhecida' : entry.inSpellbook ? 'No grimório' : 'Concedida'}</span>{spell.castingTime && <span>{spell.castingTime}</span>}{spell.range && <span>{spell.range}</span>}{spell.concentration && <span>Concentração</span>}{spell.duration && <span>{spell.duration}</span>}</div></div>
                  <div className="spell-entry-actions">
                    {options.length > 0 && <select value={selectedValue} onChange={(event) => setCastSelections((previous) => ({ ...previous, [spell.id]: event.target.value }))} aria-label={'Forma de conjurar ' + spell.name}>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>}
                    <button type="button" className="button button-secondary" disabled={spellActionBusy || !selected || !mayManageCharacter} onClick={() => selected && void castSpell(spell, selected.value)}>{spellActionBusy ? 'Registrando…' : 'Conjurar'}</button>
                  </div>
                </div>
                {spell.combatSummary && <p className="spell-entry-summary">{spell.combatSummary}</p>}
                {spell.reviewNeeded?.length ? <span className="spell-review-flag">Resumo sinalizado para revisão</span> : null}
                {detailParts.length > 0 && <details className="spell-entry-details"><summary>Mais dados rápidos</summary><p>{detailParts.join(' · ')}{spell.ritual ? ' · Ritual' : ''}</p><small>Referência: p. {spell.sourcePage}</small></details>}
                {!options.length && <small className="spell-rest-note">{spellUnavailableMessage(entry, spell, playState)}</small>}
              </article>;
            })}
          </div>
          {!activeSpellEntries.length && <p className="muted">{detail.creationData.abilityMethod === 'manual' ? 'Ficha importada sem escolhas de magia registradas. Você pode usar este espaço para conferir recursos e descansos sem preencher escolhas automáticas.' : spellCatalogError ? 'Não foi possível abrir as magias desta ficha.' : 'Nenhuma magia foi escolhida ou concedida para esta ficha.'}</p>}
        </section>
        <section className="spell-sheet-section player-sheet__overview-section">
          <div className="player-sheet__section-head"><h2>Espaços e recursos</h2><small>Atualizados na ficha</small></div>
          <div className="spell-slot-list">
            {Object.entries(playState?.slots.normal ?? {}).map(([circle, slot]) => <div className="spell-slot-row" key={circle}><strong>{circle}º círculo</strong><span>{Math.max(0, slot.max - slot.expended)} / {slot.max} disponíveis</span></div>)}
            {playState?.slots.pact && <div className="spell-slot-row"><strong>Magia de pacto · {playState.slots.pact.level}º</strong><span>{Math.max(0, playState.slots.pact.max - playState.slots.pact.expended)} / {playState.slots.pact.max} disponíveis</span></div>}
            {!Object.keys(playState?.slots.normal ?? {}).length && !playState?.slots.pact && <p className="muted">Esta ficha não possui espaços de magia de classe registrados.</p>}
          </div>
          <div className="spell-resource-list">
            {characterResources.filter((resource) => playState?.uses?.[resource.id]).map((resource) => {
              const use = playState!.uses[resource.id];
              const effects = resource.effects ?? {};
              const typeChoices = effects.extraDamage && typeof effects.extraDamage === 'object' ? (effects.extraDamage as Record<string, unknown>).typeChoice as Record<string, unknown> | undefined : undefined;
              const isArcaneRecovery = Boolean(resource.effect?.totalSlotLevels);
              const maxTotal = Math.ceil(wizardClassLevel / 2);
              const chosenSlotLevels = reconcileRecoverySlotLevels(resourceSlotLevels[resource.id] ?? [], playState?.slots.normal ?? {}, maxTotal);
              const chosenTotal = chosenSlotLevels.reduce((sum, slotLevel) => sum + slotLevel, 0);
              const exhausted = use.expended >= use.max;
              return <div className={isArcaneRecovery ? 'spell-resource-row is-arcane-recovery' : 'spell-resource-row'} key={resource.id}>
                <div><strong>{translateRuleTermPtBr(resource.name ?? resource.id)}</strong><small>{Math.max(0, use.max - use.expended)} / {use.max} uso(s) disponível(is){resourceActionLabel(resource) ? ' · ' + resourceActionLabel(resource) : ''}{resource.sourcePage ? ' · p. ' + resource.sourcePage : ''}</small></div>
                <div className="spell-resource-controls">
                  {typeChoices && <select value={resourceChoiceValues[resource.id] ?? ''} onChange={(event) => setResourceChoiceValues((previous) => ({ ...previous, [resource.id]: event.target.value }))} aria-label={'Escolha a forma de ' + (resource.name ?? resource.id)}><option value="">Escolha a forma</option>{Object.keys(typeChoices).map((key) => <option key={key} value={key}>{translateRuleTermPtBr(key)}</option>)}</select>}
                  {effects.temporaryHitPoints && playState?.hitPoints.temporary ? <label className="spell-rest-note"><input type="checkbox" checked={replaceTemporaryHitPoints[resource.id] ?? false} onChange={(event) => setReplaceTemporaryHitPoints((previous) => ({ ...previous, [resource.id]: event.target.checked }))} /> Substituir PV temporários</label> : null}
                  {isArcaneRecovery && <div className="spell-slot-list" aria-label="Espaços para Recuperação Arcana">{Object.entries(playState?.slots.normal ?? {}).filter(([, slot]) => slot.expended > 0).map(([circle, slot]) => {
                    const slotLevel = Number(circle);
                    const selected = chosenSlotLevels.filter((level) => level === slotLevel).length;
                    const otherSelectedTotal = chosenTotal - selected * slotLevel;
                    const maxForCircle = Math.max(0, Math.min(slot.expended, Math.floor((maxTotal - otherSelectedTotal) / slotLevel)));
                    return <label className="spell-slot-row" key={circle}><span>Recuperar espaços de {circle}º · {slot.expended} gastos</span><select value={selected} aria-label={'Quantidade de espaços de ' + circle + 'º para recuperar'} onChange={(event) => setResourceSlotLevels((previous) => {
                      const current = reconcileRecoverySlotLevels(previous[resource.id] ?? [], playState?.slots.normal ?? {}, maxTotal);
                      const count = Number(event.target.value);
                      const next = current.filter((level) => level !== slotLevel);
                      return { ...previous, [resource.id]: [...next, ...Array.from({ length: count }, () => slotLevel)] };
                    })}>{Array.from({ length: Math.max(0, maxForCircle) + 1 }, (_, count) => <option value={count} key={count}>{count} espaço(s)</option>)}</select></label>;
                  })}<small className="spell-rest-note">Após descanso curto, recupere até {maxTotal} círculo(s) no total, contando repetições; limite de 5º círculo (Mago nível {wizardClassLevel}).</small></div>}
                  <button type="button" className="button button-quiet" disabled={spellActionBusy || exhausted || !mayManageCharacter || (isArcaneRecovery && (playState?.lastRestType !== 'short' || !chosenSlotLevels.length)) || Boolean(typeChoices && !resourceChoiceValues[resource.id]) || Boolean(effects.requiresNotKilledInstantly && playState?.hitPoints.current !== 0)} onClick={() => void applySheetResource(resource)}>Usar</button>
                </div>
              </div>;
            })}
            {!characterResources.some((resource) => playState?.uses?.[resource.id]) && <p className="muted">Nenhum uso limitado de recurso registrado.</p>}
          </div>
        </section>
      </div>
      <section className="spell-sheet-section player-sheet__overview-section">
        <div className="player-sheet__section-head"><h2>Descansos</h2><small>Os efeitos registrados atualizam PV e recursos</small></div>
        <p className="spell-rest-note">O PHB 2024 pede 1 hora para descanso curto e pelo menos 8 horas para o longo. O aplicativo aplica automaticamente os benefícios, mas a mesa precisa confirmar duração, interrupções e o intervalo de 16 horas entre descansos longos.</p>
        {spellActionError && <p className="inline-alert is-error spell-action-message" role="alert">{spellActionError}</p>}
        {spellActionMessage && <p className="inline-alert is-success spell-action-message" role="status" aria-live="polite">{spellActionMessage}</p>}
        {Object.entries(hitDiceByDie).length > 0 && <div className="spell-resource-list">{Object.entries(hitDiceByDie).map(([die, count]) => <label className="spell-resource-row" key={die}><span>d{die} disponíveis · {count}</span><select value={hitDiceSpend[die] ?? 0} onChange={(event) => setHitDiceSpend((previous) => ({ ...previous, [die]: Number(event.target.value) }))} aria-label={'Dados de vida d' + die + ' para gastar no descanso curto'}>{Array.from({ length: count + 1 }, (_, value) => <option value={value} key={value}>{value} para gastar</option>)}</select></label>)}</div>}
        <div className="spell-rest-controls">
          <button type="button" className="button button-secondary" disabled={spellActionBusy || !mayManageCharacter || (playState?.hitPoints.current ?? 0) < 1} onClick={() => void recordRest('short')}>Registrar descanso curto</button>
          <button type="button" className="button button-secondary" disabled={spellActionBusy || !mayManageCharacter || (playState?.hitPoints.current ?? 0) < 1} onClick={() => void recordRest('long')}>Registrar descanso longo</button>
        </div>
        {!mayManageCharacter && <p className="spell-rest-note">Somente o dono da ficha, o mestre da campanha ou um administrador pode registrar o descanso.</p>}
        {playState && playState.hitPoints.current < 1 && <p className="spell-rest-note">Os descansos exigem que o personagem comece com pelo menos 1 PV. O mestre pode ajustar os PV antes do registro.</p>}
      </section>
      <section className="spell-sheet-section player-sheet__overview-section">
        <div className="player-sheet__section-head"><h2>Anotações de conjuração</h2><small>Separadas do resumo da campanha</small></div>
        <p className="spell-rest-note">{sheet.spellNotes?.trim() || 'Nenhuma anotação de magia registrada.'}</p>
      </section>
    </div>}

    {tab === 'equipment' && <div className="sheet-content-grid"><section className="card"><p className="eyebrow">Inventário</p><h2 className="serif">Equipamento</h2>{sheet.equipment.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Item</th><th>Quantidade</th><th>Observações</th></tr></thead><tbody>{sheet.equipment.map((item, index) => <tr key={`${item.name}-${index}`}><td>{displayEquipmentName(item)}</td><td>{item.quantity}</td><td>{displayEquipmentNotes(item) || '—'}</td></tr>)}</tbody></table></div> : <div className="empty-card empty-card-compact"><p className="muted">Nenhum equipamento registrado.</p></div>}</section></div>}

      </section>
      {campaignDetail && <PlayerLiveTablePanel campaignId={character.campaignId} characterId={character.id} user={user} initialCampaign={campaignDetail} onRefreshCampaign={refreshCampaignAccess} />}
    </div>
  </main>;
}

function Vital({ label, value }: { label: string; value: string | number }) {
  return <div className="vital-box"><span className="vital-label">{label}</span><span className="vital-value">{value}</span></div>;
}

function StatList({ title, entries, onRoll, rolling }: { title: string; entries: StatEntry[]; onRoll?: (entry: StatEntry) => void; rolling?: boolean }) {
  return <section className="card"><h2 className="panel-title">{title}</h2>{entries.length ? <div className="stat-list">{entries.map((entry) => <div className="stat-row" key={entry.id}><div><strong>{sentenceCasePtBr(entry.name)}</strong><span className="muted">{entry.expertise ? 'Especialidade' : entry.proficient ? 'Proficiente' : 'Sem proficiência'}</span></div><b>{signed(entry.modifier)}</b>{onRoll && <button className="button button-quiet stat-roll-button" onClick={() => onRoll(entry)} disabled={rolling || entry.modifier == null}>Rolar</button>}</div>)}</div> : <p className="muted">Nenhum valor disponível.</p>}</section>;
}
