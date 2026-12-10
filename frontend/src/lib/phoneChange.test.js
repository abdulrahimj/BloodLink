import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  canChangeOwnPhone, phoneSectionDescription, phoneChangeNote, phoneChangeProblems, phoneChangedMessage,
} from './phoneChange.js';

test('administrators, donors and hospital staff are offered the change; blood bank staff are not', () => {
  for (const role of ['ADMIN', 'DONOR', 'HOSPITAL_STAFF']) assert.equal(canChangeOwnPhone({ role }), true);
  assert.equal(canChangeOwnPhone({ role: 'BLOOD_BANK_STAFF' }), false);
  assert.equal(canChangeOwnPhone(null), false);
});

test('the section says the password is needed, and hospital staff that their hospital is not theirs to change', () => {
  assert.equal(phoneSectionDescription({ role: 'ADMIN' }),
    'The number you sign in with. Changing it needs your current password.');
  assert.match(phoneSectionDescription({ role: 'HOSPITAL_STAFF' }), /current password. Your hospital is set by an administrator.$/);
});

test('the note beside the button suits who is changing it', () => {
  assert.equal(phoneChangeNote({ role: 'ADMIN' }), 'Recorded in the Audit Log.');
  assert.match(phoneChangeNote({ role: 'DONOR' }), /next time you sign in/);
  assert.match(phoneChangeNote({ role: 'HOSPITAL_STAFF' }), /next time you sign in/);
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
