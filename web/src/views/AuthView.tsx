import { type FormEvent, type KeyboardEvent, useState } from 'react';
import { apiRequest, jsonBody } from '../lib/api';
import type { User } from '../lib/types';
import './AuthView.css';

type AuthMode = 'login' | 'register' | 'bootstrap';
type AuthTheme = 'dark' | 'medium' | 'light';

interface AuthViewProps {
  authReady: boolean;
  bootstrapAvailable: boolean;
  onSignedIn: (user: User) => void;
}

const themeChoices: Array<{ id: AuthTheme; label: string; title: string; icon: string }> = [
  { id: 'light', label: 'Claro', title: 'Claro (Pergaminho)', icon: '☀' },
  { id: 'medium', label: 'Médio', title: 'Médio (Bosque)', icon: '🌗' },
  { id: 'dark', label: 'Escuro', title: 'Escuro (Obsidiana)', icon: '🌕' },
];

function readAuthTheme(): AuthTheme {
  try {
    const saved = window.localStorage.getItem('rpjoao-auth-theme');
    if (saved === 'light' || saved === 'medium' || saved === 'dark') return saved;
  } catch {
    // The login design still works if local storage is unavailable.
  }
  return 'dark';
}

export function AuthView({ authReady, bootstrapAvailable, onSignedIn }: AuthViewProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [theme, setTheme] = useState<AuthTheme>(readAuthTheme);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setNotice('');

    const currentMode: AuthMode = authReady && bootstrapAvailable ? 'bootstrap' : mode;

    if (currentMode !== 'login' && (password.length < 4 || password.length > 256)) {
      setError('Use de 4 a 256 caracteres. Um PIN numérico também é aceito.');
      return;
    }

    if (currentMode === 'register' && password !== confirmPassword) {
      setError('As senhas não são iguais.');
      return;
    }

    setBusy(true);
    try {
      if (currentMode === 'bootstrap') {
        await apiRequest<void>('/auth/bootstrap', {
          method: 'POST',
          body: jsonBody({ password }),
        });
      } else if (currentMode === 'register') {
        await apiRequest<void>('/auth/register', {
          method: 'POST',
          body: jsonBody({ username: username.trim(), displayName: displayName.trim(), password }),
        });
        setMode('login');
        setPassword('');
        setConfirmPassword('');
        setNotice('Conta criada. Entre com seu nome de usuário e senha ou PIN.');
        return;
      } else {
        await apiRequest<void>('/auth/login', {
          method: 'POST',
          body: jsonBody({ username: username.trim(), password }),
        });
      }

      const user = await apiRequest<User>('/auth/me');
      onSignedIn(user);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível concluir esta ação.');
    } finally {
      setBusy(false);
    }
  }

  function chooseTheme(nextTheme: AuthTheme) {
    setTheme(nextTheme);
    try {
      window.localStorage.setItem('rpjoao-auth-theme', nextTheme);
    } catch {
      // Theme selection remains available for this page without local storage.
    }
  }

  function selectMode(nextMode: AuthMode) {
    if (nextMode === 'bootstrap' || !authReady || bootstrapAvailable) return;
    setMode(nextMode);
    setError('');
    setNotice('');
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const nextMode = mode === 'register' ? 'login' : 'register';
    selectMode(nextMode);
    window.requestAnimationFrame(() => {
      document.getElementById(nextMode === 'register' ? 'auth-tab-register' : 'auth-tab-login')?.focus();
    });
  }

  const activeMode: AuthMode = authReady && bootstrapAvailable ? 'bootstrap' : mode;
  const isBootstrap = activeMode === 'bootstrap';
  const isRegister = activeMode === 'register';
  const crumb = !authReady
    ? 'Conectando à mesa…'
    : isBootstrap
      ? 'Configuração inicial'
      : isRegister
        ? 'Criar conta'
        : 'Acesso à conta';
  const heading = isBootstrap
    ? 'Configure o acesso inicial'
    : isRegister
      ? 'Crie sua conta'
      : 'Entre na campanha';

  return (
    <div className="auth-shell" data-theme={theme}>
      {authReady && <a className="skip" href="#auth-panel">Pular para o acesso</a>}

      <header className="topbar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">R</div>
          <span className="brand-title">RPJOAO</span>
          <span className="prop-badge">Portal da mesa</span>
          <span className="crumb">{crumb}</span>
        </div>
        <div className="topbar-right">
          <div className="themes" role="group" aria-label="Tema de iluminação">
            {themeChoices.map((choice) => (
              <button
                key={choice.id}
                type="button"
                className="theme-btn theme-btn--icon"
                aria-label={'Tema ' + choice.label}
                aria-pressed={theme === choice.id}
                title={choice.title}
                onClick={() => chooseTheme(choice.id)}
              >
                <span aria-hidden="true">{choice.icon}</span>
              </button>
            ))}
          </div>
        </div>
      </header>

      {authReady ? <main className="auth-workspace" id="auth-main">
        <aside className="editorial-col" aria-labelledby="auth-story-heading">
          <div className="editorial-inner">
            <div className="editorial-story">
              <p className="page-kicker">A mesa começa aqui</p>
              <h2 id="auth-story-heading" className="page-title">Sua campanha,<br />pronta para jogar.</h2>
              <div className="editorial-rule" aria-hidden="true" />
              <p className="page-sub">Personagens, cenas compartilhadas, anotações e rolagens reunidos no espaço da sua mesa.</p>
            </div>

            <footer className="editorial-footer">
              <div className="editorial-footer-bar">
                <small className="footer-signoff">Feito para jogar junto.</small>
              </div>
            </footer>
          </div>
        </aside>

        <section className="auth-col" id="auth-panel" aria-labelledby="auth-heading">
          <div className="auth-ready-view">
            <div className={isBootstrap ? 'auth-header is-ruled' : 'auth-header'}>
              <p className="auth-kicker">{crumb}</p>
              <h1 className="auth-heading">{heading}</h1>
              <p className="auth-intro">
                {isBootstrap
                  ? 'Defina uma senha ou PIN de 4 a 256 caracteres para a conta de administração.'
                  : isRegister
                    ? 'Crie sua conta com uma senha ou PIN de 4 a 256 caracteres.'
                    : 'Acesse suas campanhas e fichas com sua conta.'}
              </p>
            </div>

            <div
              className="auth-tabs"
              role="tablist"
              aria-label="Acesso à conta"
              hidden={isBootstrap}
              onKeyDown={handleTabKeyDown}
            >
              <button
                type="button"
                role="tab"
                id="auth-tab-login"
                className="auth-tab"
                aria-selected={!isRegister}
                tabIndex={!isRegister ? 0 : -1}
                aria-controls="auth-form"
                onClick={() => selectMode('login')}
              >
                Entrar
              </button>
              <button
                type="button"
                role="tab"
                id="auth-tab-register"
                className="auth-tab"
                aria-selected={isRegister}
                tabIndex={isRegister ? 0 : -1}
                aria-controls="auth-form"
                onClick={() => selectMode('register')}
              >
                Criar conta
              </button>
            </div>

            <form className="auth-form" id="auth-form" onSubmit={submit}>
              {isRegister && (
                <div className="field">
                  <label htmlFor="input-display-name">Como devemos chamar você?</label>
                  <input
                    id="input-display-name"
                    name="displayName"
                    type="text"
                    autoComplete="name"
                    required
                    maxLength={80}
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    placeholder="Nome de exibição"
                  />
                </div>
              )}

              {!isBootstrap && (
                <div className="field">
                  <label htmlFor="input-username">Nome de usuário</label>
                  <input
                    id="input-username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    required
                    maxLength={48}
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    placeholder="Seu nome de usuário"
                  />
                </div>
              )}

              <div className="field">
                <label htmlFor="input-password">{isBootstrap ? 'Senha ou PIN do administrador' : 'Senha ou PIN'}</label>
                <input
                  id="input-password"
                  name="password"
                  type="password"
                  autoComplete={isBootstrap || isRegister ? 'new-password' : 'current-password'}
                  required
                  minLength={isBootstrap || isRegister ? 4 : undefined}
                  maxLength={isBootstrap || isRegister ? 256 : undefined}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={isBootstrap || isRegister ? 'Mínimo 4 caracteres; PIN numérico aceito' : 'Senha ou PIN da conta'}
                />
              </div>

              {isRegister && (
                <div className="field">
                  <label htmlFor="input-confirm-password">Confirme a senha ou PIN</label>
                  <input
                    id="input-confirm-password"
                    name="confirmPassword"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={4}
                    maxLength={256}
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    placeholder="Digite a senha ou PIN novamente"
                  />
                </div>
              )}

              {error && <p className="form-message is-error" role="alert">{error}</p>}
              {notice && <p className="form-message is-success" role="status">{notice}</p>}

              <button className="primary-btn" id="auth-submit" type="submit" disabled={busy}>
                {busy ? 'Aguarde…' : isBootstrap ? 'Definir senha/PIN e continuar' : isRegister ? 'Criar conta' : 'Entrar'}
              </button>
            </form>

            <p className="auth-footnote">Sua senha não fica salva no navegador.</p>
          </div>
        </section>
      </main> : <main className="auth-loading-shell" role="status" aria-live="polite">
        <div className="auth-loading-card">
          <span className="loading-dot" aria-hidden="true" />
          <span>Conectando à mesa…</span>
        </div>
      </main>}
    </div>
  );
}
