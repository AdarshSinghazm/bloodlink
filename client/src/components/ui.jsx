import { useEffect, useState } from 'react';

/** Blood group as a label tile, colour-coded the way real blood bags are (O blue, A yellow, B pink, AB white). */
export function BloodTag({ group, size = 'md' }) {
  const family = group.startsWith('AB') ? 'ab' : group[0].toLowerCase();
  return (
    <span className={`bt bt-${family} bt-${size}`} role="img" aria-label={`Blood group ${group}`}>
      {group.replace(/[+-]/, '')}
      <i aria-hidden="true">{group.endsWith('+') ? '+' : '−'}</i>
    </span>
  );
}

/** One segment per unit needed; filled segments are secured. */
export function Units({ total, filled }) {
  return (
    <div className="units" role="img" aria-label={`${filled} of ${total} units secured`}>
      {Array.from({ length: total }, (_, i) => <span key={i} className={i < filled ? 'on' : ''} />)}
    </div>
  );
}

export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function fmtLeft(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${m}m ${String(s % 60).padStart(2, '0')}s`;
}

export function Countdown({ to, tick = 1000 }) {
  const now = useNow(tick);
  return <span className="num">{fmtLeft(new Date(to) - now)}</span>;
}

export function Logo() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d="M12 2.2c-.4 0-.8.2-1 .5C8.2 6.5 5 10.2 5 14.2a7 7 0 0 0 14 0c0-4-3.2-7.7-6-11.5-.2-.3-.6-.5-1-.5Z" />
    </svg>
  );
}

export function Switch({ checked, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="switch" onClick={() => onChange(!checked)}>
      <span className="track" aria-hidden="true" />
      {label}
    </button>
  );
}

/**
 * The product in one picture: the hospital at the centre, rings for each wave, donors lighting up
 * as each ring lands. Positions are fixed so the layout never shifts; it is an illustration, not data.
 */
export function Ripple() {
  const rings = [
    { r: 62, label: '5 km', d: '0.15s' },
    { r: 118, label: '15 km', d: '0.95s' },
    { r: 178, label: '50 km', d: '1.75s' },
  ];
  // [ring index, angle in degrees, state]
  const donors = [
    [0, 20, 'ok'], [0, 110, 'wait'], [0, 205, 'no'], [0, 300, 'ok'],
    [1, 50, 'wait'], [1, 95, 'no'], [1, 160, 'wait'], [1, 235, 'ok'], [1, 330, 'wait'],
    [2, 15, 'wait'], [2, 70, 'wait'], [2, 130, 'no'], [2, 190, 'wait'], [2, 255, 'wait'], [2, 315, 'no'],
  ];
  const pos = (ring, deg) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [200 + rings[ring].r * Math.cos(rad), 200 + rings[ring].r * Math.sin(rad)];
  };
  return (
    <figure className="ripple" style={{ margin: 0 }}>
      <svg viewBox="0 0 400 400" aria-hidden="true">
        {rings.map((g, i) => (
          <g key={g.r} className="ring-group" style={{ '--d': g.d }}>
            <circle className="ring-fill" cx="200" cy="200" r={g.r} />
            <circle className="ring" cx="200" cy="200" r={g.r} />
            <text x={200 + g.r * 0.707 + 4} y={200 - g.r * 0.707 - 4}>{g.label}</text>
          </g>
        ))}
        {donors.map(([ring, deg, state], i) => {
          const [x, y] = pos(ring, deg);
          return <circle key={i} className={`dot d-${state}`} cx={x} cy={y} r="6.5" style={{ '--d': rings[ring].d }} />;
        })}
        <circle className="core" cx="200" cy="200" r="11" />
        <circle cx="200" cy="200" r="4" fill="#fff" />
      </svg>
      <figcaption className="ripple-caption">
        The closest donors are alerted first. If the need is not covered, the search widens.
      </figcaption>
    </figure>
  );
}
