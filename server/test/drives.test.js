import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Donor, Drive, User } from '../src/models/index.js';
import { startTestServer } from './helpers.js';

let t;
before(async () => {
  t = await startTestServer();
});
after(async () => {
  await t.close();
});
beforeEach(async () => {
  await Promise.all([Drive.deleteMany({}), Donor.deleteMany({}), User.deleteMany({})]);
});

const soon = () => new Date(Date.now() + 3 * 86_400_000).toISOString();

test('approved hospital hosts a drive, donor joins and leaves', async () => {
  const h = await t.registerHospital();
  const d = await t.registerDonor('O+', 77.2, 28.6);
  const made = await t.call('POST', '/api/drives', { token: h.token, body: { title: 'Camp', venue: 'Town hall', startsAt: soon(), capacity: 5 } });
  assert.equal(made.status, 201);
  const id = made.body.id;

  const joined = await t.call('POST', `/api/drives/${id}/join`, { token: d.token });
  assert.equal(joined.status, 200);
  assert.equal(joined.body.registered, 1);
  assert.equal(joined.body.joined, true);

  const again = await t.call('POST', `/api/drives/${id}/join`, { token: d.token });
  assert.equal(again.status, 409, 'cannot register twice');

  const left = await t.call('POST', `/api/drives/${id}/leave`, { token: d.token });
  assert.equal(left.body.registered, 0);
});

test('unapproved hospital and donors cannot host', async () => {
  const pending = await t.registerHospital({ approved: false });
  const d = await t.registerDonor('A+', 77.2, 28.6);
  const body = { title: 'Camp', venue: 'Town hall', startsAt: soon() };
  assert.equal((await t.call('POST', '/api/drives', { token: pending.token, body })).status, 403);
  assert.equal((await t.call('POST', '/api/drives', { token: d.token, body })).status, 403);
});

test('capacity is enforced under simultaneous sign-ups', async () => {
  const h = await t.registerHospital();
  const made = await t.call('POST', '/api/drives', { token: h.token, body: { title: 'Small', venue: 'Clinic', startsAt: soon(), capacity: 3 } });
  const donors = [];
  for (let i = 0; i < 12; i++) donors.push(await t.registerDonor('B+', 77.2, 28.6));
  const results = await Promise.all(donors.map((d) => t.call('POST', `/api/drives/${made.body.id}/join`, { token: d.token })));
  assert.equal(results.filter((r) => r.status === 200).length, 3);
  assert.equal((await Drive.findById(made.body.id)).attendees.length, 3);
});

test('past dates are rejected and public stats are PII-free', async () => {
  const h = await t.registerHospital();
  const past = await t.call('POST', '/api/drives', { token: h.token, body: { title: 'Old', venue: 'Somewhere', startsAt: new Date(Date.now() - 86_400_000).toISOString() } });
  assert.equal(past.status, 400);
  const s = await t.call('GET', '/api/public/stats');
  assert.equal(s.status, 200);
  assert.deepEqual(Object.keys(s.body).sort(), ['covered', 'donations', 'donors', 'hospitals']);
});
