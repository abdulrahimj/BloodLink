import { test } from "node:test";
import assert from "node:assert/strict";

import {
  toIsoDay, defaultReportRange, validateReportRange, describeRange, formatRate,
  barPercent, maxCount, describeStockStatus, requestStatusLabel, urgencyLabel,
  isReportEmpty, countNoun, shareOf,
} from "./reports.js";

test("the default range is the last six calendar months, in UTC, like the server", () => {
  assert.deepEqual(defaultReportRange(new Date("2026-10-15T12:00:00Z")), { from: "2026-05-01", to: "2026-10-15" });
  // Crosses a year boundary.
  assert.deepEqual(defaultReportRange(new Date("2026-02-03T00:00:00Z")), { from: "2025-09-01", to: "2026-02-03" });
  // Late evening UTC is still that UTC day.
  assert.equal(toIsoDay(new Date("2026-10-15T23:59:59Z")), "2026-10-15");
});

test("a range must have both ends, run forwards and span at most five years", () => {
  assert.equal(validateReportRange({ from: "2026-01-01", to: "2026-06-30" }), null);
  assert.equal(validateReportRange({ from: "2026-06-30", to: "2026-06-30" }), null);   // one day
  assert.equal(validateReportRange({ from: "", to: "2026-06-30" }).field, "from");
  assert.equal(validateReportRange({ from: "2026-01-01", to: "" }).field, "to");
  assert.equal(validateReportRange({ from: "2026-07-01", to: "2026-06-30" }).field, "from");
  assert.equal(validateReportRange({ from: "2020-01-01", to: "2025-01-01" }), null);   // exactly five years
  assert.equal(validateReportRange({ from: "2020-01-01", to: "2025-01-02" }).field, "to");
});

test("a rate with nothing decided reads No data, never 0% or NaN", () => {
  assert.equal(formatRate(null), "No data");
  assert.equal(formatRate(undefined), "No data");
  assert.equal(formatRate(NaN), "No data");
  assert.equal(formatRate(0), "0.0%");
  assert.equal(formatRate(0.75), "75.0%");
  assert.equal(formatRate(2 / 3), "66.7%");
  assert.equal(formatRate(1), "100.0%");
});

test("bars are sized against the largest value and an all-zero chart draws nothing", () => {
  assert.equal(barPercent(5, 10), 50);
  assert.equal(barPercent(10, 10), 100);
  assert.equal(barPercent(0, 10), 0);
  assert.equal(barPercent(0, 0), 0);
  assert.equal(barPercent(3, 0), 0);
  assert.equal(maxCount([{ count: 2 }, { count: 9 }, { count: 4 }]), 9);
  assert.equal(maxCount([]), 0);
  assert.equal(maxCount([{ units: 7 }], "units"), 7);
});

test("statuses and urgencies are worded as the rest of the app words them", () => {
  assert.deepEqual(describeStockStatus("CRITICAL"), { label: "Critical", tone: "critical" });
  assert.deepEqual(describeStockStatus("LOW"), { label: "Low", tone: "low" });
  assert.deepEqual(describeStockStatus("SUFFICIENT"), { label: "Sufficient", tone: "sufficient" });
  assert.equal(requestStatusLabel("PARTIALLY_FULFILLED"), "Partly filled");
  assert.equal(requestStatusLabel("CANCELLED"), "Cancelled");
  assert.equal(urgencyLabel("EMERGENCY"), "Emergency");
});

test("a section is empty when it has nothing to count", () => {
  assert.equal(isReportEmpty("requests", { total: 0 }), true);
  assert.equal(isReportEmpty("requests", { total: 3 }), false);
  assert.equal(isReportEmpty("donations", { total: 0 }), true);
  assert.equal(isReportEmpty("donors", { total: 0 }), true);
  assert.equal(isReportEmpty("stock", { banks: [], totalUnits: 0 }), true);
  // A bank with no stock at all is news, not "no data".
  assert.equal(isReportEmpty("stock", { banks: [{ bankName: "New Bank" }], totalUnits: 0 }), false);
  assert.equal(isReportEmpty("requests", null), true);
});

test("small wording helpers", () => {
  assert.equal(countNoun(1, "donor"), "1 donor");
  assert.equal(countNoun(1234, "unit"), "1,234 units");
  assert.equal(countNoun(0, "request"), "0 requests");
  assert.equal(shareOf(1, 4), "25%");
  assert.equal(shareOf(0, 0), "—");
  assert.equal(describeRange({ from: "2026-05-01", to: "2026-10-15" }), "1 May 2026 – 15 October 2026");
});

// ---------- period shortcuts and comparison ----------

import {
  REPORT_PRESETS, rangeForPreset, presetForRange, previousRange, formatRangeShort, describeChange,
  describePointsChange, unitsSupplied,
} from "./reports.js";

const NOW = new Date("2026-12-09T15:00:00Z");

test("each shortcut stands for dates ending today, in whole calendar months where it says months", () => {
  assert.deepEqual(rangeForPreset("30d", NOW), { from: "2026-11-10", to: "2026-12-09" });
  assert.deepEqual(rangeForPreset("3m", NOW), { from: "2026-10-01", to: "2026-12-09" });
  assert.deepEqual(rangeForPreset("6m", NOW), defaultReportRange(NOW));
  assert.deepEqual(rangeForPreset("12m", NOW), { from: "2026-01-01", to: "2026-12-09" });
  assert.deepEqual(rangeForPreset("ytd", NOW), { from: "2026-01-01", to: "2026-12-09" });
  assert.equal(rangeForPreset("custom", NOW), null);
  assert.equal(REPORT_PRESETS.at(-1).id, "custom");
});

test("a range is recognised as the first shortcut it matches, or custom", () => {
  assert.equal(presetForRange(defaultReportRange(NOW), NOW), "6m");
  assert.equal(presetForRange({ from: "2026-11-10", to: "2026-12-09" }, NOW), "30d");
  assert.equal(presetForRange({ from: "2026-02-03", to: "2026-03-04" }, NOW), "custom");
});

test("the previous period has the same number of days and ends the day before", () => {
  assert.deepEqual(previousRange({ from: "2026-11-10", to: "2026-12-09" }), { from: "2026-10-11", to: "2026-11-09" });
  assert.deepEqual(previousRange({ from: "2026-03-01", to: "2026-03-01" }), { from: "2026-02-28", to: "2026-02-28" });
  // Across a year end and a leap day.
  assert.deepEqual(previousRange({ from: "2024-03-01", to: "2024-03-31" }), { from: "2024-01-30", to: "2024-02-29" });
});

test("a range is written as briefly as reads clearly", () => {
  assert.equal(formatRangeShort({ from: "2026-07-01", to: "2026-12-09" }), "1 Jul – 9 Dec 2026");
  assert.equal(formatRangeShort({ from: "2026-12-01", to: "2026-12-09" }), "1 – 9 Dec 2026");
  assert.equal(formatRangeShort({ from: "2025-11-12", to: "2026-12-09" }), "12 Nov 2025 – 9 Dec 2026");
  assert.equal(formatRangeShort({ from: "2026-12-09", to: "2026-12-09" }), "9 Dec 2026");
});

test("a change is a whole percentage, with no infinite percent when the previous period had none", () => {
  assert.deepEqual(describeChange(118, 100), { direction: "up", text: "18%" });
  assert.deepEqual(describeChange(93, 100), { direction: "down", text: "7%" });
  assert.deepEqual(describeChange(100, 100), { direction: "flat", text: "No change" });
  assert.deepEqual(describeChange(5, 0), { direction: "up", text: "Up from 0" });
  assert.deepEqual(describeChange(0, 0), { direction: "flat", text: "No change" });
  assert.equal(describeChange(5, null), null);
});

test("a rate's change is in percentage points, and none when either period has no rate", () => {
  assert.deepEqual(describePointsChange(0.80, 0.758), { direction: "up", text: "4.2 pts" });
  assert.deepEqual(describePointsChange(0.5, 0.75), { direction: "down", text: "25.0 pts" });
  assert.deepEqual(describePointsChange(0.5, 0.5), { direction: "flat", text: "No change" });
  assert.equal(describePointsChange(0.5, null), null);
  assert.equal(describePointsChange(null, 0.5), null);
});

test("units supplied are the units contributed, summed over blood groups", () => {
  assert.equal(unitsSupplied({ byBloodType: [{ label: "O+", count: 4 }, { label: "A-", count: 3 }] }), 7);
  assert.equal(unitsSupplied(null), null);
});

test("a write-off report with nothing written off is empty", () => {
  assert.equal(isReportEmpty("write-offs", { totalUnits: 0 }), true);
  assert.equal(isReportEmpty("write-offs", { totalUnits: 3 }), false);
});
