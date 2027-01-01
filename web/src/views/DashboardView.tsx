import { type FormEvent, useEffect, useRef, useState } from 'react';
import { apiRequest, jsonBody } from '../lib/api';
import { canLoadDashboardData } from '../lib/dashboard-load.mjs';
import { formatDate, formatDateTime, sentenceCasePtBr } from '../lib/format';
import type { CampaignSummary, CharacterSummary, SharedNotebookSummary, SystemSummary, User } from '../lib/types';
import './DashboardView.css';

interface DashboardViewProps {
  user: User;
  loadEnabled: boolean;
  onOpenCharacter: (character: CharacterSummary) => void;
  onCreateCharacter: (campaignId?: string) => void;
  onAddExistingCharacter: () => void;
  onOpenSession: (campaignId: string) => void;
  onOpenSharedNotebook: (entry: SharedNotebookSummary) => void;
}

export function DashboardView({
  user,
  loadEnabled,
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
  const dashboardSignal = useRef<AbortSignal | undefined>(undefined);

  async function loadSharedNotebooks(signal = dashboardSignal.current) {
    if (!canLoadDashboardData(loadEnabled, signal)) return;
    setSharedNotebookLoading(true);
    setSharedNotebookError('');
    try {
      const inbox = await apiRequest<{ notes: SharedNotebookSummary[] }>('/notes/shared', { signal });
      if (signal?.aborted) return;
      setSharedNotebooks(inbox.notes);
    } catch (cause) {
      if (!signal?.aborted) setSharedNotebookError(cause instanceof Error ? cause.message : 'Não foi possível carregar os cadernos compartilhados.');
    } finally {
      if (!signal?.aborted) setSharedNotebookLoading(false);
    }
  }

  async function load(signal = dashboardSignal.current) {
    if (!canLoadDashboardData(loadEnabled, signal)) return;
    setLoading(true);
    setError('');
    try {
      const [campaignRows, characterRows, systemRows] = await Promise.all([
        apiRequest<{ campaigns: CampaignSummary[] }>('/campaigns', { signal }),
        apiRequest<{ characters: CharacterSummary[] }>('/characters', { signal }),
        apiRequest<{ systems: SystemSummary[] }>('/systems', { signal }),
      ]);
      if (signal?.aborted) return;
      setCampaigns(campaignRows.campaigns);
      setCharacters(characterRows.characters);
      const enabledSystems = systemRows.systems.filter((system) => system.enabled);
      setSystems(enabledSystems);
      setSelectedSystemId((current) => enabledSystems.some((system) => system.id === current) ? current : '');
      await loadSharedNotebooks(signal);
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : 'Não foi possível carregar suas campanhas.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  async function createCampaign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!campaignName.trim() || !selectedSystemId) return;
    setCreating(true);
    setCreateError('');
    try {
      await apiRequest<void>('/campaigns', {
        method: 'POST',
        body: jsonBody({
          name: campaignName.trim(),
          description: campaignDescription.trim() || undefined,
          systemId: selectedSystemId,
          minimumAbilityScore: minimumAbilityScore ? Number(minimumAbilityScore) : null,
        }),
      });
      setCampaignName('');
      setCampaignDescription('');
      setMinimumAbilityScore('');
      await load();
    } catch (cause) {
      setCreateError(cause instanceof Error ? cause.message : 'Não foi possível criar a campanha.');
    } finally {
      setCreating(false);
    }
  }

  async function deleteDraft(character: CharacterSummary) {
    if (character.completed) return;
    const characterName = character.name || 'este rascunho';
    if (!window.confirm('Excluir ' + characterName + '? Esta ação não pode ser desfeita.')) return;
    setDeletingCharacterId(character.id);
    setDeleteError('');
    try {
      await apiRequest<void>('/characters/' + character.id, { method: 'DELETE' });
      await load();
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : 'Não foi possível excluir o rascunho.');
    } finally {
      setDeletingCharacterId('');
    }
  }

  useEffect(() => {
    if (!loadEnabled) return;
    const controller = new AbortController();
    dashboardSignal.current = controller.signal;
    void load(controller.signal);
    return () => {
      controller.abort();
      if (dashboardSignal.current === controller.signal) dashboardSignal.current = undefined;
    };
  }, [loadEnabled]);

  const displayName = user.displayName || user.username;
  const canCreateCampaign = user.role === 'GM' || user.role === 'ADMIN';
  const showSharedNotebooks = sharedNotebooks.length > 0 || Boolean(sharedNotebookError) || sharedNotebookLoading;
  const hasSide = canCreateCampaign || showSharedNotebooks;

  return (
    <div className="dashboard-page">
      <a className="skip" href="#dashboard-main">Pular para suas campanhas</a>
      <div className={'dash-workspace' + (hasSide ? '' : ' is-solo')}>
        <main className="dash-main" id="dashboard-main">
          <header className="page-header">
            <div>
              <p className="page-kicker">Sua mesa</p>
              <h1 className="page-title">Bem-vindo, {displayName}</h1>
              <p className="page-sub">Suas campanhas e personagens ficam reunidos aqui.</p>
            </div>
            <div className="header-actions">
              <button type="button" className="primary-btn" onClick={() => onCreateCharacter()}>
                Criar personagem
              </button>
              <button type="button" className="secondary-btn" onClick={onAddExistingCharacter}>
                Adicionar personagem existente
              </button>
            </div>
          </header>

          {error && (
            <div className="inline-alert is-error" role="alert">
              <span>{error}</span>
              <button type="button" className="alert-retry" onClick={() => void load()}>Tentar novamente</button>
            </div>
          )}

          <div className="dash-sections">
            <section className="section-block" aria-labelledby="campaigns-heading">
              <div className="section-head">
                <div>
                  <p className="section-kicker">Campanhas</p>
                  <h2 id="campaigns-heading">Suas mesas</h2>
                </div>
                <span className="count-pill num">{loading ? '…' : campaigns.length}</span>
              </div>

              {loading ? (
                <div className="loading-strip" role="status">
                  <span className="loading-dot" aria-hidden="true" />
                  <span>Carregando suas campanhas…</span>
                </div>
              ) : campaigns.length === 0 ? (
                <div className="state-panel">
                  <span className="state-mark" aria-hidden="true">✦</span>
                  <div>
                    <h3>Sua próxima aventura começa com um convite</h3>
                    <p>Quando o mestre adicionar seu usuário à campanha, ela aparecerá aqui.</p>
                  </div>
                </div>
              ) : (
                <div className="ledger-list">
                  {campaigns.map((campaign) => {
                    const isLive = Boolean(campaign.activeSession);
                    return (
                      <article className={'campaign-row' + (isLive ? ' is-live' : '')} key={campaign.id}>
                        <div className="campaign-main">
                          <div className="campaign-title-line">
                            <h3 className="campaign-name">{campaign.name}</h3>
                            <span className={'status-pill ' + (isLive ? 'status-pill--live' : 'status-pill--idle')}>
                              <span className="status-dot" aria-hidden="true" />
                              {isLive ? 'Sessão ativa' : 'Entre sessões'}
                            </span>
                            {campaign.activeSession && (
                              <span className="session-started num">
                                Iniciada em {formatDateTime(campaign.activeSession.startedAt)}
                              </span>
                            )}
                          </div>
                          <p className="campaign-desc">
                            {campaign.description || 'Uma campanha compartilhada com sua mesa.'}
                          </p>
                          <div className="meta-line">
                            <span>
                              Sistema: <strong>{campaign.systemName || 'Sistema não informado'}</strong>
                              {campaign.minimumAbilityScore ? ' · mínimo de atributo ' + campaign.minimumAbilityScore : ''}
                            </span>
                            <span>
                              {campaign.role === 'GM'
                                ? <strong>Mestre nesta campanha</strong>
                                : <>Jogador nesta campanha · Mestre: <strong>{campaign.master.displayName}</strong></>}
                            </span>
                            <span className="num">
                              {campaign.memberCount} {campaign.memberCount === 1 ? 'participante' : 'participantes'}
                            </span>
                          </div>
                        </div>
                        <div className="row-actions">
                          <button
                            type="button"
                            className={isLive ? 'live-btn' : 'secondary-btn'}
                            onClick={() => onOpenSession(campaign.id)}
                          >
                            Ver sessão
                          </button>
                          <button type="button" className="secondary-btn" onClick={() => onCreateCharacter(campaign.id)}>
                            Novo personagem
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="section-block" aria-labelledby="characters-heading">
              <div className="section-head">
                <div>
                  <p className="section-kicker">Fichas</p>
                  <h2 id="characters-heading">Seus personagens</h2>
                </div>
                <span className="count-pill num">{loading ? '…' : characters.length}</span>
              </div>

              {deleteError && <div className="inline-alert is-error" role="alert">{deleteError}</div>}
              {loading ? (
                <div className="loading-strip" role="status">
                  <span className="loading-dot" aria-hidden="true" />
                  <span>Carregando seus personagens…</span>
                </div>
              ) : characters.length === 0 ? (
                <div className="state-panel">
                  <div>
                    <h3>Nenhuma ficha ainda</h3>
                    <p>Crie uma ficha de nível 1 em uma das suas campanhas.</p>
                  </div>
                </div>
              ) : (
                <div className="ledger-list">
                  {characters.map((character) => {
                    const initial = character.name.trim().charAt(0).toUpperCase() || '✦';
                    const isDeleting = deletingCharacterId === character.id;
                    return (
                      <article className={'character-row' + (character.completed ? '' : ' is-draft')} key={character.id}>
                        <div className="char-monogram" aria-hidden="true">{initial}</div>
                        <div className="character-main">
                          <div className="character-title-line">
                            <h3 className="character-name">{character.name || 'Personagem sem nome'}</h3>
                            <span className={'status-pill ' + (character.completed ? 'status-pill--ready' : 'status-pill--draft')}>
                              {character.completed ? 'Concluída' : 'Rascunho'}
                            </span>
                            <span className="character-class num">
                              {character.className ? sentenceCasePtBr(character.className) : 'Classe não definida'} · Nível {character.level}
                            </span>
                          </div>
                          <div className="character-sub">
                            <span>{character.speciesName ? sentenceCasePtBr(character.speciesName) : 'Espécie pendente'}</span>
                            <span>{character.backgroundName ? sentenceCasePtBr(character.backgroundName) : 'Antecedente pendente'}</span>
                            <span>{character.campaignName}</span>
                            <span className="character-updated num">Atualizada em {formatDate(character.updatedAt)}</span>
                          </div>
                        </div>
                        <div className="row-actions">
                          <button type="button" className="secondary-btn" onClick={() => onOpenCharacter(character)}>
                            {character.completed ? 'Abrir ficha' : 'Continuar criação'}
                          </button>
                          {!character.completed && (
                            <button
                              type="button"
                              className="quiet-danger-btn"
                              onClick={() => void deleteDraft(character)}
                              disabled={isDeleting}
                            >
                              {isDeleting ? 'Excluindo…' : 'Excluir rascunho'}
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </main>

        {hasSide && (
          <aside className="dash-side" aria-label="Cadernos e criação de campanha">
            {showSharedNotebooks && (
              <section className="side-block" aria-labelledby="shared-notebooks-heading">
                <div className="section-head">
                  <div>
                    <p className="section-kicker">Compartilhados com você</p>
                    <h2 id="shared-notebooks-heading">Cadernos de personagem</h2>
                  </div>
                  <span className="count-pill num">
                    {sharedNotebookLoading && sharedNotebooks.length === 0 ? '…' : sharedNotebooks.length}
                  </span>
                </div>
                {sharedNotebookError && (
                  <div className="inline-alert is-error" role="alert">
                    <span>{sharedNotebookError}</span>
                    <button type="button" className="alert-retry" onClick={() => void loadSharedNotebooks()} disabled={sharedNotebookLoading}>
                      {sharedNotebookLoading ? 'Carregando…' : 'Tentar novamente'}
                    </button>
                  </div>
                )}
                {sharedNotebookLoading && sharedNotebooks.length === 0 ? (
                  <div className="loading-strip" role="status">
                    <span className="loading-dot" aria-hidden="true" />
                    <span>Carregando cadernos compartilhados…</span>
                  </div>
                ) : sharedNotebooks.length > 0 ? (
                  <div className="inbox-list">
                    {sharedNotebooks.map((entry) => (
                      <article
                        className="inbox-row"
                        key={entry.characterId + '-' + entry.scope + '-' + (entry.noteId || 'all') + '-' + entry.sharedAt}
                      >
                        <div className="inbox-copy">
                          <strong>{entry.title || entry.characterName}</strong>
                          <span>{entry.scope === 'page' ? 'Página de ' + entry.characterName : 'Caderno de ' + entry.characterName}</span>
                          <small>{entry.campaignName} · Compartilhado por {entry.ownerDisplayName}</small>
                        </div>
                        <button type="button" className="secondary-btn" onClick={() => onOpenSharedNotebook(entry)}>
                          Abrir caderno
                        </button>
                      </article>
                    ))}
                  </div>
                ) : !sharedNotebookError ? (
                  <p className="side-muted">Nenhum caderno foi compartilhado com você.</p>
                ) : null}
              </section>
            )}

            {showSharedNotebooks && canCreateCampaign && <div className="side-divider" aria-hidden="true" />}

            {canCreateCampaign && (
              <section className="side-block" aria-labelledby="create-campaign-heading">
                <div className="section-head">
                  <div>
                    <p className="section-kicker">Permissão global de mestre</p>
                    <h2 id="create-campaign-heading">Criar campanha</h2>
                  </div>
                </div>
                <p className="create-intro">
                  Sua conta pode criar campanhas. O papel de mestre ou jogador é definido separadamente em cada mesa.
                </p>
                <form className="create-form" onSubmit={createCampaign}>
                  <div className="field">
                    <label htmlFor="input-campaign-name">Nome da campanha</label>
                    <input
                      id="input-campaign-name"
                      name="name"
                      type="text"
                      maxLength={120}
                      required
                      placeholder="Nome da sua mesa"
                      value={campaignName}
                      onChange={(event) => setCampaignName(event.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="input-campaign-desc">Descrição (opcional)</label>
                    <input
                      id="input-campaign-desc"
                      name="description"
                      type="text"
                      maxLength={300}
                      placeholder="Uma frase sobre a aventura"
                      value={campaignDescription}
                      onChange={(event) => setCampaignDescription(event.target.value)}
                    />
                  </div>
                  <div className="field-pair">
                    <div className="field">
                      <label htmlFor="select-system">Sistema de regras</label>
                      <select
                        id="select-system"
                        name="systemId"
                        required
                        value={selectedSystemId}
                        onChange={(event) => setSelectedSystemId(event.target.value)}
                        disabled={systems.length === 0}
                      >
                        <option value="" disabled>Escolha um sistema</option>
                        {systems.map((system) => <option key={system.id} value={system.id}>{system.name}</option>)}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="select-min-score">Atributo mínimo (opcional)</label>
                      <select
                        id="select-min-score"
                        name="minimumAbilityScore"
                        value={minimumAbilityScore}
                        onChange={(event) => setMinimumAbilityScore(event.target.value)}
                      >
                        <option value="">Sem mínimo</option>
                        {Array.from({ length: 16 }, (_, index) => index + 3).map((score) => (
                          <option key={score} value={score}>{score}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <button type="submit" className="primary-btn" disabled={creating || !campaignName.trim() || !selectedSystemId}>
                    {creating ? 'Criando…' : 'Criar campanha'}
                  </button>
                  {createError && <p className="form-message is-error" role="alert">{createError}</p>}
                  {systems.length === 0 && <p className="form-message is-error" role="alert">Nenhum sistema de regras está disponível.</p>}
                </form>
              </section>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
