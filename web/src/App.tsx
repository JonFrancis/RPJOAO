import { useEffect, useState } from 'react';
import './App.css';
import { apiRequest, jsonBody } from './lib/api';
import type { Theme, User } from './lib/types';
import { AdminView } from './views/AdminView';
import { AuthView } from './views/AuthView';
import { CharacterSheetView } from './views/CharacterSheetView';
import { CharacterWizard } from './views/CharacterWizard';
import { DashboardView } from './views/DashboardView';
import { SessionView } from './views/SessionView';

type SheetTab = 'summary' | 'skills' | 'combat' | 'spells' | 'equipment' | 'notes';
type Route =
  | { page: 'dashboard' }
  | { page: 'session'; campaignId: string }
  | { page: 'sheet'; characterId: string; tab: SheetTab }
  | { page: 'create'; campaignId?: string; characterId?: string }
  | { page: 'admin' };

const themeChoices: Array<{ id: Theme; label: string; icon: string }> = [
  { id: 'light', label: 'Claro (Pergaminho)', icon: '☀' },
  { id: 'medium', label: 'Médio (Bosque)', icon: '🌗' },
  { id: 'dark', label: 'Escuro (Obsidiana)', icon: '🌕' },
];

function parseRoute(): Route {
  const value = window.location.hash.replace(/^#/, '') || '/dashboard';
  const [path, query = ''] = value.split('?');
  if (path === '/admin') return { page: 'admin' };
  const session = path.match(/^\/campaign\/([^/]+)$/);
  if (session) return { page: 'session', campaignId: decodeURIComponent(session[1]) };
  const sheet = path.match(/^\/character\/([^/]+)$/);
  if (sheet) {
    const tab = new URLSearchParams(query).get('tab') as SheetTab | null;
    return { page: 'sheet', characterId: decodeURIComponent(sheet[1]), tab: tab ?? 'summary' };
  }
  const create = path.match(/^\/create(?:\/([^/]+))?(?:\/([^/]+))?$/);
  if (create) return {
    page: 'create',
    campaignId: create[1] && create[1] !== '_' ? decodeURIComponent(create[1]) : undefined,
    characterId: create[2] ? decodeURIComponent(create[2]) : undefined,
  };
  return { page: 'dashboard' };
}
function routeHash(route: Route): string {
  if (route.page === 'dashboard') return '#/dashboard';
  if (route.page === 'admin') return '#/admin';
  if (route.page === 'session') return `#/campaign/${encodeURIComponent(route.campaignId)}`;
  if (route.page === 'sheet') return `#/character/${encodeURIComponent(route.characterId)}?tab=${route.tab}`;
  return `#/create/${route.campaignId ? encodeURIComponent(route.campaignId) : '_'}${route.characterId ? `/${encodeURIComponent(route.characterId)}` : ''}`;
}
function pageTitle(route: Route) {
  if (route.page === 'admin') return 'Administração';
  if (route.page === 'session') return 'Sessão da campanha';
  if (route.page === 'sheet') return 'Ficha do personagem';
  if (route.page === 'create') return 'Criação de personagem';
  return 'Suas campanhas';
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [route, setRoute] = useState<Route>(() => parseRoute());
  const [authReady, setAuthReady] = useState(false);
  const [bootstrapAvailable, setBootstrapAvailable] = useState(false);
  const [themeError, setThemeError] = useState('');

  useEffect(() => {
    const update = () => setRoute(parseRoute());
    window.addEventListener('hashchange', update);
    if (!window.location.hash) window.location.hash = '#/dashboard';
    return () => window.removeEventListener('hashchange', update);
  }, []);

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

  function navigate(next: Route) {
    window.location.hash = routeHash(next);
    setRoute(next);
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
    try { await apiRequest<void>('/auth/logout', { method: 'POST' }); } catch { /* clear local view even if the network is unavailable */ }
    setUser(null);
    setRoute({ page: 'dashboard' });
    window.location.hash = '#/dashboard';
  }

  const theme = user?.theme ?? 'dark';

  return <div className="app-root" data-theme={theme}>
    <div className="app-shell">
      {!authReady ? <div className="loading-card auth-loading">Conectando à mesa…</div> : !user ? <AuthView bootstrapAvailable={bootstrapAvailable} onSignedIn={(current) => { setUser(current); setBootstrapAvailable(false); navigate({ page: 'dashboard' }); }} /> : <>
        <header className="app-header">
          <div className="brand-block"><span className="brand-mark">RPJOAO</span><div className="campaign-meta"><h1 className="campaign-title serif">{pageTitle(route)}</h1><span className="character-header-sub">Olá, <strong>{user.displayName || user.username}</strong></span></div></div>
          <div className="header-status">
            <span className="status-pill"><span className="status-dot" />{user.role === 'ADMIN' ? 'Administrador' : user.role === 'GM' ? 'Mestre habilitado' : 'Jogador'}</span>
            <div className="theme-switcher header-theme-switcher" role="group" aria-label="Tema de iluminação">
              {themeChoices.map((choice) => <button type="button" className="theme-btn theme-btn--icon" key={choice.id} aria-label={`Tema ${choice.label}`} title={choice.label} aria-pressed={theme === choice.id} onClick={() => void changeTheme(choice.id)}><span aria-hidden="true">{choice.icon}</span></button>)}
            </div>
            {user.role === 'ADMIN' && <button className="button button-secondary" onClick={() => navigate({ page: 'admin' })}>Gerenciar contas</button>}
            <button className="button button-quiet" onClick={() => void logout()}>Sair</button>
          </div>
        </header>
        {themeError && <div className="inline-alert is-error" role="alert">{themeError}</div>}
        {route.page === 'dashboard' && <DashboardView user={user} onOpenCharacter={(character) => navigate(character.completed ? { page: 'sheet', characterId: character.id, tab: 'summary' } : { page: 'create', campaignId: character.campaignId, characterId: character.id })} onCreateCharacter={(campaignId) => navigate({ page: 'create', campaignId })} onOpenSession={(campaignId) => navigate({ page: 'session', campaignId })} />}
        {route.page === 'session' && <SessionView campaignId={route.campaignId} user={user} onBack={() => navigate({ page: 'dashboard' })} />}
        {route.page === 'create' && <CharacterWizard campaignId={route.campaignId} characterId={route.characterId} onCancel={() => navigate({ page: 'dashboard' })} onDone={(characterId) => navigate({ page: 'sheet', characterId, tab: 'summary' })} />}
        {route.page === 'sheet' && <CharacterSheetView characterId={route.characterId} tab={route.tab} onTab={(tab) => navigate({ page: 'sheet', characterId: route.characterId, tab })} onBack={() => navigate({ page: 'dashboard' })} onContinueDraft={() => navigate({ page: 'create', characterId: route.characterId })} />}
        {route.page === 'admin' && user.role === 'ADMIN' && <AdminView currentUserId={user.id} onBack={() => navigate({ page: 'dashboard' })} />}
      </>}
    </div>
  </div>;
}

export default App;
