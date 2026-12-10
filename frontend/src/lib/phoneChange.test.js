import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  workplaceOf, workplaceNote, phoneChangeNote, phoneChangeProblems, phoneChangedMessage,
} from './phoneChange.js';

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

test('both boxes must be filled in; the number itself is left to the server', () => {
  assert.deepEqual(phoneChangeProblems({ phone: '', currentPassword: '' }), {
    phone: 'Enter your new phone number.', currentPassword: 'Enter your current password.',
  });
  assert.deepEqual(phoneChangeProblems({ phone: '   ', currentPassword: 'x' }), { phone: 'Enter your new phone number.' });
  // A malformed number passes here: Business Rule 13's one check is the server's.
  assert.deepEqual(phoneChangeProblems({ phone: '0771', currentPassword: 'x' }), {});
});

test('the confirmation shows the stored number grouped for reading', () => {
  assert.equal(phoneChangedMessage('+23277123456'),
    'Your phone number is now +232 77 123 456. Sign in with it from now on; you stay signed in here.');
});
