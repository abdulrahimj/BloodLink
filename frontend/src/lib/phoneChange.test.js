import { test } from 'node:test';
import assert from 'node:assert/strict';

import { canChangeOwnPhone, phoneChangeNote, phoneChangeProblems, phoneChangedMessage } from './phoneChange.js';

test('administrators and donors are offered the change; staff are not', () => {
  assert.equal(canChangeOwnPhone({ role: 'ADMIN' }), true);
  assert.equal(canChangeOwnPhone({ role: 'DONOR' }), true);
  for (const role of ['HOSPITAL_STAFF', 'BLOOD_BANK_STAFF']) assert.equal(canChangeOwnPhone({ role }), false);
  assert.equal(canChangeOwnPhone(null), false);
});

test('the note beside the button suits who is changing it', () => {
  assert.equal(phoneChangeNote({ role: 'ADMIN' }), 'Recorded in the Audit Log.');
  assert.match(phoneChangeNote({ role: 'DONOR' }), /next time you sign in/);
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
