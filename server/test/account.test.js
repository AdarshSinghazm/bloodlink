import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { AuditLog, Donor, Match, Report, Request, Token, User } from '../src/models/index.js';
import { geocodeDeps } from '../src/services/geocode.js';
import { HOSPITAL, kmNorth, outbox, startTestServer } from './helpers.js';

let t;
before(async () => {
  t = await startTestServer();
});
after(async () => {
  await t.close();
});
beforeEach(async () => {
  outbox.length = 0;
  await Promise.all([Match.deleteMany({}), Request.deleteMany({}), Donor.deleteMany({}), User.deleteMany({}), AuditLog.deleteMany({}), Report.deleteMany({}), Token.deleteMany({})]);
});

/** Pulls the token out of the most recent captured email to this address. */
function tokenFromMail(to) {
  const mail = [...outbox].reverse().find((m) => m.to === to);
  assert.ok(mail, `no email sent to ${to}`);
  return mail.text.match(/token=([0-9a-f]{64})/)[1];
}

async function raise(hospital) {
  const r = await t.call('POST', '/api/requests', {
    token: hospital.token,
    body: { bloodGroup: 'O+', units: 1, lng: HOSPITAL.lng, lat: HOSPITAL.lat },
  });
  assert.equal(r.status, 201);
  return r.body;
}

test('an unverified donor is never contacted; verifying the email makes them matchable', async () => {
  const hospital = await t.registerHospital();
  const donor = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1), { verified: false });

  const first = await raise(hospital);
  assert.equal(await Match.countDocuments({ request: first.id }), 0);

  const token = tokenFromMail(donor.email);
  assert.equal((await t.call('POST', '/api/auth/verify-email', { body: { token } })).status, 200);
  assert.equal((await t.call('GET', '/api/donors/me', { token: donor.token })).body.emailVerified, true);

  await Request.deleteMany({});
  const second = await raise(hospital);
  assert.equal(await Match.countDocuments({ request: second.id }), 1);
});

test('a verification link works once only, and garbage tokens are rejected', async () => {
  const donor = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1), { verified: false });
  const token = tokenFromMail(donor.email);
  assert.equal((await t.call('POST', '/api/auth/verify-email', { body: { token } })).status, 200);
  assert.equal((await t.call('POST', '/api/auth/verify-email', { body: { token } })).status, 400);
  assert.equal((await t.call('POST', '/api/auth/verify-email', { body: { token: 'x'.repeat(64) } })).status, 400);
});

test('an expired verification link is rejected', async () => {
  const donor = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1), { verified: false });
  const token = tokenFromMail(donor.email);
  await Token.updateMany({}, { expiresAt: new Date(Date.now() - 1000) });
  assert.equal((await t.call('POST', '/api/auth/verify-email', { body: { token } })).status, 400);
});

test('resend sends a fresh link and the old one stops working', async () => {
  const donor = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1), { verified: false });
  const oldToken = tokenFromMail(donor.email);
  assert.equal((await t.call('POST', '/api/auth/resend-verification', { token: donor.token })).status, 200);
  const newToken = tokenFromMail(donor.email);
  assert.notEqual(oldToken, newToken);
  assert.equal((await t.call('POST', '/api/auth/verify-email', { body: { token: oldToken } })).status, 400);
  assert.equal((await t.call('POST', '/api/auth/verify-email', { body: { token: newToken } })).status, 200);
});

test('forgot-password gives the same answer for known and unknown emails and only mails real accounts', async () => {
  const donor = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  outbox.length = 0;
  const known = await t.call('POST', '/api/auth/forgot-password', { body: { email: donor.email } });
  const unknown = await t.call('POST', '/api/auth/forgot-password', { body: { email: 'nobody@t.test' } });
  assert.equal(known.status, 200);
  assert.equal(unknown.status, 200);
  assert.equal(known.body.message, unknown.body.message);
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0].to, donor.email);
});

test('password reset: new password works, old one and old sessions stop, link is single-use', async () => {
  const donor = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  assert.equal((await t.call('GET', '/api/donors/me', { token: donor.token })).status, 200);

  await t.call('POST', '/api/auth/forgot-password', { body: { email: donor.email } });
  const token = tokenFromMail(donor.email);

  assert.equal((await t.call('POST', '/api/auth/reset-password', { body: { token, password: 'short' } })).status, 400);
  assert.equal((await t.call('POST', '/api/auth/reset-password', { body: { token, password: 'brandnewpass1' } })).status, 200);

  // The link is burned, the old password is dead, the new one works.
  assert.equal((await t.call('POST', '/api/auth/reset-password', { body: { token, password: 'anotherpass12' } })).status, 400);
  assert.equal((await t.call('POST', '/api/auth/login', { body: { email: donor.email, password: 'testpass123' } })).status, 401);
  const login = await t.call('POST', '/api/auth/login', { body: { email: donor.email, password: 'brandnewpass1' } });
  assert.equal(login.status, 200);

  // The token from before the reset no longer works on any endpoint; the new one does.
  assert.equal((await t.call('GET', '/api/donors/me', { token: donor.token })).status, 401);
  assert.equal((await t.call('GET', '/api/donors/me', { token: login.body.token })).status, 200);
});

test('a deleted account loses access immediately, even with an unexpired token', async () => {
  const donor = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  await t.call('DELETE', '/api/auth/me', { token: donor.token, body: { password: 'testpass123' } });
  assert.equal((await t.call('GET', '/api/auth/me', { token: donor.token })).status, 401);
});

test('stored tokens are hashed, not the emailed value', async () => {
  const donor = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1), { verified: false });
  const raw = tokenFromMail(donor.email);
  assert.equal(await Token.countDocuments({ hash: raw }), 0);
  assert.equal(await Token.countDocuments({ user: donor.id }), 1);
});

test('ETA: an accepted donor sets it, the hospital sees it, others cannot', async () => {
  const hospital = await t.registerHospital();
  const donor = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(1));
  const req = await raise(hospital);
  const [alert] = (await t.call('GET', '/api/donors/me/matches', { token: donor.token })).body;

  // Cannot set an ETA before accepting.
  assert.equal((await t.call('POST', `/api/donors/matches/${alert.id}/eta`, { token: donor.token, body: { minutes: 30 } })).status, 404);
  await t.call('POST', `/api/donors/matches/${alert.id}/accept`, { token: donor.token });

  assert.equal((await t.call('POST', `/api/donors/matches/${alert.id}/eta`, { token: donor.token, body: { minutes: 1 } })).status, 400);
  assert.equal((await t.call('POST', `/api/donors/matches/${alert.id}/eta`, { token: donor.token, body: { minutes: 30 } })).status, 200);

  const detail = (await t.call('GET', `/api/requests/${req.id}`, { token: hospital.token })).body;
  const mins = (new Date(detail.matches[0].etaAt) - Date.now()) / 60000;
  assert.ok(mins > 28 && mins <= 30, `eta was ${mins} min away`);

  const other = await t.registerDonor('O+', HOSPITAL.lng, kmNorth(2));
  assert.equal((await t.call('POST', `/api/donors/matches/${alert.id}/eta`, { token: other.token, body: { minutes: 30 } })).status, 404);
});

test('geocode: validates input, returns places, caches repeat searches, survives upstream failure', async () => {
  const original = geocodeDeps.fetch;
  let calls = 0;
  try {
    geocodeDeps.fetch = async () => {
      calls++;
      return { ok: true, json: async () => [{ display_name: 'Connaught Place, New Delhi', lon: '77.2167', lat: '28.6315' }] };
    };
    assert.equal((await t.call('GET', '/api/geocode?q=ab')).status, 400);

    const a = await t.call('GET', '/api/geocode?q=Connaught%20Place');
    assert.equal(a.status, 200);
    assert.deepEqual(a.body[0], { label: 'Connaught Place, New Delhi', lng: 77.2167, lat: 28.6315 });
    await t.call('GET', '/api/geocode?q=connaught%20place'); // same query, different case
    assert.equal(calls, 1, 'second search should come from the cache');

    geocodeDeps.fetch = async () => ({ ok: false, status: 503 });
    assert.equal((await t.call('GET', '/api/geocode?q=Somewhere%20new')).status, 502);
  } finally {
    geocodeDeps.fetch = original;
  }
});
