import { type FormEvent, useState } from 'react';
import { apiRequest, jsonBody } from '../lib/api';
import { passwordChangeError } from '../lib/password-policy.mjs';
import type { User } from '../lib/types';

interface Props {
  user: User;
  onBack: () => void;
}

export function ProfileSecurityView({ user, onBack }: Props) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    const validation = passwordChangeError(currentPassword, newPassword, confirmation);
    if (validation) {
      setError(validation);
      return;
    }
    setError('');
    setSaving(true);
    try {
      await apiRequest<{ user: User }>('/profile/password', {
        method: 'POST',
        body: jsonBody({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmation('');
      setMessage('Senha ou PIN alterado. As outras sessões da conta foram encerradas.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível alterar a senha ou o PIN.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="profile-security-page" id="account-security-main">
      <div className="page-toolbar">
        <button type="button" className="back-link" onClick={onBack}>← Voltar às campanhas</button>
      </div>
      <div className="profile-security-content">
        <header className="page-header">
          <div>
            <p className="eyebrow">Conta · @{user.username}</p>
            <h1>Alterar senha ou PIN</h1>
            <p className="muted">Confirme sua senha atual e escolha uma nova. As outras sessões desta conta serão encerradas.</p>
          </div>
        </header>
        <section className="card profile-security-card" aria-labelledby="security-heading">
          <h2 id="security-heading">Acesso da conta</h2>
          <form className="profile-security-form" onSubmit={submit}>
            <label className="field" htmlFor="current-password">
              <span>Senha ou PIN atual</span>
              <input id="current-password" type="password" autoComplete="current-password" minLength={1} maxLength={256} required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
            </label>
            <label className="field" htmlFor="new-password">
              <span>Nova senha ou PIN</span>
              <input id="new-password" type="password" autoComplete="new-password" minLength={4} maxLength={256} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
            </label>
            <label className="field" htmlFor="confirm-password">
              <span>Confirme a nova senha ou PIN</span>
              <input id="confirm-password" type="password" autoComplete="new-password" minLength={4} maxLength={256} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
            </label>
            <p className="profile-security-hint">A nova senha precisa ter pelo menos 4 caracteres. Um PIN numérico também funciona.</p>
            {error && <p className="form-message is-error" role="alert">{error}</p>}
            {message && <p className="form-message is-success" role="status">{message}</p>}
            <div className="card-actions">
              <button className="button button-primary" type="submit" disabled={saving}>{saving ? 'Salvando…' : 'Alterar senha ou PIN'}</button>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}
