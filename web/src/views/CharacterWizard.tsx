import { useEffect, useMemo, useState } from 'react';
import { apiRequest, jsonBody } from '../lib/api';
import type { AbilityKey, AbilityRollSet, CampaignSummary, CharacterDetail, CharacterSummary, CreationData, CreatedCharacter, RulesOptions } from '../lib/types';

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
type Step = 0 | 1 | 2 | 3;
type BoostMode = 'two-one' | 'three-one';
interface Props { campaignId?: string; characterId?: string; onCancel: () => void; onDone: (id: string) => void }

function blank(): Record<AbilityKey, number | null> { return { STR: null, DEX: null, CON: null, INT: null, WIS: null, CHA: null }; }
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
function originLabel(rules: RulesOptions, id?: string) { return id ? rules.originFeats.find((item) => item.id === id)?.name : ''; }

export function CharacterWizard({ campaignId, characterId, onCancel, onDone }: Props) {
  const [rules, setRules] = useState<RulesOptions | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [campaign, setCampaign] = useState(campaignId ?? '');
  const [draftId, setDraftId] = useState(characterId ?? '');
  const [step, setStep] = useState<Step>(0);
  const [name, setName] = useState('');
  const [alignment, setAlignment] = useState('');
  const [classId, setClassId] = useState('');
  const [backgroundId, setBackgroundId] = useState('');
  const [speciesId, setSpeciesId] = useState('');
  const [method, setMethod] = useState('');
  const [values, setValues] = useState(blank);
  const [pointScores, setPointScores] = useState<Record<AbilityKey, number>>({ STR: 8, DEX: 8, CON: 8, INT: 8, WIS: 8, CHA: 8 });
  const [rollSet, setRollSet] = useState<AbilityRollSet | null>(null);
  const [boostMode, setBoostMode] = useState<BoostMode>('two-one');
  const [boosts, setBoosts] = useState<Array<AbilityKey | ''>>(['', '', '']);
  const [skills, setSkills] = useState<string[]>([]);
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
    let live = true;
    async function load() {
      setLoading(true);
      try {
        const [opts, camps] = await Promise.all([
          apiRequest<RulesOptions>('/rules/2024/character-options'),
          apiRequest<{ campaigns: CampaignSummary[] }>('/campaigns'),
        ]);
        if (!live) return;
        setRules(opts); setCampaigns(camps.campaigns);
        if (campaignId) setCampaign(campaignId);
        if (characterId) {
          const detail = await apiRequest<CharacterDetail>(`/characters/${characterId}`);
          if (!live) return;
          setDraftId(detail.character.id); setCampaign(detail.character.campaignId); setName(detail.character.name);
          setClassId(detail.creationData.classId ?? ''); setBackgroundId(detail.creationData.backgroundId ?? '');
          setSpeciesId(detail.creationData.speciesId ?? ''); setMethod(detail.creationData.abilityMethod ?? '');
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
          if (detail.abilityRollSet) {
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
            const slots: Array<AbilityKey | ''> = [];
            abilities.forEach(({ key }) => { for (let i = 0; i < Number(origin[key] ?? 0); i += 1) slots.push(key); });
            setBoostMode(slots.length === 2 ? 'two-one' : 'three-one');
            setBoosts([slots[0] ?? '', slots[1] ?? '', slots[2] ?? '']);
          }
          setStep(detail.character.completed ? 3 : 0);
        }
      } catch (cause) { if (live) setError(cause instanceof Error ? cause.message : 'Não foi possível carregar a criação.'); }
      finally { if (live) setLoading(false); }
    }
    void load(); return () => { live = false; };
  }, [campaignId, characterId]);

  const cls = useMemo(() => rules?.classes.find((item) => item.id === classId), [rules, classId]);
  const background = useMemo(() => rules?.backgrounds.find((item) => item.id === backgroundId), [rules, backgroundId]);
  const species = useMemo(() => rules?.species.find((item) => item.id === speciesId), [rules, speciesId]);
  const useRolls = rollMethod(method);
  const usePoints = pointMethod(method);
  const originBoosts = boostMap(boosts, boostMode);
  const spend = abilities.reduce((sum, item) => sum + (costs[pointScores[item.key]] ?? 99), 0);

  function data(): CreationData {
    const assigned: Partial<Record<AbilityKey, number>> = {};
    abilities.forEach(({ key }) => {
      const value = usePoints ? pointScores[key] : useRolls ? values[key] === null ? undefined : rollSet?.groups[values[key] as number]?.total : values[key] ?? undefined;
      if (typeof value === 'number') assigned[key] = value;
    });
    return {
      rulesVersion: rules?.rulesVersion ?? '2024', abilityMethod: method, abilityRollSetId: rollSet?.id,
      abilityAssignments: assigned, classId: classId || undefined, backgroundId: backgroundId || undefined,
      speciesId: speciesId || undefined, alignment: alignment || undefined, languageIds: languages,
      skillIds: Array.from(new Set([...(background?.skillProficiencies ?? []), ...skills])), classSkillIds: skills,
      equipmentChoices: gear, classChoices: choices, abilityIncreases: originBoosts,
      armorId: armorId || undefined, shieldEquipped,
    };
  }

  async function save(completed = false) {
    if (!campaign) throw new Error('Escolha uma campanha.');
    if (!name.trim()) throw new Error('Informe o nome do personagem.');
    const creationData = data();
    if (!draftId) {
      const created = await apiRequest<CreatedCharacter | CharacterSummary>('/characters', {
        method: 'POST', body: jsonBody({ campaignId: campaign, name: name.trim(), level: 1, creationData }),
      });
      const id = idOf(created);
      if (!id) throw new Error('O servidor não retornou o identificador da ficha.');
      setDraftId(id); return id;
    }
    await apiRequest<void>(`/characters/${draftId}`, { method: 'PATCH', body: jsonBody({ name: name.trim(), creationData, completed }) });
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
    if (step === 0 && (!classId || !backgroundId || !speciesId)) { setError('Escolha uma classe, um antecedente e uma espécie.'); return; }
    if (step === 1) {
      if (useRolls && !rollSet) { setError('Gere os resultados antes de continuar.'); return; }
      if (!usePoints && abilities.some(({ key }) => values[key] === null)) { setError('Distribua um valor para cada atributo.'); return; }
      if (usePoints && spend > 27) { setError('A prévia ultrapassou os 27 pontos.'); return; }
      const count = boostMode === 'two-one' ? 2 : 3;
      if (background?.abilityOptions.length && (boosts.slice(0, count).some((key) => !key) || new Set(boosts.slice(0, count)).size !== count)) { setError('Escolha as melhorias do antecedente.'); return; }
    }
    if (step === 3 && !alignment) { setError('Escolha um alinhamento para concluir a ficha.'); return; }
    if (step === 2) {
      const requiredLanguageCount = background?.languageChoice?.count ?? 2;
      if (languages.length !== requiredLanguageCount) { setError('Escolha exatamente ' + requiredLanguageCount + ' idiomas além dos idiomas fixos da espécie.'); return; }
      const fixed = new Set(background?.skillProficiencies ?? []);
      if (skills.filter((id) => !fixed.has(id)).length !== (cls?.skillChoice.count ?? 0)) { setError(`Escolha ${cls?.skillChoice.count ?? 0} perícias da classe.`); return; }
      if ([...(cls?.equipmentChoices.map((group) => `class:${group.id}`) ?? []), ...(background?.equipmentChoices.map((group) => `background:${group.id}`) ?? [])].some((key) => !gear[key])) { setError('Complete as escolhas de equipamento.'); return; }
      if ((cls?.levelOneChoices ?? []).some((choice) => (choices[choice.id] ?? []).length < Math.max(1, choice.count ?? 1))) { setError('Complete as escolhas de classe de nível 1.'); return; }
    }
    setBusy(true);
    try {
      if (step === 3) { const id = await save(true); onDone(id); }
      else { await save(false); setStep((step + 1) as Step); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível salvar esta etapa.'); }
    finally { setBusy(false); }
  }

  async function generateRolls() {
    setError(''); setNotice('');
    if (!draftId) { setError('Salve o rascunho antes de gerar os atributos.'); return; }
    setBusy(true);
    try {
      const result = await apiRequest<{ abilityRollSet: AbilityRollSet }>('/characters/ability-rolls', { method: 'POST', body: jsonBody({ characterId: draftId, method: '4d6-drop-lowest' }) });
      setRollSet(result.abilityRollSet); setValues(blank()); setNotice('Os seis resultados foram salvos neste rascunho.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível gerar a rolagem.'); }
    finally { setBusy(false); }
  }

  function toggleSkill(id: string) {
    if (background?.skillProficiencies.includes(id)) return;
    const count = cls?.skillChoice.count ?? 0;
    setSkills((previous) => {
      const selected = previous.filter((value) => !background?.skillProficiencies.includes(value));
      if (selected.includes(id)) return previous.filter((value) => value !== id);
      if (selected.length >= count) return previous;
      return [...previous, id];
    });
  }

  const gearGroups = [
    ...(cls?.equipmentChoices ?? []).map((group) => ({ group, key: `class:${group.id}` })),
    ...(background?.equipmentChoices ?? []).map((group) => ({ group, key: `background:${group.id}` })),
  ];
  const languageChoiceCount = background?.languageChoice?.count ?? 2;
  const allowedLanguageIds = background?.languageChoice?.options
    ?? rules?.languages.filter((item) => item.common === true && item.id !== 'common').map((item) => item.id) ?? [];
  const selectableLanguages = rules?.languages.filter((item) =>
    allowedLanguageIds.includes(item.id) && item.common === true && item.id !== 'common'
    && !(species?.languages ?? []).includes(item.id)) ?? [];
  const selectedCampaignName = campaigns.find((item) => item.id === campaign)?.name ?? 'Campanha';
  const steps = ['Identidade', 'Atributos', 'Escolhas', 'Revisão'];

  if (loading) return <div className="loading-card">Preparando a criação…</div>;
  if (!rules) return <section className="card error-state"><h2 className="serif">Opções indisponíveis</h2><p className="muted">{error || 'Tente novamente.'}</p><button className="button button-secondary" onClick={onCancel}>Voltar</button></section>;

  return <main className="wizard-page">
    <div className="page-toolbar"><button className="back-link" onClick={onCancel}>← Voltar</button><button className="button button-secondary" onClick={() => void saveDraft()} disabled={busy}>Salvar rascunho</button></div>
    <section className="wizard-intro card"><div><p className="eyebrow">Ficha de nível 1 · Livro do Jogador 2024</p><h1 className="serif">{characterId ? 'Continue sua ficha' : 'Crie seu personagem'}</h1><p className="muted">Escolhas estruturadas com validação do servidor.</p></div><span className="rules-badge">Regras {rules.rulesVersion}</span></section>
    <nav className="wizard-progress" aria-label="Etapas da criação">{steps.map((label, index) => <div className={index === step ? 'wizard-step is-active' : index < step ? 'wizard-step is-done' : 'wizard-step'} key={label}><span className="wizard-step-number">{index < step ? '✓' : index + 1}</span><span>{label}</span></div>)}</nav>
    {error && <div className="inline-alert is-error" role="alert">{error}</div>}{notice && <div className="inline-alert is-success" role="status">{notice}</div>}
    <section className="wizard-card card">
      {step === 0 && <>
        <div className="wizard-section-heading"><div><p className="eyebrow">Etapa 1</p><h2 className="serif">Identidade e origem</h2></div><p className="source-note">Conteúdo breve · páginas de referência</p></div>
        <div className="wizard-fields-grid">
          <label className="field"><span>Campanha</span><select value={campaign} onChange={(event) => setCampaign(event.target.value)}><option value="">Escolha uma campanha</option>{campaigns.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="field"><span>Nome do personagem</span><input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Ex.: Lyra Voss" /></label>
          <label className="field"><span>Classe</span><select value={classId} onChange={(event) => { setClassId(event.target.value); setSkills([]); setChoices({}); setGear({}); }}><option value="">Selecione uma classe</option>{rules.classes.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select>{cls && <small>{cls.hitDie} · p. {cls.sourcePage}</small>}</label>
          <label className="field"><span>Antecedente</span><select value={backgroundId} onChange={(event) => { setBackgroundId(event.target.value); setBoosts(['', '', '']); setLanguages([]); }}><option value="">Selecione um antecedente</option>{rules.backgrounds.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select>{background && <small>p. {background.sourcePage}</small>}</label>
          <label className="field"><span>Espécie</span><select value={speciesId} onChange={(event) => setSpeciesId(event.target.value)}><option value="">Selecione uma espécie</option>{rules.species.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select>{species && <small>{species.size} · {species.speed} m · p. {species.sourcePage}</small>}</label>
        </div>
        {cls && <div className="wizard-info-grid"><article className="info-panel"><h3>Proficiências</h3><p><strong>Salvaguardas:</strong> {cls.savingThrowProficiencies.join(', ') || '—'}</p>{cls.armorProficiencies?.length ? <p><strong>Armaduras:</strong> {cls.armorProficiencies.join(', ')}</p> : null}{cls.weaponProficiencies?.length ? <p><strong>Armas:</strong> {cls.weaponProficiencies.join(', ')}</p> : null}{cls.toolProficiencies?.length ? <p><strong>Ferramentas:</strong> {cls.toolProficiencies.join(', ')}</p> : null}</article>{cls.levelOneFeatures?.length ? <article className="info-panel"><h3>Características de nível 1</h3><ul className="compact-list">{cls.levelOneFeatures.map((feature) => <li key={feature.id}><strong>{feature.name}</strong>{feature.summary && <span>{feature.summary}</span>}<small>p. {feature.sourcePage}</small></li>)}</ul></article> : null}</div>}
        {species?.traits.length ? <section className="feature-strip"><h3>Traços de {species.name}</h3><div className="feature-list">{species.traits.map((trait) => <article key={trait.id}><strong>{trait.name}</strong>{trait.summary && <p>{trait.summary}</p>}<small>p. {trait.sourcePage}</small></article>)}</div></section> : null}
        {originLabel(rules, background?.originFeatId) && <p className="field-hint">Talento de origem: <strong>{originLabel(rules, background?.originFeatId)}</strong> · p. {rules.originFeats.find((item) => item.id === background?.originFeatId)?.sourcePage}</p>}
      </>}

      {step === 1 && <>
        <div className="wizard-section-heading"><div><p className="eyebrow">Etapa 2</p><h2 className="serif">Valores de atributo</h2></div><p className="source-note">Ajustes do antecedente ficam separados.</p></div>
        <div className="method-options">{rules.abilityScoreMethods.map((item) => <label className={method === item.id ? 'method-card is-selected' : 'method-card'} key={item.id}><input type="radio" name="ability-method" checked={method === item.id} onChange={() => { setMethod(item.id); setValues(blank()); }} /><span className="method-card-title">{item.name}</span>{item.summary && <span className="method-card-summary">{item.summary}</span>}<small>p. {item.sourcePage}</small></label>)}</div>
        {useRolls && <section className="ability-roll-panel"><div className="roll-panel-heading"><div><h3>4d6, descartando o menor</h3><p className="muted">O conjunto é salvo uma vez por rascunho.</p></div><button className="button button-secondary" onClick={() => void generateRolls()} disabled={busy || !draftId}>{busy ? 'Gerando…' : rollSet ? 'Carregar rolagem salva' : 'Gerar seis resultados'}</button></div>{rollSet && <div className="roll-results">{rollSet.groups.map((group, index) => <div className="roll-result" key={index}><span>{index + 1}</span><span>{group.dice.join(' · ')} <small>(descarta {group.discarded})</small></span><strong>{group.total}</strong></div>)}</div>}</section>}
        {usePoints && <div className={spend > 27 ? 'budget-pill is-over' : 'budget-pill'}>Compra de pontos · prévia {spend} / 27</div>}
        <div className="ability-editor">{abilities.map(({ key, label }) => {const used = new Set(abilities.filter((item) => item.key !== key).map((item) => values[item.key]).filter((value): value is number => value !== null));return <div className="ability-editor-row" key={key}><div className="ability-editor-label"><strong>{label}</strong><span>{key}</span></div>{usePoints ? <select value={pointScores[key]} onChange={(event) => setPointScores((prev) => ({ ...prev, [key]: Number(event.target.value) }))}>{Array.from({ length: 8 }, (_, ix) => ix + 8).map((score) => <option value={score} key={score}>{score} · {costs[score]} pts</option>)}</select> : <select value={values[key] ?? ''} onChange={(event) => setValues((prev) => ({ ...prev, [key]: event.target.value === '' ? null : Number(event.target.value) }))} disabled={useRolls && !rollSet}><option value="">Escolha um valor</option>{useRolls ? rollSet?.groups.map((group, index) => <option key={index} value={index} disabled={used.has(index)}>Resultado {index + 1}: {group.total}</option>) : arrayScores.map((score) => <option value={score} key={score} disabled={used.has(score)}>{score}</option>)}</select>}<span className="score-preview">{usePoints ? `Base ${pointScores[key]}` : values[key] === null ? 'Sem valor' : useRolls ? `Base ${rollSet?.groups[values[key] as number]?.total}` : `Base ${values[key]}`}{originBoosts[key] ? ` · +${originBoosts[key]} antecedente` : ''}</span></div>;})}</div>
        {background?.abilityOptions.length ? <section className="boost-panel"><div className="roll-panel-heading"><div><h3>Melhorias de atributo</h3><p className="muted">Escolha opções concedidas pelo antecedente.</p></div><select value={boostMode} onChange={(event) => { setBoostMode(event.target.value as BoostMode); setBoosts(['', '', '']); }}><option value="two-one">+2 e +1</option><option value="three-one">+1 em três</option></select></div><div className="boost-slots">{(boostMode === 'two-one' ? [0, 1] : [0, 1, 2]).map((ix) => <label className="field" key={ix}><span>{boostMode === 'two-one' ? ix === 0 ? '+2 em' : '+1 em' : `+1 em · opção ${ix + 1}`}</span><select value={boosts[ix]} onChange={(event) => setBoosts((prev) => prev.map((value, index) => index === ix ? event.target.value as AbilityKey | '' : value))}><option value="">Escolha</option>{background.abilityOptions.map((key) => <option key={key} value={key} disabled={boosts.some((value, index) => index !== ix && value === key)}>{abilities.find((item) => item.key === key)?.label ?? key}</option>)}</select></label>)}</div></section> : null}
      </>}

      {step === 2 && <>
        <div className="wizard-section-heading"><div><p className="eyebrow">Etapa 3</p><h2 className="serif">Proficiências e escolhas</h2></div><p className="source-note">Perícias, idiomas e equipamento inicial</p></div>
        <div className="wizard-info-grid"><section className="info-panel"><h3>Perícias</h3><p className="muted">Escolha {cls?.skillChoice.count ?? 0} da classe. As do antecedente são incluídas.</p><div className="choice-list">{(cls?.skillChoice.options ?? []).map((id) => {const skill = rules.skills.find((item) => item.id === id);const fixed = background?.skillProficiencies.includes(id) ?? false;return <label className={fixed ? 'choice-row is-locked' : 'choice-row'} key={id}><input type="checkbox" checked={fixed || skills.includes(id)} disabled={fixed} onChange={() => toggleSkill(id)} /><span>{skill?.name ?? id}</span>{fixed && <small>Antecedente</small>}</label>;})}</div><p className="field-hint">Selecionadas: {skills.filter((id) => !background?.skillProficiencies.includes(id)).length} / {cls?.skillChoice.count ?? 0}</p></section><section className="info-panel"><h3>Idiomas à escolha</h3><p className="muted"><strong>Fixos da espécie:</strong> {(species?.languages ?? []).map((id) => rules.languages.find((item) => item.id === id)?.name ?? id).join(', ') || 'nenhum'}</p><p className="field-hint">Escolha exatamente {languageChoiceCount} idiomas adicionais · selecionados: {languages.length} / {languageChoiceCount}</p><div className="choice-list choice-list-two">{selectableLanguages.map((item) => <label className="choice-row" key={item.id}><input type="checkbox" checked={languages.includes(item.id)} disabled={!languages.includes(item.id) && languages.length >= languageChoiceCount} onChange={() => setLanguages((prev) => prev.includes(item.id) ? prev.filter((id) => id !== item.id) : prev.length >= languageChoiceCount ? prev : [...prev, item.id])} /><span>{item.name}</span></label>)}</div></section></div>
        {gearGroups.length > 0 && <section className="info-panel choice-section"><h3>Equipamento inicial</h3><div className="wizard-info-grid">{gearGroups.map(({ group, key }) => <label className="field" key={key}><span>{group.label}</span><select value={gear[key] ?? ''} onChange={(event) => setGear((prev) => ({ ...prev, [key]: event.target.value }))}><option value="">Escolha uma opção</option>{group.items.map((item, ix) => <option key={ix} value={item}>{item}</option>)}</select></label>)}</div></section>}
        {rules.armors.length > 0 && <section className="info-panel choice-section"><h3>Armadura e escudo</h3><div className="wizard-info-grid"><label className="field"><span>Armadura equipada</span><select value={armorId} onChange={(event) => setArmorId(event.target.value)}><option value="">Sem armadura selecionada</option>{rules.armors.filter((item) => item.category.toLowerCase() !== 'shield').map((item) => <option value={item.id} key={item.id}>{item.name} · CA {item.baseAC}</option>)}</select><small>O servidor calcula CA com armadura, Destreza e demais bônus.</small></label><label className="choice-row"><input type="checkbox" checked={shieldEquipped} onChange={(event) => setShieldEquipped(event.target.checked)} /><span>Escudo equipado</span></label></div></section>}
        {cls?.levelOneChoices?.length ? <section className="info-panel choice-section"><h3>Escolhas da classe no nível 1</h3><div className="wizard-info-grid">{cls.levelOneChoices.map((choice) => <fieldset className="choice-fieldset" key={choice.id}><legend>{choice.label}</legend>{choice.options.map((option) => {const checked = (choices[choice.id] ?? []).includes(option.id);const single = (choice.count ?? 1) === 1;return <label className="choice-row" key={option.id}><input type={single ? 'radio' : 'checkbox'} name={`choice-${choice.id}`} checked={checked} onChange={(event) => setChoices((prev) => {const current = prev[choice.id] ?? [];if (!event.target.checked) return { ...prev, [choice.id]: current.filter((id) => id !== option.id) };if (current.includes(option.id) || current.length >= (choice.count ?? 1)) return prev;return { ...prev, [choice.id]: [...current, option.id] };})} /><span>{option.name}{option.summary && <small className="choice-summary">{option.summary}</small>}</span></label>;})}<small className="field-hint">Escolha {choice.count ?? 1} · p. {cls.sourcePage}</small></fieldset>)}</div></section> : null}
        {cls?.levelOneFeatures?.length ? <section className="feature-strip"><h3>Características de nível 1</h3><div className="feature-list">{cls.levelOneFeatures.map((feature) => <article key={feature.id}><strong>{feature.name}</strong>{feature.summary && <p>{feature.summary}</p>}<small>p. {feature.sourcePage}</small></article>)}</div></section> : null}
      </>}

      {step === 3 && <>
        <div className="wizard-section-heading"><div><p className="eyebrow">Etapa 4</p><h2 className="serif">Revise sua ficha</h2></div><p className="source-note">Campanha: {selectedCampaignName}</p></div>
        <div className="review-header"><h3 className="serif">{name}</h3><p>{cls?.name} · nível 1 · {species?.name}</p><p className="muted">{background?.name}</p></div>
        <div className="review-grid"><section className="info-panel"><h3>Alinhamento</h3><label className="field"><span>Escolha o alinhamento</span><select value={alignment} onChange={(event) => setAlignment(event.target.value)}><option value="">Selecione o alinhamento</option>{alignments.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select><small className="field-hint">Esta escolha é necessária para concluir a ficha.</small></label></section><section className="info-panel"><h3>Atributos-base</h3><div className="review-abilities">{abilities.map(({ key, label }) => <div className="review-ability" key={key}><span>{label}</span><strong>{usePoints ? pointScores[key] : values[key] === null ? '—' : useRolls ? rollSet?.groups[values[key] as number]?.total : values[key]}{originBoosts[key] ? ` +${originBoosts[key]}` : ''}</strong></div>)}</div></section><section className="info-panel"><h3>Perícias e idiomas</h3><p><strong>Perícias:</strong> {[...(background?.skillProficiencies ?? []), ...skills].map((id) => rules.skills.find((item) => item.id === id)?.name ?? id).join(', ') || '—'}</p><p><strong>Idiomas:</strong> {languages.map((id) => rules.languages.find((item) => item.id === id)?.name ?? id).join(', ') || '—'}</p><p><strong>Talento de origem:</strong> {originLabel(rules, background?.originFeatId) || '—'}</p></section><section className="info-panel"><h3>Proficiências</h3><p><strong>Salvaguardas:</strong> {cls?.savingThrowProficiencies.join(', ') || '—'}</p><p><strong>Armaduras:</strong> {cls?.armorProficiencies?.join(', ') || '—'}</p><p><strong>Armas:</strong> {cls?.weaponProficiencies?.join(', ') || '—'}</p><p><strong>Ferramentas:</strong> {cls?.toolProficiencies?.join(', ') || '—'}</p></section><section className="info-panel"><h3>Equipamento</h3><ul className="compact-list">{gearGroups.map(({ group, key }) => <li key={key}><strong>{group.label}</strong><span>{gear[key] || '—'}</span></li>)}</ul></section></div>
      </>}
      <div className="wizard-actions"><button className="button button-secondary" onClick={() => step === 0 ? onCancel() : setStep((step - 1) as Step)}>{step === 0 ? 'Cancelar' : 'Voltar'}</button><div className="action-group"><button className="button button-secondary" onClick={() => void saveDraft()} disabled={busy}>Salvar rascunho</button><button className="button button-primary" onClick={() => void next()} disabled={busy}>{busy ? 'Salvando…' : step === 3 ? 'Concluir ficha' : 'Salvar e continuar'}</button></div></div>
    </section>
  </main>;
}
