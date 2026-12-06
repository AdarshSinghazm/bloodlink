import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useStream } from '../useStream.js';
import RequestMap from '../components/RequestMap.jsx';
import { BloodTag, Countdown, Units } from '../components/ui.jsx';

const WAVE_RADIUS = ['within 5 km', 'within 15 km', 'within 50 km'];
const ACTION_TEXT = {
  'request.created': 'Request raised',
  'wave.sent': 'Wave sent',
  'donor.accepted': 'A donor accepted',
  'donor.declined': 'A donor declined',
  'donor.withdrew': 'A donor withdrew',
  'donor.eta': 'A donor shared an arrival time',
  'donor.no_show': 'Marked as no-show',
  'donation.completed': 'Donation confirmed',
  'request.fulfilled': 'All units secured',
  'request.reopened': 'Reopened to find a replacement',
  'request.expired': 'Deadline passed',
  'request.cancelled': 'Cancelled',
  'request.reported': 'Reported by a donor',
};
const STATUS_LABEL = { OPEN: 'Searching', FULFILLED: 'Covered', EXPIRED: 'Expired', CANCELLED: 'Cancelled' };
const clock = (d) => new Date(d).toLocaleTimeString([], { timeStyle: 'short' });

function Audit({ id, refreshKey }) {
  const [entries, setEntries] = useState(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) api(`/requests/${id}/audit`).then(setEntries).catch(() => setEntries([]));
  }, [open, id, refreshKey]);
  return (
    <details className="card" onToggle={(e) => setOpen(e.target.open)}>
      <summary><strong>Activity log</strong> <span className="muted small">What the system did, and when</span></summary>
      {entries?.map((e, i) => (
        <div key={i} className="row between line">
          <span>
            {ACTION_TEXT[e.action] || e.action}
            {e.detail?.notified !== undefined && `: ${e.detail.notified} alerted within ${e.detail.radiusKm} km`}
          </span>
          <span className="muted small">{clock(e.at)}, {e.actor}</span>
        </div>
      ))}
      {entries?.length === 0 && <p className="muted">Nothing recorded yet.</p>}
    </details>
  );
}

const ORDER = { ACCEPTED: 0, COMPLETED: 0, NOTIFIED: 1, NO_SHOW: 2, WITHDRAWN: 2, DECLINED: 3, EXPIRED: 3, CLOSED: 3 };
const SHOW = 4;

function DonorRow({ m, act }) {
  return (
    <div className="donor">
      <div>
        <div>{m.donorName} <span className="muted small">{m.distanceKm} km away</span></div>
        {m.donorPhone && <a href={`tel:${m.donorPhone}`} className="small">{m.donorPhone}</a>}
        {m.status === 'ACCEPTED' && (m.etaAt
          ? (new Date(m.etaAt) < Date.now()
            ? <div className="warn small">Expected at {clock(m.etaAt)}, now overdue</div>
            : <div className="ok small">Arriving about {clock(m.etaAt)}</div>)
          : <div className="muted small">No arrival time yet</div>)}
      </div>
      <div className="row wrap">
        <span className={`tag ${m.status.toLowerCase()}`}>{m.status.replace('_', ' ').toLowerCase()}</span>
        {m.status === 'ACCEPTED' && (
          <>
            <button className="btn go sm" onClick={() => act(`/requests/matches/${m.id}/complete`)}>Donation done</button>
            <button className="btn ghost sm" onClick={() => act(`/requests/matches/${m.id}/no-show`, 'Mark this donor as a no-show and find a replacement?')}>No-show</button>
          </>
        )}
      </div>
    </div>
  );
}

/** Donors for one wave: people who answered first, long lists folded. */
function DonorList({ list, act }) {
  const [all, setAll] = useState(false);
  const sorted = [...list].sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) || a.distanceKm - b.distanceKm);
  const shown = all ? sorted : sorted.slice(0, SHOW);
  return (
    <div className="donor-list">
      {shown.map((m) => <DonorRow key={m.id} m={m} act={act} />)}
      {sorted.length > SHOW && (
        <button type="button" className="linklike small" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${sorted.length} donors`}
        </button>
      )}
    </div>
  );
}

export default function RequestDetail() {
  const { id } = useParams();
  const [r, setR] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tick, setTick] = useState(0);

  const load = useCallback(() => {
    setTick((n) => n + 1);
    return api(`/requests/${id}`).then(setR).catch((e) => setError(e.message));
  }, [id]);
  useEffect(() => {
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [load]);
  useStream(`/requests/${id}/stream`, load);

  async function act(path, confirmText) {
    if (confirmText && !window.confirm(confirmText)) return;
    setError('');
    setNotice('');
    try {
      const res = await api(path, { method: 'POST' });
      if (res.scheduled !== undefined) setNotice(`Simulating ${res.scheduled} donor ${res.scheduled === 1 ? 'reply' : 'replies'} over the next 12 seconds.`);
    } catch (e) {
      setError(e.message);
    }
    load();
  }

  if (!r) return <p className="muted">{error || 'Loading…'}</p>;
  const byWave = [0, 1, 2].map((w) => r.matches.filter((m) => m.wave === w));
  const counts = (list, s) => list.filter((m) => m.status === s).length;
  const waveState = (w) => (w < r.wave ? 'done' : w === r.wave && r.status === 'OPEN' ? 'current' : '');

  return (
    <>
      <Link to="/hospital/requests" className="muted small">← All requests</Link>

      <section className="card req-head" style={{ marginTop: 10 }}>
        <div className="detail-head">
          <BloodTag group={r.bloodGroup} size="xl" />
          <div className="meta">
            <div className="row between wrap">
              <div className="big">{r.unitsAccepted} of {r.units} units secured</div>
              <span className={`tag ${r.status.toLowerCase()}`}>{STATUS_LABEL[r.status]}</span>
            </div>
            <div style={{ margin: '10px 0 12px' }}><Units total={r.units} filled={r.unitsAccepted} /></div>
            <div className="facts-row">
              <span><b>{r.matches.length}</b> alerted</span>
              <span><b>{r.matches.filter((m) => m.status === 'NOTIFIED').length}</b> waiting</span>
              <span><b>{r.matches.filter((m) => ['ACCEPTED', 'COMPLETED'].includes(m.status)).length}</b> accepted</span>
              {r.status === 'OPEN' && <span><b><Countdown to={r.deadline} /></b> to deadline</span>}
              {r.status === 'OPEN' && r.nextWaveAt && <span>next wave in <b><Countdown to={r.nextWaveAt} /></b></span>}
            </div>
            {r.status === 'OPEN' && r.exhausted && <p className="warn small" style={{ margin: '10px 0 0' }}>All three waves have been sent. Waiting for replies until the deadline.</p>}
            {r.status === 'FULFILLED' && <p className="ok small" style={{ margin: '10px 0 0' }}>Every unit has a donor. Confirm each donation when the donor arrives, or mark a no-show to find a replacement.</p>}
          </div>
        </div>
        {r.status === 'OPEN' && (
          <div className="row wrap head-actions">
            {r.demo && <button className="btn sm" onClick={() => act(`/requests/${id}/simulate`)}>Demo: simulate donor replies</button>}
            <button className="btn ghost sm" onClick={() => act(`/requests/${id}/cancel`, 'Cancel this request?')}>Cancel request</button>
          </div>
        )}
        {notice && <p className="ok small" role="status">{notice}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      <div className="detail-cols">
        <div>
          <h3 style={{ marginTop: 8 }}>Waves</h3>
          <ol className="stepper">
            {byWave.map((list, w) => (
              <li key={w} className={waveState(w)}>
                <span className="node" aria-hidden="true">{w + 1}</span>
                <div className="row between wrap">
                  <span className="wave-title">Wave {w + 1}, {WAVE_RADIUS[w]}</span>
                  {list.length > 0 && (
                    <span className="muted small">
                      {list.length} alerted, {counts(list, 'ACCEPTED') + counts(list, 'COMPLETED')} accepted, {counts(list, 'DECLINED')} declined
                    </span>
                  )}
                </div>
                {list.length === 0 && (
                  <p className="muted small">
                    {r.wave > w ? `No eligible donors were found ${WAVE_RADIUS[w]}.` : waveState(w) === 'current' ? 'Goes out next.' : 'Not sent yet.'}
                  </p>
                )}
                {list.length > 0 && <DonorList list={list} act={act} />}
              </li>
            ))}
          </ol>
        </div>

        <div className="mapcol">
          <RequestMap center={r.location} rings={r.rings} wavesSent={Math.min(r.wave, r.rings.length)} matches={r.matches} />
        </div>
      </div>

      <Audit id={id} refreshKey={tick} />
    </>
  );
}
