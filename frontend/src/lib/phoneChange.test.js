import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  workplaceOf, workplaceNote, phoneChangeNote, phoneChangeProblems, phoneChangedMessage, newSignInPhoneNote,
} from './phoneChange.js';
import { PHONE_MESSAGE } from './phoneNumber.js';

const ME = { phone: '+23276900005', role: 'DONOR' };

test('staff see their workplace beside the number; administrators and donors have none', () => {
  assert.deepEqual(workplaceOf({ role: 'HOSPITAL_STAFF', hospitalName: 'Holy Spirit Hospital' }),
    { label: 'Hospital', name: 'Holy Spirit Hospital' });
  assert.deepEqual(workplaceOf({ role: 'BLOOD_BANK_STAFF', bloodBankName: 'Makeni Regional Blood Bank' }),
    { label: 'Blood bank', name: 'Makeni Regional Blood Bank' });
  assert.equal(workplaceOf({ role: 'ADMIN' }), null);
  assert.equal(workplaceOf(null), null);
});

test('staff are told their workplace is not theirs to change', () => {
  assert.equal(workplaceNote({ label: 'Blood bank', name: 'Makeni Regional Blood Bank' }),
    'Makeni Regional Blood Bank. Only an administrator can change it.');
  assert.equal(workplaceNote(null), null);
});

test('the note beside the button suits who is changing it', () => {
  assert.equal(phoneChangeNote({ role: 'ADMIN' }), 'Recorded in the Audit Log.');
  for (const role of ['DONOR', 'HOSPITAL_STAFF', 'BLOOD_BANK_STAFF']) {
    assert.match(phoneChangeNote({ role }), /next time you sign in/);
  }
});

test('both boxes must be filled in', () => {
  assert.deepEqual(phoneChangeProblems({ phone: '', currentPassword: '' }, ME), {
    phone: 'Enter your new phone number.', currentPassword: 'Enter your current password.',
  });
  assert.deepEqual(phoneChangeProblems({ phone: '   ', currentPassword: 'x' }, ME), { phone: 'Enter your new phone number.' });
});

test('the new number must meet the sign-in phone rule, with the server\'s message', () => {
  for (const phone of ['0771', '077a123456', '077-123-456', '+44 20 7946 0958', '0771234567', '++23277123456']) {
    assert.deepEqual(phoneChangeProblems({ phone, currentPassword: 'x' }, ME), { phone: PHONE_MESSAGE }, phone);
  }
  for (const phone of ['077123456', '077 123 456', '+23277123456', '+232 77 123 456']) {
    assert.deepEqual(phoneChangeProblems({ phone, currentPassword: 'x' }, ME), {}, phone);
  }
});

test('their own number, typed either way, is refused as the server refuses it', () => {
  for (const phone of ['+23276900005', '076900005', '076 900 005', '+232 76 900 005']) {
    assert.deepEqual(phoneChangeProblems({ phone, currentPassword: 'x' }, ME),
      { phone: 'This is already your phone number.' }, phone);
  }
});

test('a new number must start with a mobile prefix (Business Rule 13), with the server\'s sentence', () => {
  assert.deepEqual(phoneChangeProblems({ phone: '+232 71 123 456', currentPassword: 'x' }, ME), { phone: 'Check the number: no Sierra Leone mobile network (Orange, Africell or Qcell) uses numbers starting 071.' });
  assert.equal(newSignInPhoneNote('071 123 456', ME), null);
  assert.deepEqual(phoneChangeProblems({ phone: '030 123 456', currentPassword: 'x' }, ME), {});
});

test('a whole new number shows what they will sign in with', () => {
  assert.equal(newSignInPhoneNote('077 123 456', ME), "You'll sign in with +232 77 123 456");
  assert.equal(newSignInPhoneNote('076 900 005', ME), null);
  assert.equal(newSignInPhoneNote('077 12', ME), null);
});

test('the confirmation shows the stored number grouped for reading', () => {
  assert.equal(phoneChangedMessage('+23277123456'),
    'Your phone number is now +232 77 123 456. Sign in with it from now on; you stay signed in here.');
});
