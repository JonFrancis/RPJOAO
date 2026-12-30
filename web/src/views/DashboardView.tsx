import { type FormEvent, useEffect, useState } from 'react';
import { apiRequest, jsonBody } from '../lib/api';
import { formatDate, formatDateTime } from '../lib/format';
import type { CampaignSummary, CharacterSummary, User } from '../lib/types';

interface DashboardViewProps {
  user: User;
  onOpenCharacter: (character: CharacterSummary) => void;
  onCreateCharacter: (campaignId?: string) => void;
  onOpenSession: (campaignId: string) => void;
}

export function DashboardView({
  user,
  onOpenCharacter,
  onCreateCharacter,
  onOpenSession,
}: DashboardViewProps) {
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [characters, setCharacters] = useState<CharacterSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [campaignName, setCampaignName] = useState('');
  const [campaignDescription, setCampaignDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  async function createCampaign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!campaignName.trim()) return;
    setCreating(true); setCreateError('');
    try {
      await apiRequest<void>('/campaigns', { method: 'POST', body: jsonBody({ name: campaignName.trim(), description: campaignDescription.trim() || undefined }) });
      setCampaignName(''); setCampaignDescription(''); await load();
    } catch (cause) { setCreateError(cause instanceof Error ? cause.message : 'Não foi possível criar a campanha.'); }
    finally { setCreating(false); }
  }

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [campaignRows, characterRows] = await Promise.all([
        apiRequest<{ campaigns: CampaignSummary[] }>('/campaigns'),
        apiRequest<{ characters: CharacterSummary[] }>('/characters'),
      ]);
      setCampaigns(campaignRows.campaigns);
      setCharacters(characterRows.characters);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível carregar suas campanhas.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const displayName = user.displayName || user.username;

  return (
    <main className="dashboard-page">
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
          <span className="role-chip">{user.role === 'GM' ? 'Mestre habilitado' : user.role === 'ADMIN' ? 'Administrador' : 'Jogador'}</span>
        </div>
      </section>

      {(user.role === 'GM' || user.role === 'ADMIN') && <form className="create-campaign-card card" onSubmit={createCampaign}><div><p className="eyebrow">Permissão global de mestre</p><h2 className="serif">Criar campanha</h2><p className="muted">Sua conta pode criar campanhas. O papel de mestre ou jogador é definido separadamente em cada mesa.</p></div><div className="form-row"><label className="field"><span>Nome da campanha</span><input value={campaignName} onChange={(event) => setCampaignName(event.target.value)} maxLength={120} required placeholder="Nome da sua mesa" /></label><label className="field"><span>Descrição (opcional)</span><input value={campaignDescription} onChange={(event) => setCampaignDescription(event.target.value)} maxLength={300} placeholder="Uma frase sobre a aventura" /></label><button className="button button-primary" type="submit" disabled={creating || !campaignName.trim()}>{creating ? 'Criando…' : 'Criar campanha'}</button></div>{createError && <p className="form-message is-error" role="alert">{createError}</p>}</form>}

      {error && (
        <div className="inline-alert is-error" role="alert">
          <span>{error}</span>
          <button className="button button-quiet" onClick={() => void load()}>Tentar novamente</button>
        </div>
      )}

      <section className="section-block" aria-labelledby="campaigns-heading">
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

      <section className="section-block" aria-labelledby="characters-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Fichas</p>
            <h2 id="characters-heading" className="serif">Seus personagens</h2>
          </div>
          <span className="count-pill">{loading ? '…' : characters.length}</span>
        </div>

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
                    <span>{character.className || 'Classe não definida'} · Nível {character.level}</span>
                  </div>
                  <span className={character.completed ? 'small-status is-ready' : 'small-status is-draft'}>
                    {character.completed ? 'Concluída' : 'Rascunho'}
                  </span>
                </div>
                <div className="character-card-details">
                  <span>{character.speciesName || 'Espécie pendente'}</span>
                  <span>{character.backgroundName || 'Antecedente pendente'}</span>
                  <span>{character.campaignName}</span>
                </div>
                <div className="character-card-footer">
                  <span className="muted">Atualizada em {formatDate(character.updatedAt)}</span>
                  <button className="button button-secondary" onClick={() => onOpenCharacter(character)}>
                    {character.completed ? 'Abrir ficha' : 'Continuar criação'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
