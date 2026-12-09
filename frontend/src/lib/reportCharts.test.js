import test from "node:test";
import assert from "node:assert/strict";
import {
  REPORT_COLOURS, requestOutcomeSegments, withShares, niceTicks, formatTick, inkOn, labelStep, monthOnly,
  stockGridRows, describeStockCell,
} from "./reportCharts.js";

test("request outcomes come in a fixed order with fixed colours, whatever order the server sends", () => {
  const parts = requestOutcomeSegments([
    { label: "CANCELLED", count: 1 }, { label: "FULFILLED", count: 6 }, { label: "PENDING", count: 2 },
  ]);
  assert.deepEqual(parts.map((p) => [p.key, p.label, p.value]), [
    ["FULFILLED", "Fulfilled", 6], ["PARTIALLY_FULFILLED", "Partly filled", 0], ["PENDING", "Pending", 2],
    ["REJECTED", "Rejected", 0], ["CANCELLED", "Cancelled", 1],
  ]);
  assert.equal(parts[0].colour, REPORT_COLOURS.green);
  assert.equal(parts[3].colour, REPORT_COLOURS.red);
});

test("shares drop empty parts and always add up to exactly 100%", () => {
  const parts = withShares([
    { key: "a", value: 1 }, { key: "b", value: 1 }, { key: "c", value: 1 }, { key: "d", value: 0 },
  ]);
  assert.deepEqual(parts.map((p) => p.key), ["a", "b", "c"]);
  assert.deepEqual(parts.map((p) => p.percent), ["34%", "33%", "33%"]);
  assert.equal(parts.reduce((sum, p) => sum + parseInt(p.percent, 10), 0), 100);
  assert.deepEqual(withShares([{ key: "a", value: 0 }]), []);
});

test("axis ticks are whole, clean steps from zero that reach the largest value", () => {
  assert.deepEqual(niceTicks(0), [0, 1]);
  assert.deepEqual(niceTicks(3), [0, 1, 2, 3]);
  assert.deepEqual(niceTicks(42), [0, 20, 40, 60]);
  assert.deepEqual(niceTicks(150), [0, 50, 100, 150]);
  assert.deepEqual(niceTicks(1234), [0, 500, 1000, 1500]);
  for (const max of [1, 7, 19, 99, 101, 999, 12345]) {
    const ticks = niceTicks(max);
    assert.ok(ticks.at(-1) >= max, `top tick reaches ${max}`);
    assert.ok(ticks.every(Number.isInteger), `whole ticks for ${max}`);
  }
});

test("axis labels are in full below 10,000 and compact above", () => {
  assert.equal(formatTick(0), "0");
  assert.equal(formatTick(2500), "2,500");
  assert.equal(formatTick(12000), "12K");
  assert.equal(formatTick(12500), "12.5K");
  assert.equal(formatTick(1500000), "1.5M");
});

test("labels inside a fill are white on dark colours and near-black on pale ones", () => {
  assert.equal(inkOn(REPORT_COLOURS.green), "#FFFFFF");
  assert.equal(inkOn(REPORT_COLOURS.blue), "#FFFFFF");
  assert.equal(inkOn(REPORT_COLOURS.red), "#FFFFFF");
  assert.equal(inkOn(REPORT_COLOURS.amber), "#101828");
  assert.equal(inkOn(REPORT_COLOURS.grey), "#101828");
});

test("x-axis labels thin out when the chart is narrow", () => {
  assert.equal(labelStep(6, 600), 1);
  assert.equal(labelStep(12, 300), 3);
  assert.equal(labelStep(1, 300), 1);
  assert.equal(monthOnly("Oct 2026"), "Oct");
});

test("the stock grid lists each bank, then an all-banks row citywide but not for one bank's own report", () => {
  const stock = {
    totalUnits: 30,
    groups: [{ bloodType: "O+", units: 30, status: "LOW" }],
    banks: [
      { bankName: "A Bank", totalUnits: 10, groups: [{ bloodType: "O+", units: 10, status: "CRITICAL" }] },
      { bankName: "B Bank", totalUnits: 20, groups: [{ bloodType: "O+", units: 20, status: "LOW" }] },
    ],
  };
  const rows = stockGridRows(stock, false);
  assert.deepEqual(rows.map((r) => [r.name, r.total, r.isTotal]), [["A Bank", 10, false], ["B Bank", 20, false], ["All blood banks", 30, true]]);
  assert.equal(rows[2].cells, stock.groups);
  assert.equal(stockGridRows({ ...stock, banks: [stock.banks[0]] }, true).length, 1);
  assert.equal(describeStockCell("A Bank", { bloodType: "O+", units: 1, status: "CRITICAL" }), "A Bank, O+: 1 unit, Critical");
});
