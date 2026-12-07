import assert from 'node:assert/strict';
import test from 'node:test';

import { getAdminStockAlertCards, getAlertCardSummaryColour, getVisibleCriticalGroups } from './adminStockAlerts.js';
import { getAdminStockPanelView } from './adminStockPanel.js';

const sampleAlerts = {
  expiringSoon: { units: 17, batches: 2, bloodBanks: 2, windowDays: 28 },
  expired: { units: 9, batches: 1, bloodBanks: 1 },
  criticalGroups: { count: 2, bloodGroups: ['B-', 'O-'], totalUnits: 22, criticalBelow: 15 },
};

test('stock alert model builds the three dashboard cards from sample data', () => {
  const view = getAdminStockAlertCards({ alerts: sampleAlerts });

  assert.equal(view.state, 'ready');
  assert.deepEqual(view.cards.map((card) => card.title), ['Critical Groups', 'Expiring Soon', 'Expired Units']);
  assert.deepEqual(view.cards.map((card) => card.value), [2, 17, 9]);
  assert.deepEqual(view.cards[0].groupNames, ['B-', 'O-']);
  assert.equal(view.cards[0].subtitle, 'Below 15 units each');
  assert.equal(view.cards[1].subtitle, '2 batches · 2 banks');
  assert.equal(view.cards[1].note, 'within 28 days');
  assert.equal(view.cards[2].note, 'Awaiting write-off');
  assert.equal(view.cards[2].tooltip, 'Waiting to be written off by bank staff');
});

test('critical group pills show the first few groups and a remaining count', () => {
  assert.deepEqual(getVisibleCriticalGroups(['A+', 'A-', 'B+', 'B-', 'O-']), {
    visible: ['A+', 'A-', 'B+'],
    remaining: 2,
  });
});

test('zero-valued stock alerts use calm all-clear states', () => {
  const view = getAdminStockAlertCards({
    alerts: {
      expiringSoon: { units: 0, batches: 0, bloodBanks: 0, windowDays: 28 },
      expired: { units: 0, batches: 0, bloodBanks: 0 },
      criticalGroups: { count: 0, bloodGroups: [], totalUnits: 0, criticalBelow: 15 },
    },
  });

  assert.deepEqual(view.cards.map((card) => [card.state, card.emptyMessage]), [
    ['clear', 'None right now'], ['clear', 'None right now'], ['clear', 'None right now'],
  ]);
  assert.deepEqual(view.cards.map((card) => card.displayIcon), ['check', 'check', 'check']);
});

test('failed alerts expose Retry without preventing other cards or stock data from rendering', () => {
  const view = getAdminStockAlertCards({ alerts: sampleAlerts, error: 'network failure' });
  const stock = getAdminStockPanelView({
    stock: { totalUsableUnits: 18, groups: [{ bloodType: 'A+', units: 18, status: 'LOW' }] },
  });

  assert.deepEqual(view.cards.map((card) => [card.state, card.retryLabel]), [
    ['error', 'Retry'], ['error', 'Retry'], ['error', 'Retry'],
  ]);
  assert.equal(stock.state, 'chart');
});

test('a missing alert object affects only its own card', () => {
  const view = getAdminStockAlertCards({ alerts: { ...sampleAlerts, expired: null } });

  assert.deepEqual(view.cards.map((card) => card.state), ['active', 'active', 'error']);
  assert.equal(view.state, 'partial');
});

test('stock alert cards expose a loading skeleton state', () => {
  const view = getAdminStockAlertCards({ loading: true });

  assert.equal(view.state, 'loading');
  assert.deepEqual(view.cards.map((card) => card.state), ['loading', 'loading', 'loading']);
});

test('alert cards take their summary colour from their kind, and green when all clear', () => {
  const active = getAdminStockAlertCards({ alerts: sampleAlerts }).cards;
  assert.deepEqual(active.map(getAlertCardSummaryColour), ['red', 'amber', 'wine']);

  const clear = getAdminStockAlertCards({
    alerts: {
      expiringSoon: { units: 0, batches: 0, bloodBanks: 0, windowDays: 28 },
      expired: { units: 0, batches: 0, bloodBanks: 0 },
      criticalGroups: { count: 0, bloodGroups: [], totalUnits: 0, criticalBelow: 15 },
    },
  }).cards;
  assert.deepEqual(clear.map(getAlertCardSummaryColour), ['green', 'green', 'green']);

  // Loading and error keep the card's own colour.
  assert.deepEqual(getAdminStockAlertCards({ loading: true }).cards.map(getAlertCardSummaryColour), ['red', 'amber', 'wine']);
});
