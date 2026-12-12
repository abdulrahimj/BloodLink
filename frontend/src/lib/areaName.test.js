import { test } from 'node:test';
import assert from 'node:assert/strict';

import { AREA_MESSAGES as M, areaProblem } from './areaName.js';

// The same cases as the server's AreaNameTest.

test('real areas are accepted', () => {
  for (const area of [
    'Wusum, Makeni', '12 Lunsar Road', 'Off Lunsar Rd.', 'Mabanta / Makeni', 'Teko Barracks', 'Kamakwie-Road',
    "St. Mary's", 'Rogbaneh', 'Mena Hill', 'Makeni', 'Old Town, Makeni City', '  Wusum,   Makeni ',
  ]) {
    assert.equal(areaProblem(area), null, area);
  }
});

test('an empty area, or one over 100 characters, is refused', () => {
  for (const area of [null, undefined, '', '   ']) assert.equal(areaProblem(area), M.blank);
  assert.equal(areaProblem('W'.repeat(101)), M.tooLong);
  assert.equal(areaProblem('W'.repeat(100)), null);
});

test('other alphabets, symbols, emoji, invisible characters and other digits are refused', () => {
  assert.equal(areaProblem('Вусум, Makeni'), M.otherScript);
  for (const area of [
    'Wusum @ Makeni', 'Wusum #4', 'Wusum; Makeni', 'Wusum, Makeni \u{1F600}', 'Wusum​ Makeni', '١٢ Wusum',
    '<b>Wusum</b>',
  ]) {
    assert.equal(areaProblem(area), M.symbol, area);
  }
});

test('misplaced punctuation is refused', () => {
  for (const area of [', Wusum', 'Wusum,,Makeni', 'Wusum -- Makeni', 'Wusum,', '-Wusum', 'Wusum ,. Makeni', 'Wusum/']) {
    assert.equal(areaProblem(area), M.punctuation, area);
  }
});

test('an area with fewer than two letters is refused', () => {
  for (const area of ['12345', 'A1', '4 / 5', 'B']) assert.equal(areaProblem(area), M.tooFewLetters, area);
});
