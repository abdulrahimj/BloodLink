import { test } from 'node:test';
import assert from 'node:assert/strict';

import { AGE_MESSAGES as M, ageOn, dateOfBirthBounds, dateOfBirthProblem, todayUtc } from './donorAge.js';

// The same cases as the server's DonorAgeTest.
const TODAY = '2026-12-12';

test('18 to 65 inclusive is accepted', () => {
  assert.equal(dateOfBirthProblem('2008-12-12', TODAY), null); // 18 today
  assert.equal(dateOfBirthProblem('1960-12-13', TODAY), null); // 65, 66 tomorrow
  assert.equal(dateOfBirthProblem('1990-06-01', TODAY), null);
});

test('under 18 and over 65 are refused', () => {
  assert.equal(dateOfBirthProblem('2008-12-13', TODAY), M.tooYoung);
  assert.equal(dateOfBirthProblem(TODAY, TODAY), M.tooYoung);
  assert.equal(dateOfBirthProblem('1960-12-12', TODAY), M.tooOld);
  assert.equal(dateOfBirthProblem('1850-01-01', TODAY), M.tooOld);
});

test('a future, missing or impossible date is refused', () => {
  assert.equal(dateOfBirthProblem('2026-12-13', TODAY), M.future);
  assert.equal(dateOfBirthProblem('', TODAY), M.missing);
  assert.equal(dateOfBirthProblem(undefined, TODAY), M.missing);
  assert.equal(dateOfBirthProblem('2001-02-31', TODAY), M.missing);
});

test('someone born on 29 February turns 18 on 1 March in an ordinary year', () => {
  assert.equal(dateOfBirthProblem('2008-02-29', '2026-02-28'), M.tooYoung);
  assert.equal(dateOfBirthProblem('2008-02-29', '2026-03-01'), null);
  assert.equal(ageOn('2008-02-29', '2026-03-01'), 18);
});

test('the date box offers exactly the dates the rule accepts', () => {
  assert.deepEqual(dateOfBirthBounds(TODAY), { min: '1960-12-13', max: '2008-12-12' });
  // On 29 February the latest is 28 February eighteen years earlier, as the server's java.time would give.
  assert.deepEqual(dateOfBirthBounds('2028-02-29'), { min: '1962-03-01', max: '2010-02-28' });
  const { min, max } = dateOfBirthBounds(TODAY);
  assert.equal(dateOfBirthProblem(min, TODAY), null);
  assert.equal(dateOfBirthProblem(max, TODAY), null);
});

test('today is the UTC date', () => {
  assert.equal(todayUtc(new Date('2026-12-12T23:30:00Z')), '2026-12-12');
});
