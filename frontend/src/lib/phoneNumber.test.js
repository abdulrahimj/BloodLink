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

// ---------- Sierra Leone mobile prefixes for a new number (Business Rule 13) ----------

const NO_071 = 'Check the number: no Sierra Leone mobile network (Orange, Africell or Qcell) uses numbers starting 071.';

test('a new number with an unlisted prefix is refused as soon as the three digits are typed, either way', () => {
  for (const typed of ['071', '0711', '+23271', '+232 71 1']) {
    assert.deepEqual(livePhoneState(typed, { newNumber: true }), { status: 'invalid', message: NO_071, normalized: null }, typed);
  }
  // Two digits are not yet a prefix.
  assert.equal(livePhoneState('07', { newNumber: true }).status, 'typing');
  assert.equal(livePhoneState('071 123 456', { newNumber: true }).message, NO_071);
  assert.equal(phoneProblem('071 123 456', { newNumber: true }), NO_071);
});

test('listed prefixes, Africell\'s 030 among them, are accepted as new numbers', () => {
  // Internationally the prefix is the two digits after +232 without the 0: +232 31 is Qcell's 031.
  for (const typed of ['030 123 456', '+232 30 123 456', '090 123 456', '+232 90 123 456', '031 123 456',
    '+232 31 123 456', '+23231123456', '077123456', '099 000 111']) {
    assert.equal(livePhoneState(typed, { newNumber: true }).status, 'valid', typed);
    assert.equal(phoneProblem(typed, { newNumber: true }), null, typed);
  }
});

test('sign-in and the other format-only boxes never judge the prefix', () => {
  assert.equal(livePhoneState('071 123 456').status, 'valid');
  assert.equal(phoneProblem('071 123 456'), null);
});

test('the account\'s own stored number, even with an unlisted prefix, is never a new number', () => {
  const currentPhone = '+23222123456';
  assert.equal(livePhoneState('022 123 456', { newNumber: true, currentPhone }).status, 'valid');
  assert.equal(livePhoneState('022 1', { newNumber: true, currentPhone }).status, 'typing');
  assert.equal(phoneProblem('+232 22 123 456', { newNumber: true, currentPhone }), null);
  // Another number on that prefix is new, and refused once whole.
  assert.match(phoneProblem('022 999 999', { newNumber: true, currentPhone }), /starting 022\.$/);
});
