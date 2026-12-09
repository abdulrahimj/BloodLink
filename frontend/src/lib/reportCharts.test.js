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

test("a time to fill reads in minutes, hours or days, and says when there is none", async () => {
  const { formatHours } = await import("./reportCharts.js");
  assert.equal(formatHours(null), "No data");
  assert.equal(formatHours(0), "Under 1 min");
  assert.equal(formatHours(0.75), "45 min");
  assert.equal(formatHours(1), "1 hour");
  assert.equal(formatHours(5.46), "5.5 hours");
  assert.equal(formatHours(47.9), "47.9 hours");
  assert.equal(formatHours(60), "2.5 days");
});

test("bank shares are largest first, but each bank keeps its colour whichever is larger", async () => {
  const { bankShareParts } = await import("./reportCharts.js");
  const one = bankShareParts([{ label: "Makeni", count: 3 }, { label: "Holy Spirit", count: 9 }]);
  const two = bankShareParts([{ label: "Makeni", count: 9 }, { label: "Holy Spirit", count: 3 }]);
  assert.deepEqual(one.map((p) => p.label), ["Holy Spirit", "Makeni"]);
  assert.deepEqual(two.map((p) => p.label), ["Makeni", "Holy Spirit"]);
  assert.equal(one.find((p) => p.label === "Makeni").colour, two.find((p) => p.label === "Makeni").colour);
  assert.notEqual(one[0].colour, one[1].colour);
  assert.deepEqual(bankShareParts(null), []);
});

test("the costliest write-off reason is found, and there is none when nothing was written off", async () => {
  const { topWriteOffReason, writeOffReasonColour } = await import("./reportCharts.js");
  const report = { byReason: [{ reason: "EXPIRED", units: 4 }, { reason: "DAMAGED", units: 4 }, { reason: "OTHER", units: 1 }] };
  assert.equal(topWriteOffReason(report).reason, "EXPIRED");
  assert.equal(topWriteOffReason({ byReason: [{ reason: "EXPIRED", units: 0 }] }), null);
  assert.equal(writeOffReasonColour("EXPIRED"), REPORT_COLOURS.amber);
  assert.equal(writeOffReasonColour("SOMETHING"), REPORT_COLOURS.grey);
});

test("eligible donors are set against units asked for, group by group, with the thinnest cover found", async () => {
  const { donorsAgainstDemand, thinnestCover } = await import("./reportCharts.js");
  const rows = donorsAgainstDemand(
    { eligibleByBloodType: [{ label: "O+", count: 30 }, { label: "O-", count: 2 }, { label: "Unknown", count: 5 }] },
    { demandByBloodType: [{ bloodType: "O+", unitsRequested: 12 }, { bloodType: "O-", unitsRequested: 4 }, { bloodType: "A+", unitsRequested: 0 }] },
  );
  assert.deepEqual(rows, [
    { label: "O+", eligible: 30, requested: 12, cover: 2.5 },
    { label: "O-", eligible: 2, requested: 4, cover: 0.5 },
    { label: "A+", eligible: 0, requested: 0, cover: null },
  ]);
  assert.equal(thinnestCover(rows).label, "O-");
  assert.equal(thinnestCover([{ label: "A+", cover: null }]), null);
  assert.deepEqual(donorsAgainstDemand(null, null), []);
});
