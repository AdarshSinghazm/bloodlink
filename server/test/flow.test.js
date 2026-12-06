import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Donor, Match, Request, User } from '../src/models/index.js';
import { tick } from '../src/services/matching.js';
import { HOSPITAL, kmNorth, startTestServer } from './helpers.js';

let t;
before(async () => {
  t = await startTestServer();
});
after(async () => {
  await t.close();
});
// Every test starts from an empty database so donors never leak between tests.
beforeEach(async () => {
  await Promise.all([Match.deleteMany({}), Request.deleteMany({}), Donor.deleteMany({}), User.deleteMany({})]);
});

async function raise(hospital, extra = {}) {
  const r = await t.call('POST', '/api/requests', {
    token: hospital.token,
    body: { bloodGroup: 'O+', units: 2, urgency: 'urgent', lng: HOSPITAL.lng, lat: HOSPITAL.lat, ...extra },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

test('auth: wrong password and missing token are rejected', async () => {
  const h = await t.registerHospital();
  assert.equal((await t.call('POST', '/api/auth/login', { body: { email: 'nobody@t.test', password: 'x' } })).status, 401);
  assert.equal((await t.call('GET', '/api/requests')).status, 401);
  // A donor token cannot raise a request.
  const d = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  assert.equal((await t.call('GET', '/api/requests', { token: d.token })).status, 403);
  assert.ok(h.token);
});

test('a login token cannot be used on the SSE endpoint, only a ticket can', async () => {
  const d = await t.registerDonor('A+', HOSPITAL.lng, kmNorth(1));
  const bad = await t.call('GET', `/api/stream/me?ticket=${d.token}`);
  assert.equal(bad.status, 401);
});

test('wave 1 contacts only compatible, available, non-cooldown donors inside 5 km', async () => {
  const hospital = await t.registerHospital();
  const near = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  const nearNeg = await t.registerDonor('O-', HOSPITAL.lng, kmNorth(2));
  const wrongGroup = await t.registerDonor('A+', HOSPITAL.lng, kmNorth(1));
  const cooldown = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  const unavailable = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  const tooFar = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(60));

  await Donor.updateOne({ user: cooldown.id }, { lastDonationAt: new Date(Date.now() - 30 * 86_400_000) });
  await Donor.updateOne({ user: unavailable.id }, { available: false });

  const req = await raise(hospital);
  const matches = await Match.find({ request: req.id });
  const users = matches.map((m) => String(m.user)).sort();
  assert.deepEqual(users, [near.id, nearNeg.id].map(String).sort());
  assert.ok(!users.includes(wrongGroup.id) && !users.includes(cooldown.id) && !users.includes(unavailable.id) && !users.includes(tooFar.id));
  assert.ok(matches.every((m) => m.wave === 0));
});

test('escalation: a donor 10 km away is contacted only in wave 2, after the interval', async () => {
  const hospital = await t.registerHospital();
  const close = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  const mid = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(10));

  const req = await raise(hospital);
  assert.deepEqual((await Match.find({ request: req.id })).map((m) => String(m.user)), [close.id]);

  await tick(new Date()); // not due yet: nothing changes
  assert.equal(await Match.countDocuments({ request: req.id }), 1);

  await tick(new Date(Date.now() + 60 * 60_000)); // an hour later: wave 2 is due
  const after = await Match.find({ request: req.id }).sort({ wave: 1 });
  assert.equal(after.length, 2);
  assert.equal(String(after[1].user), mid.id);
  assert.equal(after[1].wave, 1);

  // Running the same wave again must not duplicate anyone (atomic wave claim).
  await tick(new Date(Date.now() + 60 * 60_000));
  assert.equal(await Match.countDocuments({ request: req.id }), 2);
});

test('RACE: 5 donors accept at once for 2 units: exactly 2 win, 3 are turned away', async () => {
  const hospital = await t.registerHospital();
  const donors = [];
  for (let i = 1; i <= 5; i++) donors.push(await t.registerDonor('O+', HOSPITAL.lng, kmNorth(i * 0.5)));
  const req = await raise(hospital, { units: 2 });

  // Each donor looks up their own alert, then all five accept simultaneously.
  const alerts = await Promise.all(
    donors.map(async (d) => (await t.call('GET', '/api/donors/me/matches', { token: d.token })).body[0]),
  );
  assert.ok(alerts.every(Boolean));
  const results = await Promise.all(
    donors.map((d, i) => t.call('POST', `/api/donors/matches/${alerts[i].id}/accept`, { token: d.token })),
  );

  const wins = results.filter((r) => r.status === 200);
  const losses = results.filter((r) => r.status === 409);
  assert.equal(wins.length, 2);
  assert.equal(losses.length, 3);

  const request = await Request.findById(req.id);
  assert.equal(request.unitsAccepted, 2);
  assert.equal(request.status, 'FULFILLED');
  assert.equal(await Match.countDocuments({ request: req.id, status: 'ACCEPTED' }), 2);
  assert.equal(await Match.countDocuments({ request: req.id, status: 'CLOSED' }), 3);
});

test('the same donor cannot accept twice', async () => {
  const hospital = await t.registerHospital();
  const d = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  await raise(hospital, { units: 3 });
  const [alert] = (await t.call('GET', '/api/donors/me/matches', { token: d.token })).body;
  assert.equal((await t.call('POST', `/api/donors/matches/${alert.id}/accept`, { token: d.token })).status, 200);
  assert.equal((await t.call('POST', `/api/donors/matches/${alert.id}/accept`, { token: d.token })).status, 404);
  assert.equal((await Request.findOne({ hospital: hospital.id })).unitsAccepted, 1);
});

test('privacy: donor phone hidden from hospital until accepted; hospital phone hidden from donor until accepted', async () => {
  const hospital = await t.registerHospital();
  const d = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  const req = await raise(hospital, { units: 1 });

  const before = (await t.call('GET', `/api/requests/${req.id}`, { token: hospital.token })).body;
  assert.equal(before.matches[0].donorPhone, undefined);
  const [alert] = (await t.call('GET', '/api/donors/me/matches', { token: d.token })).body;
  assert.equal(alert.request.contactPhone, undefined);

  const accepted = await t.call('POST', `/api/donors/matches/${alert.id}/accept`, { token: d.token });
  assert.ok(accepted.body.contactPhone);
  const afterView = (await t.call('GET', `/api/requests/${req.id}`, { token: hospital.token })).body;
  assert.ok(afterView.matches[0].donorPhone);
});

test('completing a donation starts the 90-day cooldown', async () => {
  const hospital = await t.registerHospital();
  const d = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  const req = await raise(hospital, { units: 1 });
  const [alert] = (await t.call('GET', '/api/donors/me/matches', { token: d.token })).body;
  await t.call('POST', `/api/donors/matches/${alert.id}/accept`, { token: d.token });

  const done = await t.call('POST', `/api/requests/matches/${alert.id}/complete`, { token: hospital.token });
  assert.equal(done.status, 200);
  const me = (await t.call('GET', '/api/donors/me', { token: d.token })).body;
  assert.equal(me.eligible, false);

  // A new request must now skip this donor.
  const hospital2 = await t.registerHospital();
  const req2 = await raise(hospital2, { units: 1 });
  assert.equal(await Match.countDocuments({ request: req2.id }), 0);
  assert.ok(req.id);
});

test('a hospital cannot read another hospital\'s request', async () => {
  const h1 = await t.registerHospital();
  const h2 = await t.registerHospital();
  const req = await raise(h1);
  assert.equal((await t.call('GET', `/api/requests/${req.id}`, { token: h2.token })).status, 404);
});

test('expired requests close their open alerts', async () => {
  const hospital = await t.registerHospital();
  await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  const req = await raise(hospital, { deadlineMinutes: 10 });
  await tick(new Date(Date.now() + 11 * 60_000));
  assert.equal((await Request.findById(req.id)).status, 'EXPIRED');
  assert.equal(await Match.countDocuments({ request: req.id, status: 'EXPIRED' }), 1);
});
