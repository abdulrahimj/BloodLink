import { test } from 'node:test';
import assert from 'node:assert/strict';

import { EMAIL_MESSAGES as M, optionalEmailProblem, requiredEmailProblem } from './emailAddress.js';

// The twin of the server's EmailAddress (Business Rules 18 and 45).

test('well-formed addresses are accepted, in any case and with spaces around them', () => {
  for (const email of ['name@example.com', 'Aminata.Kamara@Gmail.com', ' a+b@mail.co.uk ', 'x_y-z%1@sub.example.org']) {
    assert.equal(optionalEmailProblem(email), null, email);
    assert.equal(requiredEmailProblem(email), null, email);
  }
});

test('malformed addresses are refused', () => {
  for (const email of [
    'name@gmail', 'name@', '@example.com', 'name.@example.com', '.name@example.com', 'na..me@example.com',
    'name@-example.com', 'name@example.c', 'name example@test.com', `${'a'.repeat(65)}@example.com`,
  ]) {
    assert.equal(optionalEmailProblem(email), M.optional, email);
    assert.equal(requiredEmailProblem(email), M.required, email);
  }
});

test('blank is no email for a donor, and missing for staff', () => {
  assert.equal(optionalEmailProblem(''), null);
  assert.equal(optionalEmailProblem('   '), null);
  assert.equal(requiredEmailProblem(''), M.missing);
  assert.equal(requiredEmailProblem(null), M.missing);
});
