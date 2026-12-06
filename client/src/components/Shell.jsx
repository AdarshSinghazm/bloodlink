import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useI18n } from '../i18n.jsx';
import { useStream } from '../useStream.js';
import { Icon } from './icons.jsx';
import { Logo } from './ui.jsx';

const NAV = {
  donor: [
    ['/donor', 'nav_dashboard', 'home', true],
    ['/drives', 'nav_drives', 'calendar'],
    ['/donor/donations', 'nav_donations', 'drop'],
    ['/donor/alerts', 'nav_alerts', 'bell'],
    ['/donor/profile', 'nav_profile', 'user'],
    ['/settings', 'nav_settings', 'settings'],
  ],
  hospital: [
    ['/hospital', 'nav_dashboard', 'home', true],
    ['/hospital/find', 'nav_find', 'users'],
    ['/hospital/new', 'nav_request', 'drop'],
    ['/hospital/requests', 'nav_requests', 'list'],
    ['/drives', 'nav_drives', 'calendar'],
    ['/settings', 'nav_settings', 'settings'],
  ],
  admin: [
    ['/admin', 'nav_dashboard', 'home', true],
    ['/drives', 'nav_drives', 'calendar'],
    ['/settings', 'nav_settings', 'settings'],
  ],
};

const SEARCH = {
  donor: ['Search blood drives…', (q) => `/drives?q=${encodeURIComponent(q)}`],
  hospital: ['Search donors by blood group, e.g. O+', (q) => `/hospital/find?group=${encodeURIComponent(q.toUpperCase())}`],
  admin: ['Search blood drives…', (q) => `/drives?q=${encodeURIComponent(q)}`],
};

export default function Shell() {
  const { user, logout } = useAuth();
  const { t } = useI18n();
  const nav = useNavigate();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [alerts, setAlerts] = useState(0);

  const loadAlerts = useCallback(() => {
    if (user.role !== 'donor') return;
    api('/donors/me/matches')
      .then((m) => setAlerts(m.filter((x) => x.status === 'NOTIFIED' && x.request.requestStatus === 'OPEN').length))
      .catch(() => {});
  }, [user.role]);
  useEffect(() => {
    loadAlerts();
    const timer = setInterval(loadAlerts, 20_000);
    return () => clearInterval(timer);
  }, [loadAlerts]);
  useStream(user.role === 'donor' ? '/stream/me' : null, loadAlerts);
  useEffect(() => {
    window.addEventListener('bloodlink:matches', loadAlerts);
    return () => window.removeEventListener('bloodlink:matches', loadAlerts);
  }, [loadAlerts]);
  useEffect(() => setOpen(false), [loc.pathname]);

  const items = NAV[user.role] || [];
  const [placeholder, toSearch] = SEARCH[user.role] || SEARCH.admin;
  const display = user.hospitalName || user.name;

  return (
    <div className="app">
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Main navigation">
        <Link to="/" className="side-brand">
          <Logo />
          <span><b>BloodLink</b><small>{t('side_tag')}</small></span>
        </Link>
        <nav className="side-nav">
          {items.map(([to, label, icon, end]) => (
            <NavLink key={to} to={to} end={!!end} className={({ isActive }) => (isActive ? 'active' : '')}>
              <Icon name={icon} />
              {t(label)}
              {to === '/donor/alerts' && alerts > 0 && <span className="badge">{alerts}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="side-quote"><Icon name="heart" />{t('side_quote')}</div>
        <button className="side-logout" onClick={logout}><Icon name="logout" />{t('signout')}</button>
      </aside>

      <div className="main">
        <header className="topbar">
          <button className="iconbtn menu-btn" onClick={() => setOpen(!open)} aria-label="Open menu" aria-expanded={open}><Icon name="menu" /></button>
          <form
            className="search"
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              if (q.trim()) nav(toSearch(q.trim()));
            }}
          >
            <Icon name="search" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label="Search" />
          </form>
          <div className="top-right">
            {user.role === 'donor' && (
              <Link to="/donor/alerts" className="iconbtn" aria-label={`Notifications${alerts ? `, ${alerts} new` : ''}`}>
                <Icon name="bell" />
                {alerts > 0 && <span className="dot" />}
              </Link>
            )}
            <div className="user-chip">
              <span className="avatar" aria-hidden="true">{display?.[0]?.toUpperCase()}</span>
              <span>{display}</span>
            </div>
          </div>
        </header>
        <Outlet />
      </div>
    </div>
  );
}
