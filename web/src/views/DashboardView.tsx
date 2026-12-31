import { type FormEvent, useEffect, useState } from 'react';
import { apiRequest, jsonBody } from '../lib/api';
import { formatDate, formatDateTime, sentenceCasePtBr } from '../lib/format';
import type { CampaignSummary, CharacterSummary, SharedNotebookSummary, SystemSummary, User } from '../lib/types';

interface DashboardViewProps {
  user: User;
  onOpenCharacter: (character: CharacterSummary) => void;
  onCreateCharacter: (campaignId?: string) => void;
  onAddExistingCharacter: () => void;
  onOpenSession: (campaignId: string) => void;
  onOpenSharedNotebook: (entry: SharedNotebookSummary) => void;
}

export function DashboardView({
  user,
  onOpenCharacter,
  onCreateCharacter,
  onAddExistingCharacter,
  onOpenSession,
  onOpenSharedNotebook,
}: DashboardViewProps) {
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [characters, setCharacters] = useState<CharacterSummary[]>([]);
  const [systems, setSystems] = useState<SystemSummary[]>([]);
  const [selectedSystemId, setSelectedSystemId] = useState('');
  const [sharedNotebooks, setSharedNotebooks] = useState<SharedNotebookSummary[]>([]);
  const [sharedNotebookError, setSharedNotebookError] = useState('');
  const [sharedNotebookLoading, setSharedNotebookLoading] = useState(false);
  const [deletingCharacterId, setDeletingCharacterId] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [campaignName, setCampaignName] = useState('');
  const [campaignDescription, setCampaignDescription] = useState('');
  const [minimumAbilityScore, setMinimumAbilityScore] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  async function createCampaign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!campaignName.trim()) return;
    setCreating(true); setCreateError('');
    try {
      await apiRequest<void>('/campaigns', { method: 'POST', body: jsonBody({ name: campaignName.trim(), description: campaignDescription.trim() || undefined, systemId: selectedSystemId, minimumAbilityScore: minimumAbilityScore ? Number(minimumAbilityScore) : null }) });
      setCampaignName(''); setCampaignDescription(''); setMinimumAbilityScore(''); await load();
    } catch (cause) { setCreateError(cause instanceof Error ? cause.message : 'Não foi possível criar a campanha.'); }
    finally { setCreating(false); }
  }

  async function loadSharedNotebooks() {
    setSharedNotebookLoading(true);
    setSharedNotebookError('');
    try {
      const inbox = await apiRequest<{ notes: SharedNotebookSummary[] }>('/notes/shared');
      setSharedNotebooks(inbox.notes);
    } catch (cause) {
      setSharedNotebookError(cause instanceof Error ? cause.message : 'Não foi possível carregar os cadernos compartilhados.');
    } finally {
      setSharedNotebookLoading(false);
    }
  }

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [campaignRows, characterRows, systemRows] = await Promise.all([
        apiRequest<{ campaigns: CampaignSummary[] }>('/campaigns'),
        apiRequest<{ characters: CharacterSummary[] }>('/characters'),
        apiRequest<{ systems: SystemSummary[] }>('/systems'),
      ]);
      setCampaigns(campaignRows.campaigns);
      setCharacters(characterRows.characters);
      setSystems(systemRows.systems.filter((system) => system.enabled));
      setSelectedSystemId((current) => systemRows.systems.some((system) => system.enabled && system.id === current) ? current : '');
      await loadSharedNotebooks();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível carregar suas campanhas.');
    } finally {
      setLoading(false);
    }
  }

  async function deleteDraft(character: CharacterSummary) {
    if (character.completed) return;
    const characterName = character.name || 'este rascunho';
    if (!window.confirm('Excluir ' + characterName + '? Esta ação não pode ser desfeita.')) return;
    setDeletingCharacterId(character.id); setDeleteError('');
    try {
      await apiRequest<void>('/characters/' + character.id, { method: 'DELETE' });
      await load();
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : 'Não foi possível excluir o rascunho.');
    } finally { setDeletingCharacterId(''); }
  }

  useEffect(() => {
    void load();
  }, []);

  const displayName = user.displayName || user.username;

  return (
    <main className={sharedNotebooks.length > 0 || sharedNotebookError || sharedNotebookLoading ? 'dashboard-page has-shared-notebooks' : 'dashboard-page'}>
      <section className="dashboard-welcome card">
        <div>
          <p className="eyebrow">Sua mesa</p>
          <h1 className="serif">Bem-vindo, {displayName}</h1>
          <p className="muted">Suas campanhas e personagens ficam reunidos aqui.</p>
        </div>
        <div className="welcome-actions">
          <button className="button button-primary" onClick={() => onCreateCharacter()}>
            Criar personagem
          </button>
          <button className="button button-secondary" onClick={onAddExistingCharacter}>
            Adicionar personagem existente
          </button>
        </div>
      </section>

      {(user.role === 'GM' || user.role === 'ADMIN') && <form className="create-campaign-card card" onSubmit={createCampaign}><div><p className="eyebrow">Permissão global de mestre</p><h2 className="serif">Criar campanha</h2><p className="muted">Sua conta pode criar campanhas. O papel de mestre ou jogador é definido separadamente em cada mesa.</p></div><div className="form-row"><label className="field"><span>Nome da campanha</span><input value={campaignName} onChange={(event) => setCampaignName(event.target.value)} maxLength={120} required placeholder="Nome da sua mesa" /></label><label className="field"><span>Descrição (opcional)</span><input value={campaignDescription} onChange={(event) => setCampaignDescription(event.target.value)} maxLength={300} placeholder="Uma frase sobre a aventura" /></label><label className="field"><span>Sistema de regras</span><select value={selectedSystemId} onChange={(event) => setSelectedSystemId(event.target.value)} required disabled={systems.length === 0}><option value="" disabled>Escolha um sistema</option>{systems.map((system) => <option key={system.id} value={system.id}>{system.name}</option>)}</select></label><label className="field"><span>Atributo mínimo (opcional)</span><select value={minimumAbilityScore} onChange={(event) => setMinimumAbilityScore(event.target.value)}><option value="">Sem mínimo</option>{Array.from({ length: 16 }, (_, index) => index + 3).map((score) => <option key={score} value={score}>{score}</option>)}</select></label><button className="button button-primary" type="submit" disabled={creating || !campaignName.trim() || !selectedSystemId}>{creating ? 'Criando…' : 'Criar campanha'}</button></div>{createError && <p className="form-message is-error" role="alert">{createError}</p>}{systems.length === 0 && <p className="form-message is-error" role="alert">Nenhum sistema de regras está disponível.</p>}</form>}

      {error && (
        <div className="inline-alert is-error" role="alert">
          <span>{error}</span>
          <button className="button button-quiet" onClick={() => void load()}>Tentar novamente</button>
        </div>
      )}

      <section className="section-block dashboard-campaigns" aria-labelledby="campaigns-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Campanhas</p>
            <h2 id="campaigns-heading" className="serif">Suas mesas</h2>
          </div>
          <span className="count-pill">{loading ? '…' : campaigns.length}</span>
        </div>

        {loading ? (
          <div className="loading-card">Carregando suas campanhas…</div>
        ) : campaigns.length === 0 ? (
          <div className="empty-card card">
            <div className="empty-mark">✦</div>
            <h3 className="serif">Sua próxima aventura começa com um convite</h3>
            <p className="muted">Quando o mestre adicionar seu usuário à campanha, ela aparecerá aqui.</p>
          </div>
        ) : (
          <div className="campaign-grid">
            {campaigns.map((campaign) => (
              <article className="campaign-card card" key={campaign.id}>
                <div className="campaign-card-top">
                  <div className="campaign-icon" aria-hidden="true">✧</div>
                  <span className={campaign.activeSession ? 'status-pill' : 'status-pill status-pill-idle'}>
                    <span className="status-dot" />
                    {campaign.activeSession ? 'Sessão ativa' : 'Entre sessões'}
                  </span>
                </div>
                <h3 className="serif">{campaign.name}</h3>
                <p className="campaign-description">{campaign.description || 'Uma campanha compartilhada com sua mesa.'}</p>
                <div className="campaign-meta-row">
                  <span>Sistema: {campaign.systemName || 'Sistema não informado'}{campaign.minimumAbilityScore ? ' · mínimo de atributo ' + campaign.minimumAbilityScore : ''}</span>
                  <span>{campaign.role === 'GM' ? 'Mestre nesta campanha' : `Jogador nesta campanha · Mestre: ${campaign.master.displayName}`}</span>
                  <span>{campaign.memberCount} participantes</span>
                </div>
                {campaign.activeSession && (
                  <p className="last-session">Iniciada em {formatDateTime(campaign.activeSession.startedAt)}</p>
                )}
                <div className="card-actions">
                  <button className="button button-secondary" onClick={() => onOpenSession(campaign.id)}>
                    Ver sessão
                  </button>
                  <button className="button button-primary" onClick={() => onCreateCharacter(campaign.id)}>
                    Novo personagem
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {(sharedNotebooks.length > 0 || sharedNotebookError || sharedNotebookLoading) && <section className="section-block shared-notebook-inbox dashboard-shared-notes" aria-labelledby="shared-notebooks-heading"><div className="section-heading"><div><p className="eyebrow">Compartilhados com você</p><h2 id="shared-notebooks-heading" className="serif">Cadernos de personagem</h2></div><span className="count-pill">{sharedNotebooks.length}</span></div>{sharedNotebookError && <div className="inline-alert is-error" role="alert"><span>{sharedNotebookError}</span><button className="button button-quiet" onClick={() => void loadSharedNotebooks()} disabled={sharedNotebookLoading}>{sharedNotebookLoading ? 'Carregando…' : 'Tentar novamente'}</button></div>}{sharedNotebookLoading && sharedNotebooks.length === 0 && <p className="muted">Carregando cadernos compartilhados…</p>}{sharedNotebooks.length > 0 && <div className="inbox-list">{sharedNotebooks.map((entry) => <article className="inbox-row" key={entry.characterId + '-' + entry.scope + '-' + (entry.noteId || 'all') + '-' + entry.sharedAt}><div><strong>{entry.title || entry.characterName}</strong><span>{entry.scope === 'page' ? 'Página de ' + entry.characterName : 'Caderno de ' + entry.characterName}</span><small>{entry.campaignName} · Compartilhado por {entry.ownerDisplayName}</small></div><button className="button button-secondary" onClick={() => onOpenSharedNotebook(entry)}>Abrir caderno</button></article>)}</div>}{!sharedNotebookError && !sharedNotebookLoading && sharedNotebooks.length === 0 && <p className="muted">Nenhum caderno foi compartilhado com você.</p>}</section>}

      <section className="section-block dashboard-characters" aria-labelledby="characters-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Fichas</p>
            <h2 id="characters-heading" className="serif">Seus personagens</h2>
          </div>
          <span className="count-pill">{loading ? '…' : characters.length}</span>
        </div>

        {deleteError && <div className="inline-alert is-error" role="alert">{deleteError}</div>}
        {!loading && characters.length === 0 ? (
          <div className="empty-card card empty-card-compact">
            <h3 className="serif">Nenhuma ficha ainda</h3>
            <p className="muted">Crie uma ficha de nível 1 em uma das suas campanhas.</p>
          </div>
        ) : (
          <div className="character-grid">
            {characters.map((character) => (
              <article className="character-card card" key={character.id}>
                <div className="character-card-head">
                  <div className="character-portrait" aria-hidden="true">{character.name.trim().charAt(0).toUpperCase() || '✦'}</div>
                  <div className="character-title-block">
                    <h3 className="serif">{character.name || 'Personagem sem nome'}</h3>
                    <span>{character.className ? sentenceCasePtBr(character.className) : 'Classe não definida'} · Nível {character.level}</span>
                  </div>
                  <span className={character.completed ? 'small-status is-ready' : 'small-status is-draft'}>
                    {character.completed ? 'Concluída' : 'Rascunho'}
                  </span>
                </div>
                <div className="character-card-details">
                  <span>{character.speciesName ? sentenceCasePtBr(character.speciesName) : 'Espécie pendente'}</span>
                  <span>{character.backgroundName ? sentenceCasePtBr(character.backgroundName) : 'Antecedente pendente'}</span>
                  <span>{character.campaignName}</span>
                </div>
                <div className="character-card-footer">
                  <span className="muted">Atualizada em {formatDate(character.updatedAt)}</span>
                  <div className="card-actions"><button className="button button-secondary" onClick={() => onOpenCharacter(character)}>
                    {character.completed ? 'Abrir ficha' : 'Continuar criação'}
                  </button>{!character.completed && <button className="button button-quiet" onClick={() => void deleteDraft(character)} disabled={deletingCharacterId === character.id}>{deletingCharacterId === character.id ? 'Excluindo…' : 'Excluir rascunho'}</button>}</div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
