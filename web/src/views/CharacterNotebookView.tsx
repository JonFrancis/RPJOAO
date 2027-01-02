import { type CSSProperties, type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ApiError, apiRequest, jsonBody } from '../lib/api';
import { clampNotebookCardPosition, layoutNotebookCards, planNotebookCardCreation, moveNotebookCardInDirection, moveNotebookCardWithDropTarget, notebookBoardMetrics } from '../lib/notebook-layout.mjs';
import type { NotebookItem, NotebookMember, NotebookResponse } from '../lib/types';
import './CharacterNotebookView.css';

interface Props {
  characterId: string;
  focusNoteId?: string;
  onBack: () => void;
  onRegisterNavigationGuard: (guard: NotebookNavigationGuard | null) => void;
}
type ViewMode = 'book' | 'board';
type SaveState = 'saved' | 'saving' | 'error';

export interface NotebookNavigationGuard {
  flush: () => Promise<boolean>;
  hasPending: () => boolean;
}

function fingerprint(item: NotebookItem) {
  return JSON.stringify([item.title, item.content, item.sortOrder, item.x, item.y]);
}

function isAccessFailure(cause: unknown): cause is ApiError {
  return cause instanceof ApiError && (cause.status === 403 || cause.status === 404);
}

export function CharacterNotebookView({ characterId, focusNoteId, onBack, onRegisterNavigationGuard }: Props) {
  const [data, setData] = useState<NotebookResponse | null>(null);
  const [members, setMembers] = useState<NotebookMember[]>([]);
  const [view, setView] = useState<ViewMode>('book');
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [accessUnavailable, setAccessUnavailable] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [saveError, setSaveError] = useState('');
  const [shareTarget, setShareTarget] = useState('');
  const [sharing, setSharing] = useState(false);
  const [sharingOpen, setSharingOpen] = useState(false);
  const shareTriggerRef = useRef<HTMLButtonElement>(null);
  const shareCloseRef = useRef<HTMLButtonElement>(null);
  const [shareError, setShareError] = useState('');
  const [dragPreview, setDragPreview] = useState<{ id: string; x: number; y: number; swapId?: string; swapX?: number; swapY?: number } | null>(null);
  const [boardWidth, setBoardWidth] = useState(0);
  const [boardViewportHeight, setBoardViewportHeight] = useState(0);
  const boardRef = useRef<HTMLDivElement>(null);
  const pointerDragRef = useRef<{ id: string; pointerId: number; offsetX: number; offsetY: number; left: number; top: number; width: number; height: number; cardWidth: number; cardHeight: number; startX: number; startY: number } | null>(null);
  const [removingId, setRemovingId] = useState('');
  const savedVersions = useRef(new Map<string, string>());
  const savedPositions = useRef(new Map<string, { x: number | null; y: number | null }>());
  const latestItemsRef = useRef(new Map<string, NotebookItem>());
  const desiredSaveRef = useRef(new Map<string, NotebookItem>());
  const saveQueuesRef = useRef(new Map<string, Promise<boolean>>());
  const saveErrorsRef = useRef(new Map<string, string>());
  const navigationBusyRef = useRef(false);
  const [navigationBusy, setNavigationBusy] = useState(false);
  const focusAfterCardSelectRef = useRef(false);
  const activeCardInputRef = useRef<HTMLInputElement>(null);
  const currentNavigationGuardRef = useRef<NotebookNavigationGuard>({ flush: async () => false, hasPending: () => false });
  const notebookRequestGenerationRef = useRef(0);
  const activeReadControllerRef = useRef<AbortController | null>(null);
  const loadRequestInFlightRef = useRef(false);
  const loadingRef = useRef(true);

  function clearNotebookCache() {
    setData(null);
    setSelectedId('');
    latestItemsRef.current.clear();
    savedVersions.current.clear();
    savedPositions.current.clear();
    desiredSaveRef.current.clear();
    saveErrorsRef.current.clear();
    setSaveState('saved');
    setSaveError('');
  }

  async function load() {
    activeReadControllerRef.current?.abort();
    const controller = new AbortController();
    activeReadControllerRef.current = controller;
    const requestGeneration = ++notebookRequestGenerationRef.current;
    const hasCurrentCharacter = data?.character.id === characterId;
    if (hasCurrentCharacter) {
      loadingRef.current = false;
      setLoading(false);
    } else {
      loadingRef.current = true;
      setLoading(true);
      setData(null);
      setSelectedId('');
      setAccessUnavailable(false);
    }
    loadRequestInFlightRef.current = true;
    setError('');
    try {
      const next = await apiRequest<NotebookResponse>('/characters/' + characterId + '/notes', { signal: controller.signal });
      if (requestGeneration !== notebookRequestGenerationRef.current) return;
      setData(next);
      setAccessUnavailable(false);
      if (!next.items.some((item) => item.kind === 'page') && next.items.some((item) => item.kind === 'card')) setView('board');
      const initial = focusNoteId && next.items.some((item) => item.id === focusNoteId)
        ? focusNoteId
        : selectedId && next.items.some((item) => item.id === selectedId)
          ? selectedId
          : [...next.items].sort((a, b) => a.sortOrder - b.sortOrder)[0]?.id ?? '';
      setSelectedId(initial);
      latestItemsRef.current = new Map(next.items.map((item) => [item.id, item]));
      savedVersions.current = new Map(next.items.map((item) => [item.id, fingerprint(item)]));
      savedPositions.current = new Map(next.items.map((item) => [item.id, { x: item.x, y: item.y }]));
      desiredSaveRef.current.clear();
      saveErrorsRef.current.clear();
      setSaveState('saved');
      setSaveError('');
      if (next.access === 'owner') {
        try {
          const roster = await apiRequest<{ members: NotebookMember[] }>('/characters/' + characterId + '/notes/members', { signal: controller.signal });
          if (requestGeneration === notebookRequestGenerationRef.current) setMembers(roster.members);
        } catch (cause) {
          if (requestGeneration === notebookRequestGenerationRef.current) setShareError(cause instanceof Error ? cause.message : 'Não foi possível carregar os participantes da campanha.');
        }
      }
    } catch (cause) {
      if (controller.signal.aborted || requestGeneration !== notebookRequestGenerationRef.current) return;
      setError(cause instanceof Error ? cause.message : 'Não foi possível abrir este caderno.');
      if (isAccessFailure(cause) && (data?.access === 'shared' || accessUnavailable || !data)) {
        setAccessUnavailable(true);
        clearNotebookCache();
      }
    } finally {
      if (activeReadControllerRef.current === controller) activeReadControllerRef.current = null;
      if (requestGeneration === notebookRequestGenerationRef.current) {
        loadRequestInFlightRef.current = false;
        loadingRef.current = false;
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    void load();
    return () => {
      notebookRequestGenerationRef.current += 1;
      activeReadControllerRef.current?.abort();
      activeReadControllerRef.current = null;
    };
  }, [characterId, focusNoteId]);

  useEffect(() => {
    if (data?.access !== 'shared' || data.character.id !== characterId) return;
    let live = true;
    let inFlight = false;
    let controller: AbortController | null = null;
    const revalidateAccess = async () => {
      if (!live || inFlight || loadRequestInFlightRef.current) return;
      inFlight = true;
      const requestGeneration = ++notebookRequestGenerationRef.current;
      const requestController = new AbortController();
      controller = requestController;
      try {
        const next = await apiRequest<NotebookResponse>('/characters/' + characterId + '/notes', { signal: requestController.signal });
        if (!live || requestGeneration !== notebookRequestGenerationRef.current) return;
        setData(next);
        setAccessUnavailable(false);
        setError('');
        if (!next.items.some((item) => item.kind === 'page') && next.items.some((item) => item.kind === 'card')) setView('board');
        setSelectedId((current) => next.items.some((item) => item.id === current) ? current : [...next.items].sort((a, b) => a.sortOrder - b.sortOrder)[0]?.id ?? '');
        latestItemsRef.current = new Map(next.items.map((item) => [item.id, item]));
        savedVersions.current = new Map(next.items.map((item) => [item.id, fingerprint(item)]));
        savedPositions.current = new Map(next.items.map((item) => [item.id, { x: item.x, y: item.y }]));
      } catch (cause) {
        if (!live || requestController.signal.aborted || requestGeneration !== notebookRequestGenerationRef.current) return;
        setError(cause instanceof Error ? cause.message : 'Não foi possível validar este caderno compartilhado.');
        if (isAccessFailure(cause)) {
          setAccessUnavailable(true);
          clearNotebookCache();
        }
      } finally {
        inFlight = false;
        if (controller === requestController) controller = null;
      }
    };
    const timer = window.setInterval(() => { void revalidateAccess(); }, 30_000);
    return () => {
      live = false;
      window.clearInterval(timer);
      controller?.abort();
    };
  }, [data?.access, data?.character.id, characterId]);

  useEffect(() => {
    if (!sharingOpen) return;
    shareCloseRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setSharingOpen(false);
      shareTriggerRef.current?.focus();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [sharingOpen]);

  const canEdit = data?.access === 'owner';
  const pages = useMemo(() => [...(data?.items ?? [])].filter((item) => item.kind === 'page').sort((a, b) => a.sortOrder - b.sortOrder), [data]);
  const cards = useMemo(() => [...(data?.items ?? [])].filter((item) => item.kind === 'card').sort((a, b) => a.sortOrder - b.sortOrder), [data]);
  const visibleItems = view === 'book' ? pages : cards;
  const mobileBoard = window.matchMedia('(max-width: 640px)').matches;
  const fallbackBoardWidth = mobileBoard ? Math.max(320, window.innerWidth - 32) : Math.max(360, window.innerWidth - 240);
  const boardMetrics = notebookBoardMetrics(boardWidth || fallbackBoardWidth, cards.length, mobileBoard, boardViewportHeight || window.innerHeight);
  const cardPositions = layoutNotebookCards(cards, boardMetrics);

  useLayoutEffect(() => {
    if (view !== 'board') return;
    const board = boardRef.current;
    if (!board) return;
    const measure = () => {
      const nextWidth = board.clientWidth;
      const nextHeight = window.innerHeight;
      setBoardWidth((current) => current === nextWidth ? current : nextWidth);
      setBoardViewportHeight((current) => current === nextHeight ? current : nextHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    window.addEventListener('resize', measure, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [view, characterId, cards.length, loading]);
  const active = visibleItems.find((item) => item.id === selectedId) ?? visibleItems[0] ?? null;

  function updateSaveIndicator() {
    const firstError = saveErrorsRef.current.values().next().value as string | undefined;
    if (firstError) {
      setSaveState('error');
      setSaveError(firstError);
      return;
    }
    const hasDirtyItem = [...latestItemsRef.current.values()].some((item) => savedVersions.current.get(item.id) !== fingerprint(item));
    if (saveQueuesRef.current.size || desiredSaveRef.current.size || hasDirtyItem) {
      setSaveState('saving');
      setSaveError('');
      return;
    }
    setSaveState('saved');
    setSaveError('');
  }

  function savedCardPositionSnapshot() {
    return [...latestItemsRef.current.values()]
      .filter((item) => item.kind === 'card')
      .map((item) => {
        const position = savedPositions.current.get(item.id) ?? { x: item.x, y: item.y };
        return { id: item.id, x: position.x, y: position.y };
      });
  }

  async function persistItem(itemId: string): Promise<boolean> {
    const initial = latestItemsRef.current.get(itemId);
    if (!canEdit || !initial) return true;
    desiredSaveRef.current.set(itemId, initial);
    const running = saveQueuesRef.current.get(itemId);
    if (running) {
      const succeeded = await running;
      if (!succeeded) return false;
      const latest = latestItemsRef.current.get(itemId);
      if (!latest || savedVersions.current.get(itemId) === fingerprint(latest)) return true;
      return persistItem(itemId);
    }
    const operation = Promise.resolve().then(async () => {
      while (true) {
        const item = latestItemsRef.current.get(itemId) ?? desiredSaveRef.current.get(itemId);
        if (!item) {
          desiredSaveRef.current.delete(itemId);
          return true;
        }
        const key = fingerprint(item);
        if (savedVersions.current.get(itemId) === key) {
          desiredSaveRef.current.delete(itemId);
          saveErrorsRef.current.delete(itemId);
          return true;
        }
        desiredSaveRef.current.set(itemId, item);
        updateSaveIndicator();
        const persistedPosition = savedPositions.current.get(itemId) ?? { x: item.x, y: item.y };
        const positionChanged = item.x !== persistedPosition.x || item.y !== persistedPosition.y;
        const body: Record<string, unknown> = {
          kind: item.kind,
          title: item.title,
          content: item.content,
          sortOrder: item.sortOrder,
        };
        if (positionChanged) {
          body.x = item.x;
          body.y = item.y;
          body.expectedPosition = persistedPosition;
          if (item.kind === 'card') body.expectedPositions = savedCardPositionSnapshot();
        }

        let saved: NotebookItem;
        try {
          const response = await apiRequest<{ item: NotebookItem }>('/characters/' + characterId + '/notes/' + itemId, {
            method: 'PATCH',
            body: jsonBody(body),
          });
          saved = response.item;
          savedPositions.current.set(itemId, { x: saved.x, y: saved.y });
          const newest = latestItemsRef.current.get(itemId) ?? item;
          const keepLocalPosition = newest.x !== item.x || newest.y !== item.y;
          const reconciled: NotebookItem = {
            ...saved,
            kind: newest.kind !== item.kind ? newest.kind : saved.kind,
            title: newest.title !== item.title ? newest.title : saved.title,
            content: newest.content !== item.content ? newest.content : saved.content,
            sortOrder: newest.sortOrder !== item.sortOrder ? newest.sortOrder : saved.sortOrder,
            ...(keepLocalPosition ? { x: newest.x, y: newest.y } : {}),
          };
          latestItemsRef.current.set(itemId, reconciled);
          setData((current) => current
            ? { ...current, items: current.items.map((candidate) => candidate.id === itemId ? reconciled : candidate) }
            : current);
          savedVersions.current.set(itemId, fingerprint(saved));
          saveErrorsRef.current.delete(itemId);
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : 'Não foi possível salvar esta página.';
          saveErrorsRef.current.set(itemId, message);
          if (cause instanceof ApiError && cause.status === 409) setError(message);
          updateSaveIndicator();
          return false;
        }
        const newest = latestItemsRef.current.get(itemId);
        if (!newest || fingerprint(newest) === fingerprint(saved)) {
          desiredSaveRef.current.delete(itemId);
          return true;
        }
        desiredSaveRef.current.set(itemId, newest);
      }
    });
    let tracked: Promise<boolean>;
    tracked = operation.finally(() => {
      if (saveQueuesRef.current.get(itemId) === tracked) saveQueuesRef.current.delete(itemId);
      updateSaveIndicator();
    });
    saveQueuesRef.current.set(itemId, tracked);
    updateSaveIndicator();
    return tracked;
  }

  async function saveAllDirty(): Promise<boolean> {
    if (!canEdit) return true;
    for (const item of [...latestItemsRef.current.values()]) {
      if (savedVersions.current.get(item.id) !== fingerprint(item) || saveErrorsRef.current.has(item.id)) {
        if (!(await persistItem(item.id))) return false;
      }
    }
    updateSaveIndicator();
    return saveErrorsRef.current.size === 0;
  }

  async function withSaveGuard(action: () => void | Promise<void>): Promise<boolean> {
    if (navigationBusyRef.current) return false;
    navigationBusyRef.current = true;
    setNavigationBusy(true);
    try {
      if (!(await saveAllDirty())) return false;
      await action();
      return true;
    } finally {
      navigationBusyRef.current = false;
      setNavigationBusy(false);
    }
  }

  function hasPendingEdits(): boolean {
    if (!canEdit) return false;
    return saveQueuesRef.current.size > 0
      || desiredSaveRef.current.size > 0
      || saveErrorsRef.current.size > 0
      || [...latestItemsRef.current.values()].some((item) => savedVersions.current.get(item.id) !== fingerprint(item));
  }

  currentNavigationGuardRef.current = {
    flush: () => withSaveGuard(async () => {}),
    hasPending: hasPendingEdits,
  };

  useEffect(() => {
    const registeredGuard: NotebookNavigationGuard = {
      flush: () => currentNavigationGuardRef.current.flush(),
      hasPending: () => currentNavigationGuardRef.current.hasPending(),
    };
    onRegisterNavigationGuard(registeredGuard);
    return () => onRegisterNavigationGuard(null);
  }, [onRegisterNavigationGuard]);

  useEffect(() => {
    if (view === 'board' && active?.kind === 'card' && focusAfterCardSelectRef.current) {
      activeCardInputRef.current?.focus();
      focusAfterCardSelectRef.current = false;
    }
  }, [active?.id, active?.kind, view]);

  useEffect(() => {
    if (!canEdit || !active) return;
    if (savedVersions.current.get(active.id) === fingerprint(active) && !saveErrorsRef.current.has(active.id)) return;
    const timeout = window.setTimeout(() => { void persistItem(active.id); }, 650);
    return () => window.clearTimeout(timeout);
  }, [active?.id, active?.title, active?.content, active?.sortOrder, active?.x, active?.y, canEdit, characterId]);
  function updateItem(itemId: string, patch: Partial<NotebookItem>) {
    const previous = latestItemsRef.current.get(itemId);
    if (!previous) return;
    const updated = { ...previous, ...patch };
    latestItemsRef.current.set(itemId, updated);
    setData((current) => current
      ? { ...current, items: current.items.map((item) => item.id === itemId ? updated : item) }
      : current);
    updateSaveIndicator();
  }

  function updateActive(patch: Partial<NotebookItem>) {
    if (!active || !canEdit || navigationBusyRef.current) return;
    updateItem(active.id, patch);
  }

  async function createItem(kind: 'page' | 'card') {
    if (!canEdit || !data || navigationBusyRef.current) return;
    setError('');
    try {
      await withSaveGuard(async () => {
        const currentItems = [...latestItemsRef.current.values()];
        const itemsOfKind = currentItems.filter((item) => item.kind === kind);
        const sortOrder = itemsOfKind.reduce((next, item) => Math.max(next, item.sortOrder + 1), 0);
        let cardPosition = { x: 0, y: 0 };
        let reflowPositions: Array<{ id: string; x: number; y: number }> = [];
        if (kind === 'card') {
          const currentCards = currentItems.filter((item) => item.kind === 'card').sort((a, b) => a.sortOrder - b.sortOrder);
          const board = boardRef.current;
          const mobile = window.matchMedia('(max-width: 640px)').matches;
          const width = board?.clientWidth || boardWidth || (mobile ? Math.max(320, window.innerWidth - 32) : Math.max(360, window.innerWidth - 240));
          const currentMetrics = notebookBoardMetrics(width, currentCards.length, mobile, window.innerHeight);
          const nextMetrics = notebookBoardMetrics(width, currentCards.length + 1, mobile, window.innerHeight);
          const currentHeight = board?.clientHeight || currentMetrics.height;
          const plan = planNotebookCardCreation(currentCards, currentMetrics, nextMetrics, currentHeight);
          cardPosition = plan.position;
          reflowPositions = plan.positions;
        }
        const created = await apiRequest<{ item: NotebookItem; items: NotebookItem[] }>('/characters/' + characterId + '/notes', {
          method: 'POST',
          body: jsonBody({
            kind,
            title: kind === 'page' ? 'Nova página' : 'Novo cartão',
            content: '',
            sortOrder,
            x: cardPosition.x,
            y: cardPosition.y,
            ...(kind === 'card' ? {
              expectedPositions: savedCardPositionSnapshot(),
              reflowPositions,
            } : {}),
          }),
        });
        created.items.forEach((item) => {
          latestItemsRef.current.set(item.id, item);
          savedVersions.current.set(item.id, fingerprint(item));
          savedPositions.current.set(item.id, { x: item.x, y: item.y });
          desiredSaveRef.current.delete(item.id);
          saveErrorsRef.current.delete(item.id);
        });
        latestItemsRef.current.set(created.item.id, created.item);
        savedVersions.current.set(created.item.id, fingerprint(created.item));
        savedPositions.current.set(created.item.id, { x: created.item.x, y: created.item.y });
        setData((current) => current ? {
          ...current,
          items: [...current.items.map((item) => created.items.find((updated) => updated.id === item.id) ?? item), created.item],
        } : current);
        setSelectedId(created.item.id);
        setView(kind === 'page' ? 'book' : 'board');
        updateSaveIndicator();
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível criar o item.');
    }
  }

  async function deleteActive() {
    if (!canEdit || !active || navigationBusyRef.current) return;
    if (!window.confirm('Excluir este item do caderno? Esta ação não pode ser desfeita.')) return;
    const itemId = active.id;
    setRemovingId(itemId);
    setError('');
    try {
      await withSaveGuard(async () => {
        await apiRequest<void>('/characters/' + characterId + '/notes/' + itemId, { method: 'DELETE' });
        latestItemsRef.current.delete(itemId);
        savedVersions.current.delete(itemId);
        savedPositions.current.delete(itemId);
        desiredSaveRef.current.delete(itemId);
        saveErrorsRef.current.delete(itemId);
        await load();
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível remover o item.');
    } finally {
      setRemovingId('');
    }
  }

  function selectItem(itemId: string) {
    void withSaveGuard(() => setSelectedId(itemId));
  }

  async function openCard(itemId: string) {
    focusAfterCardSelectRef.current = true;
    const saved = await withSaveGuard(() => setSelectedId(itemId));
    if (!saved) focusAfterCardSelectRef.current = false;
  }

  function chooseView(next: ViewMode) {
    if (next === view) return;
    void withSaveGuard(() => {
      setView(next);
      const nextItems = next === 'book' ? pages : cards;
      if (!nextItems.some((item) => item.id === selectedId)) setSelectedId(nextItems[0]?.id ?? '');
    });
  }

  function moveSelection(delta: number) {
    if (!active) return;
    const index = visibleItems.findIndex((item) => item.id === active.id);
    const next = visibleItems[(index + delta + visibleItems.length) % visibleItems.length];
    if (next) selectItem(next.id);
  }

  async function saveCardMove(
    itemId: string,
    position: { x: number; y: number },
    swappedItem?: { id: string; position: { x: number; y: number } },
  ) {
    const normalizedPosition = { x: Math.round(position.x), y: Math.round(position.y) };
    const positions = [
      { id: itemId, ...normalizedPosition },
      ...(swappedItem ? [{
        id: swappedItem.id,
        x: Math.round(swappedItem.position.x),
        y: Math.round(swappedItem.position.y),
      }] : []),
    ];
    const response = await apiRequest<{ items: NotebookItem[] }>('/characters/' + characterId + '/notes/positions', {
      method: 'PATCH',
      body: jsonBody({
        positions,
        expectedPositions: savedCardPositionSnapshot(),
      }),
    });
    const returnedItems = new Map(response.items.map((item) => [item.id, item]));
    if (positions.some(({ id }) => !returnedItems.has(id))) {
      throw new Error('O servidor não confirmou todas as posições do quadro.');
    }
    response.items.forEach((item) => {
      latestItemsRef.current.set(item.id, item);
      savedVersions.current.set(item.id, fingerprint(item));
      savedPositions.current.set(item.id, { x: item.x, y: item.y });
      desiredSaveRef.current.delete(item.id);
      saveErrorsRef.current.delete(item.id);
    });
    setData((current) => current
      ? { ...current, items: current.items.map((item) => returnedItems.get(item.id) ?? item) }
      : current);
    updateSaveIndicator();
  }

  function moveActiveCard(axis: 'x' | 'y', delta: number) {
    if (!active || active.kind !== 'card') return;
    const activeIndex = cards.findIndex((card) => card.id === active.id);
    if (activeIndex < 0) return;
    const displayed = cardPositions[activeIndex];
    const otherPositions = cardPositions.filter((_, index) => index !== activeIndex);
    const otherCards = cards.filter((_, index) => index !== activeIndex);
    const move = moveNotebookCardInDirection(displayed, axis, delta, otherPositions, boardMetrics);
    if (move.position.x === displayed.x && move.position.y === displayed.y && move.swappedIndex < 0) return;
    const swappedItem = move.swappedIndex >= 0
      ? otherCards[move.swappedIndex]
      : undefined;
    void withSaveGuard(async () => {
      await saveCardMove(active.id, move.position, swappedItem ? { id: swappedItem.id, position: displayed } : undefined);
      setSelectedId(active.id);
    }).catch((cause) => {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar a nova posição do cartão.');
    });
  }

  function startCardDrag(event: PointerEvent<HTMLButtonElement>, card: NotebookItem) {
    if (!canEdit || navigationBusyRef.current || event.button !== 0 || !boardRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    const cardElement = event.currentTarget.closest('.notebook-card');
    const cardBounds = cardElement?.getBoundingClientRect();
    const boardBounds = boardRef.current.getBoundingClientRect();
    const width = boardRef.current.clientWidth;
    const height = boardRef.current.clientHeight;
    const left = boardBounds.left + boardRef.current.clientLeft;
    const top = boardBounds.top + boardRef.current.clientTop;
    if (!cardBounds || !width || !height) return;
    const cardIndex = cards.findIndex((item) => item.id === card.id);
    if (cardIndex < 0) return;
    const displayedPosition = cardPositions[cardIndex];
    pointerDragRef.current = {
      id: card.id,
      pointerId: event.pointerId,
      offsetX: event.clientX - cardBounds.left,
      offsetY: event.clientY - cardBounds.top,
      left,
      top,
      width,
      height,
      cardWidth: cardBounds.width,
      cardHeight: cardBounds.height,
      startX: displayedPosition.x,
      startY: displayedPosition.y,
    };
    setDragPreview({ id: card.id, x: displayedPosition.x, y: displayedPosition.y });
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveCard(event: PointerEvent<HTMLDivElement>) {
    const drag = pointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const maxX = Math.max(0, ((drag.width - drag.cardWidth) / drag.width) * 100);
    const maxY = Math.max(0, ((drag.height - drag.cardHeight) / drag.height) * 100);
    const x = Math.round(Math.max(0, Math.min(maxX, ((event.clientX - drag.left - drag.offsetX) / drag.width) * 100)));
    const y = Math.round(Math.max(0, Math.min(maxY, ((event.clientY - drag.top - drag.offsetY) / drag.height) * 100)));
    const cardIndex = cards.findIndex((card) => card.id === drag.id);
    const otherPositions = cardPositions.filter((_, index) => index !== cardIndex);
    const otherCards = cards.filter((_, index) => index !== cardIndex);
    const move = moveNotebookCardWithDropTarget(
      { x: drag.startX, y: drag.startY },
      { x, y },
      { x: event.clientX - drag.left, y: event.clientY - drag.top },
      otherPositions,
      boardMetrics,
    );
    if (move.swappedIndex >= 0) {
      setDragPreview({
        id: drag.id,
        ...move.position,
        swapId: otherCards[move.swappedIndex]?.id,
        swapX: drag.startX,
        swapY: drag.startY,
      });
      return;
    }
    setDragPreview({ id: drag.id, ...move.position });
  }

  function endCardDrag(event: PointerEvent<HTMLDivElement>) {
    const drag = pointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const maxX = Math.max(0, ((drag.width - drag.cardWidth) / drag.width) * 100);
    const maxY = Math.max(0, ((drag.height - drag.cardHeight) / drag.height) * 100);
    const x = Math.round(Math.max(0, Math.min(maxX, ((event.clientX - drag.left - drag.offsetX) / drag.width) * 100)));
    const y = Math.round(Math.max(0, Math.min(maxY, ((event.clientY - drag.top - drag.offsetY) / drag.height) * 100)));
    const cardIndex = cards.findIndex((card) => card.id === drag.id);
    const otherPositions = cardPositions.filter((_, index) => index !== cardIndex);
    const otherCards = cards.filter((_, index) => index !== cardIndex);
    const move = moveNotebookCardWithDropTarget(
      { x: drag.startX, y: drag.startY },
      { x, y },
      { x: event.clientX - drag.left, y: event.clientY - drag.top },
      otherPositions,
      boardMetrics,
    );
    pointerDragRef.current = null;
    setDragPreview(null);
    const swappedItem = move.swappedIndex >= 0
      ? otherCards[move.swappedIndex]
      : undefined;
    void withSaveGuard(async () => {
      await saveCardMove(
        drag.id,
        move.position,
        swappedItem ? { id: swappedItem.id, position: { x: drag.startX, y: drag.startY } } : undefined,
      );
      setSelectedId(drag.id);
    }).catch((cause) => {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar a nova posição do cartão.');
    });
  }

  function cancelCardDrag(event: PointerEvent<HTMLDivElement>) {
    if (pointerDragRef.current?.pointerId !== event.pointerId) return;
    pointerDragRef.current = null;
    setDragPreview(null);
  }
  async function changeShare(scope: 'notebook' | 'page', revoke = false, grant?: { id?: string; userId: string; noteId?: string | null }) {
    const noteId = scope === 'page' ? (grant?.noteId ?? active?.id) : undefined;
    const userId = grant?.userId ?? shareTarget;
    if (!userId || (scope === 'page' && !noteId) || navigationBusyRef.current) return;
    setSharing(true);
    setShareError('');
    try {
      await withSaveGuard(async () => {
        const body = revoke ? { shareId: grant?.id } : { scope, ...(scope === 'page' ? { noteId } : {}), userId };
        await apiRequest<void>('/characters/' + characterId + '/notes/shares', {
          method: revoke ? 'DELETE' : 'POST',
          body: jsonBody(body),
        });
        await load();
        setShareTarget('');
      });
    } catch (cause) {
      setShareError(cause instanceof Error ? cause.message : 'Não foi possível atualizar o compartilhamento.');
    } finally {
      setSharing(false);
    }
  }
  if (loading) return <main className="notebook-page"><div className="loading-card">Abrindo o caderno…</div></main>;
  if (error && !data) return <main className="notebook-page"><section className="card error-state"><h1 className="serif">{accessUnavailable ? 'Acesso ao caderno indisponível' : 'Caderno indisponível'}</h1><p className="muted">{accessUnavailable ? 'Este caderno não está mais disponível ou você não tem mais acesso. ' + error : error}</p><div className="notebook-load-error-actions"><button className="button button-secondary" onClick={() => void load()} disabled={loading}>Tentar carregar novamente</button><button className="button button-quiet" onClick={onBack}>Voltar</button></div></section></main>;
  if (!data) return null;

  const allGrants = [
    ...(data.notebookShares ?? []).map((grant) => ({ ...grant, scope: 'notebook' as const, noteId: null })),
    ...(data.pageShares ?? []).map((grant) => ({ ...grant, scope: 'page' as const })),
  ];
  const character = data.character;
  return <main className={canEdit ? 'notebook-page is-editable' : 'notebook-page'}>
    <div className="page-toolbar notebook-toolbar">
      <button className="back-link" onClick={onBack} disabled={navigationBusy}>← Voltar</button>
      <div className="notebook-heading"><p className="eyebrow">{character.campaignName}</p><h1 className="serif">Anotações · {character.name}</h1></div>
      <span className={saveState === 'error' ? 'notebook-save-state is-error' : 'notebook-save-state'} role="status" aria-live="polite">
        {saveState === 'saving' ? 'Salvando…' : saveState === 'error' ? 'Falha ao salvar' : 'Salvo automaticamente'}
      </span>
    </div>
    {error && <div className="inline-alert is-error notebook-refresh-error" role="alert"><span>{error}</span>{data && <button className="button button-quiet" onClick={() => void load()} disabled={loading}>Tentar atualizar</button>}</div>}
    {saveError && saveState === 'error' && !error && <div className="inline-alert is-error notebook-save-error" role="alert"><span>{saveError}</span><button className="button button-quiet" onClick={() => void saveAllDirty()} disabled={navigationBusy}>Tentar salvar novamente</button></div>}
    {data.access === 'shared' && <div className="inline-alert is-info">Caderno compartilhado com você · somente leitura.</div>}
    <nav className="notebook-view-nav" aria-label="Visualização do caderno">
      <button className={view === 'book' ? 'sheet-nav__item sheet-nav__item--active' : 'sheet-nav__item'} aria-pressed={view === 'book'} onClick={() => chooseView('book')} disabled={navigationBusy}>Livro</button>
      <button className={view === 'board' ? 'sheet-nav__item sheet-nav__item--active' : 'sheet-nav__item'} aria-pressed={view === 'board'} onClick={() => chooseView('board')} disabled={navigationBusy}>Quadro de cartões</button>
      {canEdit && <button
        ref={shareTriggerRef}
        className="button button-quiet notebook-share-trigger"
        aria-expanded={sharingOpen}
        aria-controls="notebook-share-dialog"
        onClick={() => setSharingOpen(true)}
        disabled={navigationBusy}
      >Compartilhar</button>}
      {canEdit && <div className="notebook-create-actions"><button className="button button-secondary" onClick={() => void createItem('page')} disabled={navigationBusy}>Nova página</button><button className="button button-secondary" onClick={() => void createItem('card')} disabled={navigationBusy}>Novo cartão</button></div>}
    </nav>

    {view === 'book' && <section className="notebook-book" aria-label="Páginas do caderno">
      <aside className="notebook-page-index"><p className="eyebrow">Páginas</p>{pages.length ? pages.map((page, index) => <button key={page.id} className={active?.id === page.id ? 'notebook-index-item is-active' : 'notebook-index-item'} onClick={() => selectItem(page.id)} disabled={navigationBusy}><span>{String(index + 1).padStart(2, '0')}</span>{page.title || 'Sem título'}</button>) : <p className="muted">Nenhuma página ainda.</p>}</aside>
      <section className="notebook-paper">
        {active ? <>
          <div className="notebook-page-controls"><button className="button button-quiet" onClick={() => moveSelection(-1)} disabled={pages.length < 2 || navigationBusy}>← Anterior</button><span>{pages.findIndex((item) => item.id === active.id) + 1} de {pages.length}</span><button className="button button-quiet" onClick={() => moveSelection(1)} disabled={pages.length < 2 || navigationBusy}>Próxima →</button></div>
          <input className="notebook-title-input" aria-label="Título da página" value={active.title} onChange={(event) => updateActive({ title: event.target.value })} readOnly={!canEdit || navigationBusy} placeholder="Título da página" />
          <textarea className="notebook-content-input" aria-label="Conteúdo da página" value={active.content} onChange={(event) => updateActive({ content: event.target.value })} readOnly={!canEdit || navigationBusy} placeholder="Escreva suas anotações…" />
          {canEdit && <button className="button button-quiet notebook-delete" onClick={() => void deleteActive()} disabled={removingId === active.id || navigationBusy}>{removingId === active.id ? 'Removendo…' : 'Excluir página'}</button>}
        </> : <div className="notebook-empty"><h2 className="serif">Seu caderno começa aqui</h2><p className="muted">Crie uma página para registrar pistas, personagens e acontecimentos.</p>{canEdit && <button className="button button-primary" onClick={() => void createItem('page')} disabled={navigationBusy}>Criar primeira página</button>}</div>}
      </section>
    </section>}

    {view === 'board' && <section className="notebook-board-wrap">
      <div className="notebook-board-help">{canEdit ? 'Arraste um cartão para reorganizar; ao soltar sobre outro, eles trocam de lugar. As setas movem um espaço por vez.' : 'Cartões compartilhados com você.'}</div>
      <div ref={boardRef} className="notebook-board" style={{ height: boardMetrics.height + 'px', minHeight: boardMetrics.height + 'px' }} role="region" aria-label="Quadro de cartões" onPointerMove={moveCard} onPointerUp={endCardDrag} onPointerCancel={cancelCardDrag}>
        {cards.map((card, index) => {
          const position = dragPreview?.id === card.id
            ? { x: dragPreview.x, y: dragPreview.y }
            : dragPreview?.swapId === card.id && dragPreview.swapX != null && dragPreview.swapY != null
              ? { x: dragPreview.swapX, y: dragPreview.swapY }
              : cardPositions[index];
          const { x, y } = clampNotebookCardPosition(position, boardMetrics);
          const title = card.title || 'Sem título';
          return <article
            className={active?.id === card.id ? 'notebook-card is-selected' : 'notebook-card'}
            key={card.id}
            data-card-id={card.id}
            style={{ '--card-x': x + '%', '--card-y': y + '%' } as CSSProperties}
          >
            {active?.id === card.id ? <>
              <div className={canEdit ? 'notebook-card-title-row has-grip' : 'notebook-card-title-row'}>
                <input ref={activeCardInputRef} aria-label="Título do cartão" value={active.title} onChange={(event) => updateActive({ title: event.target.value })} readOnly={!canEdit || navigationBusy} />
                {canEdit && <button type="button" className="notebook-card-grip" aria-label={'Mover o cartão ' + title} onPointerDown={(event) => startCardDrag(event, card)} disabled={navigationBusy}>⠿</button>}
              </div>
              <textarea aria-label="Conteúdo do cartão" value={active.content} onChange={(event) => updateActive({ content: event.target.value })} readOnly={!canEdit || navigationBusy} placeholder="Anotação curta…" />
              {canEdit && <div className="notebook-card-move" aria-label="Mover cartão com as setas">
                <button type="button" aria-label="Mover cartão para cima" disabled={navigationBusy} onClick={() => moveActiveCard('y', -3)}>↑</button>
                <button type="button" aria-label="Mover cartão para baixo" disabled={navigationBusy} onClick={() => moveActiveCard('y', 3)}>↓</button>
                <button type="button" aria-label="Mover cartão para a esquerda" disabled={navigationBusy} onClick={() => moveActiveCard('x', -3)}>←</button>
                <button type="button" aria-label="Mover cartão para a direita" disabled={navigationBusy} onClick={() => moveActiveCard('x', 3)}>→</button>
                <button type="button" className="notebook-card-delete button button-quiet" onClick={() => void deleteActive()} disabled={removingId === active.id || navigationBusy}>{removingId === active.id ? "Removendo…" : "Excluir cartão"}</button>
              </div>}
            </> : <>
              {canEdit && <button type="button" className="notebook-card-grip" aria-label={'Mover o cartão ' + title} onPointerDown={(event) => startCardDrag(event, card)} disabled={navigationBusy}>⠿</button>}
              <button type="button" className="notebook-card-summary" aria-label={'Abrir cartão: ' + title} onClick={() => void openCard(card.id)} disabled={navigationBusy}>
              <strong>{title}</strong><span>{card.content || 'Abrir cartão para escrever.'}</span>
              </button>
            </>}
          </article>;
        })}
        {cards.length === 0 && <div className="notebook-empty"><h2 className="serif">Nenhum cartão</h2><p className="muted">Use cartões para ideias rápidas e mova cada um pelo quadro.</p>{canEdit && <button className="button button-primary" onClick={() => void createItem('card')} disabled={navigationBusy}>Criar primeiro cartão</button>}</div>}
      </div>
    </section>}

    {canEdit && sharingOpen && <div
      className="notebook-share-overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) setSharingOpen(false);
      }}
    >
      <section
        id="notebook-share-dialog"
        className="notebook-share-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="notebook-sharing-heading"
      >
        <header className="notebook-share-dialog__header">
          <div><p className="eyebrow">Acesso</p><h2 id="notebook-sharing-heading" className="serif">Compartilhar anotações</h2></div>
          <button
            ref={shareCloseRef}
            type="button"
            className="button button-quiet"
            onClick={() => {
              setSharingOpen(false);
              shareTriggerRef.current?.focus();
            }}
          >Fechar</button>
        </header>
        <p className="muted">Quem recebe pode ler o caderno ou a página selecionada, sem editar.</p>
        <div className="notebook-share-form">
          <label className="field"><span>Participante da campanha</span><select value={shareTarget} onChange={(event) => setShareTarget(event.target.value)} disabled={sharing || navigationBusy}><option value="">Escolha alguém</option>{members.map((member) => <option key={member.id} value={member.id}>{member.displayName || member.username}</option>)}</select></label>
          <button className="button button-secondary" onClick={() => void changeShare('notebook')} disabled={sharing || navigationBusy || !shareTarget}>{sharing ? 'Salvando…' : 'Compartilhar caderno'}</button>
          <button className="button button-secondary" onClick={() => void changeShare('page')} disabled={sharing || navigationBusy || !shareTarget || view !== 'book' || !active}>Compartilhar página aberta</button>
        </div>
        {shareError && <p className="form-message is-error" role="alert">{shareError}</p>}
        {allGrants.length > 0 && <div className="notebook-grants"><h3>Compartilhamentos ativos</h3>{allGrants.map((grant, index) => <div className="notebook-grant-row" key={grant.scope + '-' + (grant.noteId ?? 'all') + '-' + grant.userId + '-' + index}><span>{grant.displayName || grant.username} · {grant.scope === 'notebook' ? 'caderno inteiro' : 'página: ' + (data.items.find((item) => item.id === grant.noteId)?.title ?? 'compartilhada')}</span><button className="button button-quiet" onClick={() => void changeShare(grant.scope, true, { id: grant.id, userId: grant.userId, noteId: grant.noteId })} disabled={sharing || navigationBusy}>Revogar</button></div>)}</div>}
      </section>
    </div>}
  </main>;
}
