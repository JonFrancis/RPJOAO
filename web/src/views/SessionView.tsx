import { type FormEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import './SessionView.css';
import { ApiError, apiRequest, jsonBody } from '../lib/api';
import { creatorLabel, formatDateTime, formatElapsed } from '../lib/format';
import type { CampaignDetail, CampaignMember, CampaignRoll, CharacterSummary, SessionEvent, SessionHistoryResponse, SessionSummary, ShareSummary, User } from '../lib/types';

interface Props {
  campaignId: string;
  user: User;
  onBack: () => void;
  onOpenCharacter: (character: CharacterSummary) => void;
}
type SessionPanel = 'live' | 'members' | 'history' | 'characters';
type RollMode = 'normal' | 'advantage' | 'disadvantage';
type IncomingDiceAnimation = { id: string; count: number; sides: number; actorLabel: string };

function rememberSeenRoll(ids: Set<string>, id: string) {
  ids.add(id);
  if (ids.size > 2000) {
    const oldest = ids.values().next().value;
    if (oldest) ids.delete(oldest);
  }
}

function compareRollsNewestFirst(left: CampaignRoll, right: CampaignRoll) {
  if (left.eventSequence.length !== right.eventSequence.length) {
    return right.eventSequence.length - left.eventSequence.length;
  }
  return right.eventSequence.localeCompare(left.eventSequence);
}

function animationDurationMs() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 720;
}

function createRollRequestId() {
  if (typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
  return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
}

function rollAnimationShape(expression: string, mode: RollMode):
  | { valid: true; shape: { count: number; sides: number } }
  | { valid: false; message: string } {
  const trimmed = expression.trim();
  const normalized = trimmed.replace(/\s+/g, '').toLowerCase();
  const match = /^([1-9]\d{0,2})d(4|6|8|10|12|20|100)([+-]\d{1,3})?$/.exec(normalized);
  if (trimmed.length < 3 || trimmed.length > 24 || !match) {
    return { valid: false, message: 'Use uma expressão segura como 1d20+3.' };
  }
  const count = Number(match[1]);
  const sides = Number(match[2]);
  const modifier = match[3] ? Number(match[3]) : 0;
  if (count > 100 || Math.abs(modifier) > 999) {
    return { valid: false, message: 'A rolagem excede os limites permitidos.' };
  }
  if (mode !== 'normal' && (count !== 1 || sides !== 20)) {
    return { valid: false, message: 'Vantagem e desvantagem exigem uma rolagem de 1d20.' };
  }
  return { valid: true, shape: mode === 'normal' ? { count, sides } : { count: 2, sides: 20 } };
}

export function SessionView({ campaignId, user, onBack, onOpenCharacter }: Props) {
  const [detail, setDetail] = useState<CampaignDetail | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [shares, setShares] = useState<ShareSummary[]>([]);
  const [rolls, setRolls] = useState<CampaignRoll[]>([]);
  const [panel, setPanel] = useState<SessionPanel>('live');
  const [now, setNow] = useState(Date.now());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [rollBusy, setRollBusy] = useState(false);
  const [diceAnimation, setDiceAnimation] = useState<{ count: number; sides: number } | null>(null);
  const [incomingDiceAnimations, setIncomingDiceAnimations] = useState<IncomingDiceAnimation[]>([]);
  const seenRollIds = useRef(new Set<string>());
  const pendingSseRollIds = useRef(new Set<string>());
  const incomingRollTimers = useRef(new Map<string, number>());
  const localRollTimers = useRef(new Map<string, { timer: number; resolve: () => void }>());
  const currentCampaignId = useRef(campaignId);
  const campaignGeneration = useRef(0);
  const loadSequence = useRef(0);
  const pendingLocalRequestId = useRef<string | null>(null);
  const canReceiveGmRollsRef = useRef(false);
  const hasCampaignAccessRef = useRef(false);
  const lastLoadedCanManageRef = useRef(false);
  const deferredOwnRoll = useRef<CampaignRoll | null>(null);
  const [memberRoleBusyId, setMemberRoleBusyId] = useState('');
  const [removingMemberId, setRemovingMemberId] = useState('');
  const [deletingShareId, setDeletingShareId] = useState('');
  const [deletingCharacterId, setDeletingCharacterId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [feedStatus, setFeedStatus] = useState('Conectando às rolagens…');
  const [username, setUsername] = useState('');
  const [eventKind, setEventKind] = useState<'note' | 'xp' | 'encounter'>('note');
  const [eventText, setEventText] = useState('');
  const [eventAmount, setEventAmount] = useState('');
  const [shareText, setShareText] = useState('');
  const [shareImage, setShareImage] = useState<File | null>(null);
  const [expression, setExpression] = useState('1d20');
  const [reason, setReason] = useState('Teste');
  const [rollMode, setRollMode] = useState<RollMode>('normal');
  const [rollVisibility, setRollVisibility] = useState<'public' | 'gm'>('public');
  const [minimumAbilityScore, setMinimumAbilityScore] = useState('');
  const minimumScoreDraft = useRef('');
  const lastKnownMinimumScore = useRef('');
  const isCampaignCurrent = (id: string, generation: number) =>
    currentCampaignId.current === id && campaignGeneration.current === generation;

  useLayoutEffect(() => {
    if (currentCampaignId.current !== campaignId) {
      currentCampaignId.current = campaignId;
      campaignGeneration.current += 1;
    }
  }, [campaignId]);

  useEffect(() => {
    canReceiveGmRollsRef.current = hasCampaignAccessRef.current
      && detail?.campaign.role === 'GM';
  }, [detail?.campaign.role]);

  async function load(silent = false) {
    const requestCampaignId = campaignId;
    const requestGeneration = campaignGeneration.current;
    const requestSequence = ++loadSequence.current;
    const isCurrentLoad = () =>
      isCampaignCurrent(requestCampaignId, requestGeneration) && loadSequence.current === requestSequence;
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const rollRequest = silent
        ? Promise.resolve(null)
        : apiRequest<{ rolls: CampaignRoll[] }>('/campaigns/' + requestCampaignId + '/rolls');
      const [campaignData, sessionData, shareData, initialRollData] = await Promise.all([
        apiRequest<CampaignDetail>('/campaigns/' + requestCampaignId),
        apiRequest<SessionHistoryResponse>('/campaigns/' + requestCampaignId + '/sessions'),
        apiRequest<{ shares: ShareSummary[] }>('/campaigns/' + requestCampaignId + '/shares'),
        rollRequest,
      ]);
      if (!isCurrentLoad()) return;
      const campaignCanManage = campaignData.campaign.role === 'GM';
      const previouslyCouldSeeGmRolls = lastLoadedCanManageRef.current;
      let rollData = initialRollData;
      if (silent && campaignCanManage && !previouslyCouldSeeGmRolls) {
        const previousReceivePermission = canReceiveGmRollsRef.current;
        canReceiveGmRollsRef.current = true;
        try {
          rollData = await apiRequest<{ rolls: CampaignRoll[] }>('/campaigns/' + requestCampaignId + '/rolls');
        } catch (cause) {
          if (isCurrentLoad()) canReceiveGmRollsRef.current = previousReceivePermission;
          throw cause;
        }
        if (!isCurrentLoad()) return;
      }
      hasCampaignAccessRef.current = true;
      canReceiveGmRollsRef.current = campaignCanManage;
      setDetail(campaignData);
      if (previouslyCouldSeeGmRolls && !campaignCanManage) {
        seenRollIds.current.clear();
        pendingSseRollIds.current.clear();
        incomingRollTimers.current.forEach((timer) => window.clearTimeout(timer));
        incomingRollTimers.current.clear();
        setIncomingDiceAnimations([]);
        setDiceAnimation(null);
        pendingLocalRequestId.current = null;
        deferredOwnRoll.current = null;
        localRollTimers.current.forEach(({ timer, resolve }) => {
          window.clearTimeout(timer);
          resolve();
        });
        localRollTimers.current.clear();
        setRollBusy(false);
      }
      lastLoadedCanManageRef.current = campaignCanManage;
      const serverMinimumScore = campaignData.campaign.minimumAbilityScore == null ? '' : String(campaignData.campaign.minimumAbilityScore);
      if (!silent || minimumScoreDraft.current === lastKnownMinimumScore.current) {
        setMinimumAbilityScore(serverMinimumScore);
        minimumScoreDraft.current = serverMinimumScore;
      }
      lastKnownMinimumScore.current = serverMinimumScore;
      setSessions(sessionData.sessions);
      setShares(shareData.shares);
      if (rollData) {
        const loadedRolls = rollData.rolls.filter((roll) =>
          !pendingSseRollIds.current.has(roll.id) && (campaignCanManage || roll.visibility === 'public'));
        loadedRolls.forEach((roll) => rememberSeenRoll(seenRollIds.current, roll.id));
        setRolls((current) => {
          const retained = campaignCanManage ? current : current.filter((roll) => roll.visibility === 'public');
          const merged = new Map<string, CampaignRoll>();
          for (const roll of [...loadedRolls, ...retained]) merged.set(roll.id, roll);
          return [...merged.values()].sort(compareRollsNewestFirst).slice(0, 100);
        });
      } else if (!campaignCanManage) {
        setRolls((current) => current.filter((roll) => roll.visibility === 'public'));
      }
    } catch (cause) {
      if (!isCurrentLoad()) return;
      const accessLost = cause instanceof ApiError && (cause.status === 403 || cause.status === 404);
      if (accessLost) {
        hasCampaignAccessRef.current = false;
        lastLoadedCanManageRef.current = false;
        canReceiveGmRollsRef.current = false;
        setDetail(null);
        setSessions([]);
        setShares([]);
        setRolls([]);
        setMinimumAbilityScore('');
        minimumScoreDraft.current = '';
        lastKnownMinimumScore.current = '';
        seenRollIds.current.clear();
        pendingSseRollIds.current.clear();
        incomingRollTimers.current.forEach((timer) => window.clearTimeout(timer));
        incomingRollTimers.current.clear();
        localRollTimers.current.forEach(({ timer, resolve }) => {
          window.clearTimeout(timer);
          resolve();
        });
        localRollTimers.current.clear();
        pendingLocalRequestId.current = null;
        deferredOwnRoll.current = null;
        setIncomingDiceAnimations([]);
        setDiceAnimation(null);
        setRollBusy(false);
        setFeedStatus('Acesso à campanha indisponível');
      }
      if (!silent || accessLost) {
        setError(cause instanceof Error ? cause.message : 'Não foi possível carregar esta campanha.');
      }
    } finally {
      if (isCurrentLoad() && !silent) setLoading(false);
    }
  }

  useEffect(() => {
    loadSequence.current += 1;
    setDetail(null);
    setSessions([]);
    setShares([]);
    setRolls([]);
    setPanel('live');
    setLoading(true);
    setBusy(false);
    setRollBusy(false);
    setError('');
    setNotice('');
    setFeedStatus('Conectando às rolagens…');
    setMinimumAbilityScore('');
    minimumScoreDraft.current = '';
    lastKnownMinimumScore.current = '';
    setMemberRoleBusyId('');
    setDeletingCharacterId('');
    setUsername('');
    setEventKind('note');
    setEventText('');
    setEventAmount('');
    setShareText('');
    setShareImage(null);
    setExpression('1d20');
    setReason('Teste');
    setRollMode('normal');
    setRollVisibility('public');
    hasCampaignAccessRef.current = false;
    lastLoadedCanManageRef.current = false;
    canReceiveGmRollsRef.current = false;
    seenRollIds.current.clear();
    pendingSseRollIds.current.clear();
    incomingRollTimers.current.forEach((timer) => window.clearTimeout(timer));
    incomingRollTimers.current.clear();
    localRollTimers.current.forEach(({ timer, resolve }) => {
      window.clearTimeout(timer);
      resolve();
    });
    localRollTimers.current.clear();
    pendingLocalRequestId.current = null;
    deferredOwnRoll.current = null;
    setIncomingDiceAnimations([]);
    setDiceAnimation(null);
    const fileInput = document.getElementById('share-image') as HTMLInputElement | null;
    if (fileInput) fileInput.value = '';
    void load();
  }, [campaignId]);
  useEffect(() => () => {
    campaignGeneration.current += 1;
    incomingRollTimers.current.forEach((timer) => window.clearTimeout(timer));
    incomingRollTimers.current.clear();
    localRollTimers.current.forEach(({ timer, resolve }) => {
      window.clearTimeout(timer);
      resolve();
    });
    localRollTimers.current.clear();
    pendingSseRollIds.current.clear();
    pendingLocalRequestId.current = null;
    deferredOwnRoll.current = null;
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => { void load(true); }, 15_000);
    return () => window.clearInterval(timer);
  }, [campaignId]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!detail || detail.campaign.id !== campaignId) return;
    const streamCampaignId = campaignId;
    const streamGeneration = campaignGeneration.current;
    pendingSseRollIds.current.clear();
    setIncomingDiceAnimations([]);
    const source = new EventSource('/api/campaigns/' + streamCampaignId + '/rolls/stream');
    setFeedStatus('Rolagens em tempo real conectadas');
    const revealIncomingRoll = (roll: CampaignRoll) => {
      if (!isCampaignCurrent(streamCampaignId, streamGeneration) || !hasCampaignAccessRef.current) return;
      const delay = animationDurationMs();
      if (delay === 0) {
        setRolls((current) => current.some((item) => item.id === roll.id) ? current : [roll, ...current].slice(0, 100));
        return;
      }
      pendingSseRollIds.current.add(roll.id);
      setIncomingDiceAnimations((current) => [...current, {
        id: roll.id,
        count: roll.dice.count,
        sides: roll.dice.sides,
        actorLabel: roll.actor.displayName,
      }]);
      const timer = window.setTimeout(() => {
        incomingRollTimers.current.delete(roll.id);
        pendingSseRollIds.current.delete(roll.id);
        if (!isCampaignCurrent(streamCampaignId, streamGeneration) || !hasCampaignAccessRef.current) return;
        setIncomingDiceAnimations((current) => current.filter((animation) => animation.id !== roll.id));
        setRolls((current) => current.some((item) => item.id === roll.id) ? current : [roll, ...current].slice(0, 100));
      }, delay);
      incomingRollTimers.current.set(roll.id, timer);
    };
    const receive = (raw: Event) => {
      if (!isCampaignCurrent(streamCampaignId, streamGeneration) || !hasCampaignAccessRef.current) return;
      try {
        const payload = JSON.parse((raw as MessageEvent<string>).data) as { roll?: CampaignRoll; requestId?: string } | CampaignRoll;
        const envelope = 'roll' in payload && payload.roll ? payload : null;
        const roll = envelope ? envelope.roll as CampaignRoll : payload as CampaignRoll;
        const requestId = envelope?.requestId;
        if (roll.visibility === 'gm' && !canReceiveGmRollsRef.current) return;
        if (requestId && pendingLocalRequestId.current === requestId) {
          rememberSeenRoll(seenRollIds.current, roll.id);
          deferredOwnRoll.current = roll;
          return;
        }
        if (seenRollIds.current.has(roll.id)) return;
        rememberSeenRoll(seenRollIds.current, roll.id);
        revealIncomingRoll(roll);
      } catch {
        if (isCampaignCurrent(streamCampaignId, streamGeneration)) setFeedStatus('A rolagem recebida não pôde ser exibida');
      }
    };
    const handleAccessChanged = () => {
      if (!isCampaignCurrent(streamCampaignId, streamGeneration)) return;
      source.close();
      hasCampaignAccessRef.current = false;
      canReceiveGmRollsRef.current = false;
      seenRollIds.current.clear();
      pendingSseRollIds.current.clear();
      incomingRollTimers.current.forEach((timer) => window.clearTimeout(timer));
      incomingRollTimers.current.clear();
      localRollTimers.current.forEach(({ timer, resolve }) => {
        window.clearTimeout(timer);
        resolve();
      });
      localRollTimers.current.clear();
      pendingLocalRequestId.current = null;
      deferredOwnRoll.current = null;
      setDetail(null);
      setSessions([]);
      setShares([]);
      setRolls((current) => current.filter((roll) => roll.visibility === 'public'));
      setIncomingDiceAnimations([]);
      setDiceAnimation(null);
      setRollBusy(false);
      setLoading(true);
      setError('');
      setNotice('');
      setFeedStatus('Atualizando acesso à campanha…');
      void load(false);
    };
    source.addEventListener('roll', receive);
    source.addEventListener('access_changed', handleAccessChanged);
    source.onerror = () => {
      if (isCampaignCurrent(streamCampaignId, streamGeneration)) setFeedStatus('Reconectando às rolagens…');
    };
    source.onopen = () => {
      if (isCampaignCurrent(streamCampaignId, streamGeneration)) setFeedStatus('Rolagens em tempo real conectadas');
    };
    return () => {
      source.removeEventListener('roll', receive);
      source.removeEventListener('access_changed', handleAccessChanged);
      source.close();
      incomingRollTimers.current.forEach((timer) => window.clearTimeout(timer));
      incomingRollTimers.current.clear();
      pendingSseRollIds.current.clear();
    };
  }, [campaignId, user.id, detail?.campaign.id, detail?.campaign.role]);

  const activeSession = useMemo(
    () => detail?.currentSession ?? sessions.find((item) => item.status.toLowerCase() === 'active') ?? null,
    [detail, sessions],
  );
  const canManage = detail?.campaign.role === 'GM';

  async function perform(action: () => Promise<unknown>, message: string) {
    const actionCampaignId = campaignId;
    const actionGeneration = campaignGeneration.current;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      if (!isCampaignCurrent(actionCampaignId, actionGeneration)) return;
      await load();
      if (!isCampaignCurrent(actionCampaignId, actionGeneration)) return;
      setNotice(message);
    } catch (cause) {
      if (isCampaignCurrent(actionCampaignId, actionGeneration)) {
        setError(cause instanceof Error ? cause.message : 'Não foi possível concluir a ação.');
      }
    } finally {
      if (isCampaignCurrent(actionCampaignId, actionGeneration)) setBusy(false);
    }
  }

  async function performImmediate<T>(action: () => Promise<T>, message: string, apply: (result: T) => void): Promise<boolean> {
    const actionCampaignId = campaignId;
    const actionGeneration = campaignGeneration.current;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await action();
      if (!isCampaignCurrent(actionCampaignId, actionGeneration)) return false;
      apply(result);
      setNotice(message);
      return true;
    } catch (cause) {
      if (isCampaignCurrent(actionCampaignId, actionGeneration)) {
        setError(cause instanceof Error ? cause.message : 'Não foi possível concluir a ação.');
      }
      return false;
    } finally {
      if (isCampaignCurrent(actionCampaignId, actionGeneration)) setBusy(false);
    }
  }

  async function startSession() {
    await performImmediate(
      () => apiRequest<{ session: SessionSummary }>('/campaigns/' + campaignId + '/sessions/start', { method: 'POST' }),
      'Sessão iniciada.',
      ({ session }) => {
        const started = { ...session, events: session.events ?? [] };
        setSessions((current) => [started, ...current.filter((item) => item.id !== started.id)].sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()).slice(0, 100));
        setDetail((current) => current ? {
          ...current,
          currentSession: started,
          sessionHistory: [started, ...current.sessionHistory.filter((item) => item.id !== started.id)].slice(0, 10),
        } : current);
        setNow(Date.now());
      },
    );
  }

  async function endSession() {
    if (!activeSession) return;
    const sessionId = activeSession.id;
    await performImmediate(
      () => apiRequest<{ session: SessionSummary }>('/campaigns/' + campaignId + '/sessions/' + sessionId + '/end', { method: 'POST' }),
      'Sessão encerrada.',
      ({ session }) => {
        const previousEvents = sessions.find((item) => item.id === session.id)?.events ?? activeSession.events ?? [];
        const ended = { ...session, events: previousEvents };
        setSessions((current) => [ended, ...current.filter((item) => item.id !== ended.id)].sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()).slice(0, 100));
        setDetail((current) => {
          if (!current) return current;
          return {
            ...current,
            currentSession: current.currentSession?.id === session.id ? null : current.currentSession,
            sessionHistory: [ended, ...current.sessionHistory.filter((item) => item.id !== ended.id)].slice(0, 10),
          };
        });
      },
    );
  }

  async function toggleSessionPause() {
    if (!activeSession) return;
    const shouldResume = Boolean(activeSession.pausedAt);
    const sessionId = activeSession.id;
    await performImmediate(
      () => apiRequest<{ session: SessionSummary }>('/campaigns/' + campaignId + '/sessions/' + sessionId + (shouldResume ? '/resume' : '/pause'), { method: 'POST' }),
      shouldResume ? 'Sessão retomada.' : 'Sessão pausada.',
      ({ session }) => {
        const previousEvents = sessions.find((item) => item.id === session.id)?.events ?? activeSession.events ?? [];
        const updated = { ...session, pausedAt: session.pausedAt ?? null, pausedSeconds: session.pausedSeconds ?? 0, events: previousEvents };
        setSessions((current) => [updated, ...current.filter((item) => item.id !== updated.id)].sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()).slice(0, 100));
        setDetail((current) => current ? {
          ...current,
          currentSession: updated,
          sessionHistory: [updated, ...current.sessionHistory.filter((item) => item.id !== updated.id)].slice(0, 10),
        } : current);
        setNow(Date.now());
      },
    );
  }

  async function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!username.trim()) return;
    const actionCampaignId = campaignId;
    const actionGeneration = campaignGeneration.current;
    await perform(
      () => apiRequest('/campaigns/' + actionCampaignId + '/members', { method: 'POST', body: jsonBody({ username: username.trim() }) }),
      'Participante adicionado à campanha.',
    );
    if (isCampaignCurrent(actionCampaignId, actionGeneration)) setUsername('');
  }

  async function changeMemberRole(member: CampaignMember) {
    const role = member.role === 'GM' ? 'PLAYER' : 'GM';
    const name = member.displayName || member.username;
    const actionCampaignId = campaignId;
    const actionGeneration = campaignGeneration.current;
    setMemberRoleBusyId(member.id);
    try {
      await perform(
        () => apiRequest<void>('/campaigns/' + actionCampaignId + '/members/' + member.id + '/role', { method: 'PATCH', body: jsonBody({ role }) }),
        name + ' agora é ' + (role === 'GM' ? 'mestre' : 'jogador') + ' nesta campanha.',
      );
    } finally {
      if (isCampaignCurrent(actionCampaignId, actionGeneration)) setMemberRoleBusyId('');
    }
  }

  async function removeMember(member: CampaignMember) {
    if (!canManage || member.id === campaign.master.id) return;
    const name = member.displayName || member.username;
    if (!window.confirm('Remover ' + name + ' desta campanha? A pessoa perderá o acesso à mesa.')) return;
    const actionCampaignId = campaignId;
    const actionGeneration = campaignGeneration.current;
    setRemovingMemberId(member.id);
    try {
      await perform(
        () => apiRequest<void>('/campaigns/' + actionCampaignId + '/members/' + member.id, { method: 'DELETE' }),
        name + ' foi removido da campanha.',
      );
    } finally {
      if (isCampaignCurrent(actionCampaignId, actionGeneration)) setRemovingMemberId('');
    }
  }

  async function deleteShare(share: ShareSummary) {
    if (!canManage) return;
    if (!window.confirm('Excluir esta publicação para todos na campanha?')) return;
    const actionCampaignId = campaignId;
    const actionGeneration = campaignGeneration.current;
    setDeletingShareId(share.id);
    try {
      await performImmediate(
        () => apiRequest<void>('/campaigns/' + actionCampaignId + '/shares/' + share.id, { method: 'DELETE' }),
        'Publicação removida da mesa.',
        () => setShares((current) => current.filter((item) => item.id !== share.id)),
      );
    } finally {
      if (isCampaignCurrent(actionCampaignId, actionGeneration)) setDeletingShareId('');
    }
  }

  async function addEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeSession || !eventText.trim()) return;
    const actionCampaignId = campaignId;
    const actionGeneration = campaignGeneration.current;
    const payload: { kind: 'note' | 'xp' | 'encounter'; text: string; amount?: number } = {
      kind: eventKind,
      text: eventText.trim(),
    };
    if (eventKind === 'xp' && eventAmount) payload.amount = Number(eventAmount);
    const saved = await performImmediate(
      () => apiRequest<{ event: SessionEvent }>('/campaigns/' + actionCampaignId + '/sessions/' + activeSession.id + '/events', { method: 'POST', body: jsonBody(payload) }),
      'Registro adicionado ao histórico.',
      ({ event: createdEvent }) => {
        setSessions((current) => current.map((session) => session.id === createdEvent.sessionId
          ? { ...session, events: [...session.events, createdEvent] }
          : session));
        setDetail((current) => current ? {
          ...current,
          currentSession: current.currentSession?.id === createdEvent.sessionId
            ? { ...current.currentSession, events: [...(current.currentSession.events ?? []), createdEvent] }
            : current.currentSession,
          sessionHistory: current.sessionHistory.map((session) => session.id === createdEvent.sessionId
            ? { ...session, events: [...session.events, createdEvent] }
            : session),
        } : current);
      },
    );
    if (saved && isCampaignCurrent(actionCampaignId, actionGeneration)) {
      setEventText('');
      setEventAmount('');
    }
  }

  async function publishShare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!shareText.trim() && !shareImage) {
      setError('Escreva uma mensagem ou escolha uma imagem.');
      return;
    }
    if (shareImage && !shareText.trim()) {
      setError('Adicione uma descrição para a imagem; ela será exibida como texto alternativo para a mesa.');
      return;
    }
    if (shareImage && !['image/png', 'image/jpeg', 'image/webp'].includes(shareImage.type)) {
      setError('Use uma imagem PNG, JPEG ou WebP.');
      return;
    }
    if (shareImage && shareImage.size > 15 * 1024 * 1024) {
      setError('A imagem deve ter no máximo 15 MB.');
      return;
    }
    const actionCampaignId = campaignId;
    const actionGeneration = campaignGeneration.current;
    const form = new FormData();
    form.set('text', shareText.trim());
    if (shareImage) form.set('image', shareImage);
    const shared = await performImmediate(
      () => apiRequest<{ share: ShareSummary }>('/campaigns/' + actionCampaignId + '/shares', { method: 'POST', body: form }),
      'Conteúdo compartilhado com a campanha.',
      ({ share }) => setShares((current) => [share, ...current.filter((item) => item.id !== share.id)].slice(0, 100)),
    );
    if (shared && isCampaignCurrent(actionCampaignId, actionGeneration)) {
      setShareText('');
      setShareImage(null);
      const fileInput = document.getElementById('share-image') as HTMLInputElement | null;
      if (fileInput) fileInput.value = '';
    }
  }

  async function submitRoll(event?: FormEvent<HTMLFormElement>, quick?: { expression: string; reason: string; mode?: RollMode }) {
    event?.preventDefault();
    const submittedExpression = quick?.expression ?? expression.trim();
    const submittedReason = quick?.reason ?? reason.trim();
    const submittedMode = quick?.mode ?? rollMode;
    if (!activeSession) {
      setError('Inicie a sessão antes de rolar para a mesa.');
      return;
    }
    if (!submittedExpression || !submittedReason) {
      setError('Informe o dado e o motivo da rolagem.');
      return;
    }
    if (submittedReason.length > 200) {
      setNotice('');
      setError('O motivo da rolagem deve ter no máximo 200 caracteres.');
      return;
    }
    const rollCampaignId = campaignId;
    const rollGeneration = campaignGeneration.current;
    const submittedVisibility = canManage ? rollVisibility : 'public';
    const animation = rollAnimationShape(submittedExpression, submittedMode);
    if (!animation.valid) {
      setError(animation.message);
      return;
    }
    const requestId = createRollRequestId();
    deferredOwnRoll.current = null;
    pendingLocalRequestId.current = requestId;
    setDiceAnimation(animation.shape);
    setRollBusy(true);
    setError('');
    setNotice('');
    try {
      const request = apiRequest<{ roll: CampaignRoll; requestId: string }>('/campaigns/' + rollCampaignId + '/rolls', {
        method: 'POST',
        body: jsonBody({
          expression: submittedExpression,
          reason: submittedReason,
          visibility: submittedVisibility,
          requestId,
          mode: submittedMode,
        }),
      });
      const [response] = await Promise.all([
        request,
        new Promise<void>((resolve) => {
          const timer = window.setTimeout(() => {
            localRollTimers.current.delete(requestId);
            resolve();
          }, animationDurationMs());
          localRollTimers.current.set(requestId, { timer, resolve });
        }),
      ]);
      if (!isCampaignCurrent(rollCampaignId, rollGeneration) || !hasCampaignAccessRef.current
        || (response.roll.visibility === 'gm' && !canReceiveGmRollsRef.current)) return;
      const duplicateAnimationTimer = incomingRollTimers.current.get(response.roll.id);
      if (duplicateAnimationTimer !== undefined) {
        window.clearTimeout(duplicateAnimationTimer);
        incomingRollTimers.current.delete(response.roll.id);
        pendingSseRollIds.current.delete(response.roll.id);
        setIncomingDiceAnimations((current) => current.filter((animation) => animation.id !== response.roll.id));
      }
      rememberSeenRoll(seenRollIds.current, response.roll.id);
      setRolls((current) => current.some((item) => item.id === response.roll.id) ? current : [response.roll, ...current].slice(0, 100));
      deferredOwnRoll.current = null;
      setNotice(submittedVisibility === 'gm' ? 'Rolagem secreta registrada para os mestres.' : 'Rolagem compartilhada com a mesa.');
      setExpression('1d20');
      setReason('Teste');
    } catch (cause) {
      if (!isCampaignCurrent(rollCampaignId, rollGeneration) || !hasCampaignAccessRef.current) return;
      const deliveredRoll = deferredOwnRoll.current as CampaignRoll | null;
      if (deliveredRoll) {
        rememberSeenRoll(seenRollIds.current, deliveredRoll.id);
        setRolls((current) => current.some((item) => item.id === deliveredRoll.id) ? current : [deliveredRoll, ...current].slice(0, 100));
      }
      setError(cause instanceof Error ? cause.message : 'Não foi possível registrar a rolagem.');
    } finally {
      if (isCampaignCurrent(rollCampaignId, rollGeneration) && pendingLocalRequestId.current === requestId) {
        pendingLocalRequestId.current = null;
        deferredOwnRoll.current = null;
        setDiceAnimation(null);
        setRollBusy(false);
      }
    }
  }

  async function saveMinimumAbilityScore(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await perform(
      () => apiRequest('/campaigns/' + campaignId, {
        method: 'PATCH',
        body: jsonBody({ minimumAbilityScore: minimumAbilityScore === '' ? null : Number(minimumAbilityScore) }),
      }),
      minimumAbilityScore === '' ? 'Mínimo de atributo removido.' : 'Mínimo de atributo salvo.',
    );
  }

  async function deleteCharacter(character: CharacterSummary) {
    const campaignName = detail?.campaign.name ?? 'esta campanha';
    const confirmed = window.confirm('Excluir o personagem "' + character.name + '" da campanha "' + campaignName + '"? Esta ação não pode ser desfeita.');
    if (!confirmed) return;
    const actionCampaignId = campaignId;
    const actionGeneration = campaignGeneration.current;
    setDeletingCharacterId(character.id);
    setError('');
    try {
      await apiRequest<void>('/characters/' + character.id, { method: 'DELETE' });
      if (!isCampaignCurrent(actionCampaignId, actionGeneration)) return;
      await load();
      if (!isCampaignCurrent(actionCampaignId, actionGeneration)) return;
      setNotice('Personagem removido da campanha.');
    } catch (cause) {
      if (isCampaignCurrent(actionCampaignId, actionGeneration)) {
        setError(cause instanceof Error ? cause.message : 'Não foi possível remover o personagem.');
      }
    } finally {
      if (isCampaignCurrent(actionCampaignId, actionGeneration)) setDeletingCharacterId('');
    }
  }

  if (detail && detail.campaign.id !== campaignId) return <div className="loading-card">Carregando campanha…</div>;
  if (loading && !detail) return <div className="loading-card">Carregando campanha…</div>;
  if (!detail) return <section className="card error-state"><h2 className="serif">Campanha indisponível</h2><p className="muted">{error}</p><button className="button button-secondary" onClick={onBack}>Voltar</button></section>;

  const campaign = detail.campaign;
  const orderedSessions = [...sessions].sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
  const visibleRolls = rolls.filter((roll) => roll.visibility === 'public' || canManage);
  const currentSessionElapsed = activeSession
    ? formatElapsed(activeSession.startedAt, activeSession.endedAt, now, activeSession.pausedAt, activeSession.pausedSeconds)
    : '00:00:00';

  return <main className="session-page session-experience">
    <div className="page-toolbar"><button className="back-link" onClick={onBack}>← Voltar para campanhas</button><button className="button button-secondary" onClick={() => void load()} disabled={busy || rollBusy}>Atualizar</button></div>
    <section className="session-hero session-hero-compact card">
      <div><p className="eyebrow">Mesa · {campaign.systemName || 'Sistema de regras'}</p><h1 className="serif">{campaign.name}</h1><p className="muted">Mestre: {campaign.master.displayName}</p></div>
      <div className="session-live-status"><span className={activeSession ? 'status-pill' : 'status-pill status-pill-idle'}><span className="status-dot" />{activeSession ? activeSession.pausedAt ? 'Sessão pausada' : 'Sessão ativa' : 'Entre sessões'}</span><strong className="session-timer" aria-label={activeSession ? (activeSession.pausedAt ? 'Tempo de sessão pausada: ' : 'Tempo de sessão: ') + currentSessionElapsed : 'Cronômetro parado em zero'}>{currentSessionElapsed}</strong><small>{activeSession ? (activeSession.pausedAt ? 'Pausada desde ' : 'Iniciada em ') + formatDateTime(activeSession.pausedAt || activeSession.startedAt) : 'Cronômetro parado'}</small></div>
      {canManage && <div className="session-hero-actions">
        {activeSession && <button className={activeSession.pausedAt ? 'button button-primary' : 'button button-secondary'} onClick={() => void toggleSessionPause()} disabled={busy}>{activeSession.pausedAt ? 'Retomar sessão' : 'Pausar sessão'}</button>}
        <button className={activeSession ? 'button button-danger' : 'button button-primary'} onClick={() => void (activeSession ? endSession() : startSession())} disabled={busy}>{activeSession ? 'Encerrar sessão' : 'Iniciar sessão'}</button>
      </div>}
    </section>
    {error && <div className="inline-alert is-error" role="alert">{error}</div>}
    {notice && <div className="inline-alert is-success" role="status">{notice}</div>}
    <nav className="session-panel-nav" aria-label="Seções da campanha">
      <button className={panel === 'live' ? 'sheet-nav__item sheet-nav__item--active' : 'sheet-nav__item'} aria-current={panel === 'live' ? 'page' : undefined} onClick={() => setPanel('live')}>Mesa ao vivo</button>
      <button className={panel === 'members' ? 'sheet-nav__item sheet-nav__item--active' : 'sheet-nav__item'} aria-current={panel === 'members' ? 'page' : undefined} onClick={() => setPanel('members')}>Participantes · {detail.members.length}</button>
      <button className={panel === 'history' ? 'sheet-nav__item sheet-nav__item--active' : 'sheet-nav__item'} aria-current={panel === 'history' ? 'page' : undefined} onClick={() => setPanel('history')}>Histórico · {orderedSessions.length}</button>
      <button className={panel === 'characters' ? 'sheet-nav__item sheet-nav__item--active' : 'sheet-nav__item'} aria-current={panel === 'characters' ? 'page' : undefined} onClick={() => setPanel('characters')}>Personagens · {detail.characters.length}</button>
    </nav>

    {panel === 'live' && <section className="session-panel session-live-panel">
      <div className="session-live-grid">
        <div className="session-live-stage">
          <SharedScene shares={shares} canManage={canManage} deletingShareId={deletingShareId} onDeleteShare={(share) => void deleteShare(share)} />
          {canManage && <details className="session-control-disclosure session-control-card">
            <summary><span><strong>Controles da mesa</strong><small>Compartilhar cena e ajustar regras da campanha</small></span><span className="control-chevron" aria-hidden="true">⌄</span></summary>
            <div className="session-control-content">
              <form className="gm-form minimum-score-form" onSubmit={(event) => void saveMinimumAbilityScore(event)}><h3>Regra de atributo da campanha</h3><label className="field"><span>Mínimo para cada resultado rolado</span><select value={minimumAbilityScore} onChange={(event) => { minimumScoreDraft.current = event.target.value; setMinimumAbilityScore(event.target.value); }}><option value="">Sem mínimo</option>{Array.from({ length: 16 }, (_, index) => index + 3).map((score) => <option key={score} value={score}>{score}</option>)}</select></label><small>Resultados abaixo do limite são refeitos automaticamente.</small><button className="button button-secondary" type="submit" disabled={busy}>Salvar regra</button></form>
              <form className="gm-form" onSubmit={publishShare}><h3>Compartilhar com a mesa</h3><label className="field"><span>Descrição para a mesa</span><textarea value={shareText} onChange={(event) => setShareText(event.target.value)} rows={3} placeholder="Todos na campanha poderão ver." aria-describedby="share-description-hint" aria-invalid={Boolean(shareImage && !shareText.trim())} required={Boolean(shareImage)} /><small id="share-description-hint">A descrição também será o texto alternativo da imagem; ela é obrigatória quando você envia uma imagem.</small></label><label className="field"><span>Imagem (opcional)</span><input id="share-image" type="file" accept="image/png,image/jpeg,image/webp" aria-describedby="share-image-hint" onChange={(event) => setShareImage(event.target.files?.[0] ?? null)} /><small id="share-image-hint">PNG, JPEG ou WebP · até 15 MB</small></label><button className="button button-secondary" type="submit" disabled={busy || (!shareText.trim() && !shareImage)}>Compartilhar</button></form>
            </div>
          </details>}
        </div>
        <RollRoom rolls={visibleRolls} expression={expression} reason={reason} rollMode={rollMode} visibility={rollVisibility} canManage={canManage} busy={rollBusy} active={Boolean(activeSession && !activeSession.pausedAt)} feedStatus={feedStatus} diceAnimation={diceAnimation} incomingDiceAnimations={incomingDiceAnimations} onExpression={setExpression} onReason={setReason} onMode={setRollMode} onVisibility={setRollVisibility} onSubmit={submitRoll} />
      </div>
    </section>}

    {panel === 'members' && <section className="session-panel card campaign-roster session-members-panel" aria-labelledby="campaign-roster-heading">
      <div className="section-heading"><div><p className="eyebrow">Equipe da campanha</p><h2 id="campaign-roster-heading" className="serif">Participantes e papéis</h2><p className="muted">O papel vale só para esta mesa. Uma pessoa pode ser mestre aqui e jogador em outra campanha.</p></div><span className="count-pill">{detail.members.length}</span></div>
      <div className="campaign-member-list">{detail.members.map((member) => {
        const isOwner = member.id === campaign.master.id;
        const isSelf = member.id === user.id;
        return <article className="campaign-member-row" key={member.id}>
          <div className="character-portrait" aria-hidden="true">{(member.displayName || member.username).trim().charAt(0).toUpperCase() || '✦'}</div>
          <div className="campaign-member-meta"><strong>{member.displayName || member.username}</strong><span className="muted">@{member.username}{isSelf ? ' · Você' : ''}</span></div>
          <span className="role-chip">{member.role === 'GM' ? 'Mestre nesta campanha' : 'Jogador nesta campanha'}</span>
          {isOwner ? <span className="campaign-member-note">Responsável pela campanha</span> : canManage && <div className="campaign-member-actions">
            <button className="button button-secondary" onClick={() => void changeMemberRole(member)} disabled={busy || memberRoleBusyId === member.id || removingMemberId === member.id} aria-label={'Tornar ' + (member.displayName || member.username) + (member.role === 'GM' ? ' jogador' : ' mestre') + ' nesta campanha'}>{memberRoleBusyId === member.id ? 'Salvando…' : member.role === 'GM' ? 'Tornar jogador' : 'Tornar mestre'}</button>
            <button className="button button-quiet" onClick={() => void removeMember(member)} disabled={busy || removingMemberId === member.id || memberRoleBusyId === member.id} aria-label={'Remover ' + (member.displayName || member.username) + ' da campanha'}>{removingMemberId === member.id ? 'Removendo…' : 'Remover da campanha'}</button>
          </div>}
        </article>;
      })}</div>
      {canManage && <form className="gm-form participant-add-form" onSubmit={addMember}><h3>Adicionar participante</h3><label className="field"><span>Nome de usuário já cadastrado</span><input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="nome de usuário" /></label><button className="button button-secondary" type="submit" disabled={busy || !username.trim()}>Adicionar à campanha</button></form>}
    </section>}

    {panel === 'history' && <section className="session-panel card session-history-panel">
      <div className="section-heading"><div><p className="eyebrow">Linha do tempo</p><h2 className="serif">Sessões anteriores</h2></div><span className="count-pill">{orderedSessions.length}</span></div>
      {orderedSessions.length === 0 ? <div className="empty-card empty-card-compact"><p className="muted">Ainda não há sessões registradas.</p></div> : <div className="timeline">{orderedSessions.map((session) => <article className="timeline-session" key={session.id}><div className="timeline-session-head"><strong>{formatDateTime(session.startedAt)}</strong><span>{session.endedAt ? formatElapsed(session.startedAt, session.endedAt, now, session.pausedAt, session.pausedSeconds) : 'Em andamento'}</span></div><p className="muted">{session.events.length} registros · {creatorLabel(session.createdBy)}</p>{session.events.length > 0 && <ul className="event-list">{session.events.map((item) => <li key={item.id}><span className={'event-kind event-' + item.kind}>{item.kind === 'xp' ? 'XP' : item.kind === 'encounter' ? 'Encontro' : 'Nota'}</span><span>{item.text}{item.kind === 'xp' && item.amount ? ' · +' + item.amount + ' XP' : ''}</span><small>{formatDateTime(item.createdAt)}</small></li>)}</ul>}</article>)}</div>}
      {canManage && <details className="session-control-disclosure history-add-disclosure"><summary>Registrar evento na sessão atual</summary><form className="gm-form" onSubmit={addEvent}><div className="form-row"><label className="field"><span>Tipo</span><select value={eventKind} onChange={(event) => setEventKind(event.target.value as typeof eventKind)}><option value="note">Nota</option><option value="xp">XP</option><option value="encounter">Encontro</option></select></label>{eventKind === 'xp' && <label className="field"><span>Quantidade de XP</span><input type="number" min="0" value={eventAmount} onChange={(event) => setEventAmount(event.target.value)} /></label>}</div><label className="field"><span>Descrição</span><textarea value={eventText} onChange={(event) => setEventText(event.target.value)} rows={3} placeholder="Resumo curto para o histórico" /></label><button className="button button-secondary" type="submit" disabled={busy || !activeSession || Boolean(activeSession.pausedAt) || !eventText.trim()}>Adicionar ao histórico</button>{!activeSession ? <small>Inicie uma sessão para registrar eventos.</small> : activeSession.pausedAt && <small>Retome a sessão para registrar eventos.</small>}</form></details>}
    </section>}

    {panel === 'characters' && <section className="session-panel card session-characters-panel">
      <div className="section-heading"><div><p className="eyebrow">Campanha</p><h2 className="serif">Personagens</h2><p className="muted">{canManage ? 'Gerencie todas as fichas desta campanha.' : 'Fichas que pertencem a você nesta campanha.'}</p></div><span className="count-pill">{detail.characters.length}</span></div>
      {detail.characters.length ? <div className="campaign-character-list">{detail.characters.map((character) => <article className="campaign-character-row" key={character.id}><div><strong>{character.name}</strong><span>{character.className || 'Classe pendente'} · nível {character.level} · {character.owner.displayName}</span><small>{character.completed ? 'Ficha ativa' : 'Rascunho'}</small></div><div className="card-actions"><button className="button button-secondary" onClick={() => onOpenCharacter(character)}>{character.completed ? 'Abrir ficha' : 'Continuar criação'}</button>{canManage && <button className="button button-quiet" onClick={() => void deleteCharacter(character)} disabled={deletingCharacterId === character.id}>{deletingCharacterId === character.id ? 'Excluindo…' : 'Excluir personagem'}</button>}</div></article>)}</div> : <div className="empty-card empty-card-compact"><p className="muted">Ainda não há personagens visíveis nesta campanha.</p></div>}
    </section>}
  </main>;
}

function RollRoom(props: {
  rolls: CampaignRoll[];
  expression: string;
  reason: string;
  rollMode: RollMode;
  visibility: 'public' | 'gm';
  canManage: boolean;
  busy: boolean;
  active: boolean;
  feedStatus: string;
  diceAnimation: { count: number; sides: number } | null;
  incomingDiceAnimations: IncomingDiceAnimation[];
  onExpression: (value: string) => void;
  onReason: (value: string) => void;
  onMode: (value: RollMode) => void;
  onVisibility: (value: 'public' | 'gm') => void;
  onSubmit: (event?: FormEvent<HTMLFormElement>, quick?: { expression: string; reason: string; mode?: RollMode }) => Promise<void>;
}) {
  const rollEntries = props.rolls.map((roll) => <article className={roll.visibility === 'gm' ? 'roll-entry is-secret' : 'roll-entry'} key={roll.id}><div className="roll-entry-head"><strong>{roll.actor.displayName}</strong><span>{formatDateTime(roll.createdAt)}</span></div><p className="roll-entry-reason">{roll.reason}{roll.character ? ' · ' + roll.character.name : ''}</p><div className="roll-dice-results"><span className="dice-chip">{roll.dice.count}d{roll.dice.sides} · {roll.dice.results.join(', ')}{roll.mode !== 'normal' ? ' · mantém ' + roll.dice.kept.join(', ') + ' (' + (roll.mode === 'advantage' ? 'vantagem' : 'desvantagem') + ')' : ''}</span><span className="roll-expression">{roll.expression}</span><strong className="roll-total" aria-label={'Resultado ' + roll.total}>{roll.total}</strong></div>{roll.visibility === 'gm' && <small>Visível apenas para mestres</small>}</article>);
  return <section className="roll-room card" aria-labelledby="roll-room-heading">
    <div className="section-heading"><div><p className="eyebrow">Resultado compartilhado</p><h2 id="roll-room-heading" className="serif">Dados da mesa</h2><p className="muted">Cada rolagem pública aparece para todos os participantes.</p></div><span className="visibility-tag" role="status">{props.feedStatus}</span></div>
    <div className="quick-rolls"><button className="button button-secondary" onClick={() => void props.onSubmit(undefined, { expression: '1d20', reason: 'Teste' })} disabled={!props.active || props.busy}>d20</button><button className="button button-secondary" onClick={() => void props.onSubmit(undefined, { expression: '1d20', reason: 'Teste', mode: 'advantage' })} disabled={!props.active || props.busy}>Vantagem</button><button className="button button-secondary" onClick={() => void props.onSubmit(undefined, { expression: '1d20', reason: 'Teste', mode: 'disadvantage' })} disabled={!props.active || props.busy}>Desvantagem</button></div>
    <form className="roll-form" onSubmit={(event) => void props.onSubmit(event)}><label className="field"><span>Expressão de dados</span><input value={props.expression} onChange={(event) => props.onExpression(event.target.value)} placeholder="2d6+3" /></label><label className="field"><span>Motivo</span><input value={props.reason} onChange={(event) => props.onReason(event.target.value)} placeholder="Ataque, dano, teste…" maxLength={200} /></label><label className="field"><span>Modo</span><select value={props.rollMode} onChange={(event) => props.onMode(event.target.value as RollMode)}><option value="normal">Normal</option><option value="advantage">Vantagem</option><option value="disadvantage">Desvantagem</option></select></label>{props.canManage && <label className="field"><span>Visibilidade</span><select value={props.visibility} onChange={(event) => props.onVisibility(event.target.value as 'public' | 'gm')}><option value="public">Toda a mesa</option><option value="gm">Só mestres</option></select></label>}<button className="button button-primary" type="submit" disabled={!props.active || props.busy}>{props.busy ? 'Rolando…' : 'Rolar para a mesa'}</button></form>
    {!props.active && <p className="field-hint">Inicie uma sessão para usar os dados compartilhados.</p>}
    {props.diceAnimation && <DiceMotion count={props.diceAnimation.count} sides={props.diceAnimation.sides} />}
    {props.incomingDiceAnimations.map((animation) => <DiceMotion key={animation.id} count={animation.count} sides={animation.sides} actorLabel={animation.actorLabel} />)}
    <div className="roll-feed" role="log" aria-live="polite" aria-relevant="additions">
      {rollEntries}
      {rollEntries.length === 0 && !props.diceAnimation && <div className="empty-card empty-card-compact"><p className="muted">A primeira rolagem compartilhada aparecerá aqui.</p></div>}
    </div>
  </section>;
}

function DiceMotion({ count, sides, actorLabel }: { count: number; sides: number; actorLabel?: string }) {
  const visibleDice = Math.min(count, 8);
  const description = actorLabel
    ? 'Rolagem de ' + actorLabel + ': ' + count + ' dados de ' + sides + ' lados'
    : 'Rolando ' + count + ' dados de ' + sides + ' lados';
  return <div className="dice-motion" role="status" aria-live="polite" aria-label={description}>
    <div className="dice-motion-heading"><span className="dice-motion-orbit" aria-hidden="true">✦</span><strong>{actorLabel ? 'Rolagem de ' + actorLabel : 'Rolando'} {count}d{sides}</strong><small>O resultado vai aparecer para a mesa</small></div>
    <div className="dice-motion-row" aria-hidden="true">
      {Array.from({ length: visibleDice }, (_, index) => <span className="dice-motion-tile" data-sides={sides} key={index} style={{ animationDelay: (index * 55) + 'ms' }}><span>{sides === 6 ? ['⚀', '⚃', '⚅', '⚁', '⚄', '⚂'][index % 6] : sides}</span></span>)}
      {count > visibleDice && <span className="dice-motion-overflow">+{count - visibleDice}</span>}
    </div>
  </div>;
}

function SharedScene({ shares, canManage, deletingShareId, onDeleteShare }: {
  shares: ShareSummary[];
  canManage: boolean;
  deletingShareId: string;
  onDeleteShare: (share: ShareSummary) => void;
}) {
  const ordered = [...shares].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const current = ordered[0];
  const previous = ordered.slice(1);
  return <section className="card shared-feed" aria-labelledby="shared-scene-heading">
    <div className="section-heading"><div><p className="eyebrow">Cena visível para todos</p><h2 id="shared-scene-heading" className="serif">Na mesa agora</h2></div><span className="count-pill">{shares.length}</span></div>
    {current ? <article className="scene-current" key={current.id}>
      {current.imageUrl ? <img className="scene-featured-image" src={current.imageUrl} alt={current.text?.trim() || 'Imagem compartilhada pelo mestre; sem descrição registrada'} /> : <div className="scene-art-placeholder" aria-hidden="true"><span>✦</span></div>}
      <div className="scene-current-copy">
        {current.text ? <p className="shared-context">{current.text}</p> : <p className="muted">O mestre compartilhou uma imagem com a mesa.</p>}
        <div className="shared-footer"><span>Por {creatorLabel(current.createdBy)}</span><span>{formatDateTime(current.createdAt)}</span></div>
        {canManage && <div className="share-control-actions"><button className="button button-quiet" onClick={() => onDeleteShare(current)} disabled={deletingShareId === current.id}>{deletingShareId === current.id ? 'Excluindo…' : 'Excluir publicação'}</button></div>}
      </div>
    </article> : <div className="scene-empty"><div className="scene-empty-mark" aria-hidden="true">✧</div><div><strong>A cena da aventura aparece aqui</strong><p>Quando o mestre compartilhar uma imagem ou descrição, todos os jogadores verão neste espaço.</p></div></div>}
    {previous.length > 0 && <details className="scene-history"><summary>Compartilhamentos anteriores <span>{previous.length}</span></summary><div className="share-list">{previous.map((share) => <article className="share-card" key={share.id}>{share.imageUrl && <img className="share-image" src={share.imageUrl} alt={share.text?.trim() || 'Imagem compartilhada pelo mestre; sem descrição registrada'} loading="lazy" />}{share.text && <p className="shared-context">{share.text}</p>}<div className="shared-footer"><span>Por {creatorLabel(share.createdBy)}</span><span>{formatDateTime(share.createdAt)}</span></div>{canManage && <div className="share-control-actions"><button className="button button-quiet" onClick={() => onDeleteShare(share)} disabled={deletingShareId === share.id}>{deletingShareId === share.id ? 'Excluindo…' : 'Excluir publicação'}</button></div>}</article>)}</div></details>}
  </section>;
}
