import { test } from 'node:test';
import assert from 'node:assert/strict';

import { LOOKUP_BLANK_MESSAGE, donorMatchesTypedPhone, lookupPhoneProblem } from './donorLookup.js';
import { PHONE_MESSAGE } from './phoneNumber.js';

// The malformed numbers are the same as the server's DonorLookupServiceTest.

test('an empty box asks for the number', () => {
  for (const raw of [null, undefined, '', '   ']) assert.equal(lookupPhoneProblem(raw), LOOKUP_BLANK_MESSAGE);
});

test('a number the sign-in phone rule refuses is caught before the lookup, with the server\'s message', () => {
  for (const raw of ['07600000', '076a00001', '076-000-001', '+44 20 7946 0958', '0760000011', '++23276000001', '23276000001']) {
    assert.equal(lookupPhoneProblem(raw), PHONE_MESSAGE, raw);
  }
});

test('a whole number typed either way can be looked up', () => {
  for (const raw of ['076000001', '076 000 001', '+23276000001', '  +232 76 000 001  ']) {
    assert.equal(lookupPhoneProblem(raw), null, raw);
  }
});

test('the found donor stays only while the box still names their number', () => {
  const donor = { donorId: 'd1', fullName: 'Aminata Kamara', phone: '+23276000001' };
  for (const raw of ['+23276000001', '076000001', '076 000 001']) assert.equal(donorMatchesTypedPhone(donor, raw), true, raw);
  for (const raw of ['076000002', '07600000', '', '076a00001']) assert.equal(donorMatchesTypedPhone(donor, raw), false, raw);
  assert.equal(donorMatchesTypedPhone(null, '076000001'), false);
});
