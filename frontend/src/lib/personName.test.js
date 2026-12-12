import { test } from 'node:test';
import assert from 'node:assert/strict';

import { NAME_MESSAGES as M, nameProblem, tidyName } from './personName.js';
import { tidyTypedText } from './typedText.js';

// The same cases as the server's PersonNameTest: a case added there belongs here too.

test('real names are accepted, capitals kept as typed', () => {
  for (const name of [
    'Aminata Kamara', 'Mary-Jane Koroma', 'Mohamed S. Kamara', "O'Neil Bangura", 'Bénédicte Sesay', 'Isatu K. Bangura',
    'Abu Bakarr Kamara Jr.', 'M.S. Kamara Conteh', 'aminata kamara', 'FATMATA CONTEH',
  ]) {
    assert.equal(nameProblem(name), null, name);
    assert.equal(tidyName(name), name);
  }
});

test('spacing, curly apostrophes and separately typed accents are tidied', () => {
  assert.equal(tidyName('  Aminata   Kamara  '), 'Aminata Kamara');
  assert.equal(tidyName('Aminata\tKamara'), 'Aminata Kamara');
  assert.equal(tidyName('Aminata Kamara'), 'Aminata Kamara');
  assert.equal(tidyName('O’Neil Bangura'), "O'Neil Bangura");
  assert.equal(tidyName('Bénédicte Sesay'), 'Bénédicte Sesay');
  // Only the plain space is trimmed, as on the server, so a wide space at the start is refused rather than hidden.
  assert.equal(tidyTypedText(' Aminata Kamara'), ' Aminata Kamara');
  assert.equal(tidyTypedText(undefined), '');
});

test('an empty name is refused', () => {
  for (const name of [null, undefined, '', '   ', '\t']) assert.equal(nameProblem(name), M.blank);
});

test('a name over 100 characters is refused', () => {
  assert.equal(nameProblem(`${'A'.repeat(50)} ${'B'.repeat(50)}`), M.tooLong);
  assert.equal(nameProblem(`${'A'.repeat(50)} ${'B'.repeat(49)}`), null);
});

test('numbers, other alphabets and symbols are refused with the sentence naming each', () => {
  assert.equal(nameProblem('John123 Kamara'), M.number);
  assert.equal(nameProblem('Aminata Kamara 2'), M.number);
  assert.equal(nameProblem('Амината Kamara'), M.otherScript);
  assert.equal(nameProblem('محمد Kamara'), M.otherScript);
  for (const name of ['F@tmata Conteh', 'Aminata_Kamara Sesay', '<script> Kamara', 'Aminata Kamara!']) {
    assert.equal(nameProblem(name), M.symbol, name);
  }
});

test('emoji and invisible characters are refused', () => {
  assert.equal(nameProblem('Aminata Kamara \u{1F600}'), M.symbol);
  assert.equal(nameProblem('Aminata​ Kamara'), M.symbol);
  assert.equal(nameProblem('Aminata ‮Kamara'), M.symbol);
});

test('misplaced punctuation is refused', () => {
  for (const name of [
    '-Aminata Kamara', 'Aminata Kamara-', 'Mary--Jane Koroma', 'Mary- Jane Koroma', "O' Neil Bangura",
    "'Aminata Kamara", 'Mohamed S.. Kamara', '. Kamara Aminata', 'Mohamed .S Kamara', 'Mary-.Jane Koroma',
  ]) {
    assert.equal(nameProblem(name), M.punctuation, name);
  }
});

test('fewer than two real names is refused; initials do not count', () => {
  for (const name of ['Aminata', 'A. Kamara', 'M.S. Kamara', 'Aminata K.', 'A B']) {
    assert.equal(nameProblem(name), M.twoNames, name);
  }
});
