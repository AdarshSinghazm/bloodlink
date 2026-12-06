import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import LocationPicker, { PRESETS } from '../components/LocationPicker.jsx';
import { Activity, DrivesPanel, Hero, PlatformStats, QuickActions, ago } from '../components/Dash.jsx';
import { BloodTag, Units } from '../components/ui.jsx';

const GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const STATUS_LABEL = { OPEN: 'Searching', FULFILLED: 'Covered', EXPIRED: 'Expired', CANCELLED: 'Cancelled' };

function useRequests() {
  const [requests, setRequests] = useState([]);
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api('/requests').then(setRequests).catch((e) => setError(e.message));
    api('/requests/stats/summary').then(setStats).catch(() => {});
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [load]);
  return { requests, stats, error };
}

function Pending() {
  const { refresh } = useAuth();
  return (
    <section className="card narrow">
      <h2>Waiting for approval</h2>
      <p className="muted">An admin is reviewing your hospital account. You can send blood requests as soon as it is approved.</p>
      <button className="btn ghost sm" onClick={refresh}>Check status</button>
    </section>
  );
}

function Results({ s }) {
  if (!s || s.total === 0) return null;
  return (
    <>
      <div className="strip">
        <div><strong>{s.total}</strong><span>requests raised</span></div>
        <div><strong>{s.fulfilmentRate ?? '–'}%</strong><span>fully covered</span></div>
        <div><strong>{s.avgMinutesToFulfil ?? '–'}{s.avgMinutesToFulfil != null && <small> min</small>}</strong><span>average time to cover</span></div>
        <div><strong>{s.open}</strong><span>searching now</span></div>
      </div>
      {s.perWave.length > 0 && (
        <details className="card">
          <summary><strong>How each wave performed</strong></summary>
          <table className="table" style={{ marginTop: 8 }}>
            <thead><tr><th>Wave</th><th>Radius</th><th>Alerted</th><th>Accepted</th><th>Accept rate</th></tr></thead>
            <tbody>
              {s.perWave.map((w) => (
                <tr key={w.wave}><td>{w.wave}</td><td>{w.radiusKm} km</td><td>{w.contacted}</td><td>{w.accepted}</td><td>{w.acceptRate}%</td></tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </>
  );
}

function RequestList({ requests }) {
  if (requests.length === 0) return <p className="muted">No requests yet. Raise one and the nearest eligible donors are alerted straight away.</p>;
  return (
    <div className="card panel-flush list">
      {requests.map((r) => (
        <Link key={r.id} to={`/hospital/requests/${r.id}`} className="linkrow">
          <BloodTag group={r.bloodGroup} />
          <div className="grow">
            <div className="row between">
              <strong>{r.unitsAccepted} of {r.units} units</strong>
              <span className={`tag ${r.status.toLowerCase()}`}>{STATUS_LABEL[r.status]}</span>
            </div>
            <Units total={r.units} filled={r.unitsAccepted} />
            <div className="muted small" style={{ marginTop: 4 }}>
              {ago(r.createdAt)}{r.status === 'OPEN' && `, wave ${Math.min(r.wave, 3)} of 3`}
            </div>
          </div>
        </Link>
      ))}
    </div>
  );
}

export default function Hospital() {
  const { user } = useAuth();
  const { requests, stats } = useRequests();
  if (!user.verified) return <Pending />;

  const activity = requests.slice(0, 5).map((r) => ({
    icon: r.status === 'FULFILLED' ? 'check' : 'drop',
    text: `${r.bloodGroup} request for ${r.units} unit${r.units === 1 ? '' : 's'}: ${STATUS_LABEL[r.status].toLowerCase()}`,
    at: r.createdAt,
  }));

  return (
    <>
      <div className="dash">
        <Hero
          title="Need blood?"
          accent="Reach donors fast."
          body="The nearest eligible donors are alerted first, then the search widens until every unit is covered."
          to="/hospital/new"
          cta="Request blood"
        />
        <QuickActions
          items={[
            ['/hospital/new', 'drop', 'Request blood', 'Alert nearby donors now'],
            ['/hospital/find', 'users', 'Find donors', 'See who is available near you'],
            ['/drives', 'calendar', 'Host a blood drive', 'Plan your next camp'],
          ]}
        />
      </div>
      <PlatformStats />
      <Results s={stats} />
      <div className="panel-head" style={{ marginTop: 18 }}>
        <h3 style={{ margin: 0 }}>Recent requests</h3>
        <Link className="view-all" to="/hospital/requests">View all</Link>
      </div>
      <RequestList requests={requests.slice(0, 4)} />
      <div className="grid2" style={{ marginTop: 16 }}>
        <DrivesPanel />
        <Activity items={activity} empty="Your requests will show up here." />
      </div>
    </>
  );
}

export function HospitalRequests() {
  const { user } = useAuth();
  const { requests, stats } = useRequests();
  if (!user.verified) return <Pending />;
  return (
    <>
      <h2 className="page-title">Requests</h2>
      <Results s={stats} />
      <RequestList requests={requests} />
    </>
  );
}

const URGENCY = [
  ['critical', 'Critical', 'Next wave every 5 min'],
  ['urgent', 'Urgent', 'Next wave every 10 min'],
  ['normal', 'Normal', 'Next wave every 30 min'],
];
// Who can give to whom (same table the server uses to pick donors).
const CAN_RECEIVE_FROM = {
  'O-': ['O-'], 'O+': ['O+', 'O-'], 'A-': ['A-', 'O-'], 'A+': ['A+', 'A-', 'O+', 'O-'],
  'B-': ['B-', 'O-'], 'B+': ['B+', 'B-', 'O+', 'O-'], 'AB-': ['AB-', 'A-', 'B-', 'O-'], 'AB+': GROUPS,
};
const DEADLINES = [[30, '30 min'], [60, '1 hour'], [120, '2 hours'], [240, '4 hours'], [480, '8 hours'], [1440, '24 hours']];

export function NewRequest() {
  const nav = useNavigate();
  const { user } = useAuth();
  const [params] = useSearchParams();
  const pre = params.get('group');
  const [form, setForm] = useState({ bloodGroup: GROUPS.includes(pre) ? pre : 'O+', units: 2, urgency: 'urgent', deadlineMinutes: 120, note: '' });
  const [loc, setLoc] = useState(() => {
    const lng = Number(params.get('lng'));
    const lat = Number(params.get('lat'));
    return Number.isFinite(lng) && Number.isFinite(lat) && params.get('lng') && params.get('lat') ? [lng, lat] : PRESETS['New Delhi'];
  });
  const [avail, setAvail] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const patch = (o) => setForm((f) => ({ ...f, ...o }));

  useEffect(() => {
    api(`/requests/availability?lng=${loc[0]}&lat=${loc[1]}`).then(setAvail).catch(() => setAvail(null));
  }, [loc]);
  if (!user.verified) return <Pending />;

  const counts = avail
    ? ['within5', 'within15', 'within50'].map((k) => avail.filter((r) => CAN_RECEIVE_FROM[form.bloodGroup].includes(r.group)).reduce((n, r) => n + r[k], 0))
    : null;
  const wave = URGENCY.find((u) => u[0] === form.urgency)[2].toLowerCase();
  const dl = DEADLINES.find((d) => d[0] === Number(form.deadlineMinutes));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api('/requests', {
        method: 'POST',
        body: { ...form, units: Number(form.units), deadlineMinutes: Number(form.deadlineMinutes), lng: loc[0], lat: loc[1] },
      });
      nav(`/hospital/requests/${r.id}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <h2 className="page-title">Request blood</h2>
      <p className="muted" style={{ marginTop: -6, maxWidth: '60ch' }}>Tell us what you need. The nearest eligible donors are alerted straight away.</p>

      <div className="req-layout">
        <div>
          <section className="card">
            <h3>1. Blood group</h3>
            <div className="group-pick" role="radiogroup" aria-label="Blood group needed">
              {GROUPS.map((g) => (
                <button key={g} type="button" role="radio" aria-checked={form.bloodGroup === g} className={form.bloodGroup === g ? 'on' : ''} onClick={() => patch({ bloodGroup: g })}>
                  <BloodTag group={g} />
                </button>
              ))}
            </div>
          </section>

          <section className="card">
            <h3>2. How much, and how soon</h3>
            <div className="field">
              <label id="units-l">Units needed</label>
              <div className="stepper-num" role="group" aria-labelledby="units-l">
                <button type="button" onClick={() => patch({ units: Math.max(1, Number(form.units) - 1) })} aria-label="One less unit" disabled={form.units <= 1}>−</button>
                <output aria-live="polite">{form.units}</output>
                <button type="button" onClick={() => patch({ units: Math.min(10, Number(form.units) + 1) })} aria-label="One more unit" disabled={form.units >= 10}>+</button>
              </div>
            </div>
            <div className="field">
              <label id="dl-l">Needed within</label>
              <div className="chips" role="radiogroup" aria-labelledby="dl-l">
                {DEADLINES.map(([m, label]) => (
                  <button key={m} type="button" role="radio" aria-checked={Number(form.deadlineMinutes) === m} className={Number(form.deadlineMinutes) === m ? 'on' : ''} onClick={() => patch({ deadlineMinutes: m })}>{label}</button>
                ))}
              </div>
            </div>
            <div className="field">
              <label id="ug-l">Urgency</label>
              <div className="urg-pick" role="radiogroup" aria-labelledby="ug-l">
                {URGENCY.map(([v, title, sub]) => (
                  <button key={v} type="button" role="radio" aria-checked={form.urgency === v} className={`${form.urgency === v ? 'on' : ''} ${v}`} onClick={() => patch({ urgency: v })}>
                    <b>{title}</b><span>{sub}</span>
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section className="card">
            <h3>3. Where and any note</h3>
            <LocationPicker value={loc} onChange={setLoc} />
            <div className="field">
              <label htmlFor="note">Note for donors (optional)</label>
              <input id="note" maxLength={300} placeholder="e.g. Ask for the blood bank on the ground floor. No patient names." value={form.note} onChange={(e) => patch({ note: e.target.value })} />
            </div>
          </section>
          <div className="mobile-submit">
            {error && <p className="error" role="alert">{error}</p>}
            <button className="btn lg block" disabled={busy}>{busy ? 'Alerting donors…' : 'Find donors now'}</button>
            <p className="muted small" style={{ margin: '10px 0 0' }}>Donor phone numbers are shown to you only after they accept.</p>
          </div>
        </div>

        <aside className="req-summary">
          <section className="card">
            <h3>Summary</h3>
            <div className="row" style={{ marginBottom: 12 }}>
              <BloodTag group={form.bloodGroup} size="lg" />
              <div>
                <strong>{form.units} unit{Number(form.units) === 1 ? '' : 's'}</strong>
                <div className="muted small">within {dl ? dl[1] : `${form.deadlineMinutes} min`}, {form.urgency}</div>
              </div>
            </div>
            <div className="reach" aria-label="Eligible compatible donors by distance">
              {[['5 km', 'Alerted first'], ['15 km', 'If no reply'], ['50 km', 'Last resort']].map(([r, sub], i) => (
                <div key={r}>
                  <strong>{counts ? counts[i] : '–'}</strong>
                  <span>{r}</span>
                  <small>{sub}</small>
                </div>
              ))}
            </div>
            <p className="muted small reach-note">Compatible, eligible donors within each distance. The next ring is alerted {wave} if nobody accepts.</p>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="sum-submit">
              <button className="btn lg block" disabled={busy}>{busy ? 'Alerting donors…' : 'Find donors now'}</button>
              <p className="muted small" style={{ margin: '10px 0 0' }}>Donor phone numbers are shown to you only after they accept.</p>
            </div>
          </section>
        </aside>
      </div>
    </form>
  );
}

/** Find Donors: how many eligible donors are reachable, by blood group. Counts only, never names or numbers. */
export function FindDonors() {
  const [params, setParams] = useSearchParams();
  const wantedRaw = (params.get('group') || '').toUpperCase();
  const wanted = GROUPS.includes(wantedRaw) ? wantedRaw : '';
  const [loc, setLoc] = useState(PRESETS['New Delhi']);
  const [radius, setRadius] = useState('within15');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    api(`/requests/availability?lng=${loc[0]}&lat=${loc[1]}`).then(setRows).catch((e) => setError(e.message));
  }, [loc]);

  const km = { within5: 5, within15: 15, within50: 50 }[radius];
  const total = rows ? rows.reduce((n, r) => n + r[radius], 0) : null;
  const max = rows ? Math.max(1, ...rows.map((r) => r[radius])) : 1;
  const canGive = wanted && rows ? rows.filter((r) => CAN_RECEIVE_FROM[wanted].includes(r.group)).reduce((n, r) => n + r[radius], 0) : null;
  const pick = (g) => setParams(g ? { group: g } : {}, { replace: true });
  const reqLink = (g) => `/hospital/new?group=${encodeURIComponent(g)}&lng=${loc[0]}&lat=${loc[1]}`;

  return (
    <>
      <h2 className="page-title">Find donors</h2>
      <p className="muted" style={{ marginTop: -6, maxWidth: '62ch' }}>
        See how many eligible donors are within reach. To protect donors you see counts only, never names or numbers. Raise a request to alert them.
      </p>

      <div className="find-layout">
        <aside>
          <section className="card">
            <h3>Where</h3>
            <LocationPicker value={loc} onChange={setLoc} />
          </section>
          <section className="card">
            <h3>How far</h3>
            <div className="chips" role="radiogroup" aria-label="Distance">
              {[['within5', '5 km'], ['within15', '15 km'], ['within50', '50 km']].map(([k, label]) => (
                <button key={k} type="button" role="radio" aria-checked={radius === k} className={radius === k ? 'on' : ''} onClick={() => setRadius(k)}>{label}</button>
              ))}
            </div>
          </section>
        </aside>

        <section>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="card find-total">
            <div>
              <strong>{total ?? '–'}</strong>
              <span>eligible donors within {km} km</span>
            </div>
            <div className="chips" role="radiogroup" aria-label="Blood group needed">
              <button type="button" role="radio" aria-checked={!wanted} className={!wanted ? 'on' : ''} onClick={() => pick('')}>All</button>
              {GROUPS.map((g) => (
                <button key={g} type="button" role="radio" aria-checked={wanted === g} className={wanted === g ? 'on' : ''} onClick={() => pick(g)}>{g}</button>
              ))}
            </div>
          </div>
          {wanted && (
            <div className="card find-callout">
              <div>
                <strong>{canGive} donor{canGive === 1 ? '' : 's'} can give to {wanted}</strong>
                <div className="muted small">Within {km} km, counting every compatible group.</div>
              </div>
              <Link className="btn" to={reqLink(wanted)}>Request {wanted}</Link>
            </div>
          )}
          <div className="card panel-flush list">
            {(rows || []).map((r) => {
              const n = r[radius];
              const gives = wanted && CAN_RECEIVE_FROM[wanted].includes(r.group);
              return (
                <div key={r.group} className={`find-row ${gives ? 'gives' : ''}`}>
                  <BloodTag group={r.group} />
                  <div className="grow">
                    <div className="find-bar" aria-hidden="true"><span style={{ width: `${(n / max) * 100}%` }} /></div>
                    <div className="muted small">{gives ? `Can give to ${wanted}` : `${r.within5} within 5 km · ${r.within15} within 15 km · ${r.within50} within 50 km`}</div>
                  </div>
                  <strong className="find-n">{n}</strong>
                  <Link className="btn ghost sm" to={reqLink(r.group)}>Request</Link>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </>
  );
}
