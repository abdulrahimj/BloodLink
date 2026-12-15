import { test } from 'node:test';
import assert from 'node:assert/strict';

import { NO_KEY_LINE, telHref } from './supportContact.js';

test('a tel: link keeps the digits and a leading plus, whatever the spacing', () => {
  assert.equal(telHref('+232 76 900 005'), 'tel:+23276900005');
  assert.equal(telHref('076 900 005'), 'tel:076900005');
  assert.equal(telHref('  +232-76-900-005 '), 'tel:+23276900005');
});

test('no support phone means no link', () => {
  assert.equal(telHref(null), null);
  assert.equal(telHref(''), null);
  assert.equal(telHref('   '), null);
});

test('someone with no key is pointed at an administrator, never at a request form', () => {
  assert.match(NO_KEY_LINE, /administrator can reset your password/);
  assert.doesNotMatch(NO_KEY_LINE, /request/i);
});
