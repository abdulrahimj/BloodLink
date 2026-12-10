import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  attentionCards, dashboardCards, groupSupplyRows, mostShortGroup, outcomeSlices, percent, periodLabel,
  stockColumns, supplierRows, trendColumns, waitedFor,
} from './hospitalDashboard.js';

const NOW = new Date('2026-12-10T12:00:00Z');

const dashboard = {
  cards: { requestsThisMonth: 2, openRequests: 2, unitsAwaiting: 6, unitsReceivedThisMonth: 2, openEmergencies: 1,
    fulfilmentRate: 2 / 3, fulfilled: 2, rejected: 1 },
  attention: {
    oldestOpen: { reference: '3F2A9C1B', bloodType: 'O-', urgencyLevel: 'EMERGENCY', unitsOutstanding: 3,
      createdAt: '2026-12-08T12:00:00Z' },
    oldestEmergencySince: '2026-12-10T09:00:00Z',
  },
  stock: { criticalBelow: 15, lowBelow: 40, totalUsableUnits: 100, groups: [
    { bloodType: 'A+', units: 81, status: 'HEALTHY' }, { bloodType: 'O-', units: 12, status: 'CRITICAL' },
    { bloodType: 'AB-', units: 7, status: 'CRITICAL' }, { bloodType: 'B-', units: 20, status: 'LOW' },
  ] },
};

test('how long something waited is said in its largest whole unit', () => {
  assert.equal(waitedFor(null, NOW), null);
  assert.equal(waitedFor('2026-12-10T11:59:40Z', NOW), 'Just now');
  assert.equal(waitedFor('2026-12-10T11:59:00Z', NOW), '1 min');
  assert.equal(waitedFor('2026-12-10T11:15:00Z', NOW), '45 mins');
  assert.equal(waitedFor('2026-12-10T09:00:00Z', NOW), '3 hrs');
  assert.equal(waitedFor('2026-12-09T12:00:00Z', NOW), '1 day');
  assert.equal(waitedFor('2026-12-01T12:00:00Z', NOW), '9 days');
});

test('the five cards carry the server figures and say what they mean', () => {
  const cards = dashboardCards(dashboard, NOW);
  assert.deepEqual(cards.map((card) => card.label),
    ['New Requests', 'Units Awaiting', 'Units Received', 'Open Emergencies', 'Fulfilment Rate']);
  assert.deepEqual(cards.map((card) => card.figure), [2, 6, 2, 1, '67%']);
  assert.equal(cards[0].note, 'This month · 2 open now');
  assert.equal(cards[1].note, 'Across 2 open requests');
  assert.equal(cards[3].note, 'Oldest waiting 3 hrs');
  assert.equal(cards[4].note, '2 filled · 1 rejected');
});

test('a quiet hospital gets plain wording, never NaN', () => {
  const cards = dashboardCards({ cards: { requestsThisMonth: 0, openRequests: 0, unitsAwaiting: 0,
    unitsReceivedThisMonth: 0, openEmergencies: 0, fulfilmentRate: null, fulfilled: 0, rejected: 0 }, attention: {} }, NOW);
  assert.equal(cards[0].note, 'This month · none open');
  assert.equal(cards[1].note, 'Nothing outstanding');
  assert.equal(cards[3].note, 'None waiting');
  assert.equal(cards[4].figure, '—');
  assert.equal(cards[4].note, 'Nothing decided yet');
  assert.equal(percent(null), null);
  assert.equal(percent(1), '100%');
});

test('needs attention: red, amber and wine when there is something to do, green when not', () => {
  const [emergencies, oldest, critical] = attentionCards(dashboard, NOW);
  assert.equal(emergencies.tone, 'red');
  assert.equal(emergencies.detail, 'Oldest raised 3 hrs ago');
  assert.equal(oldest.tone, 'amber');
  assert.equal(oldest.value, '2 days');
  assert.equal(oldest.detail, '#3F2A9C1B · O- · 3 units needed');
  assert.equal(oldest.target, 'requests');
  assert.equal(critical.tone, 'wine');
  assert.equal(critical.value, '2');
  assert.equal(critical.detail, 'O-, AB- under 15 units in Makeni');
  assert.equal(critical.target, 'availability');

  const calm = attentionCards({ cards: { openEmergencies: 0 }, attention: { oldestOpen: null },
    stock: { criticalBelow: 15, groups: [{ bloodType: 'A+', units: 50, status: 'HEALTHY' }] } }, NOW);
  assert.deepEqual(calm.map((card) => card.tone), ['green', 'green', 'green']);
  assert.equal(calm[1].detail, 'Every request has been answered');
  assert.equal(calm[2].detail, 'Every group at 15+ units');
});

test('stock columns are scaled so the Low line always shows, and counted by status', () => {
  const view = stockColumns(dashboard.stock);
  assert.equal(view.top, 81);
  assert.equal(view.columns[0].height, 1);
  assert.ok(Math.abs(view.lowAt - 40 / 81) < 1e-9);
  assert.deepEqual(view.counts, { critical: 2, low: 1, healthy: 1 });
  assert.equal(view.columns[1].statusLabel, 'Critical');
  assert.equal(stockColumns({ lowBelow: 40, criticalBelow: 15, groups: [{ bloodType: 'A+', units: 4, status: 'CRITICAL' }] }).top, 50);
});

test('the trend pairs raised and filled each month on one scale', () => {
  const view = trendColumns([
    { month: '2026-11', label: 'Nov 2026', raised: 4, fulfilled: 2 },
    { month: '2026-12', label: 'Dec 2026', raised: 1, fulfilled: 3 },
  ]);
  assert.equal(view.top, 4);
  assert.equal(view.raisedTotal, 5);
  assert.equal(view.filledTotal, 5);
  assert.equal(view.months[0].label, 'Nov');
  assert.equal(view.months[1].filledHeight, 0.75);
  assert.equal(trendColumns([]).top, 1);
});

test('requested against received lists only the groups asked for, most first, with what never came', () => {
  const rows = groupSupplyRows([
    { bloodType: 'A+', requestedUnits: 3, receivedUnits: 0 },
    { bloodType: 'A-', requestedUnits: 0, receivedUnits: 0 },
    { bloodType: 'O-', requestedUnits: 5, receivedUnits: 2 },
    { bloodType: 'B+', requestedUnits: 4, receivedUnits: 4 },
  ]);
  assert.deepEqual(rows.map((row) => row.bloodType), ['O-', 'B+', 'A+']);
  assert.equal(rows[0].short, 3);
  assert.equal(rows[0].receivedShare, 0.4);
  assert.equal(rows[2].width, 0.6);
  assert.equal(mostShortGroup(rows).bloodType, 'O-');
  assert.equal(mostShortGroup([{ short: 0 }]), null);
});

test('outcomes keep the Reports order and colours, and their shares add up to 100%', () => {
  const view = outcomeSlices([
    { status: 'PENDING', count: 1 }, { status: 'FULFILLED', count: 2 }, { status: 'REJECTED', count: 0 },
    { status: 'PARTIALLY_FULFILLED', count: 0 }, { status: 'CANCELLED', count: 0 },
  ]);
  assert.equal(view.total, 3);
  assert.deepEqual(view.slices.map((slice) => [slice.key, slice.percent]), [['FULFILLED', '67%'], ['PENDING', '33%']]);
  assert.equal(view.legend.length, 5);
});

test('suppliers: shares of the units, and a colour that follows the bank, not its rank', () => {
  const view = supplierRows([
    { bloodBankName: 'Holy Spirit Blood Bank', units: 6 }, { bloodBankName: 'Makeni Regional Blood Bank', units: 2 },
  ]);
  assert.equal(view.total, 8);
  assert.deepEqual(view.rows.map((row) => row.share), ['75%', '25%']);
  assert.equal(view.rows[1].width, 2 / 6);
  // Alphabetical: Holy Spirit first (navy), Makeni Regional second (blue), whichever gave more.
  assert.deepEqual(view.rows.map((row) => row.colour), ['#1C3A5E', '#2F6DB5']);
  const flipped = supplierRows([
    { bloodBankName: 'Makeni Regional Blood Bank', units: 9 }, { bloodBankName: 'Holy Spirit Blood Bank', units: 1 },
  ]);
  assert.equal(flipped.rows[0].colour, '#2F6DB5');
  assert.equal(supplierRows([{ bloodBankName: 'X', units: 0 }]).rows[0].share, '0%');
});

test('the period reads first month to last', () => {
  assert.equal(periodLabel([{ label: 'Jan 2026' }, { label: 'Dec 2026' }]), 'Jan 2026 – Dec 2026');
  assert.equal(periodLabel([]), '');
});
