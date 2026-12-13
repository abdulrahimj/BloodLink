import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  RECOVERY_KEY_FORMAT_MESSAGE as FORMAT, RECOVERY_KEY_LOOKALIKE_MESSAGE as LOOKALIKE, RECOVERY_MESSAGES as M,
  liveRecoveryKeyProblem, normalizeRecoveryKey, recoveryKeyFileText, recoveryKeyStatusLine, recoveryResetProblems,
} from './recoveryKey.js';
import { PHONE_MESSAGE } from './phoneNumber.js';

// The same cases as the server's RecoveryKeysTest.
test('a typed key is read without spaces, hyphens or case', () => {
  for (const typed of ['K7MP-4QXD-9WRT', ' k7mp 4qxd 9wrt ', 'k7mp4qxd9wrt']) {
    assert.equal(normalizeRecoveryKey(typed), 'K7MP4QXD9WRT', typed);
  }
});

test('anything else is not a key', () => {
  for (const typed of ['', 'K7MP-4QXD-9WR', 'K7MP-4QXD-9WRTX', 'K7MP-4QXD-9WR0', 'K7MP-4QXD-9WRO', 'K7MP-4QXD-9WR1',
    'K7MP-4QXD-9WRI', 'K7MP-4QXD-9WRL', 'K7MP_4QXD_9WRT', 'K7MP-4QXD-9WR!']) {
    assert.equal(normalizeRecoveryKey(typed), null, typed);
  }
});

test('while typing, a look-alike or a symbol is said at once, a short key only once the box is left', () => {
  assert.equal(liveRecoveryKeyProblem('K7MP-4Q'), null);
  assert.equal(liveRecoveryKeyProblem('K7MP-4Q', { finished: true }), FORMAT);
  assert.equal(liveRecoveryKeyProblem('K7MO'), LOOKALIKE);
  assert.equal(liveRecoveryKeyProblem('k7m0'), LOOKALIKE);
  assert.equal(liveRecoveryKeyProblem('K7M!'), FORMAT);
  assert.equal(liveRecoveryKeyProblem('K7MP-4QXD-9WRTX'), FORMAT);
  assert.equal(liveRecoveryKeyProblem('k7mp 4qxd 9wrt'), null);
  assert.equal(liveRecoveryKeyProblem('', { finished: true }), M.keyBlank);
});

test('the reset form needs a well-formed number, a key, a password meeting the rule and the same one twice', () => {
  const good = { phone: '076 900 005', recoveryKey: 'K7MP-4QXD-9WRT', newPassword: 'Fresh-start-2027', confirmPassword: 'Fresh-start-2027' };
  assert.deepEqual(recoveryResetProblems(good), {});
  // An older number outside the mobile prefix list may still recover: the format is all that is judged.
  assert.deepEqual(recoveryResetProblems({ ...good, phone: '022 123 456' }), {});
  assert.deepEqual(recoveryResetProblems({ phone: '', recoveryKey: '', newPassword: '', confirmPassword: '' }), {
    phone: 'Enter your phone number.', recoveryKey: M.keyBlank, newPassword: M.passwordBlank, confirmPassword: M.confirmBlank,
  });
  assert.equal(recoveryResetProblems({ ...good, phone: '07690000' }).phone, PHONE_MESSAGE);
  assert.match(recoveryResetProblems({ ...good, newPassword: 'weak', confirmPassword: 'weak' }).newPassword, /^Use at least 8/);
  assert.equal(recoveryResetProblems({ ...good, confirmPassword: 'Fresh-start-2028' }).confirmPassword, M.confirmMismatch);
});

test('Profile Settings says when the key was made, or that there is none', () => {
  assert.equal(recoveryKeyStatusLine('2026-12-12T09:30:00Z'), 'Recovery key made on 12 Dec 2026.');
  assert.equal(recoveryKeyStatusLine(null), "You don't have a recovery key yet.");
});

test('the saved file holds the key and how to use it, but never the phone number', () => {
  const text = recoveryKeyFileText('K7MP-4QXD-9WRT', '2026-12-12T09:30:00Z');
  assert.match(text, /K7MP-4QXD-9WRT/);
  assert.match(text, /Made on 12 Dec 2026\./);
  assert.match(text, /Use my recovery key/);
  assert.doesNotMatch(text, /\+232|076/);
});

test('a new key in Profile Settings can be saved only once it is copied or downloaded', async () => {
  const { canSaveNewKey, keptKeyLine } = await import('./recoveryKey.js');
  assert.equal(canSaveNewKey(null), false);
  assert.equal(canSaveNewKey('copied'), true);
  assert.equal(canSaveNewKey('downloaded'), true);
  assert.match(keptKeyLine(null), /^Copy or download your new key first/);
  assert.match(keptKeyLine('copied'), /^Copied\./);
  assert.match(keptKeyLine('downloaded'), /^Downloaded\./);
  assert.match(keptKeyLine(null, true), /Use Download instead/);
  // A refused copy does not hide that the key was then downloaded.
  assert.match(keptKeyLine('downloaded', true), /^Downloaded\./);
});
