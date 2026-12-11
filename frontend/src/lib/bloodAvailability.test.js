import test from "node:test";
import assert from "node:assert/strict";
import {
  availabilityRows, availabilityTotals, bankColour, changeText, dateTickIndexes, latestStockUpdate, largestTotal,
  stockStatus, changeAmount, expiringSoonCell, todayUtcIso, trendDate, groupChartLines, lineShades, lowestGroup, trendScale, trendSummary, trendTitle, unitsText, TOTAL_COLOUR,
} from "./bloodAvailability.js";

const banks = [{ id: "b1", name: "Holy Spirit Blood Bank" }, { id: "b2", name: "Makeni Regional Blood Bank" }];

test("rows list every group for every bank, zero-filled, with a citywide total judged by Business Rule 3", () => {
  const rows = availabilityRows(banks, [
    [{ bloodType: "O+", unitsAvailable: 30, status: "LOW", lastUpdated: "2026-12-01T10:00:00Z", expiringSoonUnits: 5, expiryDate: "2026-12-20" }],
    [{ bloodType: "O+", unitsAvailable: 12, status: "CRITICAL", lastUpdated: "2026-12-09T08:00:00Z", expiringSoonUnits: 2, expiryDate: "2026-12-14" }],
  ]);
  assert.equal(rows.length, 8);
  const oPos = rows.find((r) => r.group === "O+");
  assert.equal(oPos.totalUnits, 42);
  assert.equal(oPos.totalStatus, "SUFFICIENT");
  assert.deepEqual(oPos.banks.map((b) => [b.units, b.status]), [[30, "LOW"], [12, "CRITICAL"]]);
  const abNeg = rows.find((r) => r.group === "AB-");
  assert.deepEqual(abNeg.banks.map((b) => [b.units, b.status]), [[0, "CRITICAL"], [0, "CRITICAL"]]);
  assert.equal(oPos.expiringSoon, 7);
  assert.equal(oPos.earliestExpiry, "2026-12-14");
  assert.equal(abNeg.expiringSoon, 0);
  assert.equal(abNeg.earliestExpiry, null);
  assert.deepEqual(availabilityTotals(rows), { units: 42, critical: 7, low: 0, expiringSoon: 7 });
  assert.equal(largestTotal(rows), 42);
  assert.equal(latestStockUpdate([[{ lastUpdated: "2026-12-01T10:00:00Z" }], [{ lastUpdated: "2026-12-09T08:00:00Z" }]]),
    "2026-12-09T08:00:00Z");
  assert.equal(latestStockUpdate([[], []]), null);
});

test("statuses follow the thresholds at their edges", () => {
  assert.equal(stockStatus(14), "CRITICAL");
  assert.equal(stockStatus(15), "LOW");
  assert.equal(stockStatus(39), "LOW");
  assert.equal(stockStatus(40), "SUFFICIENT");
});

test("a bank keeps its colour by name whatever order the banks arrive in", () => {
  const names = ["Makeni Regional Blood Bank", "Holy Spirit Blood Bank"];
  assert.equal(bankColour("Holy Spirit Blood Bank", names), bankColour("Holy Spirit Blood Bank", [...names].reverse()));
  assert.notEqual(bankColour("Holy Spirit Blood Bank", names), bankColour("Makeni Regional Blood Bank", names));
});

test("the chart has a line across the eight groups for all banks first, in navy, then one per bank", () => {
  const rows = availabilityRows(banks, [
    [{ bloodType: "O+", unitsAvailable: 30, status: "LOW" }],
    [{ bloodType: "O+", unitsAvailable: 20, status: "LOW" }, { bloodType: "A+", unitsAvailable: 50, status: "SUFFICIENT" }],
  ]);
  const lines = groupChartLines(rows);
  assert.deepEqual(lines.map((l) => [l.key, l.colour === TOTAL_COLOUR]), [["total", true], ["b1", false], ["b2", false]]);
  assert.deepEqual(lines[0].values, [50, 0, 0, 0, 50, 0, 0, 0]);         // A+, A-, B+, B-, O+, O-, AB+, AB-
  assert.deepEqual(lines[0].statuses.slice(0, 2), ["SUFFICIENT", "CRITICAL"]);
  assert.deepEqual(lines[1].values.slice(0, 5), [0, 0, 0, 0, 30]);
  assert.equal(lines[2].statuses[4], "LOW");
  assert.deepEqual(groupChartLines([]), []);
  assert.equal(lowestGroup(rows).group, "A-");
  assert.equal(lowestGroup([]), null);
});

test("the scale ends on a round number and keeps the Low line in view for one group", () => {
  assert.deepEqual(trendScale(863), { max: 1000, ticks: [0, 250, 500, 750, 1000] });
  assert.deepEqual(trendScale(12, true), { max: 60, ticks: [0, 20, 40, 60] });
  assert.equal(trendScale(0).max > 0, true);
});

test("about six dates are labelled, always the first and today", () => {
  assert.deepEqual(dateTickIndexes(7), [0, 2, 4, 6]);
  const thirty = dateTickIndexes(30);
  assert.equal(thirty[0], 0);
  assert.equal(thirty.at(-1), 29);
  assert.ok(thirty.length <= 7);
  assert.deepEqual(dateTickIndexes(3), [0, 1, 2]);
});

test("the summary words the change since the first day and finds the lowest point", () => {
  const trend = { dates: ["2026-11-11", "2026-11-12", "2026-12-10"], total: [400, 380, 412] };
  const summary = trendSummary(trend);
  assert.deepEqual([summary.today, summary.delta, summary.percent, summary.lowest, summary.lowestDate],
    [412, 12, 3, 380, "2026-11-12"]);
  assert.equal(changeText(summary, "2026-11-11"), "▲ 12 units (+3%) since 11 Nov");
  assert.equal(changeText(trendSummary({ dates: ["2026-12-09", "2026-12-10"], total: [0, 0] }), "2026-12-09"),
    "No change since 9 Dec");
  assert.equal(changeText(trendSummary({ dates: ["2026-12-09", "2026-12-10"], total: [0, 1] }), "2026-12-09"),
    "▲ 1 unit since 9 Dec");
  assert.equal(changeAmount(trendSummary({ dates: ["a", "b"], total: [40, 20] })), "▼ 20 units (−50%)");
  assert.equal(changeAmount(trendSummary({ dates: ["a", "b"], total: [8, 863] })), "▲ 855 units");
  assert.equal(trendSummary({ dates: [], total: [] }), null);
});

test("dates, units and titles read naturally", () => {
  assert.equal(trendDate("2026-12-10"), "10 Dec");
  assert.equal(trendDate("2026-12-10", true), "Thu 10 Dec 2026");
  assert.equal(unitsText(1200), "1,200 units");
  assert.equal(trendTitle("O+"), "Usable O+ stock");
  assert.equal(trendTitle(""), "Usable stock, all blood groups");
});

test("the expiring-soon cell says how much and when the first goes, split by bank", () => {
  const row = { expiringSoon: 7, earliestExpiry: "2026-12-14", banks: [
    { bankName: "Holy Spirit Blood Bank", expiringSoon: 5 }, { bankName: "Makeni Regional Blood Bank", expiringSoon: 2 }] };
  assert.deepEqual(expiringSoonCell(row, "2026-12-10"), { units: 7, text: "7 units", when: "First on 14 Dec",
    breakdown: "Holy Spirit Blood Bank: 5 units, Makeni Regional Blood Bank: 2 units", urgent: true });
  assert.equal(expiringSoonCell({ ...row, earliestExpiry: "2026-12-10" }, "2026-12-10").when, "First today");
  assert.equal(expiringSoonCell({ ...row, earliestExpiry: "2026-12-11" }, "2026-12-10").when, "First tomorrow");
  assert.equal(expiringSoonCell({ ...row, earliestExpiry: "2026-12-30" }, "2026-12-10").urgent, false);
  assert.deepEqual(expiringSoonCell({ expiringSoon: 0, banks: [] }, "2026-12-10"), { units: 0, text: "None", when: null, breakdown: null });
  assert.equal(todayUtcIso(new Date("2026-12-10T23:30:00Z")), "2026-12-10");
});

test("each line gets the Donation Trend's raised look: a lighter start, a highlight and a shadow", () => {
  assert.deepEqual(lineShades("#1c3a5e"), { colour: "#1c3a5e", light: "#385F8A", highlight: "#7190B2", shadow: "#142B46" });
  assert.equal(lineShades(TOTAL_COLOUR).shadow, "#142B46");
  const other = lineShades("#0E9384");
  assert.match(other.light, /color-mix\(in srgb, #0E9384 \d+%, white\)/);
  assert.match(other.shadow, /color-mix\(in srgb, #0E9384 \d+%, black\)/);
});
