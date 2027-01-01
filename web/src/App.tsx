import { useCallback, useEffect, useRef, useState } from 'react';
import './App.css';
import { apiRequest, jsonBody } from './lib/api';
import { formatElapsed } from './lib/format';
import type { SessionClock, Theme, User } from './lib/types';
import { AdminView } from './views/AdminView';
import { AuthView } from './views/AuthView';
import { CharacterSheetView } from './views/CharacterSheetView';
import { CharacterNotebookView, type NotebookNavigationGuard } from './views/CharacterNotebookView';
import { CharacterWizard } from './views/CharacterWizard';
import { DashboardView } from './views/DashboardView';
import { SessionView } from './views/SessionView';
import { ProfileSecurityView } from './views/ProfileSecurityView';

type SheetTab = 'summary' | 'skills' | 'combat' | 'spells' | 'equipment';
type Route =
  | { page: 'dashboard' }
  | { page: 'session'; campaignId: string }
  | { page: 'sheet'; characterId: string; tab: SheetTab }
  | { page: 'notebook'; characterId: string; noteId?: string; from: 'dashboard' | 'sheet' }
  | { page: 'create'; campaignId?: string; characterId?: string; manual?: boolean }
  | { page: 'admin' }
  | { page: 'profile' };

const themeChoices: Array<{ id: Theme; label: string; icon: string }> = [
  { id: 'light', label: 'Claro (Pergaminho)', icon: '☀' },
  { id: 'medium', label: 'Médio (Bosque)', icon: '🌗' },
  { id: 'dark', label: 'Escuro (Obsidiana)', icon: '🌕' },
];

function parseRoute(): Route {
  const value = window.location.hash.replace(/^#/, '') || '/dashboard';
  const [path, query = ''] = value.split('?');
  if (path === '/admin') return { page: 'admin' };
  if (path === '/profile') return { page: 'profile' };
  const session = path.match(/^\/campaign\/([^/]+)$/);
  if (session) return { page: 'session', campaignId: decodeURIComponent(session[1]) };
  const notebook = path.match(/^\/character\/([^/]+)\/notes$/);
  if (notebook) {
    const queryParams = new URLSearchParams(query);
    return { page: 'notebook', characterId: decodeURIComponent(notebook[1]), noteId: queryParams.get('note') || undefined, from: queryParams.get('from') === 'sheet' ? 'sheet' : 'dashboard' };
  }
  const sheet = path.match(/^\/character\/([^/]+)$/);
  if (sheet) {
    const characterId = decodeURIComponent(sheet[1]);
    const tabParam = new URLSearchParams(query).get('tab');
    if (tabParam === 'notes') return { page: 'notebook', characterId, from: 'sheet' };
    const tab: SheetTab =
      tabParam === 'skills' || tabParam === 'combat' || tabParam === 'spells' || tabParam === 'equipment'
        ? tabParam
        : 'summary';
    return { page: 'sheet', characterId, tab };
  }
  const create = path.match(/^\/create(?:\/([^/]+))?(?:\/([^/]+))?$/);
  if (create) return {
    page: 'create',
    campaignId: create[1] && create[1] !== '_' ? decodeURIComponent(create[1]) : undefined,
    characterId: create[2] ? decodeURIComponent(create[2]) : undefined,
    manual: new URLSearchParams(query).get('mode') === 'manual',
  };
  return { page: 'dashboard' };
}
function routeHash(route: Route): string {
  if (route.page === 'dashboard') return '#/dashboard';
  if (route.page === 'admin') return '#/admin';
  if (route.page === 'profile') return '#/profile';
  if (route.page === 'session') return `#/campaign/${encodeURIComponent(route.campaignId)}`;
  if (route.page === 'sheet') return `#/character/${encodeURIComponent(route.characterId)}?tab=${route.tab}`;
  if (route.page === 'notebook') return `#/character/${encodeURIComponent(route.characterId)}/notes?from=${route.from}${route.noteId ? `&note=${encodeURIComponent(route.noteId)}` : ''}`;
  return `#/create/${route.campaignId ? encodeURIComponent(route.campaignId) : '_'}${route.characterId ? `/${encodeURIComponent(route.characterId)}` : ''}${route.manual ? '?mode=manual' : ''}`;
}
function pageTitle(route: Route) {
  if (route.page === 'admin') return 'Administração';
  if (route.page === 'profile') return 'Conta';
  if (route.page === 'session') return 'Sessão da campanha';
  if (route.page === 'sheet') return 'Ficha do personagem';
  if (route.page === 'notebook') return 'Anotações';
  if (route.page === 'create') return 'Criação de personagem';
  return 'Suas campanhas';
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [route, setRoute] = useState<Route>(() => parseRoute());
  const [authReady, setAuthReady] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [bootstrapAvailable, setBootstrapAvailable] = useState(false);
  const [themeError, setThemeError] = useState('');
  const [activeSessionClock, setActiveSessionClock] = useState<SessionClock | null>(null);
  const [topbarNow, setTopbarNow] = useState(Date.now);
  const routeRef = useRef(route);
  routeRef.current = route;
  const notebookGuardRef = useRef<NotebookNavigationGuard | null>(null);
  const historyIndexRef = useRef(0);
  const lastKnownHashRef = useRef('');
  const navigationQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingPopHashRef = useRef<string | null>(null);
  const registerNotebookNavigationGuard = useCallback((guard: NotebookNavigationGuard | null) => {
    notebookGuardRef.current = guard;
  }, []);
  const reportActiveSessionClock = useCallback((clock: SessionClock | null) => setActiveSessionClock(clock), []);

  function serializeNavigation<T>(action: () => Promise<T>): Promise<T> {
    const operation = navigationQueueRef.current.then(() => action(), () => action());
    navigationQueueRef.current = operation.then(() => undefined, () => undefined);
    return operation;
  }

  useEffect(() => {
    if (route.page !== 'sheet') {
      setActiveSessionClock(null);
      return;
    }
    if (!activeSessionClock) return;
    setTopbarNow(Date.now());
    const interval = window.setInterval(() => setTopbarNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [route.page, activeSessionClock]);

  useEffect(() => {
    const stateIndex = (state: unknown): number | null => {
      if (!state || typeof state !== 'object') return null;
      const value = (state as Record<string, unknown>).__rpjoaoRouteIndex;
      return typeof value === 'number' && Number.isInteger(value) ? value : null;
    };
    const stateAtIndex = (index: number) => {
      const current = window.history.state;
      const base = current && typeof current === 'object' ? current as Record<string, unknown> : {};
      return { ...base, __rpjoaoRouteIndex: index };
    };
    const currentHash = () => window.location.hash || '#/dashboard';
    const initialIndex = stateIndex(window.history.state) ?? 0;
    const initialHash = currentHash();
    if (!window.location.hash || stateIndex(window.history.state) === null) {
      window.history.replaceState(stateAtIndex(initialIndex), '', initialHash);
    }
    historyIndexRef.current = initialIndex;
    lastKnownHashRef.current = initialHash;

    const commit = (nextRoute: Route, nextHash: string, nextIndex: number) => {
      routeRef.current = nextRoute;
      historyIndexRef.current = nextIndex;
      lastKnownHashRef.current = nextHash;
      setRoute(nextRoute);
    };
    const restorePop = async (previousHash: string, previousIndex: number, targetIndex: number, targetHash: string) => {
      if (currentHash() !== targetHash) return;
      const distance = previousIndex - targetIndex;
      if (distance === 0) {
        window.history.replaceState(stateAtIndex(previousIndex), '', previousHash);
        lastKnownHashRef.current = previousHash;
        return;
      }
      await new Promise<void>((resolve) => {
        const finishOnRestore = () => {
          if (currentHash() !== previousHash) return;
          window.clearTimeout(fallback);
          window.removeEventListener('popstate', finishOnRestore);
          resolve();
        };
        const fallback = window.setTimeout(() => {
          window.removeEventListener('popstate', finishOnRestore);
          if (currentHash() === targetHash) {
            window.history.replaceState(stateAtIndex(previousIndex), '', previousHash);
            lastKnownHashRef.current = previousHash;
          }
          resolve();
        }, 500);
        window.addEventListener('popstate', finishOnRestore);
        window.history.go(distance);
      });
    };
    const handlePopState = () => {
      const nextHash = currentHash();
      const indexFromState = stateIndex(window.history.state);
      pendingPopHashRef.current = nextHash === lastKnownHashRef.current ? null : nextHash;
      void serializeNavigation(async () => {
        if (currentHash() !== nextHash) return;
        const previousRoute = routeRef.current;
        const previousHash = lastKnownHashRef.current || routeHash(previousRoute);
        const previousIndex = historyIndexRef.current;
        const nextIndex = indexFromState ?? previousIndex - 1;
        const nextRoute = parseRoute();
        if (previousRoute.page !== 'notebook' || routeHash(previousRoute) === routeHash(nextRoute)) {
          commit(nextRoute, nextHash, nextIndex);
          return;
        }
        const guard = notebookGuardRef.current;
        if (!guard) {
          await restorePop(previousHash, previousIndex, nextIndex, nextHash);
          return;
        }
        let allowed = false;
        try {
          allowed = await guard.flush();
        } catch {
          allowed = false;
        }
        if (currentHash() !== nextHash) return;
        if (allowed) commit(nextRoute, nextHash, nextIndex);
        else await restorePop(previousHash, previousIndex, nextIndex, nextHash);
      }).catch(() => {});
    };
    const handleHashChange = () => {
      const nextHash = currentHash();
      if (pendingPopHashRef.current === nextHash) {
        pendingPopHashRef.current = null;
        return;
      }
      void serializeNavigation(async () => {
        if (currentHash() !== nextHash || nextHash === lastKnownHashRef.current) return;
        const previousRoute = routeRef.current;
        const previousHash = lastKnownHashRef.current || routeHash(previousRoute);
        const previousIndex = historyIndexRef.current;
        const nextRoute = parseRoute();
        const restoreHash = () => {
          if (currentHash() !== nextHash) return;
          window.history.replaceState(stateAtIndex(previousIndex), '', previousHash);
          lastKnownHashRef.current = previousHash;
        };
        if (previousRoute.page !== 'notebook' || routeHash(previousRoute) === routeHash(nextRoute)) {
          commit(nextRoute, nextHash, previousIndex);
          return;
        }
        const guard = notebookGuardRef.current;
        if (!guard) {
          restoreHash();
          return;
        }
        let allowed = false;
        try {
          allowed = await guard.flush();
        } catch {
          allowed = false;
        }
        if (currentHash() !== nextHash) return;
        if (allowed) commit(nextRoute, nextHash, previousIndex);
        else restoreHash();
      }).catch(() => {});
    };
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (routeRef.current.page !== 'notebook' || !notebookGuardRef.current?.hasPending()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', handleHashChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []);

  useEffect(() => {
    if (!user || !authReady) return;
    const shell = document.querySelector<HTMLElement>('.app-shell--workspace');
    const header = shell?.querySelector<HTMLElement>('.app-header');
    if (!shell || !header) return;
    const updateHeaderHeight = () => {
      shell.style.setProperty('--workspace-header-height', header.getBoundingClientRect().height + 'px');
    };
    updateHeaderHeight();
    const observer = new ResizeObserver(updateHeaderHeight);
    observer.observe(header);
    return () => {
      observer.disconnect();
      shell.style.removeProperty('--workspace-header-height');
    };
  }, [authReady, user]);

  useEffect(() => {
    let live = true;
    async function loadUser() {
      try {
        const current = await apiRequest<User>('/auth/me');
        if (live) { setUser(current); setAuthReady(true); }
      } catch {
        try {
          const status = await apiRequest<{ available: boolean }>('/auth/bootstrap-status');
          if (live) setBootstrapAvailable(status.available);
        } catch {
          if (live) setBootstrapAvailable(false);
        } finally {
          if (live) setAuthReady(true);
        }
      }
    }
    void loadUser();
    return () => { live = false; };
  }, []);

  function requestNavigation(next: Route): Promise<boolean> {
    return serializeNavigation(async () => {
      const current = routeRef.current;
      const currentHash = routeHash(current);
      const nextHash = routeHash(next);
      const startingLocationHash = window.location.hash || '#/dashboard';
      if (current.page === 'notebook' && currentHash !== nextHash) {
        const guard = notebookGuardRef.current;
        if (!guard || !(await guard.flush())) return false;
        if ((window.location.hash || '#/dashboard') !== startingLocationHash) return false;
      }
      if (currentHash !== nextHash) {
        const nextIndex = historyIndexRef.current + 1;
        const currentState = window.history.state;
        const base = currentState && typeof currentState === 'object' ? currentState as Record<string, unknown> : {};
        window.history.pushState({ ...base, __rpjoaoRouteIndex: nextIndex }, '', nextHash);
        historyIndexRef.current = nextIndex;
        lastKnownHashRef.current = nextHash;
      }
      routeRef.current = next;
      setRoute(next);
      return true;
    });
  }

  function navigate(next: Route) {
    void requestNavigation(next);
  }

  async function changeTheme(next: Theme) {
    if (!user || next === user.theme) return;
    const previous = user.theme;
    setUser({ ...user, theme: next });
    setThemeError('');
    try {
      await apiRequest<void>('/profile', { method: 'PATCH', body: jsonBody({ theme: next }) });
    } catch (cause) {
      setUser((current) => current ? { ...current, theme: previous } : current);
      setThemeError(cause instanceof Error ? cause.message : 'Não foi possível salvar o tema.');
    }
  }

  async function logout() {
    setIsLoggingOut(true);
    let canLeave = false;
    try {
      canLeave = await requestNavigation({ page: 'dashboard' });
    } catch {
      canLeave = false;
    }
    if (!canLeave) {
      setIsLoggingOut(false);
      return;
    }
    try { await apiRequest<void>('/auth/logout', { method: 'POST' }); } catch { /* clear local view even if the network is unavailable */ }
    setUser(null);
    setIsLoggingOut(false);
  }

  const theme = user?.theme ?? 'dark';

  return <div className="app-root" data-theme={theme}>
    <div className={'app-shell' + (user ? ' app-shell--workspace' : ' app-shell--auth') + (route.page === 'sheet' && user ? ' app-shell--player-sheet' : '')}>
      {!user ? <AuthView authReady={authReady} bootstrapAvailable={bootstrapAvailable} onSignedIn={(current) => { setUser(current); setBootstrapAvailable(false); navigate({ page: 'dashboard' }); }} /> : <>
        <header className="app-header">
          <div className="brand-group">
            <span className="brand-mark" aria-hidden="true">R</span>
            <span className="brand-title">RPJOAO</span>
            <span className="crumb">{pageTitle(route)} · {user.displayName || user.username}</span>
          </div>
          <div className="topbar-right">
            {route.page === 'sheet' && activeSessionClock && <span className="live-pill" aria-live="off" aria-label={(activeSessionClock.pausedAt ? 'Sessão pausada · ' : 'Sessão ativa · ') + formatElapsed(activeSessionClock.startedAt, null, topbarNow, activeSessionClock.pausedAt, activeSessionClock.pausedSeconds)}><span className="live-dot" aria-hidden="true" /><span className="live-label-text">{activeSessionClock.pausedAt ? 'Sessão pausada · ' : 'Sessão ativa · '}</span><span className="num">{formatElapsed(activeSessionClock.startedAt, null, topbarNow, activeSessionClock.pausedAt, activeSessionClock.pausedSeconds)}</span></span>}
            <span className="status-pill topbar-role" title={user.role === 'ADMIN' ? 'Administrador' : user.role === 'GM' ? 'Mestre habilitado' : 'Jogador'}><span className="status-dot" /><span>{user.role === 'ADMIN' ? 'Administrador' : user.role === 'GM' ? 'Mestre habilitado' : 'Jogador'}</span></span>
            <div className="theme-switcher themes header-theme-switcher" role="group" aria-label="Tema de iluminação">
              {themeChoices.map((choice) => <button type="button" className="theme-btn theme-btn--icon" key={choice.id} aria-label={`Tema ${choice.label}`} title={choice.label} aria-pressed={theme === choice.id} onClick={() => void changeTheme(choice.id)}><span aria-hidden="true">{choice.icon}</span></button>)}
            </div>
            {user.role === 'ADMIN' && <button className="button button-secondary header-admin-button" title="Gerenciar contas" aria-label="Gerenciar contas" onClick={() => navigate({ page: 'admin' })}><span aria-hidden="true">⚙</span><span className="header-admin-label">Gerenciar contas</span></button>}
            <button className="button button-quiet header-logout-button" title="Alterar senha ou PIN" onClick={() => navigate({ page: 'profile' })}>Conta</button>
            <button className="button button-quiet header-logout-button" onClick={() => void logout()}>Sair</button>
          </div>
        </header>
        {themeError && <div className="inline-alert is-error" role="alert">{themeError}</div>}
        {route.page === 'dashboard' && <DashboardView user={user} loadEnabled={!isLoggingOut} onOpenSharedNotebook={(entry) => navigate({ page: 'notebook', characterId: entry.characterId, noteId: entry.noteId ?? undefined, from: 'dashboard' })} onOpenCharacter={(character) => navigate(character.completed ? { page: 'sheet', characterId: character.id, tab: 'summary' } : { page: 'create', campaignId: character.campaignId, characterId: character.id })} onCreateCharacter={(campaignId) => navigate({ page: 'create', campaignId })} onAddExistingCharacter={() => navigate({ page: 'create', manual: true })} onOpenSession={(campaignId) => navigate({ page: 'session', campaignId })} />}
        {route.page === 'session' && <SessionView campaignId={route.campaignId} user={user} onBack={() => navigate({ page: 'dashboard' })} onOpenCharacter={(character) => navigate(character.completed ? { page: 'sheet', characterId: character.id, tab: 'summary' } : { page: 'create', campaignId: character.campaignId, characterId: character.id })} />}
        {route.page === 'create' && <CharacterWizard campaignId={route.campaignId} characterId={route.characterId} manual={route.manual} onCancel={() => navigate({ page: 'dashboard' })} onDone={(characterId) => navigate({ page: 'sheet', characterId, tab: 'summary' })} />}
        {route.page === 'sheet' && <CharacterSheetView characterId={route.characterId} tab={route.tab} user={user} onTab={(tab) => navigate({ page: 'sheet', characterId: route.characterId, tab })} onBack={() => navigate({ page: 'dashboard' })} onOpenNotebook={() => navigate({ page: 'notebook', characterId: route.characterId, from: 'sheet' })} onOpenSession={(campaignId) => navigate({ page: 'session', campaignId })} onContinueDraft={(manual) => navigate({ page: 'create', characterId: route.characterId, manual })} onActiveSessionChange={reportActiveSessionClock} />}
        {route.page === 'notebook' && <CharacterNotebookView characterId={route.characterId} focusNoteId={route.noteId} onRegisterNavigationGuard={registerNotebookNavigationGuard} onBack={() => navigate(route.from === 'sheet' ? { page: 'sheet', characterId: route.characterId, tab: 'summary' } : { page: 'dashboard' })} />}
        {route.page === 'admin' && user.role === 'ADMIN' && <AdminView currentUserId={user.id} onBack={() => navigate({ page: 'dashboard' })} />}
        {route.page === 'profile' && <ProfileSecurityView user={user} onBack={() => navigate({ page: 'dashboard' })} />}
      </>}
    </div>
  </div>;
}

export default App;
