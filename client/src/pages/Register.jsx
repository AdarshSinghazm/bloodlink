import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { homeFor, useAuth } from '../auth.jsx';
import LocationPicker, { PRESETS } from '../components/LocationPicker.jsx';

const GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export default function Register() {
  const { register } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [role, setRole] = useState(params.get('role') === 'hospital' ? 'hospital' : 'donor');
  const [form, setForm] = useState({ name: '', email: '', password: '', phone: '', hospitalName: '', bloodGroup: 'O+' });
  const [loc, setLoc] = useState(PRESETS['New Delhi']);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set =(k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = { ...form, role, lng: loc[0], lat: loc[1], confirmEligibility: role === 'donor' ? confirmed : undefined };
      const user = await register(body);
      nav(homeFor(user.role));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card narrow" onSubmit={submit}>
      <h2>Create account</h2>
      <p className="muted" style={{ margin: '4px 0 14px' }}>Join BloodLink as a donor or a hospital.</p>
      <div className="row" style={{ marginBottom: 6 }}>
        <button type="button" className={`btn sm ${role === 'donor' ? '' : 'ghost'}`} onClick={() => setRole('donor')}>I'm a donor</button>
        <button type="button" className={`btn sm ${role === 'hospital' ? '' : 'ghost'}`} onClick={() => setRole('hospital')}>I'm a hospital</button>
      </div>
      <div className="field"><label>Your name</label><input required value={form.name} onChange={set('name')} /></div>
      {role === 'hospital' && (
        <div className="field"><label>Hospital name</label><input required value={form.hospitalName} onChange={set('hospitalName')} /></div>
      )}
      <div className="field"><label>Email</label><input type="email" required value={form.email} onChange={set('email')} /></div>
      <div className="field"><label>Phone</label><input required value={form.phone} onChange={set('phone')} /></div>
      <div className="field"><label>Password (8+ characters)</label><input type="password" minLength={8} required value={form.password} onChange={set('password')} /></div>
      {role === 'donor' && (
        <div className="field">
          <label>Blood group</label>
          <select value={form.bloodGroup} onChange={set('bloodGroup')}>{GROUPS.map((g) => <option key={g}>{g}</option>)}</select>
        </div>
      )}
      <LocationPicker value={loc} onChange={setLoc} />
      {role === 'donor' && (
        <>
          <label className="check">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} required />
            <span>
              I am 18 to 65 years old, weigh at least 50 kg, feel healthy, and have no recent illness, surgery,
              tattoo or piercing. I understand the hospital makes the final eligibility decision.
            </span>
          </label>
          <p className="muted small">Your phone number is shared with a hospital only after you accept a request.</p>
        </>
      )}
      {role === 'hospital' && <p className="muted small">New hospital accounts are reviewed by an admin before they can raise requests.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
      <p className="muted small">Already registered? <Link to="/login">Sign in</Link></p>
    </form>
  );
}
