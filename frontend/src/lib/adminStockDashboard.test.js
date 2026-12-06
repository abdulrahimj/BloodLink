import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  root: fileURLToPath(new URL('../..', import.meta.url)),
  plugins: [react()],
  server: { middlewareMode: true },
  appType: 'custom',
});

const { AdminStockPanelView } = await vite.ssrLoadModule('/src/components/AdminStockPanel.jsx');
const { AdminStockAlertsView } = await vite.ssrLoadModule('/src/components/AdminStockAlerts.jsx');

test.after(() => vite.close());

const stock = {
  totalUsableUnits: 244,
  criticalGroups: 2,
  lowGroups: 3,
  healthyGroups: 3,
  criticalBelow: 15,
  lowBelow: 40,
  groups: [
    { bloodType: 'A+', units: 80, status: 'HEALTHY' },
    { bloodType: 'A-', units: 11, status: 'CRITICAL' },
    { bloodType: 'B+', units: 58, status: 'HEALTHY' },
    { bloodType: 'B-', units: 12, status: 'CRITICAL' },
    { bloodType: 'O+', units: 19, status: 'LOW' },
    { bloodType: 'O-', units: 42, status: 'HEALTHY' },
    { bloodType: 'AB+', units: 37, status: 'LOW' },
    { bloodType: 'AB-', units: 42, status: 'HEALTHY' },
  ],
};

const alerts = {
  expiringSoon: { units: 17, batches: 2, bloodBanks: 2, windowDays: 28 },
  expired: { units: 9, batches: 1, bloodBanks: 1 },
  criticalGroups: { count: 5, bloodGroups: ['A-', 'B-', 'O-', 'AB+', 'AB-'], totalUnits: 22, criticalBelow: 15 },
};

function renderDashboard({ stockError = null, alertsError = null, alertData = alerts } = {}) {
  const alertPanel = React.createElement(AdminStockAlertsView, {
    alerts: alertData,
    error: alertsError,
    onRetry: () => {},
    onViewReports: () => {},
  });
  return renderToStaticMarkup(React.createElement(AdminStockPanelView, {
    stock,
    error: stockError,
  }, alertPanel));
}

test('three alert cards render in order inside the right-hand stock layout column', () => {
  const html = renderDashboard();
  const layoutStart = html.indexOf('class="ad-stock-layout"');
  const chartStart = html.indexOf('class="ad-stock-chart-area"', layoutStart);
  const alertsStart = html.indexOf('<aside class="ad-stock-alerts"', chartStart);
  const titles = ['Critical Groups', 'Expiring Soon', 'Expired Units'];
  const titlePositions = titles.map((title) => html.indexOf(title, alertsStart));

  assert.ok(layoutStart >= 0 && chartStart > layoutStart && alertsStart > chartStart);
  assert.ok(titlePositions.every((position, index) => position >= alertsStart && (index === 0 || position > titlePositions[index - 1])));
  const firstCardStart = html.indexOf('class="ad-stock-alert-card', alertsStart);
  const firstIconStart = html.indexOf('class="ad-stock-alert-icon', firstCardStart);
  const firstCopyStart = html.indexOf('class="ad-stock-alert-copy', firstCardStart);
  assert.ok(firstIconStart > firstCardStart && firstCopyStart > firstIconStart);
  assert.match(html, /class="ad-stock-area"/);
  assert.match(html, /class="ad-stock-line"/);
  assert.equal((html.match(/class="ad-stock-point ad-stock-point--/g) ?? []).length, 8);
  assert.equal((html.match(/ad-stock-bar-face/g) ?? []).length, 0);
  assert.equal((html.match(/class="ad-stock-point ad-stock-point--critical"/g) ?? []).length, 2);
  assert.equal((html.match(/class="ad-stock-point ad-stock-point--low"/g) ?? []).length, 2);
  assert.equal((html.match(/class="ad-stock-point ad-stock-point--healthy"/g) ?? []).length, 4);
  assert.match(html, /x="978"[^>]*text-anchor="end"[^>]*ad-stock-guide-label/);
  assert.equal((html.match(/class="ad-stock-group-label"/g) ?? []).length, 8);
  assert.match(html, /2 batches · 2 banks/);
  assert.match(html, /within 28 days/);
  assert.match(html, /Awaiting write-off/);
  assert.match(html, />\+2 more</);
  assert.match(html, /title="Waiting to be written off by bank staff"/);
});

test('clear cards show a green check and calm detail, while report cards are keyboard focusable', () => {
  const clearAlerts = {
    expiringSoon: { units: 0, batches: 0, bloodBanks: 0, windowDays: 28 },
    expired: { units: 0, batches: 0, bloodBanks: 0 },
    criticalGroups: { count: 0, bloodGroups: [], totalUnits: 0, criticalBelow: 15 },
  };
  const clearHtml = renderDashboard({ alertData: clearAlerts });
  const activeHtml = renderDashboard();

  assert.equal((clearHtml.match(/ad-stock-alert-icon--clear/g) ?? []).length, 3);
  assert.equal((clearHtml.match(/None right now/g) ?? []).length, 3);
  assert.match(clearHtml, /d="m5 12 4 4L19 6"/);
  assert.equal((activeHtml.match(/class="ad-stock-alert-link"/g) ?? []).length, 3);
  assert.match(activeHtml, /aria-label="View Critical Groups in Reports"/);
  assert.match(activeHtml, /ad-stock-alert-chevron/);
});

test('an alerts failure leaves the stock chart usable, and a stock failure leaves alerts visible', () => {
  const alertsFailed = renderDashboard({ alertsError: 'network failure' });
  const stockFailed = renderDashboard({ stockError: 'network failure' });

  assert.match(alertsFailed, /class="ad-stock-chart"/);
  assert.match(alertsFailed, /Could not load this stock alert\./);
  assert.match(alertsFailed, />Retry</);
  assert.match(stockFailed, /Could not load current blood stock\./);
  assert.match(stockFailed, /<aside class="ad-stock-alerts"/);
  assert.match(stockFailed, /Critical Groups/);
});