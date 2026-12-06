import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOOD_GROUPS, canDonate, donorsFor } from '../src/services/compatibility.js';

test('O- is the universal donor', () => {
  for (const recipient of BLOOD_GROUPS) assert.ok(canDonate('O-', recipient), `O- -> ${recipient}`);
});

test('AB+ is the universal recipient', () => {
  assert.equal(donorsFor('AB+').length, 8);
});

test('Rh-negative recipients never receive Rh-positive blood', () => {
  for (const recipient of ['A-', 'B-', 'AB-', 'O-']) {
    assert.ok(donorsFor(recipient).every((g) => g.endsWith('-')), recipient);
  }
});

test('A cannot give to B, and O+ cannot give to O-', () => {
  assert.equal(canDonate('A+', 'B+'), false);
  assert.equal(canDonate('O+', 'O-'), false);
});

test('unknown group throws', () => {
  assert.throws(() => donorsFor('X+'));
});
