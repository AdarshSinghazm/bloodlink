// Measures the two hot paths against a real MongoDB engine (in-memory unless MONGODB_URI is set):
//   1. donor search ($geoNear) latency with a large donor table, plus proof the 2dsphere index is used
//   2. many donors accepting the same request at once: correctness and time
// Usage: npm run loadtest            (defaults: 50,000 donors)
//        DONORS=200000 npm run loadtest
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { connectDb, disconnectDb } from '../src/db.js';
import { Donor, Match, Request, User } from '../src/models/index.js';
import { findCandidates } from '../src/services/matching.js';
import { acceptMatch } from '../src/services/respond.js';
import { donorsFor } from '../src/services/compatibility.js';
import { WAVES } from '../src/config.js';

process.env.EMAIL_MODE = 'off';
const N = Number(process.env.DONORS) || 50_000;
const CENTER = { lng: 77.209, lat: 28.6139 };
const GROUPS = ['O+', 'O+', 'O+', 'B+', 'B+', 'A+', 'AB+', 'O-', 'B-', 'A-'];
const pct = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))];

await connectDb(process.env.MONGODB_URI || '');
await Promise.all([Donor.deleteMany({}), User.deleteMany({}), Request.deleteMany({}), Match.deleteMany({})]);

console.log(`Seeding ${N.toLocaleString()} donors...`);
const hash = await bcrypt.hash('x', 4);
const users = await User.insertMany(
  Array.from({ length: N }, (_, i) => ({ name: `d${i}`, email: `d${i}@load.test`, passwordHash: hash, role: 'donor', phone: '1', verified: true })),
  { ordered: false },
);
await Donor.insertMany(
  users.map((u, i) => ({
    user: u._id,
    bloodGroup: GROUPS[i % GROUPS.length],
    location: { type: 'Point', coordinates: [CENTER.lng + (Math.random() - 0.5) * 1.0, CENTER.lat + (Math.random() - 0.5) * 1.0] },
    available: Math.random() < 0.9,
    emailVerified: true,
  })),
  { ordered: false },
);

// 1. Index check: the winning plan must contain a GEO_NEAR_2D stage, not a collection scan.
const explain = await Donor.aggregate([
  { $geoNear: { near: { type: 'Point', coordinates: [CENTER.lng, CENTER.lat] }, distanceField: 'd', maxDistance: 15_000, spherical: true, query: { available: true, bloodGroup: { $in: donorsFor('O+') } } } },
  { $limit: 45 },
]).explain('executionStats');
const plan = JSON.stringify(explain);
console.log(`\nIndex used (GEO_NEAR_2D): ${plan.includes('GEO_NEAR_2D')}   full collection scan (COLLSCAN): ${plan.includes('COLLSCAN')}`);

// 2. Search latency per wave radius.
const hospital = await User.create({ name: 'H', email: 'h@load.test', passwordHash: hash, role: 'hospital', phone: '1', hospitalName: 'Load', verified: true });
for (const [i, wave] of WAVES.entries()) {
  const times = [];
  for (let k = 0; k < 150; k++) {
    const request = { _id: new Request()._id, bloodGroup: 'O+', location: { coordinates: [CENTER.lng + (Math.random() - 0.5) * 0.4, CENTER.lat + (Math.random() - 0.5) * 0.4] } };
    const t0 = performance.now();
    await findCandidates(request, wave);
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  console.log(`Wave ${i + 1} (${wave.radiusKm} km, ${wave.count} donors): p50 ${pct(times, 0.5).toFixed(1)} ms   p95 ${pct(times, 0.95).toFixed(1)} ms   max ${times[times.length - 1].toFixed(1)} ms`);
}

// 3. Accept race: 200 donors, 10 units, all firing at once. Exactly 10 may win.
const UNITS = 10;
const request = await Request.create({
  hospital: hospital._id, hospitalName: 'Load', contactPhone: '1', bloodGroup: 'O+', units: UNITS,
  location: { type: 'Point', coordinates: [CENTER.lng, CENTER.lat] }, deadline: new Date(Date.now() + 3_600_000),
});
const donors = await Donor.find({ bloodGroup: 'O+' }).limit(200);
const matches = await Match.insertMany(donors.map((d) => ({ request: request._id, donor: d._id, user: d.user, wave: 0, distanceKm: 1 })));
const t0 = performance.now();
const results = await Promise.all(matches.map((m) => acceptMatch(m._id, m.user)));
const ms = performance.now() - t0;
const wins = results.filter((r) => r.ok).length;
const final = await Request.findById(request._id);
console.log(`\nAccept race: ${matches.length} simultaneous accepts for ${UNITS} units in ${ms.toFixed(0)} ms`);
console.log(`  winners: ${wins}   turned away: ${results.length - wins}   unitsAccepted in DB: ${final.unitsAccepted}   status: ${final.status}`);
console.log(`  correct (exactly ${UNITS} winners, never over-filled): ${wins === UNITS && final.unitsAccepted === UNITS}\n`);

await disconnectDb();
