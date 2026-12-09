import { test } from 'node:test';
import assert from 'node:assert/strict';

import { canChangeOwnPhone, phoneChangeProblems, phoneChangedMessage } from './phoneChange.js';

test('only an administrator is offered the change', () => {
  assert.equal(canChangeOwnPhone({ role: 'ADMIN' }), true);
  for (const role of ['DONOR', 'HOSPITAL_STAFF', 'BLOOD_BANK_STAFF']) assert.equal(canChangeOwnPhone({ role }), false);
  assert.equal(canChangeOwnPhone(null), false);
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
