import { test } from 'node:test';
import assert from 'node:assert/strict';

import { SIGN_IN_MESSAGES as M, signInProblems } from './signIn.js';
import { PHONE_MESSAGE } from './phoneNumber.js';

test('both boxes must be filled in', () => {
  assert.deepEqual(signInProblems({ phone: '', password: '' }), { phone: M.phoneBlank, password: M.passwordBlank });
  assert.deepEqual(signInProblems({ phone: '   ', password: 'x' }), { phone: M.phoneBlank });
  assert.deepEqual(signInProblems({ phone: '076900005', password: '   ' }), { password: M.passwordBlank });
});

test('the number must meet the sign-in phone rule, with the server\'s message', () => {
  // The same malformed numbers as the server's RateLimitIT.
  for (const phone of ['07690000', '076a900005', '076-900-005', '+44 20 7946 0958', '0769000051', '++23276900005']) {
    assert.deepEqual(signInProblems({ phone, password: 'x' }), { phone: PHONE_MESSAGE }, phone);
  }
  for (const phone of ['076900005', '076 900 005', '+23276900005', ' +232 76 900 005 ']) {
    assert.deepEqual(signInProblems({ phone, password: 'x' }), {}, phone);
  }
});

test('the password is only required, never judged by the password rule, so an older password still signs in', () => {
  for (const password of ['a', 'password', '12345678', ' pass word ']) {
    assert.deepEqual(signInProblems({ phone: '076900005', password }), {}, password);
  }
});
