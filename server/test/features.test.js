import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { AuditLog, Donor, Match, Report, Request, User } from '../src/models/index.js';
import { tick } from '../src/services/matching.js';
import { HOSPITAL, kmNorth, startTestServer } from './helpers.js';

let t;
before(async () => {
  t = await startTestServer();
});
after(async () => {
  await t.close();
});
beforeEach(async () => {
  await Promise.all([Match.deleteMany({}), Request.deleteMany({}), Donor.deleteMany({}), User.deleteMany({}), AuditLog.deleteMany({}), Report.deleteMany({})]);
});

async function raise(hospital, extra = {}) {
  const r = await t.call('POST', '/api/requests', {
    token: hospital.token,
    body: { bloodGroup: 'O+', units: 1, urgency: 'urgent', lng: HOSPITAL.lng, lat: HOSPITAL.lat, ...extra },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
const myAlert = async (donor) => (await t.call('GET', '/api/donors/me/matches', { token: donor.token })).body[0];
const accept = (donor, alert) => t.call('POST', `/api/donors/matches/${alert.id}/accept`, { token: donor.token });

test('a new hospital cannot raise requests until an admin approves it', async () => {
  const hospital = await t.registerHospital({ approved: false });
  const admin = await t.loginAdmin();
  const body = { bloodGroup: 'O+', units: 1, lng: HOSPITAL.lng, lat: HOSPITAL.lat };

  assert.equal((await t.call('POST', '/api/requests', { token: hospital.token, body })).status, 403);

  const pending = await t.call('GET', '/api/admin/hospitals?status=pending', { token: admin.token });
  assert.equal(pending.body.length, 1);
  assert.equal((await t.call('POST', `/api/admin/hospitals/${hospital.id}/approve`, { token: admin.token })).status, 200);
  assert.equal((await t.call('POST', '/api/requests', { token: hospital.token, body })).status, 201);

  // Non-admins cannot use the admin API.
  assert.equal((await t.call('GET', '/api/admin/hospitals', { token: hospital.token })).status, 403);
});

test('suspending a hospital cancels its open requests', async () => {
  const hospital = await t.registerHospital();
  const admin = await t.loginAdmin();
  const req = await raise(hospital);
  const res = await t.call('POST', `/api/admin/hospitals/${hospital.id}/suspend`, { token: admin.token });
  assert.equal(res.body.cancelled, 1);
  assert.equal((await Request.findById(req.id)).status, 'CANCELLED');
});

test('no-show: the unit is freed and replacement donors are contacted on the next tick', async () => {
  const hospital = await t.registerHospital();
  const first = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  const backup = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(10)); // wave 2 distance
  const req = await raise(hospital, { units: 1 });

  assert.equal((await accept(first, await myAlert(first))).status, 200);
  assert.equal((await Request.findById(req.id)).status, 'FULFILLED');

  const match = await Match.findOne({ request: req.id, user: first.id });
  const res = await t.call('POST', `/api/requests/matches/${match.id}/no-show`, { token: hospital.token });
  assert.equal(res.status, 200);

  let r = await Request.findById(req.id);
  assert.equal(r.status, 'OPEN');
  assert.equal(r.unitsAccepted, 0);
  assert.equal((await Match.findById(match.id)).status, 'NO_SHOW');

  await tick(new Date(Date.now() + 1000)); // the reopened request is due immediately
  assert.equal(await Match.countDocuments({ request: req.id, user: backup.id }), 1);

  // The no-show donor is not contacted again for this request.
  assert.equal(await Match.countDocuments({ request: req.id, user: first.id }), 1);
  r = await Request.findById(req.id);
  assert.equal(r.status, 'OPEN');
});

test('a donor can withdraw after accepting, which reopens the request', async () => {
  const hospital = await t.registerHospital();
  const donor = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  const req = await raise(hospital, { units: 1 });
  const alert = await myAlert(donor);
  await accept(donor, alert);

  assert.equal((await t.call('POST', `/api/donors/matches/${alert.id}/withdraw`, { token: donor.token })).status, 200);
  const r = await Request.findById(req.id);
  assert.equal(r.unitsAccepted, 0);
  assert.equal(r.status, 'OPEN');
  // Cannot withdraw twice.
  assert.equal((await t.call('POST', `/api/donors/matches/${alert.id}/withdraw`, { token: donor.token })).status, 404);
});

test('audit trail records the lifecycle and contains no phone numbers', async () => {
  const hospital = await t.registerHospital();
  const donor = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  const req = await raise(hospital, { units: 1 });
  await accept(donor, await myAlert(donor));
  await new Promise((r) => setTimeout(r, 150)); // audit writes are fire-and-forget

  const res = await t.call('GET', `/api/requests/${req.id}/audit`, { token: hospital.token });
  const actions = res.body.map((e) => e.action);
  for (const a of ['request.created', 'wave.sent', 'donor.accepted', 'request.fulfilled']) assert.ok(actions.includes(a), a);
  assert.ok(!JSON.stringify(res.body).includes('900000'));

  const other = await t.registerHospital();
  assert.equal((await t.call('GET', `/api/requests/${req.id}/audit`, { token: other.token })).status, 404);
});

test('request detail gives the hospital only an approximate donor position', async () => {
  const hospital = await t.registerHospital();
  await t.registerDonor('O+', 77.2034567, 28.6123456);
  const req = await raise(hospital);
  const detail = (await t.call('GET', `/api/requests/${req.id}`, { token: hospital.token })).body;
  assert.deepEqual(detail.matches[0].approx, [77.2, 28.61]);
});

test('stats summarise fulfilment and per-wave acceptance', async () => {
  const hospital = await t.registerHospital();
  const donor = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  await raise(hospital);
  await accept(donor, await myAlert(donor));
  const s = (await t.call('GET', '/api/requests/stats/summary', { token: hospital.token })).body;
  assert.equal(s.total, 1);
  assert.equal(s.fulfilled, 1);
  assert.equal(s.fulfilmentRate, 100);
  assert.equal(s.perWave[0].contacted, 1);
  assert.equal(s.perWave[0].acceptRate, 100);
});

test('a hospital cannot hold more than 5 open requests', async () => {
  const hospital = await t.registerHospital();
  for (let i = 0; i < 5; i++) await raise(hospital);
  const sixth = await t.call('POST', '/api/requests', {
    token: hospital.token,
    body: { bloodGroup: 'O+', units: 1, lng: HOSPITAL.lng, lat: HOSPITAL.lat },
  });
  assert.equal(sixth.status, 429);
});

test('donors can report a request once; admins see and resolve it', async () => {
  const hospital = await t.registerHospital();
  const admin = await t.loginAdmin();
  const donor = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  await raise(hospital);
  const alert = await myAlert(donor);

  const body = { reason: 'This looks like a fake request' };
  assert.equal((await t.call('POST', `/api/donors/matches/${alert.id}/report`, { token: donor.token, body })).status, 201);
  assert.equal((await t.call('POST', `/api/donors/matches/${alert.id}/report`, { token: donor.token, body })).status, 409);

  const reports = (await t.call('GET', '/api/admin/reports', { token: admin.token })).body;
  assert.equal(reports.length, 1);
  await t.call('POST', `/api/admin/reports/${reports[0]._id}/resolve`, { token: admin.token });
  assert.equal((await t.call('GET', '/api/admin/reports', { token: admin.token })).body.length, 0);
});

test('input validation: bad registrations are rejected with clear messages', async () => {
  const bad = async (body) => (await t.call('POST', '/api/auth/register', { body })).body.error;
  const base = { name: 'X', email: 'x@t.test', password: 'longenough1', phone: '12345', role: 'donor', bloodGroup: 'O+', lng: 77, lat: 28, confirmEligibility: true };
  assert.match(await bad({ ...base, password: 'short' }), /8 characters/);
  assert.match(await bad({ ...base, bloodGroup: 'Z+' }), /blood group/);
  assert.match(await bad({ ...base, lat: 999 }), /too_big|less than|Number/i);
  assert.match(await bad({ ...base, confirmEligibility: false }), /eligibility/);
  assert.match(await bad({ ...base, role: 'admin' }), /Role/); // cannot self-register as admin
});

test('account deletion needs the password and removes the donor, freeing committed units', async () => {
  const hospital = await t.registerHospital();
  const donor = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  const req = await raise(hospital, { units: 1 });
  await accept(donor, await myAlert(donor));
  assert.equal((await Request.findById(req.id)).status, 'FULFILLED');

  const wrong = await t.call('DELETE', '/api/auth/me', { token: donor.token, body: { password: 'nope' } });
  assert.equal(wrong.status, 401);
  const ok = await t.call('DELETE', '/api/auth/me', { token: donor.token, body: { password: 'testpass123' } });
  assert.equal(ok.status, 200);

  assert.equal(await Donor.countDocuments({ user: donor.id }), 0);
  assert.equal(await User.countDocuments({ _id: donor.id }), 0);
  const r = await Request.findById(req.id);
  assert.equal(r.unitsAccepted, 0); // their committed unit was released
  assert.equal(r.status, 'OPEN');
});
