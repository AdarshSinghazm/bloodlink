import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Donor, Match, Request, User } from '../src/models/index.js';
import { HOSPITAL, kmNorth, startTestServer } from './helpers.js';

let t;
before(async () => {
  t = await startTestServer();
});
after(async () => {
  await t.close();
});
beforeEach(async () => {
  await Promise.all([Match.deleteMany({}), Request.deleteMany({}), Donor.deleteMany({}), User.deleteMany({})]);
});

async function waitFor(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
}

test('an empty first ring widens straight away, without waiting for the scheduler', async () => {
  const h = await t.registerHospital();
  await t.registerDonor('O+', HOSPITAL.lng, kmNorth(9)); // outside 5 km, inside 15 km
  const r = await t.call('POST', '/api/requests', { token: h.token, body: { bloodGroup: 'O+', units: 1, lng: HOSPITAL.lng, lat: HOSPITAL.lat } });
  const match = await waitFor(() => Match.findOne({ request: r.body.id }));
  assert.ok(match, 'donor in the second ring is alerted without a scheduler tick');
  assert.equal(match.wave, 1);
});

test('availability counts eligible donors by group and distance, with no personal data', async () => {
  const h = await t.registerHospital();
  await t.registerDonor('A+', HOSPITAL.lng, kmNorth(2));
  await t.registerDonor('A+', HOSPITAL.lng, kmNorth(10));
  await t.registerDonor('O-', HOSPITAL.lng, kmNorth(30));
  const unverified = await t.registerDonor('B+', HOSPITAL.lng, kmNorth(1), { verified: false });
  assert.ok(unverified.id);
  const res = await t.call('GET', `/api/requests/availability?lng=${HOSPITAL.lng}&lat=${HOSPITAL.lat}`, { token: h.token });
  assert.equal(res.status, 200);
  const by = Object.fromEntries(res.body.map((x) => [x.group, x]));
  assert.deepEqual([by['A+'].within5, by['A+'].within15, by['A+'].within50], [1, 2, 2]);
  assert.deepEqual([by['O-'].within15, by['O-'].within50], [0, 1]);
  assert.equal(by['B+'].within50, 0, 'unconfirmed emails are not counted');
  assert.deepEqual(Object.keys(res.body[0]).sort(), ['group', 'within15', 'within5', 'within50']);
  const bad = await t.call('GET', '/api/requests/availability?lng=x&lat=1', { token: h.token });
  assert.equal(bad.status, 400);
  const donor = await t.registerDonor('A+', HOSPITAL.lng, kmNorth(1));
  assert.equal((await t.call('GET', `/api/requests/availability?lng=1&lat=1`, { token: donor.token })).status, 403);
});
