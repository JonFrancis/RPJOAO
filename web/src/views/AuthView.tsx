import { type FormEvent, useState } from 'react';
import { apiRequest, jsonBody } from '../lib/api';
import type { User } from '../lib/types';

type AuthMode = 'login' | 'register' | 'bootstrap';

interface AuthViewProps {
  bootstrapAvailable: boolean;
  onSignedIn: (user: User) => void;
}

export function AuthView({ bootstrapAvailable, onSignedIn }: AuthViewProps) {
  const [mode, setMode] = useState<AuthMode>(bootstrapAvailable ? 'bootstrap' : 'login');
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

    if (mode !== 'login' && (password.length < 4 || password.length > 256)) {
      setError('Use de 4 a 256 caracteres. Um PIN numérico também é aceito.');
      return;
    }

    if (mode === 'register' && password !== confirmPassword) {
      setError('As senhas não são iguais.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'bootstrap') {
        await apiRequest<void>('/auth/bootstrap', {
          method: 'POST',
          body: jsonBody({ password }),
        });
      } else if (mode === 'register') {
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

  const isBootstrap = mode === 'bootstrap';
  const isRegister = mode === 'register';
  const heading = isBootstrap
    ? 'Configure o acesso inicial'
    : isRegister
      ? 'Crie sua conta'
      : 'Entre na campanha';

  return (
    <main className="auth-layout">
      <aside className="auth-story" aria-labelledby="auth-story-heading">
        <div className="auth-brand">
          <span className="brand-mark">RPJOAO</span>
          <span className="eyebrow">Portal da mesa</span>
        </div>
        <div className="auth-story-copy">
          <p className="eyebrow">A mesa começa aqui</p>
          <h2 id="auth-story-heading" className="serif">Sua campanha, pronta para jogar.</h2>
          <p>Personagens, cenas compartilhadas, anotações e rolagens reunidos no espaço da sua mesa.</p>
        </div>
        <span className="auth-story-sigil" aria-hidden="true">✦</span>
        <small className="auth-story-footer">Feito para jogar junto.</small>
      </aside>
      <section className="auth-card card">
        <div className="auth-intro">
          <h1 className="serif">{heading}</h1>
          <p>
            {isBootstrap
              ? 'Defina uma senha ou PIN de 4 a 256 caracteres para a conta de administração.'
              : isRegister
                ? 'Crie sua conta com uma senha ou PIN de 4 a 256 caracteres.'
                : 'Acesse suas campanhas e fichas com sua conta.'}
          </p>
        </div>

        {!isBootstrap && (
          <div className="auth-tabs" role="tablist" aria-label="Acesso à conta">
            <button
              type="button"
              role="tab"
              aria-selected={!isRegister}
              className={!isRegister ? 'auth-tab is-active' : 'auth-tab'}
              onClick={() => { setMode('login'); setError(''); setNotice(''); }}
            >
              Entrar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isRegister}
              className={isRegister ? 'auth-tab is-active' : 'auth-tab'}
              onClick={() => { setMode('register'); setError(''); setNotice(''); }}
            >
              Criar conta
            </button>
          </div>
        )}

        <form className="form-stack" onSubmit={submit}>
          {isRegister && (
            <label className="field">
              <span>Como devemos chamar você?</span>
              <input
                autoComplete="name"
                required
                maxLength={80}
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="Nome de exibição"
              />
            </label>
          )}

          {!isBootstrap && (
            <label className="field">
              <span>Nome de usuário</span>
              <input
                autoComplete="username"
                required
                maxLength={48}
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="Seu nome de usuário"
              />
            </label>
          )}

          <label className="field">
            <span>{isBootstrap ? 'Senha ou PIN do administrador' : 'Senha ou PIN'}</span>
            <input
              autoComplete={isBootstrap || isRegister ? 'new-password' : 'current-password'}
              type="password"
              required
              minLength={isBootstrap || isRegister ? 4 : undefined}
              maxLength={isBootstrap || isRegister ? 256 : undefined}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={isBootstrap || isRegister ? 'Mínimo 4 caracteres; PIN numérico aceito' : 'Senha ou PIN da conta'}
            />
          </label>

          {isRegister && (
            <label className="field">
              <span>Confirme a senha ou PIN</span>
              <input
                autoComplete="new-password"
                type="password"
                required
                minLength={4}
                maxLength={256}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Digite a senha ou PIN novamente"
              />
            </label>
          )}

          {error && <p className="form-message is-error" role="alert">{error}</p>}
          {notice && <p className="form-message is-success" role="status">{notice}</p>}

          <button className="button button-primary button-wide" type="submit" disabled={busy}>
            {busy ? 'Aguarde…' : isBootstrap ? 'Definir senha/PIN e continuar' : isRegister ? 'Criar conta' : 'Entrar'}
          </button>
        </form>

        <p className="auth-footnote">
          Sua senha não fica salva no navegador. O acesso é protegido por sessão segura.
        </p>
      </section>
    </main>
  );
}
