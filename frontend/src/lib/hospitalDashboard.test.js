import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  attentionItems, dashboardCards, groupLinePoints, groupSupplyRows, mostShortGroup, outcomeSlices, percent, periodLabel,
  requestTrendLines, stockAlertCards, stockColumns, supplierRows, supplyStack, trendColumns, waitedFor,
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
  const cards = dashboardCards({ ...dashboard, cards: { ...dashboard.cards, totalRequests: 40, unitsReceivedTotal: 120 } });
  assert.deepEqual(cards.map((card) => card.label),
    ['Total Requests', 'Open Requests', 'Units Awaiting', 'Total Units Received', 'Fulfilment Rate']);
  assert.deepEqual(cards.map((card) => card.figure), [40, 2, 6, 120, '67%']);
  assert.deepEqual(cards.map((card) => card.tone), ['navy', 'amber', 'red', 'green', 'wine']);
  assert.equal(cards[0].note, '2 new this month');
  assert.equal(cards[1].note, '1 emergency among them');
  assert.equal(cards[2].note, 'Across 2 open requests');
  assert.equal(cards[3].note, '2 this month');
  assert.equal(cards[4].note, '2 filled · 1 rejected');
});

test('a quiet hospital gets plain wording, never NaN', () => {
  const cards = dashboardCards({ cards: { requestsThisMonth: 0, openRequests: 0, unitsAwaiting: 0,
    unitsReceivedThisMonth: 0, openEmergencies: 0, fulfilmentRate: null, fulfilled: 0, rejected: 0 }, attention: {} });
  assert.deepEqual(cards.map((card) => card.figure), [0, 0, 0, 0, '—']);
  assert.equal(cards[0].note, 'None new this month');
  assert.equal(cards[1].note, 'None open');
  assert.equal(cards[2].note, 'Nothing outstanding');
  assert.equal(cards[3].note, 'None this month yet');
  assert.equal(cards[4].note, 'Nothing decided yet');
  assert.equal(dashboardCards({ cards: { openRequests: 3, openEmergencies: 0 } })[1].note, 'Pending or partly filled');
  assert.equal(percent(null), null);
  assert.equal(percent(1), '100%');
});

test('needs attention: the emergencies, the oldest request and the lowest group, calm when there is nothing to do', () => {
  const [emergency, oldest, stock] = attentionItems(dashboard, NOW);
  assert.equal(emergency.calm, false);
  assert.equal(emergency.text, '1 emergency waiting for blood');
  assert.equal(emergency.meta, 'Oldest raised 3 hrs ago');
  assert.equal(oldest.text, '#3F2A9C1B · O- · 3 units needed');
  assert.equal(oldest.meta, 'Waiting 2 days');
  assert.equal(oldest.target, 'requests');
  assert.equal(stock.title, 'Lowest stock in Makeni');
  assert.equal(stock.text, 'AB- · 7 units in every blood bank');
  assert.equal(stock.meta, 'Critical: under 15 units');
  assert.equal(stock.target, 'availability');

  const calm = attentionItems({ cards: { openEmergencies: 0, openRequests: 0 }, attention: { oldestOpen: null },
    stock: { groups: [{ bloodType: 'A+', units: 50, status: 'HEALTHY' }, { bloodType: 'O-', units: 41, status: 'HEALTHY' }] } }, NOW);
  assert.deepEqual(calm.map((item) => item.calm), [true, true, true]);
  assert.equal(calm[0].meta, 'No open requests');
  assert.equal(calm[1].text, 'Every request has been answered');
  assert.equal(calm[2].meta, 'Lowest: O- · 41 units');
  assert.equal(attentionItems({ stock: { groups: [] } }, NOW)[2].text, 'No stock figures yet');
});

test('stock alerts name the critical and low groups, green when there are none, then the citywide units', () => {
  const [critical, low, total] = stockAlertCards(dashboard);
  assert.deepEqual([critical.tone, critical.value, critical.detail], ['red', '2', 'O-, AB- under 15 units']);
  assert.deepEqual([low.tone, low.value, low.detail], ['amber', '1', 'B- under 40 units']);
  assert.deepEqual([total.tone, total.value], ['navy', '100']);
  const calm = stockAlertCards({ stock: { criticalBelow: 15, groups: [{ bloodType: 'A+', units: 50, status: 'HEALTHY' }] } });
  assert.deepEqual(calm.map((card) => card.tone), ['green', 'green', 'navy']);
  assert.equal(calm[0].detail, 'Every group at 15+ units');
});

test('the line chart spaces the groups evenly and scales them against the chart top', () => {
  const view = stockColumns(dashboard.stock);
  const line = groupLinePoints(view, 440, 220, { top: 20, right: 40, bottom: 40, left: 0 });
  assert.equal(line.step, 100);
  assert.equal(line.baseY, 180);
  assert.deepEqual(line.points.map((point) => point.x), [50, 150, 250, 350]);
  assert.equal(line.points[0].y, 20);
  assert.equal(line.lowY, 180 - (40 / 81) * 160);
  assert.deepEqual(groupLinePoints({ columns: [] }, 0, 0, { top: 0, right: 0, bottom: 0, left: 0 }).points, []);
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

test('request trend becomes two lines and requested vs received a stacked column per group', () => {
  const trend = requestTrendLines(trendColumns([
    { month: '2026-11', label: 'Nov 2026', raised: 4, fulfilled: 3 },
    { month: '2026-12', label: 'Dec 2026', raised: 2, fulfilled: 2 },
  ]));
  assert.deepEqual(trend.categories.map((c) => c.label), ['Nov', 'Dec']);
  assert.deepEqual(trend.series.map((s) => [s.label, s.values, s.total]), [['Raised', [4, 2], 6], ['Filled', [3, 2], 5]]);

  const supply = supplyStack(groupSupplyRows([
    { bloodType: 'O+', requestedUnits: 10, receivedUnits: 8 },
    { bloodType: 'A+', requestedUnits: 12, receivedUnits: 12 },
    { bloodType: 'B-', requestedUnits: 0, receivedUnits: 0 },
  ]));
  assert.deepEqual(supply.columns.map((c) => c.bloodType), ['A+', 'O+']);
  assert.deepEqual([supply.top, supply.requestedTotal, supply.receivedTotal, supply.shortTotal], [12, 22, 20, 2]);
  assert.deepEqual(supply.columns.map((c) => [c.received, c.short]), [[12, 0], [8, 2]]);
  assert.equal(supply.columns[1].height, 10 / 12);
  assert.equal(supply.columns[1].receivedShare, 0.8);
  assert.equal(supply.columns[1].shortShare, 0.2);
  assert.deepEqual(supplyStack([]).columns, []);
});
