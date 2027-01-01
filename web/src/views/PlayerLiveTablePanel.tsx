import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, apiRequest, jsonBody } from '../lib/api';
import { creatorLabel, formatDateTime, formatElapsed } from '../lib/format';
import type { CampaignDetail, CampaignRoll, SessionEvent, SessionSummary, ShareSummary, User } from '../lib/types';

type LiveView = 'stage' | 'history';

interface Props {
  campaignId: string;
  characterId: string;
  user: User;
  initialCampaign: CampaignDetail;
  onRefreshCampaign: () => Promise<CampaignDetail | null>;
}

function activeSessionFor(campaign: CampaignDetail): SessionSummary | null {
  return campaign.currentSession ?? campaign.sessionHistory.find((item) => item.status.toLowerCase() === 'active') ?? null;
}

function sessionEvents(campaign: CampaignDetail): SessionEvent[] {
  const sessions = [...campaign.sessionHistory];
  if (campaign.currentSession && !sessions.some((item) => item.id === campaign.currentSession?.id)) {
    sessions.unshift(campaign.currentSession);
  }
  return sessions
    .flatMap((session) => session.events)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 10);
}

export function PlayerLiveTablePanel({ campaignId, characterId, user, initialCampaign, onRefreshCampaign }: Props) {
  const [campaign, setCampaign] = useState(initialCampaign);
  const [rolls, setRolls] = useState<CampaignRoll[]>([]);
  const [view, setView] = useState<LiveView>('stage');
  const [feedStatus, setFeedStatus] = useState('Conectando às rolagens…');
  const [loadError, setLoadError] = useState('');
  const [rollError, setRollError] = useState('');
  const [rollNotice, setRollNotice] = useState('');
  const [rolling, setRolling] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [selectedShareId, setSelectedShareId] = useState<string | null>(initialCampaign.shares[0]?.id ?? null);
  const [lightboxShare, setLightboxShare] = useState<ShareSummary | null>(null);
  const [accessRefreshing, setAccessRefreshing] = useState(false);
  const [accessUnavailable, setAccessUnavailable] = useState(false);
  const campaignGeneration = useRef(0);
  const campaignRequestSequence = useRef(0);
  const rollRequestSequence = useRef(0);
  const accessRefreshSequence = useRef(0);
  const refreshCampaignRef = useRef(onRefreshCampaign);
  refreshCampaignRef.current = onRefreshCampaign;
  const canManage = campaign.campaign.role === 'GM';
  const canManageRef = useRef(canManage);
  canManageRef.current = canManage;

  useEffect(() => {
    const generation = ++campaignGeneration.current;
    campaignRequestSequence.current += 1;
    rollRequestSequence.current += 1;
    setCampaign(initialCampaign);
    setRolls([]);
    setSelectedShareId(initialCampaign.shares[0]?.id ?? null);
    setAccessRefreshing(false);
    setAccessUnavailable(false);
    return () => {
      if (campaignGeneration.current === generation) campaignGeneration.current += 1;
      campaignRequestSequence.current += 1;
      rollRequestSequence.current += 1;
      accessRefreshSequence.current += 1;
    };
  }, [campaignId]);

  useEffect(() => {
    setCampaign(initialCampaign);
    const mayManage = initialCampaign.campaign.role === 'GM';
    if (!mayManage) setRolls((current) => current.filter((roll) => roll.visibility === 'public'));
    setSelectedShareId((current) => initialCampaign.shares.some((share) => share.id === current) ? current : initialCampaign.shares[0]?.id ?? null);
  }, [initialCampaign]);

  async function refreshAccess() {
    const generation = campaignGeneration.current;
    const sequence = ++accessRefreshSequence.current;
    campaignRequestSequence.current += 1;
    rollRequestSequence.current += 1;
    setAccessRefreshing(true);
    setAccessUnavailable(true);
    setRolls([]);
    setRolling(false);
    setRollError('');
    setRollNotice('');
    setLightboxShare(null);
    setSelectedShareId(null);
    setLoadError('');
    setFeedStatus('Atualizando acesso à campanha…');
    try {
      const refreshed = await refreshCampaignRef.current();
      if (generation !== campaignGeneration.current || sequence !== accessRefreshSequence.current) return;
      if (!refreshed) {
        setAccessRefreshing(false);
        setLoadError('A campanha não está mais disponível para esta conta.');
        setFeedStatus('Acesso à campanha indisponível');
        return;
      }
      setCampaign(refreshed);
      setSelectedShareId(refreshed.shares[0]?.id ?? null);
      setLoadError('');
      setAccessUnavailable(false);
      setAccessRefreshing(false);
      setFeedStatus('Reconectando às rolagens…');
    } catch (cause) {
      if (generation !== campaignGeneration.current || sequence !== accessRefreshSequence.current) return;
      setAccessRefreshing(false);
      setAccessUnavailable(true);
      setLoadError(cause instanceof Error ? cause.message : 'Não foi possível atualizar o acesso à campanha.');
      setFeedStatus(cause instanceof ApiError && (cause.status === 403 || cause.status === 404)
        ? 'Acesso à campanha indisponível'
        : 'Aguardando atualização do acesso');
    }
  }

  useEffect(() => {
    if (accessRefreshing || accessUnavailable || campaign.campaign.id !== campaignId) return;
    const generation = campaignGeneration.current;
    let live = true;
    const isCurrent = () => live && generation === campaignGeneration.current;
    async function loadRolls() {
      const sequence = ++rollRequestSequence.current;
      try {
        const result = await apiRequest<{ rolls: CampaignRoll[] }>('/campaigns/' + campaignId + '/rolls');
        if (!isCurrent() || sequence !== rollRequestSequence.current) return;
        const visible = result.rolls.filter((roll) => roll.visibility === 'public' || canManageRef.current);
        setRolls((current) => {
          const retained = canManageRef.current ? current : current.filter((roll) => roll.visibility === 'public');
          const byId = new Map(retained.map((item) => [item.id, item]));
          for (const roll of visible) byId.set(roll.id, roll);
          return [...byId.values()];
        });
        setFeedStatus('Rolagens em tempo real conectadas');
      } catch (cause) {
        if (!isCurrent() || sequence !== rollRequestSequence.current) return;
        if (cause instanceof ApiError && (cause.status === 403 || cause.status === 404)) {
          void refreshAccess();
          return;
        }
        setFeedStatus(cause instanceof Error ? cause.message : 'Não foi possível carregar as rolagens.');
      }
    }
    void loadRolls();
    const source = new EventSource('/api/campaigns/' + campaignId + '/rolls/stream');
    const receive = (raw: Event) => {
      if (!isCurrent()) return;
      try {
        const payload = JSON.parse((raw as MessageEvent<string>).data) as { roll?: CampaignRoll } | CampaignRoll;
        const roll = 'roll' in payload && payload.roll ? payload.roll : payload as CampaignRoll;
        if (roll.visibility === 'gm' && !canManageRef.current) return;
        setRolls((current) => current.some((item) => item.id === roll.id) ? current : [roll, ...current].slice(0, 200));
      } catch {
        setFeedStatus('Uma rolagem recebida não pôde ser exibida.');
      }
    };
    const handleAccessChanged = () => {
      if (!isCurrent()) return;
      live = false;
      source.close();
      rollRequestSequence.current += 1;
      void refreshAccess();
    };
    source.addEventListener('roll', receive);
    source.addEventListener('access_changed', handleAccessChanged);
    source.onopen = () => { if (isCurrent()) setFeedStatus('Rolagens em tempo real conectadas'); };
    source.onerror = () => { if (isCurrent()) setFeedStatus('Reconectando às rolagens…'); };
    return () => {
      live = false;
      source.removeEventListener('roll', receive);
      source.removeEventListener('access_changed', handleAccessChanged);
      source.close();
    };
  }, [campaignId, campaign.campaign.role, campaign.campaign.id, accessRefreshing, accessUnavailable]);

  useEffect(() => {
    if (accessRefreshing || accessUnavailable || campaign.campaign.id !== campaignId) return;
    const generation = campaignGeneration.current;
    let live = true;
    async function refreshCampaign() {
      const sequence = ++campaignRequestSequence.current;
      try {
        const refreshed = await refreshCampaignRef.current();
        if (!refreshed) return;
        if (live && generation === campaignGeneration.current && sequence === campaignRequestSequence.current) {
          setCampaign(refreshed);
          setLoadError('');
          setSelectedShareId((current) => refreshed.shares.some((share) => share.id === current) ? current : refreshed.shares[0]?.id ?? null);
        }
      } catch (cause) {
        if (!live || generation !== campaignGeneration.current || sequence !== campaignRequestSequence.current) return;
        if (cause instanceof ApiError && (cause.status === 403 || cause.status === 404)) {
          void refreshAccess();
          return;
        }
        setLoadError(cause instanceof Error ? cause.message : 'Não foi possível atualizar a cena.');
      }
    }
    const timer = window.setInterval(() => void refreshCampaign(), 15000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [campaignId, campaign.campaign.id, accessRefreshing, accessUnavailable]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!lightboxShare) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setLightboxShare(null);
    }
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [lightboxShare]);

  const activeSession = activeSessionFor(campaign);
  const shares = useMemo(
    () => [...campaign.shares].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [campaign.shares],
  );
  const currentShare = shares.find((share) => share.id === selectedShareId) ?? shares[0] ?? null;
  const visibleRolls = useMemo(
    () => rolls.filter((roll) => roll.visibility === 'public' || canManage)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 24),
    [rolls, canManage],
  );
  const events = useMemo(() => sessionEvents(campaign), [campaign]);
  const elapsed = activeSession ? formatElapsed(activeSession.startedAt, activeSession.endedAt, now, activeSession.pausedAt, activeSession.pausedSeconds) : null;
  const sessionPaused = Boolean(activeSession?.pausedAt);
  const sessionCanRoll = Boolean(activeSession && !sessionPaused);
  const sceneTitle = currentShare?.text?.split('\n')[0]?.trim() || 'Cena compartilhada';

  async function quickRoll() {
    if (!activeSession || sessionPaused) {
      setRollError(sessionPaused ? 'A sessão está pausada; aguarde o mestre retomá-la.' : 'O mestre precisa iniciar a sessão antes da rolagem compartilhada.');
      setRollNotice('');
      return;
    }
    setRolling(true);
    setRollError('');
    setRollNotice('');
    const generation = campaignGeneration.current;
    const accessSequence = accessRefreshSequence.current;
    try {
      const result = await apiRequest<{ roll: CampaignRoll }>('/campaigns/' + campaignId + '/rolls', {
        method: 'POST',
        body: jsonBody({
          expression: '1d20',
          reason: 'Teste geral',
          visibility: 'public',
          characterId,
          mode: 'normal',
        }),
      });
      if (generation !== campaignGeneration.current || accessSequence !== accessRefreshSequence.current || accessUnavailable) return;
      setRolls((current) => current.some((item) => item.id === result.roll.id) ? current : [result.roll, ...current].slice(0, 200));
      setRollNotice('Rolagem compartilhada com a mesa.');
    } catch (cause) {
      if (generation !== campaignGeneration.current || accessSequence !== accessRefreshSequence.current || accessUnavailable) return;
      if (cause instanceof ApiError && (cause.status === 403 || cause.status === 404)) {
        void refreshAccess();
        return;
      }
      setRollError(cause instanceof Error ? cause.message : 'Não foi possível registrar a rolagem.');
    } finally {
      if (generation === campaignGeneration.current && accessSequence === accessRefreshSequence.current) setRolling(false);
    }
  }

  if (accessUnavailable || campaign.campaign.id !== campaignId) return <aside className="player-sheet__live" id="player-live-table" aria-label="Mesa ao vivo" tabIndex={-1}>
    <header className="plt-header"><div><h2>Mesa ao vivo</h2><span className="plt-session-status">Acesso à campanha sendo atualizado</span></div><span className="plt-feed-status" role="status">{feedStatus}</span></header>
    <p className="plt-inline-error" role="status">{loadError || (accessRefreshing ? 'Atualizando permissões e conteúdo da mesa…' : 'A mesa está oculta até a permissão atual ser confirmada.')}</p>
    {!accessRefreshing && <button type="button" className="button button-secondary" onClick={() => void refreshAccess()}>Tentar atualizar acesso</button>}
  </aside>;

  return <aside className="player-sheet__live" id="player-live-table" aria-label="Mesa ao vivo" tabIndex={-1}>
    <header className="plt-header">
      <div>
        <h2>Mesa ao vivo</h2>
        <span className={activeSession ? 'plt-session-status is-active' : 'plt-session-status'}>
          <span className="plt-live-dot" aria-hidden="true" />
          {activeSession ? (sessionPaused ? 'Sessão pausada · ' : 'Sessão ativa · ') + elapsed : 'Entre sessões'}
        </span>
      </div>
      <span className="plt-feed-status" role="status">{feedStatus}</span>
    </header>
    <div className="plt-tabs" role="tablist" aria-label="Visões da mesa">
      <button type="button" role="tab" className={view === 'stage' ? 'plt-tab is-active' : 'plt-tab'} aria-selected={view === 'stage'} onClick={() => setView('stage')}>Cena e rolagens</button>
      <button type="button" role="tab" className={view === 'history' ? 'plt-tab is-active' : 'plt-tab'} aria-selected={view === 'history'} onClick={() => setView('history')}>Histórico</button>
    </div>

    {view === 'stage' && <section className="plt-panel" aria-label="Cena e rolagens">
      {currentShare ? <figure className="plt-scene">
        {currentShare.imageUrl ? <button type="button" className="plt-scene-frame" onClick={() => setLightboxShare(currentShare)} aria-label={'Ampliar imagem: ' + sceneTitle}>
          <img src={currentShare.imageUrl} alt={currentShare.text || 'Imagem compartilhada pelo mestre'} loading="lazy" />
          <span className="plt-scene-tag">Cena compartilhada</span>
        </button> : <div className="plt-scene-text"><span className="plt-scene-tag">Cena compartilhada</span><strong>{sceneTitle}</strong></div>}
        <figcaption className="plt-scene-caption">
          <strong>{sceneTitle}</strong>
          <small>{creatorLabel(currentShare.createdBy)} · {formatDateTime(currentShare.createdAt)}</small>
        </figcaption>
        {currentShare.imageUrl && currentShare.text && <p className="plt-scene-note">{currentShare.text}</p>}
        {shares.filter((share) => share.imageUrl).length > 1 && <div className="plt-scene-switch" role="group" aria-label="Imagens compartilhadas pelo mestre">
          {shares.filter((share) => share.imageUrl).map((share, index) => <button type="button" className="plt-scene-thumb" key={share.id} aria-pressed={currentShare.id === share.id} onClick={() => setSelectedShareId(share.id)} aria-label={'Mostrar imagem compartilhada ' + (index + 1)}>
            <img src={share.imageUrl ?? undefined} alt="" loading="lazy" />
            <span>{share.text?.split('\n')[0]?.trim() || 'Cena ' + (index + 1)}</span>
          </button>)}
        </div>}
      </figure> : <div className="plt-empty">
        <strong>Nenhuma cena compartilhada</strong>
        <p>Quando o mestre publicar uma imagem ou descrição, ela aparecerá aqui.</p>
      </div>}
      {loadError && <p className="plt-inline-error" role="status">{loadError}</p>}

      <section className="plt-feed" aria-labelledby="plt-roll-heading">
        <div className="plt-section-head">
          <div><h3 id="plt-roll-heading">{canManage ? 'Rolagens da mesa' : 'Rolagens públicas'}</h3><small>{canManage ? 'Rolagens públicas e restritas aos mestres' : 'Visíveis para todos na mesa'}</small></div>
        </div>
        <div className="plt-feed-list" aria-live="polite" aria-label="Feed público de rolagens">
          {visibleRolls.length ? visibleRolls.map((roll) => <article className={roll.visibility === 'gm' ? 'plt-roll-row is-secret' : 'plt-roll-row'} key={roll.id}>
            <span className="plt-die-badge" aria-hidden="true">{roll.dice.count}d{roll.dice.sides}</span>
            <div className="plt-roll-copy"><strong>{roll.actor.displayName}{roll.character ? ' · ' + roll.character.name : ''}</strong><small>{roll.reason} · {roll.expression}{roll.visibility === 'gm' ? ' · Só mestres' : ''}</small></div>
            <strong className="plt-roll-total" aria-label={'Resultado ' + roll.total}>{roll.total}</strong>
          </article>) : <p className="plt-empty-rolls">As rolagens compartilhadas aparecerão aqui.</p>}
        </div>
        <div className="plt-roll-bar">
          <span>{sessionPaused ? 'A sessão está pausada.' : activeSession ? 'Apenas rolagens públicas são compartilhadas com todos.' : 'Inicie a sessão para habilitar as rolagens compartilhadas.'}</span>
          <button type="button" className="button button-primary" onClick={() => void quickRoll()} disabled={rolling || !sessionCanRoll}>{rolling ? 'Rolando…' : 'Rolar d20'}</button>
        </div>
        {rollError && <p className="plt-inline-error" role="alert">{rollError}</p>}
        {rollNotice && <p className="plt-inline-success" role="status">{rollNotice}</p>}
      </section>
    </section>}

    {view === 'history' && <section className="plt-panel" aria-label="Histórico da mesa">
      <div className="plt-section-head"><div><h3>Linha do tempo</h3><small>{activeSession ? 'Sessão atual' : 'Sessões registradas'}</small></div></div>
      {events.length ? events.map((event) => <article className="plt-timeline-row" key={event.id}>
        <span className={'plt-event-kind is-' + event.kind}>{event.kind === 'xp' ? 'XP' : event.kind === 'encounter' ? 'Encontro' : 'Nota'}</span>
        <div><strong>{event.text}{event.kind === 'xp' && event.amount ? ' · +' + event.amount + ' XP' : ''}</strong><small>{creatorLabel(event.createdBy)} · {formatDateTime(event.createdAt)}</small></div>
      </article>) : <div className="plt-empty"><strong>Nenhum evento registrado</strong><p>Os registros feitos pelo mestre aparecerão aqui.</p></div>}
      <div className="plt-section-head plt-participant-heading"><div><h3>Participantes</h3><small>{campaign.members.length} na mesa</small></div></div>
      {campaign.members.length ? campaign.members.map((member) => <div className="plt-roster-row" key={member.id}>
        <div><strong>{member.displayName || member.username}</strong><small>{member.id === user.id ? 'Você' : member.role === 'GM' ? 'Mestre da campanha' : 'Jogador'}</small></div>
        <span className={member.role === 'GM' ? 'plt-role-tag is-gm' : 'plt-role-tag'}>{member.role === 'GM' ? 'Mestre' : 'Jogador'}</span>
      </div>) : <p className="plt-empty-rolls">A lista de participantes está indisponível.</p>}
    </section>}

    {lightboxShare?.imageUrl && <div className="plt-lightbox" role="dialog" aria-modal="true" aria-label="Imagem compartilhada ampliada" onClick={(event) => { if (event.target === event.currentTarget) setLightboxShare(null); }}>
      <div className="plt-lightbox-inner">
        <img src={lightboxShare.imageUrl} alt={lightboxShare.text || 'Imagem compartilhada pelo mestre'} />
        <div className="plt-lightbox-caption"><span>{lightboxShare.text || 'Imagem compartilhada pelo mestre'}</span><button type="button" className="button button-secondary" onClick={() => setLightboxShare(null)}>Fechar</button></div>
      </div>
    </div>}
  </aside>;
}
