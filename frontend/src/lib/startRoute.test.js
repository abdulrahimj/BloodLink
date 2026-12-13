import { test } from 'node:test';
import assert from 'node:assert/strict';

import { landingAddress, navigationTypeOf, opensOnLanding } from './startRoute.js';

test('opening BloodLink afresh starts on the landing page; a refresh or back / forward does not', () => {
  assert.equal(opensOnLanding('navigate'), true);
  assert.equal(opensOnLanding(null), true);
  assert.equal(opensOnLanding('prerender'), true);
  assert.equal(opensOnLanding('reload'), false);
  assert.equal(opensOnLanding('back_forward'), false);
});

test('a fresh visit to an address naming a screen drops the screen', () => {
  const at = (navigationType, hash) => landingAddress({ navigationType, pathname: '/', search: '', hash });
  assert.equal(at('navigate', '#login'), '/');
  assert.equal(at('navigate', '#dashboard'), '/');
  assert.equal(at(null, '#register'), '/');
  assert.equal(at('navigate', ''), null);
  assert.equal(at('navigate', '#'), null);
  assert.equal(at('reload', '#dashboard'), null);
  assert.equal(at('back_forward', '#login'), null);
  assert.equal(landingAddress({ navigationType: 'navigate', pathname: '/app/', search: '?x=1', hash: '#login' }), '/app/?x=1');
});

test('the navigation record is read safely', () => {
  assert.equal(navigationTypeOf({ getEntriesByType: () => [{ type: 'reload' }] }), 'reload');
  assert.equal(navigationTypeOf({ getEntriesByType: () => [] }), null);
  assert.equal(navigationTypeOf(undefined), null);
  assert.equal(navigationTypeOf({ getEntriesByType: () => { throw new Error('blocked'); } }), null);
});
