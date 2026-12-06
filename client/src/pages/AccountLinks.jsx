import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

/** Opened from the confirmation email: /verify?token=... */
export function Verify() {
  const [params] = useSearchParams();
  const { user, refresh } = useAuth();
  const [state, setState] = useState('working'); // working | ok | failed
  const [message, setMessage] = useState('');

  // The link is single-use, so the request must be sent exactly once. React StrictMode runs effects
  // twice in development, which would spend the link on the first run and fail the second.
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    api('/auth/verify-email', { method: 'POST', body: { token: params.get('token') || '' } })
      .then(() => {
        setState('ok');
        if (user) refresh().catch(() => {});
      })
      .catch((e) => {
        setState('failed');
        setMessage(e.message);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="card narrow">
      <h2>Email confirmation</h2>
      {state === 'working' && <p className="muted">Checking your link…</p>}
      {state === 'ok' && <p className="ok">Your email is confirmed. You can now receive blood requests near you.</p>}
      {state === 'failed' && <p className="error" role="alert">{message} Sign in and use "Send the link again" on your dashboard.</p>}
      <Link className="btn" to="/">Continue</Link>
    </div>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      setDone(await api('/auth/forgot-password', { method: 'POST', body: { email } }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="card narrow">
        <h2>Check your email</h2>
        <p>{done.message}</p>
        {done.resetUrl && (
          <p className="banner ok-bg small">Demo mode (no email server): <a href={done.resetUrl}>open the reset link</a></p>
        )}
        <Link to="/login">Back to sign in</Link>
      </div>
    );
  }
  return (
    <form className="card narrow" onSubmit={submit}>
      <h2>Forgot your password?</h2>
      <p className="muted">Enter your email and we will send a link that works for one hour.</p>
      <div className="field">
        <label htmlFor="fp-email">Email</label>
        <input id="fp-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
      <p className="muted small"><Link to="/login">Back to sign in</Link></p>
    </form>
  );
}

/** Opened from the reset email: /reset?token=... */
export function ResetPassword() {
  const [params] = useSearchParams();
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/auth/reset-password', { method: 'POST', body: { token: params.get('token') || '', password } });
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="card narrow">
        <h2>Password changed</h2>
        <p>You were signed out on all devices. Sign in with your new password.</p>
        <Link className="btn" to="/login">Sign in</Link>
      </div>
    );
  }
  return (
    <form className="card narrow" onSubmit={submit}>
      <h2>Choose a new password</h2>
      <div className="field">
        <label htmlFor="np">New password (8+ characters)</label>
        <input id="np" type="password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
      </div>
      {error && <p className="error" role="alert">{error} <Link to="/forgot">Request a new link</Link></p>}
      <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
    </form>
  );
}
