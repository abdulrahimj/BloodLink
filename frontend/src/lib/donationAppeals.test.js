import test from 'node:test';
import assert from 'node:assert/strict';

import { mergeDonationAppeals, sortDonationAppeals } from './donationAppeals.js';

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