import { test } from 'node:test';
import assert from 'node:assert/strict';

import { MAKE_KEY_TEXT, gateScreen, makeKeyPasswordProblem, recoveryKeyRequired } from './recoveryKeyGate.js';

test('an account with its own password and a key goes straight to its portal', () => {
  assert.equal(gateScreen({ mustChangePassword: false, recoveryKeyRequired: false }), 'portal');
  // A session stored before this rule has no flag: the portal opens, and its account re-read brings the flag.
  assert.equal(gateScreen({ role: 'ADMIN' }), 'portal');
});

test('an account with no key is asked for one', () => {
  assert.equal(gateScreen({ mustChangePassword: false, recoveryKeyRequired: true }), 'recoveryKey');
  assert.equal(recoveryKeyRequired({ recoveryKeyRequired: true }), true);
});

test('a temporary password is replaced before a key is asked for, as the server orders them', () => {
  const user = { mustChangePassword: true, recoveryKeyRequired: true };
  assert.equal(gateScreen(user), 'password');
  assert.equal(recoveryKeyRequired(user), false);
});

test('nobody signed in sees no gate', () => {
  assert.equal(recoveryKeyRequired(null), false);
  assert.equal(gateScreen(null), 'portal');
});

test('the password box must be filled in before a key is asked for', () => {
  assert.equal(makeKeyPasswordProblem(''), MAKE_KEY_TEXT.passwordBlank);
  assert.equal(makeKeyPasswordProblem(undefined), MAKE_KEY_TEXT.passwordBlank);
  assert.equal(makeKeyPasswordProblem('Correct-horse-battery-2026'), null);
});
