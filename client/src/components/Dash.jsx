import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useI18n } from '../i18n.jsx';
import { Icon } from './icons.jsx';

export function ago(d) {
  const m = Math.round((Date.now() - new Date(d)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  const days = Math.round(m / 1440);
  return days < 30 ? `${days} day${days === 1 ? '' : 's'} ago` : new Date(d).toLocaleDateString();
}

function HeroArt() {
  return (
    <div className="hero-art" aria-hidden="true">
      <svg viewBox="0 0 260 200">
        <path className="pulse" d="M0 150h70l14-36 22 70 20-56 14 22h120" />
        <g className="drop">
          <path d="M130 14c26 34 52 62 52 96a52 52 0 0 1-104 0c0-34 26-62 52-96Z" fill="#c4122f" />
          <path d="M130 14c26 34 52 62 52 96a52 52 0 0 1-104 0c0-34 26-62 52-96Z" fill="url(#g)" />
          <path d="M104 96c0-14 8-26 16-36" stroke="#fff" strokeWidth="7" strokeLinecap="round" fill="none" opacity="0.55" />
        </g>
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ff5a6e" stopOpacity="0.55" />
            <stop offset="1" stopColor="#7d0f23" stopOpacity="0.5" />
          </linearGradient>
        </defs>
      </svg>
    </div>
  );
}

export function Hero({ title, accent, body, to, cta }) {
  return (
    <section className="hero-card">
      <div>
        <h1>{title}<em>{accent}</em></h1>
        <p>{body}</p>
        <Link className="btn lg" to={to}>{cta}</Link>
      </div>
      <HeroArt />
    </section>
  );
}

export function QuickActions({ items }) {
  const { t } = useI18n();
  return (
    <aside className="card">
      <h3 style={{ margin: '0 0 12px' }}>{t('d_quick')}</h3>
      <div className="quick">
        {items.map(([to, icon, title, sub]) => (
          <Link key={to + title} to={to}>
            <span className="qi"><Icon name={icon} /></span>
            <span><b>{title}</b><span>{sub}</span></span>
            <span className="chev"><Icon name="chev" /></span>
          </Link>
        ))}
      </div>
    </aside>
  );
}

/** Real platform-wide counts from the API. */
export function PlatformStats() {
  const { t } = useI18n();
  const [s, setS] = useState(null);
  useEffect(() => {
    api('/public/stats').then(setS).catch(() => {});
  }, []);
  const tiles = [
    ['drop', s?.donations, t('st_don')],
    ['users', s?.donors, t('st_donors')],
    ['hospital', s?.hospitals, t('st_hosp')],
    ['heart', s?.covered, t('st_cov')],
  ];
  return (
    <div className="stat-row">
      {tiles.map(([icon, n, label]) => (
        <div className="stat" key={label}>
          <span className="si"><Icon name={icon} /></span>
          <div><strong>{n == null ? '–' : n.toLocaleString()}</strong><span>{label}</span></div>
        </div>
      ))}
    </div>
  );
}

export function DriveRow({ d, onChange, role }) {
  const { t } = useI18n();
  const when = new Date(d.startsAt);
  async function toggle() {
    try {
      await api(`/drives/${d.id}/${d.joined ? 'leave' : 'join'}`, { method: 'POST' });
    } catch (e) {
      window.alert(e.message);
    }
    onChange();
  }
  async function remove() {
    if (!window.confirm('Delete this blood drive?')) return;
    await api(`/drives/${d.id}`, { method: 'DELETE' }).catch((e) => window.alert(e.message));
    onChange();
  }
  const full = d.registered >= d.capacity && !d.joined;
  return (
    <div className="drive">
      <div className="date"><b>{when.getDate()}</b><span>{when.toLocaleString([], { month: 'short' }).toUpperCase()}</span></div>
      <div className="grow">
        <h4>{d.title}</h4>
        <div className="muted small">{d.hostName} · {d.venue}</div>
        <div className="muted small">{when.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })} · {d.registered}/{d.capacity} registered</div>
      </div>
      {role === 'donor' && (
        <button className={`btn sm ${d.joined ? 'ghost' : ''}`} onClick={toggle} disabled={full}>{d.joined ? t('registered') : full ? t('full') : t('register')}</button>
      )}
      {d.mine && <button className="linklike small" onClick={remove}>Delete</button>}
    </div>
  );
}

/** Upcoming drives. `limit` shows a short version with a link to the full page. */
export function DrivesPanel({ limit = 2 }) {
  const { user } = useAuth();
  const { t } = useI18n();
  const [drives, setDrives] = useState(null);
  const load = useCallback(() => api('/drives').then(setDrives).catch(() => setDrives([])), []);
  useEffect(() => {
    load();
  }, [load]);
  return (
    <section className="card">
      <div className="panel-head">
        <h3><Icon name="calendar" />{t('up_drives')}</h3>
        <Link className="view-all" to="/drives">{t('view_all')}</Link>
      </div>
      {drives && drives.length === 0 && <p className="muted">{t('no_drives')}</p>}
      {drives?.slice(0, limit).map((d) => <DriveRow key={d.id} d={d} onChange={load} role={user.role} />)}
    </section>
  );
}

/** items: [{ icon, text, at }] */
export function Activity({ items, empty = 'Nothing yet.' }) {
  const { t } = useI18n();
  return (
    <section className="card">
      <div className="panel-head"><h3><Icon name="pulse" />{t('recent')}</h3></div>
      {items.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <ul className="activity">
          {items.slice(0, 5).map((a, i) => (
            <li key={i}>
              <span className="ai"><Icon name={a.icon} /></span>
              <span>{a.text}</span>
              <time>{ago(a.at)}</time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
