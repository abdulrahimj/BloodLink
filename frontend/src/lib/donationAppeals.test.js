import test from 'node:test';
import assert from 'node:assert/strict';

import {
  APPEAL_STATUS, appealAnswerPrompt, appealCounts, appealNoteProblem, appealSections, appealState, emptyAppealsMessage,
  mergeDonationAppeals, sortDonationAppeals,
} from './donationAppeals.js';

test('orders pending appeals before accepted appeals and newest first within each group', () => {
  const appeals = [
    { id: 'old-accepted', accepted: true, createdAt: '2026-03-01T10:00:00Z' },
    { id: 'old-pending', accepted: false, createdAt: '2026-03-02T10:00:00Z' },
    { id: 'new-accepted', accepted: true, createdAt: '2026-03-03T10:00:00Z' },
    { id: 'new-pending', accepted: false, createdAt: '2026-03-04T10:00:00Z' },
  ];

  assert.deepEqual(sortDonationAppeals(appeals).map((appeal) => appeal.id), [
    'new-pending', 'old-pending', 'new-accepted', 'old-accepted',
  ]);
  assert.deepEqual(appeals.map((appeal) => appeal.id), [
    'old-accepted', 'old-pending', 'new-accepted', 'new-pending',
  ]);
});

test('merges live appeal updates by id without duplicating unrelated notifications', () => {
  const existing = [{
    id: 'appeal-1', type: 'DONATION_APPEAL', accepted: false,
    bloodBankName: 'Makeni Blood Bank', bloodType: 'O+', createdAt: '2026-03-01T10:00:00Z',
  }];

  const merged = mergeDonationAppeals(existing, [
    { id: 'appeal-1', type: 'DONATION_APPEAL', accepted: true },
    { id: 'notification-1', type: 'LOW_STOCK_ALERT', accepted: false },
    { id: 'appeal-2', type: 'DONATION_APPEAL', accepted: false, createdAt: '2026-03-02T10:00:00Z' },
  ]);

  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'appeal-2');
  assert.equal(merged[1].accepted, true);
  assert.equal(merged[1].bloodBankName, 'Makeni Blood Bank');
  assert.equal(merged[1].bloodType, 'O+');
});
test('a declined appeal counts as answered, so it sorts after every appeal still waiting', () => {
  const appeals = [
    { id: 'declined-new', response: 'DECLINED', createdAt: '2026-03-05T10:00:00Z' },
    { id: 'waiting-old', createdAt: '2026-03-01T10:00:00Z' },
    { id: 'accepted-by-flag', accepted: true, createdAt: '2026-03-04T10:00:00Z' },
  ];
  assert.deepEqual(sortDonationAppeals(appeals).map((a) => a.id), ['waiting-old', 'declined-new', 'accepted-by-flag']);
  assert.equal(appealState(appeals[0]), 'declined');
  assert.equal(appealState(appeals[1]), 'waiting');
  assert.equal(appealState(appeals[2]), 'accepted');
  assert.equal(appealState({ response: 'ACCEPTED', accepted: false }), 'accepted');
});

test('counts and sections follow the chosen view and leave out an empty section', () => {
  const appeals = [
    { id: 'w', createdAt: '2026-03-01T10:00:00Z' },
    { id: 'a', response: 'ACCEPTED', createdAt: '2026-03-03T10:00:00Z' },
    { id: 'd', response: 'DECLINED', createdAt: '2026-03-02T10:00:00Z' },
  ];
  assert.deepEqual(appealCounts(appeals), { all: 3, waiting: 1, answered: 2 });
  assert.deepEqual(appealSections(appeals, 'all').map((s) => [s.key, s.appeals.map((a) => a.id)]),
    [['waiting', ['w']], ['answered', ['a', 'd']]]);
  assert.deepEqual(appealSections(appeals, 'waiting').map((s) => s.key), ['waiting']);
  assert.deepEqual(appealSections(appeals, 'answered').map((s) => s.key), ['answered']);
  assert.deepEqual(appealSections(appeals.slice(1), 'waiting'), []);
  assert.deepEqual(appealCounts(null), { all: 0, waiting: 0, answered: 0 });
});

test('empty views explain themselves, including a donor with no blood group yet', () => {
  assert.equal(emptyAppealsMessage('all', { all: 0 }).title, 'No appeals yet');
  assert.match(emptyAppealsMessage('all', { all: 0 }, false).text, /blood group isn't recorded/);
  assert.equal(emptyAppealsMessage('waiting', { all: 2, waiting: 0 }).title, "You're all caught up");
  assert.equal(emptyAppealsMessage('answered', { all: 2, answered: 0 }).title, 'Nothing answered yet');
});

test('the note mirrors the server: 5 to 500 characters once trimmed', () => {
  assert.match(appealNoteProblem('  hi  '), /at least 5/);
  assert.match(appealNoteProblem(null), /at least 5/);
  assert.equal(appealNoteProblem(' Fine. '), null);
  assert.equal(appealNoteProblem('x'.repeat(500)), null);
  assert.match(appealNoteProblem('x'.repeat(501)), /no more than 500/);
});

test('the answer form names the bank and words yes and no differently', () => {
  assert.equal(appealAnswerPrompt('ACCEPTED', 'Holy Spirit Blood Bank').label, 'Note for Holy Spirit Blood Bank');
  assert.equal(appealAnswerPrompt('ACCEPTED').submit, 'Send yes');
  assert.equal(appealAnswerPrompt('DECLINED', null).label, 'Note for the blood bank');
  assert.equal(APPEAL_STATUS.declined.label, 'You said no');
});
