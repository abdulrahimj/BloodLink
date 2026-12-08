import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ADMIN_STOCK_CHART_MIN_WIDTH,
  ADMIN_STOCK_COMPACT_QUERY,
  getAdminStockChartGeometry,
  getAdminStockChartMaximum,
  getAdminStockPanelView,
  refreshesAdminStock,
} from './adminStockPanel.js';

const sampleStock = {
  totalUsableUnits: 244,
  criticalGroups: 2,
  lowGroups: 3,
  healthyGroups: 3,
  criticalBelow: 15,
  lowBelow: 40,
  groups: [
    { bloodType: 'A+', units: 10, status: 'CRITICAL' },
    { bloodType: 'A-', units: 24, status: 'LOW' },
    { bloodType: 'B+', units: 58, status: 'HEALTHY' },
    { bloodType: 'B-', units: 12, status: 'CRITICAL' },
    { bloodType: 'O+', units: 19, status: 'LOW' },
    { bloodType: 'O-', units: 42, status: 'HEALTHY' },
    { bloodType: 'AB+', units: 37, status: 'LOW' },
    { bloodType: 'AB-', units: 42, status: 'HEALTHY' },
  ],
};

test('stock panel model includes all groups with status colours and accessible status labels', () => {
  const view = getAdminStockPanelView({ stock: sampleStock });

  assert.equal(view.state, 'chart');
  assert.equal(view.groups.length, 8);
  assert.deepEqual(view.groups.map((group) => group.label), ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-']);
  assert.deepEqual(view.groups.slice(0, 3).map((group) => [group.statusLabel, group.color, group.axisStatus]), [
    ['Critical', '#C8102E', 'Critical'],
    ['Low', '#D98A1F', 'Low'],
    ['Healthy', '#1E7F45', null],
  ]);
  assert.equal(view.groups[0].accessibleLabel, 'A+, 10 units, Critical');
  assert.deepEqual([view.criticalGroups, view.lowGroups, view.healthyGroups], [2, 3, 3]);
  assert.deepEqual([view.criticalBelow, view.lowBelow], [15, 40]);
});

test('stock chart scale adds headroom above the tallest bar', () => {
  assert.equal(getAdminStockChartMaximum(80), 100);
  assert.equal(getAdminStockChartMaximum(41), 50);
  assert.equal(getAdminStockChartMaximum(0), 50);
});

test('stock panel model shows the empty state when all usable stock is zero', () => {
  const view = getAdminStockPanelView({
    stock: {
      ...sampleStock,
      totalUsableUnits: 0,
      criticalGroups: 8,
      lowGroups: 0,
      healthyGroups: 0,
      groups: sampleStock.groups.map((group) => ({ ...group, units: 0, status: 'CRITICAL' })),
    },
  });

  assert.equal(view.state, 'empty');
  assert.equal(view.message, 'No usable stock recorded yet');
});

test('stock panel model exposes a concise error and Retry action', () => {
  const view = getAdminStockPanelView({ error: 'network failure' });

  assert.equal(view.state, 'error');
  assert.equal(view.message, 'Could not load current blood stock.');
  assert.equal(view.retryLabel, 'Retry');
});

test('stock panel model exposes a loading state before the first response', () => {
  assert.deepEqual(getAdminStockPanelView({ loading: true }), { state: 'loading' });
});

test('stock and expiry notices refresh the admin stock panel', () => {
  assert.equal(refreshesAdminStock('LOW_STOCK_ALERT'), true);
  assert.equal(refreshesAdminStock('BATCH_EXPIRED'), true);
  assert.equal(refreshesAdminStock('BATCH_EXPIRY_REMINDER'), true);
  assert.equal(refreshesAdminStock('PASSWORD_RESET_REQUESTED'), false);
});

test('the compact stock chart fits all eight groups on a phone, the wide one is unchanged', () => {
  const wide = getAdminStockChartGeometry();
  assert.deepEqual([wide.width, wide.plotLeft, wide.plotRight], [1040, 64, 1004]);
  assert.equal(wide.compact, false);

  const compact = getAdminStockChartGeometry(true);
  assert.equal(compact.compact, true);
  // Close to a phone's width (360-430px screens leave about 300-380px for the chart), so text keeps its size.
  assert.ok(compact.width >= 300 && compact.width <= 380);
  // Each of the eight groups gets room for its label ("AB+") and its value.
  assert.ok((compact.plotRight - compact.plotLeft) / 8 >= 32);
  assert.ok(compact.plotLeft >= 30 && compact.plotRight <= compact.width);
  assert.equal(ADMIN_STOCK_COMPACT_QUERY, '(max-width: 560px)');
});

test('the stock chart takes the proportions of the space it is drawn in, so it fits without scrolling', () => {
  // 793 × 208 px (a 1440 × 900 screen): 250 tall, so 250 × 793 / 208 ≈ 953 across, the plot keeping its 36-unit right margin.
  const desktop = getAdminStockChartGeometry(false, { width: 793, height: 208 });
  assert.deepEqual([desktop.width, desktop.height, desktop.plotLeft, desktop.plotRight], [953, 250, 64, 917]);
  assert.ok(Math.abs(desktop.width / desktop.height - 793 / 208) < 0.01);

  // A wide, short box spreads the groups out instead of stretching them.
  const wideShort = getAdminStockChartGeometry(false, { width: 1300, height: 200 });
  assert.equal(wideShort.width, 1625);

  // A box too narrow for its height keeps the smallest drawing that leaves the groups readable.
  const narrow = getAdminStockChartGeometry(false, { width: 300, height: 260 });
  assert.equal(narrow.width, ADMIN_STOCK_CHART_MIN_WIDTH.wide);
  assert.ok((narrow.plotRight - narrow.plotLeft) / 8 >= 60);
  const phone = getAdminStockChartGeometry(true, { width: 200, height: 230 });
  assert.equal(phone.width, ADMIN_STOCK_CHART_MIN_WIDTH.compact);
  assert.ok((phone.plotRight - phone.plotLeft) / 8 >= 32);

  // No size yet (before the first measurement): the fixed drawing.
  assert.equal(getAdminStockChartGeometry(false, { width: 0, height: 0 }).width, 1040);
});
