import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { DriveRow } from '../components/Dash.jsx';

function HostForm({ onDone }) {
  const [f, setF] = useState({ title: '', venue: '', startsAt: '', capacity: 100 });
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      await api('/drives', { method: 'POST', body: { ...f, startsAt: new Date(f.startsAt).toISOString(), capacity: Number(f.capacity) } });
      setF({ title: '', venue: '', startsAt: '', capacity: 100 });
      onDone();
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <form className="card" onSubmit={submit}>
      <h3>Host a blood drive</h3>
      <div className="field"><label htmlFor="dt">Title</label><input id="dt" required minLength={3} value={f.title} onChange={set('title')} /></div>
      <div className="field"><label htmlFor="dv">Venue</label><input id="dv" required minLength={3} value={f.venue} onChange={set('venue')} /></div>
      <div className="grid">
        <div className="field"><label htmlFor="dd">Date and time</label><input id="dd" type="datetime-local" required value={f.startsAt} onChange={set('startsAt')} /></div>
        <div className="field"><label htmlFor="dc">Capacity</label><input id="dc" type="number" min="1" max="5000" value={f.capacity} onChange={set('capacity')} /></div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn">Publish drive</button>
    </form>
  );
}

export default function Drives() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const q = (params.get('q') || '').toLowerCase();
  const [drives, setDrives] = useState(null);
  const load = useCallback(() => api('/drives').then(setDrives).catch(() => setDrives([])), []);
  useEffect(() => {
    load();
  }, [load]);

  const shown = (drives || []).filter((d) => !q || `${d.title} ${d.venue} ${d.hostName}`.toLowerCase().includes(q));
  const canHost = user.role === 'admin' || (user.role === 'hospital' && user.verified);

  return (
    <div className="measure">
      <h2 className="page-title">Blood drives</h2>
      {q && <p className="muted">Showing drives matching "{q}"</p>}
      <section className="card">
        {drives && shown.length === 0 && <p className="muted">{q ? 'No drives match your search.' : 'No drives scheduled yet.'}</p>}
        {shown.map((d) => <DriveRow key={d.id} d={d} onChange={load} role={user.role} />)}
      </section>
      {canHost && <HostForm onDone={load} />}
    </div>
  );
}
