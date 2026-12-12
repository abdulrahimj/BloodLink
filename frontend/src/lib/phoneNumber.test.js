import { test } from 'node:test';
import assert from 'node:assert/strict';

import { PHONE_MESSAGE, livePhoneState, normalizePhone, phoneProblem } from './phoneNumber.js';

// The twin of the server's PhoneNumber.normalize (Business Rule 13): the same numbers accepted and refused.

test('local and international numbers, spaced or not, become +232 and 8 digits', () => {
  assert.equal(normalizePhone('076900005'), '+23276900005');
  assert.equal(normalizePhone('+232 76 900 005'), '+23276900005');
  assert.equal(normalizePhone('+23276900005'), '+23276900005');
  assert.equal(normalizePhone(' 076 900 005 '), '+23276900005');
  assert.equal(normalizePhone('076\t900\n005'), '+23276900005');
});

test('letters, symbols, wrong lengths and other country codes are refused', () => {
  for (const raw of [
    '07690000a', '076-900-005', '(076) 900 005', '++23276900005', '07690000', '0769000051',
    '+23276900005123', '23276900005', '+44 7911 123456', '76900005', '', null,
  ]) {
    assert.equal(normalizePhone(raw), null, String(raw));
  }
});

test('while typing, a correct start is not yet an error, but a wrong character is at once', () => {
  assert.equal(livePhoneState('').status, 'empty');
  assert.equal(livePhoneState('0').status, 'typing');
  assert.equal(livePhoneState('076 90').status, 'typing');
  assert.equal(livePhoneState('+2').status, 'typing');
  assert.equal(livePhoneState('+232 76').status, 'typing');

  assert.deepEqual(livePhoneState('076a'), { status: 'invalid', message: PHONE_MESSAGE, normalized: null });
  assert.equal(livePhoneState('076-').status, 'invalid');
  assert.equal(livePhoneState('0769000051').status, 'invalid'); // a digit too many
  assert.equal(livePhoneState('+44').status, 'invalid'); // not Sierra Leone
  assert.equal(livePhoneState('7').status, 'invalid'); // no number starts like this
  assert.equal(livePhoneState('+232769000051').status, 'invalid');
});

test('a whole number is valid as soon as it is typed', () => {
  assert.deepEqual(livePhoneState('076 900 005'), { status: 'valid', message: null, normalized: '+23276900005' });
});

test('a number still too short becomes an error once the donor has finished', () => {
  assert.equal(livePhoneState('076 90', { finished: true }).status, 'invalid');
  assert.equal(livePhoneState('076 90', { finished: true }).message, PHONE_MESSAGE);
});

test('the form-level check names an empty box separately', () => {
  assert.equal(phoneProblem(''), 'Enter your phone number.');
  assert.equal(phoneProblem('0769'), PHONE_MESSAGE);
  assert.equal(phoneProblem('076900005'), null);
});
