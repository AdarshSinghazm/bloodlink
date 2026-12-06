import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useI18n } from '../i18n.jsx';

export default function Settings() {
  const { user, logout } = useAuth();
  const { lang, setLang, t } = useI18n();
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  async function deleteAccount(e) {
    e.preventDefault();
    setError('');
    try {
      await api('/auth/me', { method: 'DELETE', body: { password } });
      logout();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="measure">
      <h2 className="page-title">Settings</h2>
      <section className="card">
        <h3>Account</h3>
        <p style={{ margin: 0 }}><strong>{user.hospitalName || user.name}</strong></p>
        <p className="muted small">{user.email} · {user.role}</p>
      </section>
      <section className="card">
        <h3>Language</h3>
        <div className="row">
          <button className={`btn sm ${lang === 'en' ? '' : 'ghost'}`} onClick={() => setLang('en')}>English</button>
          <button className={`btn sm ${lang === 'hi' ? '' : 'ghost'}`} onClick={() => setLang('hi')}>हिन्दी</button>
        </div>
        <p className="muted small" style={{ marginTop: 8 }}>Donor screens are translated. Hospital and admin screens stay in English.</p>
      </section>
      {user.role === 'donor' && (
        <section className="card danger-zone">
          {!deleting ? (
            <button className="linklike small" onClick={() => setDeleting(true)}>{t('delete_account')}</button>
          ) : (
            <form onSubmit={deleteAccount} className="row wrap">
              <input type="password" placeholder={t('password')} aria-label={t('password')} value={password} onChange={(e) => setPassword(e.target.value)} required />
              <button className="btn urgent sm">{t('confirm_delete')}</button>
              <button type="button" className="btn ghost sm" onClick={() => setDeleting(false)} aria-label="Cancel">×</button>
            </form>
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </section>
      )}
    </div>
  );
}
