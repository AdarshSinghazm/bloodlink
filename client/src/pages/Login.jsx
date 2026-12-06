import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { API } from '../api.js';
import { homeFor, useAuth } from '../auth.jsx';
import sideImg from '../assets/img2.jpg';

const DEMO = [
  { label: 'Hospital', email: 'hospital@demo.test' },
  { label: 'Donor', email: 'donor1@demo.test' },
  { label: 'Admin', email: 'admin@demo.test' },
];
const DEMO_PASSWORD = 'demo1234';

function CopyBtn({ text, children }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement('textarea'); // clipboard API blocked: fall back
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      el.remove();
    }
    setDone(true);
    setTimeout(() => setDone(false), 1200);
  }
  return <button type="button" className="btn ghost sm" onClick={copy}>{done ? 'Copied' : children}</button>;
}

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(false);

  useEffect(() => {
    fetch(`${API}/api/health`).then((r) => r.json()).then((h) => setDemo(!!h.demo)).catch(() => {});
  }, []);

  async function submit(e) {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      const user = await login(form.email, form.password);
      nav(homeFor(user.role));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-split">
      <aside className="auth-art">
        <img src={sideImg} width="1200" height="768" alt="A nurse with a clipboard beside a donor giving blood" />
        <h2>Every donation reaches someone in time.</h2>
        <p>Sign in to alert nearby donors, or to answer a request close to you.</p>
      </aside>
      <div className="auth-form">
      <form onSubmit={submit}>
        <h2>Welcome back</h2>
        <p className="muted">Sign in to your BloodLink account.</p>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input id="password" type="password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="muted small" style={{ marginTop: 12 }}>No account? <Link to="/register">Register</Link> · <Link to="/forgot">Forgot password?</Link></p>
      </form>

      {demo && (
        <div className="demo-accts">
          <h3>Demo accounts</h3>
          {DEMO.map((a) => (
            <div className="demo-row" key={a.email}>
              <div className="who"><b>{a.label}</b><code>{a.email}</code></div>
              <button type="button" className="btn sm" onClick={() => setForm({ email: a.email, password: DEMO_PASSWORD })}>Fill form</button>
              <CopyBtn text={a.email}>Copy ID</CopyBtn>
              <CopyBtn text={DEMO_PASSWORD}>Copy pass</CopyBtn>
            </div>
          ))}
          <p className="muted small">Password for all: <code>{DEMO_PASSWORD}</code>. More donors: donor2 to donor300 @demo.test</p>
        </div>
      )}
      </div>
    </div>
  );
}
