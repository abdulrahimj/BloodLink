import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIGURE_PLACEHOLDER, formatLandingFigure, landingFigures } from './landingStats.js';

test('a figure is the exact number with thousands separators', () => {
  assert.equal(formatLandingFigure(0), '0');
  assert.equal(formatLandingFigure(968), '968');
  assert.equal(formatLandingFigure(12085), '12,085');
});

test('anything that is not a count shows the dash, never a made-up number', () => {
  for (const value of [undefined, null, NaN, -1, '968', Infinity]) {
    assert.equal(formatLandingFigure(value), FIGURE_PLACEHOLDER);
  }
});

test('the three card figures come from the server answer, dashes before it arrives', () => {
  assert.deepEqual(landingFigures({ registeredDonors: 1208, usableUnits: 397, requestsFulfilled: 412 }),
    { registeredDonors: '1,208', usableUnits: '397', requestsFulfilled: '412' });
  assert.deepEqual(landingFigures(null),
    { registeredDonors: '—', usableUnits: '—', requestsFulfilled: '—' });
});
