import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import { useI18n } from './i18n.jsx';
import { useStream } from './useStream.js';
import { BloodTag, Countdown, Switch } from './components/ui.jsx';

export const fmtTime = (d) => new Date(d).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
export const fmtClock = (d) => new Date(d).toLocaleTimeString([], { timeStyle: 'short' });

/** Everything a donor screen needs: profile, matches, and the actions on them. */
export function useDonor() {
  const [profile, setProfile] = useState(null);
  const [matches, setMatches] = useState([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [verifyUrl, setVerifyUrl] = useState('');

  const load = useCallback(async () => {
    try {
      const [p, m] = await Promise.all([api('/donors/me'), api('/donors/me/matches')]);
      setProfile(p);
      setMatches(m);
      window.dispatchEvent(new Event('bloodlink:matches')); // keeps the sidebar badge in step
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(load, 20_000); // safety net if the live stream drops
    return () => clearInterval(timer);
  }, [load]);
  useStream('/stream/me', load);

  const run = async (fn) => {
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    }
    load();
  };

  const open = matches.filter((m) => m.status === 'NOTIFIED' && m.request.requestStatus === 'OPEN');
  const onTheWay = matches.filter((m) => m.status === 'ACCEPTED');
  const history = matches.filter((m) => !open.includes(m) && !onTheWay.includes(m));
  const completed = matches.filter((m) => m.status === 'COMPLETED');

  return {
    profile, matches, open, onTheWay, history, completed, notice, error, verifyUrl, setNotice, setError, load,
    setAvailable: (available) => run(() => api('/donors/me', { method: 'PUT', body: { available } })),
    saveLocation: (loc) =>
      run(async () => {
        await api('/donors/me', { method: 'PUT', body: { lng: loc[0], lat: loc[1] } });
        setNotice('Location saved.');
      }),
    respond: (id, action, confirmText) => {
      if (confirmText && !window.confirm(confirmText)) return;
      setNotice('');
      return run(async () => {
        const r = await api(`/donors/matches/${id}/${action}`, { method: 'POST' });
        if (action === 'accept') setNotice(`Accepted. Call ${r.hospitalName} on ${r.contactPhone} and tell them when you will arrive.`);
      });
    },
    resend: () =>
      run(async () => {
        const r = await api('/auth/resend-verification', { method: 'POST' });
        setVerifyUrl(r.verifyUrl || '');
        setNotice(r.alreadyVerified ? 'Your email is already confirmed.' : 'Link sent. Check your inbox and spam folder.');
      }),
    setEta: (id, minutes) =>
      run(async () => {
        await api(`/donors/matches/${id}/eta`, { method: 'POST', body: { minutes: Number(minutes || 30) } });
        setNotice('Arrival time sent to the hospital.');
      }),
    report: async (id) => {
      const reason = window.prompt('What looks wrong with this request?');
      if (!reason) return;
      run(async () => {
        await api(`/donors/matches/${id}/report`, { method: 'POST', body: { reason } });
        setNotice('Reported. An admin will review this request.');
      });
    },
  };
}

export function EmailBanner({ d }) {
  if (!d.profile || d.profile.emailVerified) return null;
  return (
    <section className="card warn-card" role="alert">
      <strong>Confirm your email to receive blood requests.</strong>
      <p className="muted small">We sent you a link. Until you open it, no request will be sent to you.</p>
      <div className="row wrap">
        <button className="btn sm" onClick={d.resend}>Send the link again</button>
        <button className="btn ghost sm" onClick={d.load}>I have confirmed</button>
      </div>
      {d.verifyUrl && <p className="small">Demo mode, no email server: <a href={d.verifyUrl}>open the confirmation link</a></p>}
    </section>
  );
}

export function Messages({ d }) {
  return (
    <>
      {d.notice && <p className="banner ok-bg" role="status">{d.notice}</p>}
      {d.error && <p className="error" role="alert">{d.error}</p>}
    </>
  );
}

export function AlertCard({ m, d }) {
  const { t } = useI18n();
  return (
    <article className={`card alert ${m.request.urgency}`}>
      <BloodTag group={m.request.bloodGroup} size="lg" />
      <div className="body">
        <div className="row between">
          <strong>{m.request.hospitalName}</strong>
          <span className={`pill ${m.request.urgency === 'critical' ? 'urgent' : m.request.urgency === 'urgent' ? 'wait' : ''}`}>{m.request.urgency}</span>
        </div>
        <dl className="facts">
          <dd>{m.distanceKm} {t('km_away')}</dd>
          <dd>{m.request.unitsRemaining} {t('units_left')}</dd>
          <dd>{t('needed_by')} {fmtClock(m.request.deadline)} (<Countdown to={m.request.deadline} tick={30_000} /> left)</dd>
        </dl>
        {m.request.note && <p className="muted small" style={{ marginTop: 6 }}>{m.request.note}</p>}
      </div>
      <div className="actions">
        <button className="btn go lg" onClick={() => d.respond(m.id, 'accept')}>{t('accept')}</button>
        <button className="btn ghost lg" onClick={() => d.respond(m.id, 'decline')}>{t('decline')}</button>
        <button className="linklike small" onClick={() => d.report(m.id)}>{t('report')}</button>
      </div>
    </article>
  );
}

export function CommitmentCard({ m, d }) {
  const { t } = useI18n();
  const [mins, setMins] = useState(30);
  return (
    <section className="card">
      <div className="row between wrap">
        <div className="row">
          <BloodTag group={m.request.bloodGroup} />
          <strong>{m.request.hospitalName}</strong>
        </div>
        {m.request.contactPhone && <a className="btn sm" href={`tel:${m.request.contactPhone}`}>{t('call_hospital')} {m.request.contactPhone}</a>}
      </div>
      <div className="row wrap eta">
        {m.etaAt && <span className="ok small">Expected at {fmtClock(m.etaAt)}</span>}
        <select aria-label="Minutes until you arrive" value={mins} onChange={(e) => setMins(e.target.value)}>
          {[15, 30, 45, 60, 90, 120].map((n) => <option key={n} value={n}>in {n} min</option>)}
        </select>
        <button className="btn sm" onClick={() => d.setEta(m.id, mins)}>{m.etaAt ? 'Update arrival time' : "I'm on my way"}</button>
        <button className="linklike small" onClick={() => d.respond(m.id, 'withdraw', 'Withdraw? The hospital will look for a replacement.')}>{t('withdraw')}</button>
      </div>
    </section>
  );
}

export function EligibilityHeader({ d }) {
  const { t } = useI18n();
  const p = d.profile;
  return (
    <div className="row between wrap" style={{ marginBottom: 6 }}>
      <div className="row">
        <BloodTag group={p.bloodGroup} size="lg" />
        <div>
          <strong>{p.eligible ? t('eligible') : `${t('eligible_again')} ${new Date(p.nextEligibleAt).toLocaleDateString()}`}</strong>
          <div className="muted small">{t('blood_group')} {p.bloodGroup}</div>
        </div>
      </div>
      <Switch checked={p.available} onChange={d.setAvailable} label={p.available ? t('alerts_on') : t('alerts_off')} />
    </div>
  );
}
