import { useEffect, useState } from 'react';
import { apiRequest, jsonBody } from '../lib/api';
import { countLabel } from '../lib/format';
import type { AccountRole, AdminUserSummary, CampaignSummary } from '../lib/types';

interface Props { currentUserId: string; onBack: () => void; }

function accountRoleLabel(role: AccountRole) {
  if (role === 'ADMIN') return 'Administrador';
  if (role === 'GM') return 'Mestre · pode criar campanhas';
  return 'Jogador';
}

function accountRoleDescription(role: AccountRole) {
  if (role === 'ADMIN') return 'Gerencia contas e acompanha todas as campanhas.';
  if (role === 'GM') return 'Permissão global para criar campanhas. O papel em cada mesa é separado.';
  return 'Pode participar das campanhas em que for adicionado.';
}

export function AdminView({ currentUserId, onBack }: Props) {
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [roleDrafts, setRoleDrafts] = useState<Record<string, AccountRole>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    setLoading(true); setError('');
    try {
      const [userRows, campaignRows] = await Promise.all([
        apiRequest<{ users: AdminUserSummary[] }>('/admin/users'),
        apiRequest<{ campaigns: CampaignSummary[] }>('/admin/campaigns'),
      ]);
      setUsers(userRows.users); setCampaigns(campaignRows.campaigns);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar o painel.'); }
    finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  async function saveRole(user: AdminUserSummary) {
    const role = roleDrafts[user.id] ?? user.role;
    if (role === user.role) return;
    setBusyId(user.id); setError(''); setNotice('');
    try {
      await apiRequest<void>(`/admin/users/${user.id}/role`, { method: 'PATCH', body: jsonBody({ role }) });
      const name = user.displayName || user.username;
      setNotice(role === 'ADMIN'
        ? `${name} agora é administrador.`
        : role === 'GM'
          ? `${name} agora pode criar campanhas.`
          : `${name} agora tem acesso de jogador e não pode criar campanhas.`);
      setRoleDrafts((current) => {
        const next = { ...current };
        delete next[user.id];
        return next;
      });
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível alterar o papel.'); }
    finally { setBusyId(''); }
  }

  return <main className="admin-page">
    <div className="page-toolbar"><button className="back-link" onClick={onBack}>← Voltar para campanhas</button><button className="button button-secondary" onClick={() => void load()} disabled={loading}>Atualizar</button></div>
    <section className="dashboard-welcome card admin-page-hero"><div><p className="eyebrow">Administração global</p><h1 className="serif">Contas e campanhas</h1><p className="muted">Defina quem administra o portal, quem pode criar campanhas e quem participa como jogador.</p></div></section>
    {error && <div className="inline-alert is-error" role="alert">{error}</div>}{notice && <div className="inline-alert is-success" role="status">{notice}</div>}
    <section className="section-block admin-accounts-section"><div className="section-heading"><div><p className="eyebrow">Papel global da conta</p><h2 className="serif">Acessos de usuários</h2></div><span className="count-pill">{loading ? '…' : users.length}</span></div>
      <p className="muted admin-role-explanation">O papel global controla o acesso ao portal: Administrador gerencia contas, Mestre pode criar campanhas e Jogador participa das campanhas para as quais for convidado. O papel de Mestre ou Jogador dentro de cada campanha é independente e pode variar de uma mesa para outra.</p>
      {loading ? <div className="loading-card">Carregando usuários…</div> : <div className="admin-user-list">{users.map((user) => {
        const selectedRole = roleDrafts[user.id] ?? user.role;
        const isCurrentAdmin = user.id === currentUserId;
        return <article className="admin-user-row card" key={user.id}>
          <div className="character-portrait" aria-hidden="true">{(user.displayName || user.username).trim().charAt(0).toUpperCase() || '✦'}</div>
          <div className="admin-user-meta"><strong>{user.displayName || user.username}</strong><span className="muted">@{user.username}</span><small className="admin-role-description">{accountRoleDescription(user.role)}</small></div>
          <span className="role-chip">{accountRoleLabel(user.role)}</span>
          {isCurrentAdmin
            ? <span className="muted admin-current-account">Seu acesso de administrador não pode ser alterado aqui.</span>
            : <div className="admin-role-controls">
              <label className="sr-only" htmlFor={`role-${user.id}`}>Papel global de {user.displayName || user.username}</label>
              <select id={`role-${user.id}`} className="admin-role-select" value={selectedRole} onChange={(event) => setRoleDrafts((current) => ({ ...current, [user.id]: event.target.value as AccountRole }))} disabled={busyId === user.id}>
                <option value="PLAYER">Jogador · participa de campanhas</option>
                <option value="GM">Mestre · pode criar campanhas</option>
                <option value="ADMIN">Administrador · gerencia contas</option>
              </select>
              <button className="button button-secondary" onClick={() => void saveRole(user)} disabled={busyId === user.id || selectedRole === user.role}>{busyId === user.id ? 'Salvando…' : 'Salvar papel'}</button>
            </div>}
        </article>;
      })}</div>}
    </section>
    <section className="section-block admin-campaign-section"><div className="section-heading"><div><p className="eyebrow">Visão geral</p><h2 className="serif">Campanhas</h2></div><span className="count-pill">{loading ? '…' : campaigns.length}</span></div>
      <p className="muted admin-role-explanation">A equipe de cada campanha é gerenciada dentro da própria mesa; uma pessoa pode ser Mestre aqui e Jogador em outra campanha.</p>
      {loading ? <div className="loading-card">Carregando campanhas…</div> : campaigns.length ? <div className="campaign-grid admin-campaign-grid">{campaigns.map((campaign) => <article className="campaign-card card admin-campaign-card" key={campaign.id}><p className="eyebrow">Campanha</p><h3 className="serif">{campaign.name}</h3><p className="muted">Mestre responsável: {campaign.master.displayName}</p><div className="campaign-meta-row"><span>{countLabel(campaign.memberCount, 'participante', 'participantes')}</span><span>{countLabel(campaign.characterCount, 'personagem', 'personagens')}</span></div></article>)}</div> : <div className="empty-card card"><p className="muted">Nenhuma campanha criada ainda.</p></div>}
    </section>
  </main>;
}
