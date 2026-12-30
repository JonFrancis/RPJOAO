import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { apiRequest, jsonBody } from '../lib/api';
import { creatorLabel, formatDateTime, formatElapsed } from '../lib/format';
import type { CampaignDetail, CampaignMember, SessionHistoryResponse, SessionSummary, ShareSummary, User } from '../lib/types';

interface Props { campaignId: string; user: User; onBack: () => void; }

export function SessionView({ campaignId, user, onBack }: Props) {
  const [detail, setDetail] = useState<CampaignDetail | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [shares, setShares] = useState<ShareSummary[]>([]);
  const [now, setNow] = useState(Date.now());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [memberRoleBusyId, setMemberRoleBusyId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [username, setUsername] = useState('');
  const [eventKind, setEventKind] = useState<'note' | 'xp' | 'encounter'>('note');
  const [eventText, setEventText] = useState('');
  const [eventAmount, setEventAmount] = useState('');
  const [shareText, setShareText] = useState('');
  const [shareImage, setShareImage] = useState<File | null>(null);

  async function load() {
    setLoading(true); setError('');
    try {
      const [campaignData, sessionData, shareData] = await Promise.all([
        apiRequest<CampaignDetail>(`/campaigns/${campaignId}`),
        apiRequest<SessionHistoryResponse>(`/campaigns/${campaignId}/sessions`),
        apiRequest<{ shares: ShareSummary[] }>(`/campaigns/${campaignId}/shares`),
      ]);
      setDetail(campaignData); setSessions(sessionData.sessions); setShares(shareData.shares);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível carregar esta campanha.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, [campaignId]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const activeSession = useMemo(
    () => detail?.currentSession ?? sessions.find((item) => item.status.toLowerCase() === 'active') ?? null,
    [detail, sessions],
  );
  const canManage = user.role === 'ADMIN' || detail?.campaign.role === 'GM';

  async function perform(action: () => Promise<unknown>, message: string) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); await load(); setNotice(message); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível concluir a ação.'); }
    finally { setBusy(false); }
  }

  async function startSession() {
    await perform(
      () => apiRequest(`/campaigns/${campaignId}/sessions/start`, { method: 'POST' }),
      'Sessão iniciada.',
    );
  }

  async function endSession() {
    if (!activeSession) return;
    await perform(
      () => apiRequest(`/campaigns/${campaignId}/sessions/${activeSession.id}/end`, { method: 'POST' }),
      'Sessão encerrada.',
    );
  }

  async function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!username.trim()) return;
    await perform(
      () => apiRequest(`/campaigns/${campaignId}/members`, { method: 'POST', body: jsonBody({ username: username.trim() }) }),
      'Participante adicionado à campanha.',
    );
    setUsername('');
  }

  async function changeMemberRole(member: CampaignMember) {
    const role = member.role === 'GM' ? 'PLAYER' : 'GM';
    const name = member.displayName || member.username;
    setMemberRoleBusyId(member.id);
    try {
      await perform(
        () => apiRequest<void>(`/campaigns/${campaignId}/members/${member.id}/role`, { method: 'PATCH', body: jsonBody({ role }) }),
        `${name} agora é ${role === 'GM' ? 'mestre' : 'jogador'} nesta campanha.`,
      );
    } finally {
      setMemberRoleBusyId('');
    }
  }

  async function addEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeSession || !eventText.trim()) return;
    const payload: { kind: 'note' | 'xp' | 'encounter'; text: string; amount?: number } = {
      kind: eventKind,
      text: eventText.trim(),
    };
    if (eventKind === 'xp' && eventAmount) payload.amount = Number(eventAmount);
    await perform(
      () => apiRequest(`/campaigns/${campaignId}/sessions/${activeSession.id}/events`, { method: 'POST', body: jsonBody(payload) }),
      'Registro adicionado à linha do tempo.',
    );
    setEventText(''); setEventAmount('');
  }

  async function publishShare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!shareText.trim() && !shareImage) { setError('Escreva uma mensagem ou escolha uma imagem.'); return; }
    if (shareImage && !['image/png', 'image/jpeg', 'image/webp'].includes(shareImage.type)) {
      setError('Use uma imagem PNG, JPEG ou WebP.'); return;
    }
    if (shareImage && shareImage.size > 15 * 1024 * 1024) {
      setError('A imagem deve ter no máximo 15 MB.'); return;
    }
    const form = new FormData();
    form.set('text', shareText.trim());
    if (shareImage) form.set('image', shareImage);
    await perform(
      () => apiRequest(`/campaigns/${campaignId}/shares`, { method: 'POST', body: form }),
      'Conteúdo compartilhado com a campanha.',
    );
    setShareText(''); setShareImage(null);
    const fileInput = document.getElementById('share-image') as HTMLInputElement | null;
    if (fileInput) fileInput.value = '';
  }

  if (loading && !detail) return <div className="loading-card">Carregando sessão…</div>;
  if (!detail) return <section className="card error-state"><h2 className="serif">Campanha indisponível</h2><p className="muted">{error}</p><button className="button button-secondary" onClick={onBack}>Voltar</button></section>;

  const campaign = detail.campaign;
  const orderedSessions = [...sessions].sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());

  return <main className="session-page">
    <div className="page-toolbar"><button className="back-link" onClick={onBack}>← Voltar para campanhas</button><button className="button button-secondary" onClick={() => void load()} disabled={busy}>Atualizar</button></div>
    <section className="session-hero card"><div><p className="eyebrow">Campanha</p><h1 className="serif">{campaign.name}</h1><p className="muted">Mestre: {campaign.master.displayName} · {campaign.memberCount} participantes</p></div><span className={activeSession ? 'status-pill' : 'status-pill status-pill-idle'}><span className="status-dot" />{activeSession ? 'Sessão ativa' : 'Entre sessões'}</span></section>
    {error && <div className="inline-alert is-error" role="alert">{error}</div>}{notice && <div className="inline-alert is-success" role="status">{notice}</div>}

    <section className="card campaign-roster" aria-labelledby="campaign-roster-heading">
      <div className="section-heading"><div><p className="eyebrow">Equipe da campanha</p><h2 id="campaign-roster-heading" className="serif">Participantes e papéis</h2><p className="muted">O papel vale só para esta mesa. Uma pessoa pode ser mestre aqui e jogador em outra campanha.</p></div><span className="count-pill">{detail.members.length}</span></div>
      <div className="campaign-member-list">{detail.members.map((member) => {
        const isOwner = member.id === campaign.master.id;
        const isSelf = member.id === user.id;
        return <article className="campaign-member-row" key={member.id}>
          <div className="character-portrait" aria-hidden="true">{(member.displayName || member.username).trim().charAt(0).toUpperCase() || '✦'}</div>
          <div className="campaign-member-meta"><strong>{member.displayName || member.username}</strong><span className="muted">@{member.username}{isSelf ? ' · Você' : ''}</span></div>
          <span className="role-chip">{member.role === 'GM' ? 'Mestre nesta campanha' : 'Jogador nesta campanha'}</span>
          {isOwner
            ? <span className="campaign-member-note">Responsável pela campanha</span>
            : canManage && <button className="button button-secondary" onClick={() => void changeMemberRole(member)} disabled={busy || memberRoleBusyId === member.id} aria-label={`Tornar ${member.displayName || member.username} ${member.role === 'GM' ? 'jogador' : 'mestre'} nesta campanha`}>{memberRoleBusyId === member.id ? 'Salvando…' : member.role === 'GM' ? 'Tornar jogador nesta campanha' : 'Tornar mestre nesta campanha'}</button>}
        </article>;
      })}</div>
    </section>

    <div className="session-layout">
      <div className="column-stack">
        <section className="card session-clock-card"><p className="eyebrow">Sessão atual</p>{activeSession ? <><h2 className="serif">A mesa está em jogo</h2><div className="session-timer" aria-live="off">{formatElapsed(activeSession.startedAt, null, now)}</div><p className="muted">Iniciada em {formatDateTime(activeSession.startedAt)}</p></> : <><h2 className="serif">Nenhuma sessão ativa</h2><p className="muted">Quando o mestre iniciar a mesa, o cronômetro aparecerá aqui.</p></>}</section>
        <section className="card"><div className="section-heading"><div><p className="eyebrow">Histórico</p><h2 className="serif">Sessões anteriores</h2></div><span className="count-pill">{orderedSessions.length}</span></div>
          {orderedSessions.length === 0 ? <p className="muted">Ainda não há sessões registradas.</p> : <div className="timeline">{orderedSessions.map((session) => <article className="timeline-session" key={session.id}><div className="timeline-session-head"><strong>{formatDateTime(session.startedAt)}</strong><span>{session.endedAt ? formatElapsed(session.startedAt, session.endedAt) : 'Em andamento'}</span></div><p className="muted">{session.events.length} registros · {creatorLabel(session.createdBy)}</p>{session.events.length > 0 && <ul className="event-list">{session.events.map((item) => <li key={item.id}><span className={`event-kind event-${item.kind}`}>{item.kind === 'xp' ? 'XP' : item.kind === 'encounter' ? 'Encontro' : 'Nota'}</span><span>{item.text}{item.kind === 'xp' && item.amount ? ` · +${item.amount} XP` : ''}</span><small>{formatDateTime(item.createdAt)}</small></li>)}</ul>}</article>)}</div>}
        </section>
      </div>

      <div className="column-stack">
        <section className="card shared-feed"><div className="section-heading"><div><p className="eyebrow">Visível para a mesa</p><h2 className="serif">O mestre compartilhou</h2></div><span className="count-pill">{shares.length}</span></div>
          {shares.length === 0 ? <div className="empty-card empty-card-compact"><p className="muted">Quando o mestre compartilhar texto ou imagem, aparecerá aqui.</p></div> : <div className="share-list">{[...shares].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).map((share) => <article className="share-card" key={share.id}>{share.text && <p className="shared-context">{share.text}</p>}{share.imageUrl && <img className="share-image" src={share.imageUrl || `/api/shares/${share.id}/image`} alt="Imagem compartilhada pelo mestre" loading="lazy" />}{!share.imageUrl && <span className="visibility-tag">Texto da campanha</span>}<div className="shared-footer"><span>Por {creatorLabel(share.createdBy)}</span><span>{formatDateTime(share.createdAt)}</span></div></article>)}</div>}
        </section>
        {canManage && <section className="card gm-controls"><p className="eyebrow">Controles da mesa</p><h2 className="serif">Sessão e compartilhamentos</h2><div className="card-actions">{activeSession ? <button className="button button-danger" onClick={() => void endSession()} disabled={busy}>Encerrar sessão</button> : <button className="button button-primary" onClick={() => void startSession()} disabled={busy}>Iniciar sessão</button>}</div>
          <form className="gm-form" onSubmit={addMember}><h3>Adicionar participante</h3><label className="field"><span>Nome de usuário já cadastrado</span><input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="nome de usuário" /></label><button className="button button-secondary" type="submit" disabled={busy || !username.trim()}>Adicionar à campanha</button></form>
          <form className="gm-form" onSubmit={addEvent}><h3>Registrar evento</h3><div className="form-row"><label className="field"><span>Tipo</span><select value={eventKind} onChange={(event) => setEventKind(event.target.value as typeof eventKind)}><option value="note">Nota</option><option value="xp">XP</option><option value="encounter">Encontro</option></select></label>{eventKind === 'xp' && <label className="field"><span>Quantidade de XP</span><input type="number" min="0" value={eventAmount} onChange={(event) => setEventAmount(event.target.value)} /></label>}</div><label className="field"><span>Descrição</span><textarea value={eventText} onChange={(event) => setEventText(event.target.value)} rows={3} placeholder="Resumo curto para o histórico" /></label><button className="button button-secondary" type="submit" disabled={busy || !activeSession || !eventText.trim()}>Adicionar ao histórico</button>{!activeSession && <small>Inicie uma sessão para registrar eventos.</small>}</form>
          <form className="gm-form" onSubmit={publishShare}><h3>Compartilhar com a campanha</h3><label className="field"><span>Texto</span><textarea value={shareText} onChange={(event) => setShareText(event.target.value)} rows={4} placeholder="Uma mensagem ou descrição de cena" /></label><label className="field"><span>Imagem (opcional)</span><input id="share-image" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => setShareImage(event.target.files?.[0] ?? null)} /><small>PNG, JPEG ou WebP · até 15 MB</small></label><button className="button button-primary" type="submit" disabled={busy || (!shareText.trim() && !shareImage)}>Compartilhar</button></form>
        </section>}
      </div>
    </div>
  </main>;
}
