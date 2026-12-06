// Monte-Carlo comparison of two alert strategies. Pure JS, no database, seeded and reproducible.
//   WAVES : BloodLink's strategy (closest ring first, widen on a timer, stop once covered)
//   BLAST : notify every eligible compatible donor within 50 km immediately
//
// IMPORTANT: donor behaviour below is an ASSUMED model, not measured data. The numbers show how
// the strategies compare under these assumptions; they are not a claim about real-world rates.
import { donorsFor } from '../src/services/compatibility.js';
import { WAVES } from '../src/config.js';

const P = {
  runs: 400, donors: 1500, areaKm: 60, // donors scattered over a 60 x 60 km square, hospital at the centre
  units: 2, deadlineMin: 120, waveGapMin: 10,
  eligible: 0.7, // available and outside the 90-day cooldown
  acceptBase: 0.45, acceptDecayKm: 15, // acceptance chance = base * exp(-distance / decay)
  replyMeanMin: 8, speedKmh: 25,
};
const GROUPS = [['O+', .36], ['B+', .32], ['A+', .22], ['AB+', .07], ['O-', .01], ['B-', .01], ['A-', .007], ['AB-', .003]];

function rng(seed) { // mulberry32
  let a = seed;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pickGroup = (r) => { let x = r(); for (const [g, w] of GROUPS) if ((x -= w) <= 0) return g; return 'O+'; };

function makeWorld(r, need) {
  const ok = new Set(donorsFor(need));
  const out = [];
  for (let i = 0; i < P.donors; i++) {
    const g = pickGroup(r);
    if (!ok.has(g) || r() > P.eligible) continue;
    const d = Math.hypot((r() - .5) * P.areaKm, (r() - .5) * P.areaKm);
    const willAccept = r() < P.acceptBase * Math.exp(-d / P.acceptDecayKm);
    out.push({ d, exact: g === need, willAccept, reply: -Math.log(1 - r()) * P.replyMeanMin });
  }
  return out;
}

// Returns { notified, fulfilled, doneMin, turnedAway } for one request.
function run(strategy, pool) {
  const contacted = [];
  const rings = strategy === 'BLAST' ? [{ at: 0, radiusKm: 50, count: Infinity }] : WAVES.map((w, i) => ({ at: i * P.waveGapMin, ...w }));
  const used = new Set();
  const accepted = []; // { replyAt, d }
  for (const ring of rings) {
    // Wave stops early once enough donors have already said yes by this moment.
    if (strategy === 'WAVES' && accepted.filter((a) => a.replyAt <= ring.at).length >= P.units) break;
    const cand = pool.filter((p) => !used.has(p) && p.d <= ring.radiusKm)
      .sort((a, b) => (b.exact - a.exact) || (a.d - b.d)).slice(0, ring.count);
    for (const c of cand) {
      used.add(c);
      contacted.push(c);
      if (c.willAccept) accepted.push({ replyAt: ring.at + c.reply, d: c.d });
    }
  }
  accepted.sort((a, b) => a.replyAt - b.replyAt);
  const winners = accepted.slice(0, P.units);
  const arrive = winners.map((w) => w.replyAt + (w.d / P.speedKmh) * 60);
  const done = winners.length === P.units ? Math.max(...arrive) : Infinity;
  return { notified: contacted.length, fulfilled: done <= P.deadlineMin, doneMin: done, turnedAway: Math.max(accepted.length - P.units, 0) };
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

const NEED = process.argv[2] || 'B-'; // usage: npm run simulate -- O+
const r = rng(42);
const results = { WAVES: [], BLAST: [] };
for (let i = 0; i < P.runs; i++) {
  const pool = makeWorld(r, NEED);
  for (const s of ['WAVES', 'BLAST']) results[s].push(run(s, pool));
}

console.log(`\nBlood request for ${NEED}, ${P.units} units, deadline ${P.deadlineMin} min, ${P.runs} simulated requests\n`);
console.log('strategy | fulfilled in time | median time to last arrival | donors contacted (avg) | extra yes-donors turned away (avg)');
for (const s of ['WAVES', 'BLAST']) {
  const x = results[s];
  const times = x.filter((v) => Number.isFinite(v.doneMin)).map((v) => v.doneMin);
  console.log(
    `${s.padEnd(8)} | ${((x.filter((v) => v.fulfilled).length / x.length) * 100).toFixed(1).padStart(6)}%           | ` +
    `${(times.length ? median(times).toFixed(0) + ' min' : 'n/a').padEnd(27)} | ${mean(x.map((v) => v.notified)).toFixed(1).padStart(8)}               | ${mean(x.map((v) => v.turnedAway)).toFixed(2)}`,
  );
}
console.log('\nAssumptions are in P at the top of this file. Change them and re-run to see how the trade-off moves.\n');
