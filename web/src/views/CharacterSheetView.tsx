import { useEffect, useRef, useState } from 'react';
import { apiRequest, jsonBody } from '../lib/api';
import { formatDate } from '../lib/format';
import type { AbilityKey, ArmorClassBreakdown, CharacterDetail, PrivateNote, RulesOptions, StatEntry } from '../lib/types';

type SheetTab = 'summary' | 'skills' | 'combat' | 'spells' | 'equipment' | 'notes';
interface Props {
  characterId: string;
  tab: SheetTab;
  onTab: (tab: SheetTab) => void;
  onBack: () => void;
  onContinueDraft: () => void;
}

const tabs: Array<{ id: SheetTab; label: string }> = [
  { id: 'summary', label: 'Resumo' }, { id: 'skills', label: 'Atributos e perícias' },
  { id: 'combat', label: 'Combate' }, { id: 'spells', label: 'Magias' },
  { id: 'equipment', label: 'Equipamento' }, { id: 'notes', label: 'Anotações' },
];
const abilityLabels: Record<AbilityKey, string> = {
  STR: 'Força', DEX: 'Destreza', CON: 'Constituição',
  INT: 'Inteligência', WIS: 'Sabedoria', CHA: 'Carisma',
};
const abilities: Array<{ key: AbilityKey; label: string }> = (Object.keys(abilityLabels) as AbilityKey[]).map((key) => ({ key, label: abilityLabels[key] }));
function signed(value: number) { return value >= 0 ? `+${value}` : String(value); }
function armorClassExplanation(breakdown: ArmorClassBreakdown, modifiers: Record<AbilityKey, number>, armorClass: number) {
  if (breakdown.mode === 'manual') return 'Ajuste manual: CA ' + (breakdown.manualValue ?? armorClass) + '.';
  if (breakdown.mode === 'class-rule' && breakdown.abilityKeys?.length) {
    const parts = breakdown.abilityKeys.map((key) => abilityLabels[key] + ' ' + signed(breakdown.abilityModifiers?.[key] ?? modifiers[key]));
    return (breakdown.sourceLabel ?? 'Regra de classe') + ': base ' + (breakdown.armorBase ?? '?') + ' + ' + parts.join(' + ') + ' + escudo ' + signed(breakdown.shieldBonus) + '.';
  }
  return (breakdown.armorName || 'Base da classe') + (breakdown.armorBase != null ? ' (base ' + breakdown.armorBase + ')' : '') + ' + Destreza ' + signed(breakdown.dexModifier) + (breakdown.dexCap != null ? ' (limite +' + breakdown.dexCap + ')' : '') + ' + escudo ' + signed(breakdown.shieldBonus) + '.';
}

export function CharacterSheetView({ characterId, tab, onTab, onBack, onContinueDraft }: Props) {
  const [detail, setDetail] = useState<CharacterDetail | null>(null);
  const [rules, setRules] = useState<RulesOptions | null>(null);
  const [manualAcDraft, setManualAcDraft] = useState('');
  const [acSaving, setAcSaving] = useState(false);
  const [acError, setAcError] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [noteReady, setNoteReady] = useState(false);
  const [noteState, setNoteState] = useState<'loading' | 'saved' | 'saving' | 'error'>('loading');
  const [error, setError] = useState('');
  const [noteError, setNoteError] = useState('');
  const noteRef = useRef(note);

  useEffect(() => {
    let live = true;
    async function load() {
      setLoading(true); setError(''); setNoteReady(false); setNoteState('loading');
      try {
        const [character, privateNote, ruleData] = await Promise.all([
          apiRequest<CharacterDetail>(`/characters/${characterId}`),
          apiRequest<PrivateNote>(`/characters/${characterId}/private-note`),
          apiRequest<RulesOptions>('/rules/2024/character-options'),
        ]);
        if (!live) return;
        setDetail(character); setRules(ruleData); setManualAcDraft(character.creationData.manualArmorClass == null ? '' : String(character.creationData.manualArmorClass));
        setNote(privateNote.text ?? ''); noteRef.current = privateNote.text ?? '';
        setNoteReady(true); setNoteState('saved');
      } catch (cause) {
        if (live) setError(cause instanceof Error ? cause.message : 'Não foi possível abrir a ficha.');
      } finally { if (live) setLoading(false); }
    }
    void load(); return () => { live = false; };
  }, [characterId]);

  useEffect(() => {
    if (!noteReady) return;
    const snapshot = note;
    setNoteState('saving'); setNoteError('');
    const timeout = window.setTimeout(async () => {
      try {
        await apiRequest<void>(`/characters/${characterId}/private-note`, {
          method: 'PUT', body: jsonBody({ text: snapshot }),
        });
        if (noteRef.current === snapshot) setNoteState('saved');
      } catch (cause) {
        setNoteState('error');
        setNoteError(cause instanceof Error ? cause.message : 'Não foi possível salvar a anotação.');
      }
    }, 800);
    return () => window.clearTimeout(timeout);
  }, [characterId, note, noteReady]);

  if (loading) return <div className="loading-card">Abrindo a ficha…</div>;
  if (error || !detail) return <section className="card error-state"><h2 className="serif">Ficha indisponível</h2><p className="muted">{error}</p><button className="button button-secondary" onClick={onBack}>Voltar</button></section>;

  const { character, sheet } = detail;
  const classRule = rules?.classes.find((item) => item.id === detail.creationData.classId);
  async function saveManualArmorClass(value: string) {
    if (!detail) return;
    setAcError(''); setAcSaving(true);
    try {
      const nextData = { ...detail.creationData, manualArmorClass: value.trim() ? Number(value) : undefined };
      await apiRequest<void>(`/characters/${characterId}`, { method: 'PATCH', body: jsonBody({ creationData: nextData }) });
      const refreshed = await apiRequest<CharacterDetail>(`/characters/${characterId}`);
      setDetail(refreshed); setManualAcDraft(refreshed.creationData.manualArmorClass == null ? '' : String(refreshed.creationData.manualArmorClass));
    } catch (cause) { setAcError(cause instanceof Error ? cause.message : 'Não foi possível salvar a CA.'); }
    finally { setAcSaving(false); }
  }
  const notePanel = (
    <section className="card card--subtle" aria-labelledby="private-note-heading">
      <div className="panel-header"><h2 id="private-note-heading" className="panel-title">Anotação privada</h2><span className="visibility-tag">🔒 Visível só para você</span></div>
      <textarea className="private-note-box" aria-label="Anotação privada do jogador" value={note} onChange={(event) => { setNote(event.target.value); noteRef.current = event.target.value; }} placeholder="Escreva lembretes pessoais da sessão…" />
      <p className={noteState === 'error' ? 'private-note-hint is-error-text' : 'private-note-hint'}>
        {noteState === 'loading' ? 'Carregando…' : noteState === 'saving' ? 'Salvando…' : noteState === 'error' ? `Erro ao salvar: ${noteError}` : 'Salvo automaticamente · privado para você'}
      </p>
    </section>
  );

  return <main className="sheet-page">
    <div className="page-toolbar"><button className="back-link" onClick={onBack}>← Voltar para campanhas</button>{!character.completed && <button className="button button-primary" onClick={onContinueDraft}>Continuar criação</button>}</div>
    {!character.completed && <div className="inline-alert is-info">Esta ficha está salva como rascunho. Continue a criação para concluir os dados de nível 1.</div>}
    <header className="sheet-hero card">
      <div><p className="eyebrow">{character.campaignName}</p><h1 className="serif">{character.name}</h1><p className="muted">{character.speciesName || 'Espécie pendente'} · {character.backgroundName || 'Antecedente pendente'} · {character.className || 'Classe pendente'} · nível {character.level}</p></div>
      <div className="sheet-hero-meta"><span className="small-status is-ready">{character.completed ? 'Ficha ativa' : 'Rascunho'}</span><span className="muted">Atualizada em {formatDate(character.updatedAt)}</span></div>
    </header>
    <nav className="sheet-nav" aria-label="Seções da ficha">{tabs.map((item) => <button key={item.id} className={tab === item.id ? 'sheet-nav__item sheet-nav__item--active' : 'sheet-nav__item'} aria-current={tab === item.id ? 'page' : undefined} onClick={() => onTab(item.id)}>{item.label}</button>)}</nav>

    {tab === 'summary' && <div className="workspace-grid">
      <div className="column-stack">
        <section className="card"><div className="char-identity"><h2 className="char-name serif">{character.name}</h2><span className="char-class">{character.className || 'Classe pendente'} · Nível {character.level}</span></div>
          <div className="vitals-strip"><Vital label="PV" value={`${sheet.hitPoints.current} / ${sheet.hitPoints.maximum}`} /><Vital label="CA" value={sheet.armorClass} /><Vital label="Iniciativa" value={signed(sheet.initiative)} /><Vital label="Desloc." value={`${sheet.speed} m`} /><Vital label="Prof." value={signed(sheet.proficiencyBonus)} /></div>
          <p className="section-kicker">Atributos</p><div className="abilities-row">{abilities.map(({ key, label }) => <div className="ability-box" key={key}><span className="ability-abbr">{label}</span><span className="ability-mod">{signed(sheet.abilityModifiers[key])}</span><span className="ability-score">{sheet.abilityScores[key]}</span></div>)}</div>
          <div className="summary-traits"><div className="trait-item"><strong>Perícias proficientes</strong>{sheet.skills.filter((skill) => skill.proficient).map((skill) => skill.name).join(', ') || 'Nenhuma registrada'}</div><div className="trait-item"><strong>Equipamento pronto</strong>{sheet.equipment.slice(0, 3).map((item) => item.name).join(', ') || 'Nenhum item registrado'}</div></div>
        </section>
        {notePanel}
      </div>
      <section className="card card--subtle"><div className="shared-header"><div><p className="shared-kicker">Resumo da ficha</p><h2 className="shared-title serif">Pronto para a mesa</h2></div><span className="visibility-tag">Seu personagem</span></div><p className="shared-context">A ficha mantém seus atributos, perícias, recursos e equipamento em abas separadas. Os valores calculados aparecem na ficha e podem ser conferidos na seção de Combate.</p><div className="summary-links"><button className="button button-secondary" onClick={() => onTab('skills')}>Ver perícias</button><button className="button button-secondary" onClick={() => onTab('combat')}>Ver combate</button><button className="button button-secondary" onClick={() => onTab('spells')}>Ver magias</button></div></section>
    </div>}

    {tab === 'skills' && <div className="sheet-content-grid">
      <section className="card"><h2 className="panel-title">Atributos e modificadores</h2><div className="abilities-detail-grid">{abilities.map(({ key, label }) => <article className="stat-card" key={key}><span>{label}</span><strong>{sheet.abilityScores[key]}</strong><em>{signed(sheet.abilityModifiers[key])}</em></article>)}</div><p className="field-hint">Modificadores calculados a partir dos valores da ficha.</p></section>
      <StatList title="Salvaguardas" entries={sheet.savingThrows} />
      <StatList title="Perícias" entries={sheet.skills} />
    </div>}

    {tab === 'combat' && <div className="sheet-content-grid">
      <section className="card"><p className="eyebrow">Combate</p><h2 className="serif">Valores de combate</h2><div className="combat-stat-grid"><Vital label="Pontos de vida" value={`${sheet.hitPoints.current} / ${sheet.hitPoints.maximum}`} /><Vital label="Temporários" value={sheet.hitPoints.temporary} /><Vital label="Classe de Armadura" value={sheet.armorClass} /><Vital label="Iniciativa" value={signed(sheet.initiative)} /><Vital label="Deslocamento" value={`${sheet.speed} m`} /><Vital label="Bônus de proficiência" value={signed(sheet.proficiencyBonus)} /></div><div className="calculation-note"><strong>Origem da CA</strong><p>{armorClassExplanation(sheet.armorClassBreakdown, sheet.abilityModifiers, sheet.armorClass)}</p><strong>Origem dos PV máximos</strong><p>Dado de vida d${classRule?.hitDie ?? '?'} e modificador de Constituição ${signed(sheet.abilityModifiers.CON)} por nível, além de bônus registrados. PV atuais e temporários ficam sob controle do jogador.</p></div><form className="ac-override" onSubmit={(event) => { event.preventDefault(); void saveManualArmorClass(manualAcDraft); }}><label className="field"><span>CA manual (opcional)</span><input type="number" min="1" max="50" value={manualAcDraft} onChange={(event) => setManualAcDraft(event.target.value)} placeholder="Usar valor calculado" /></label><div className="action-group"><button className="button button-primary" type="submit" disabled={acSaving}>{acSaving ? 'Salvando…' : 'Salvar CA manual'}</button><button className="button button-secondary" type="button" onClick={() => { setManualAcDraft(''); void saveManualArmorClass(''); }} disabled={acSaving}>Usar cálculo automático</button></div>{acError && <p className="form-message is-error" role="alert">{acError}</p>}</form></section>
    </div>}

    {tab === 'spells' && <div className="sheet-content-grid"><section className="card"><p className="eyebrow">Magias</p><h2 className="serif">Anotações de conjuração</h2><p className="muted">A ficha acompanha suas escolhas e observações; a busca completa de magias fica para uma fase futura.</p><div className="spell-notes">{sheet.spellNotes?.trim() || 'Nenhuma anotação de magia registrada.'}</div><div className="info-panel info-panel-inline"><strong>Referência da ficha</strong><p>Use os campos de conjuração e espaços de magia apresentados pelo mestre para acompanhar seus recursos durante a sessão.</p></div></section></div>}

    {tab === 'equipment' && <div className="sheet-content-grid"><section className="card"><p className="eyebrow">Inventário</p><h2 className="serif">Equipamento</h2>{sheet.equipment.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Item</th><th>Quantidade</th><th>Observações</th></tr></thead><tbody>{sheet.equipment.map((item, index) => <tr key={`${item.name}-${index}`}><td>{item.name}</td><td>{item.quantity}</td><td>{item.notes || '—'}</td></tr>)}</tbody></table></div> : <div className="empty-card empty-card-compact"><p className="muted">Nenhum equipamento registrado.</p></div>}</section></div>}

    {tab === 'notes' && <div className="sheet-content-grid">{notePanel}</div>}
  </main>;
}

function Vital({ label, value }: { label: string; value: string | number }) {
  return <div className="vital-box"><span className="vital-label">{label}</span><span className="vital-value">{value}</span></div>;
}

function StatList({ title, entries }: { title: string; entries: StatEntry[] }) {
  return <section className="card"><h2 className="panel-title">{title}</h2>{entries.length ? <div className="stat-list">{entries.map((entry) => <div className="stat-row" key={entry.id}><div><strong>{entry.name}</strong><span className="muted">{entry.expertise ? 'Especialidade' : entry.proficient ? 'Proficiente' : 'Sem proficiência'}</span></div><b>{signed(entry.modifier)}</b></div>)}</div> : <p className="muted">Nenhum valor disponível.</p>}</section>;
}
