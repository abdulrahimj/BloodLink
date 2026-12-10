import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  openRequestTotals, raisedLabel, referenceProblem, requestProgress, requestSummary, sentNotice, statusPill, stepUnits,
  unitsProblem, urgencyMeta,
} from './bloodRequestDesk.js';

test('units are checked as the server checks them: a whole number from 1 to 500', () => {
  assert.equal(unitsProblem('2'), null);
  assert.equal(unitsProblem(500), null);
  assert.equal(unitsProblem(''), 'Enter how many units you need.');
  assert.equal(unitsProblem('2.5'), 'Units must be a whole number.');
  assert.equal(unitsProblem('-1'), 'Units must be a whole number.');
  assert.equal(unitsProblem('0'), 'Ask for at least 1 unit.');
  assert.equal(unitsProblem('501'), 'One request can carry at most 500 units.');
});

test('the stepper stays between 1 and 500 and restarts at 1 from anything unreadable', () => {
  assert.equal(stepUnits(2, 1), 3);
  assert.equal(stepUnits('2', -1), 1);
  assert.equal(stepUnits(1, -1), 1);
  assert.equal(stepUnits(500, 1), 500);
  assert.equal(stepUnits('', 1), 1);
  assert.equal(stepUnits('abc', -1), 1);
});

test('the reference is optional and at most 255 characters', () => {
  assert.equal(referenceProblem(''), null);
  assert.equal(referenceProblem('x'.repeat(255)), null);
  assert.equal(referenceProblem('x'.repeat(256)), 'Keep the reference to 255 characters or fewer.');
});

test('the summary reads the request as it will be sent', () => {
  assert.equal(requestSummary('O-', 2, 'EMERGENCY'), '2 units of O- · Emergency');
  assert.equal(requestSummary('A+', '1', 'ROUTINE'), '1 unit of A+ · Routine');
  assert.equal(requestSummary('B+', '', 'URGENT'), '? units of B+ · Urgent');
  assert.equal(urgencyMeta('NOPE').label, 'Routine');
});

test('the age of a request reads as a sentence', () => {
  assert.equal(raisedLabel('3 hrs ago'), 'Raised 3 hrs ago');
  assert.equal(raisedLabel('Just now'), 'Raised just now');
  assert.equal(raisedLabel('Yesterday'), 'Raised yesterday');
  assert.equal(raisedLabel('12 May 2026'), 'Raised on 12 May 2026');
});

test('the sent notice names the reference, the units and the group', () => {
  assert.equal(sentNotice({ reference: '3F2A9C1B', unitsRequested: 1, bloodType: 'O-' }),
    'Request #3F2A9C1B sent: 1 unit of O-. Every blood bank can see it now.');
});

test('the totals count open requests, emergencies, units still needed and units received', () => {
  const totals = openRequestTotals([
    { urgencyLevel: 'EMERGENCY', unitsOutstanding: 3, unitsContributed: 1 },
    { urgencyLevel: 'ROUTINE', unitsOutstanding: 2, unitsContributed: 0 },
    { urgencyLevel: 'EMERGENCY', unitsOutstanding: 4, unitsContributed: 2 },
  ]);
  assert.deepEqual(totals, { open: 3, emergencies: 2, outstanding: 9, received: 3 });
  assert.deepEqual(openRequestTotals(null), { open: 0, emergencies: 0, outstanding: 0, received: 0 });
});

test('an open request is Pending or Partly filled', () => {
  assert.deepEqual(statusPill('PENDING'), { label: 'Pending', tone: 'pending' });
  assert.deepEqual(statusPill('PARTIALLY_FULFILLED'), { label: 'Partly filled', tone: 'partial' });
  assert.equal(statusPill('FULFILLED').label, 'Fulfilled');
});

test('progress adds up each bank\'s units and says what is still to come', () => {
  const progress = requestProgress({
    unitsRequested: 5, unitsContributed: 3, unitsOutstanding: 2,
    contributions: [
      { bloodBankName: 'Makeni Regional Blood Bank', unitsContributed: 1 },
      { bloodBankName: 'Holy Spirit Blood Bank', unitsContributed: 1 },
      { bloodBankName: 'Makeni Regional Blood Bank', unitsContributed: 1 },
    ],
  });
  assert.equal(progress.label, '3 of 5 received · 2 to come');
  assert.equal(progress.share, 0.6);
  assert.deepEqual(progress.sources, ['2 from Makeni Regional Blood Bank', '1 from Holy Spirit Blood Bank']);
  const waiting = requestProgress({ unitsRequested: 4, unitsContributed: 0, unitsOutstanding: 4, contributions: [] });
  assert.equal(waiting.label, 'Waiting for a blood bank to respond');
  assert.equal(waiting.share, 0);
  assert.deepEqual(waiting.sources, []);
});
