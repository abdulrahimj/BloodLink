import { test } from "node:test";
import assert from "node:assert/strict";

import {
  attentionItems, bankDashboardCards, bankOutcomeSlices, bankStockView, donationsThisMonthNote, unitsIssuedThisMonthNote, flowFoot,
  FLOW_SERIES, monthColumns, nextVisitText, shortDate, stockAlertCards, writtenOffCard,
  labelledTrendPoints, namesTrendMonth, trendPoints, trendScale,
} from "./bankDashboard.js";

const month = (key, label, values = {}) => ({
  month: key, label, donations: 0, unitsIn: 0, unitsSupplied: 0, unitsWrittenOff: 0, ...values,
});

const overview = {
  today: "2026-12-10",
  criticalBelow: 15,
  lowBelow: 40,
  cards: {
    usableUnits: 1234, expiringSoonUnits: 20, openRequests: 3, openEmergencies: 2, unitsStillNeeded: 9,
    donationsThisMonth: 12, donationsLastMonth: 9, donationsTotal: 1480, unitsIssuedTotal: 2310, unitsIssuedThisMonth: 37, upcomingVisits: 5, visitsToday: 3,
    nextVisitDate: "2026-12-11", nextVisitTimeOfDay: "AFTERNOON", registeredDonors: 40, eligibleDonors: 31,
  },
  stock: [
    { bloodType: "O+", units: 45, status: "SUFFICIENT" },
    { bloodType: "O-", units: 4, status: "CRITICAL" },
    { bloodType: "A-", units: 0, status: "CRITICAL" },
    { bloodType: "B-", units: 2, status: "CRITICAL" },
    { bloodType: "A+", units: 30, status: "LOW" },
  ],
  alerts: {
    windowDays: 28,
    expiringSoon: { units: 20, batches: 1, bloodGroups: 1, earliestExpiry: "2026-12-20" },
    expired: { units: 5, batches: 2, bloodGroups: 1, earliestExpiry: "2026-12-07" },
  },
  attention: {
    oldestEmergency: { reference: "3F2A9C1B", hospitalName: "Holy Spirit Hospital", bloodType: "O-", urgencyLevel: "EMERGENCY",
      unitsOutstanding: 3, createdAt: "2026-12-08T10:00:00Z" },
    oldestOpen: null,
  },
};

test("shortDate and nextVisitText read the server's dates in UTC", () => {
  assert.equal(shortDate("2026-12-12"), "Sat 12 Dec");
  assert.equal(nextVisitText("2026-12-11", "AFTERNOON", "2026-12-10"), "tomorrow afternoon");
  assert.equal(nextVisitText("2026-12-15", "MORNING", "2026-12-10"), "Tue 15 Dec");
  assert.equal(nextVisitText(null, "MORNING", "2026-12-10"), null);
});

test("unitsIssuedThisMonthNote gives this month's units, singular or plural, or says there are none yet", () => {
  assert.equal(unitsIssuedThisMonthNote(37), "37 units this month");
  assert.equal(unitsIssuedThisMonthNote(1), "1 unit this month");
  assert.equal(unitsIssuedThisMonthNote(1200), "1,200 units this month");
  assert.equal(unitsIssuedThisMonthNote(0), "None this month yet");
  assert.equal(unitsIssuedThisMonthNote(undefined), "None this month yet");
});

test("donationsThisMonthNote gives this month's donations, or says there are none yet", () => {
  assert.equal(donationsThisMonthNote(12), "12 this month");
  assert.equal(donationsThisMonthNote(1200), "1,200 this month");
  assert.equal(donationsThisMonthNote(0), "None this month yet");
  assert.equal(donationsThisMonthNote(undefined), "None this month yet");
});

test("the six cards carry the figures and their notes", () => {
  const cards = bankDashboardCards(overview);
  assert.deepEqual(cards.map((card) => card.key), ["units", "requests", "issued", "donations", "visits", "donors"]);
  // Five colours for six cards: red twice, at the two ends, so a colour never sits beside itself.
  assert.deepEqual(cards.map((card) => card.tone), ["red", "amber", "navy", "green", "wine", "red"]);
  assert.equal(cards[0].figure, "1,234");
  assert.equal(cards[0].note, "20 expiring soon");
  assert.equal(cards[1].label, "Hospital Requests");
  assert.equal(cards[1].note, "2 emergencies · 9 units");
  assert.equal(cards[2].figure, "2,310");
  assert.equal(cards[2].label, "Total Units Issued");
  assert.equal(cards[2].note, "37 units this month");
  assert.equal(cards[3].figure, "1,480");
  assert.equal(cards[3].label, "Total Donations");
  assert.equal(cards[3].note, "12 this month");
  assert.equal(cards[4].note, "3 today · next tomorrow");
  assert.equal(cards[5].note, "31 can donate today");
});

test("quiet cards say so rather than showing zeros alone", () => {
  const cards = bankDashboardCards({ today: "2026-12-10", cards: { openRequests: 0, upcomingVisits: 0, visitsToday: 0,
    registeredDonors: 0, expiringSoonUnits: 0 } });
  assert.equal(cards[0].note, "None expiring soon");
  assert.equal(cards[1].note, "None waiting");
  assert.equal(cards[2].figure, "0");
  assert.equal(cards[2].note, "None this month yet");
  assert.equal(cards[4].note, "None booked");
  assert.equal(cards[5].note, "None have given here yet");
  const one = bankDashboardCards({ today: "2026-12-10", cards: { openRequests: 1, openEmergencies: 1, unitsStillNeeded: 1,
    visitsToday: 0, nextVisitDate: "2026-12-20", nextVisitTimeOfDay: "MORNING" } });
  assert.equal(one[1].note, "1 emergency · 1 unit");
  assert.equal(one[4].note, "Next: Sun 20 Dec");
  const calmRequests = bankDashboardCards({ cards: { openRequests: 2, openEmergencies: 0, unitsStillNeeded: 6 } });
  assert.equal(calmRequests[1].note, "6 units still needed");
});

test("bankStockView maps Sufficient to the shared columns' Healthy and keeps the guides", () => {
  const view = bankStockView(overview);
  assert.equal(view.total, 81);
  assert.deepEqual(view.counts, { critical: 3, low: 1, healthy: 1 });
  assert.equal(view.columns[0].status, "HEALTHY");
  assert.equal(view.columns[0].statusLabel, "Healthy");
  assert.equal(view.top, 50);
});

test("stock alert cards report each alert and turn green when clear", () => {
  const alerts = stockAlertCards(overview);
  // Expired units are a task in "Needs attention", so they are not repeated among the alerts.
  assert.deepEqual(alerts.map((card) => card.key), ["critical", "expiring", "writtenOff"]);
  const [critical, expiring, writtenOff] = alerts;
  assert.equal(critical.value, "3");
  assert.equal(critical.detail, "O-, A-, B- under 15 units");
  assert.equal(critical.note, "");
  assert.equal(expiring.tone, "amber");
  assert.equal(expiring.detail, "1 batch within 28 days");
  assert.equal(expiring.note, "First: Sun 20 Dec");
  assert.equal(writtenOff.tone, "green");
  assert.equal(writtenOff.detail, "Nothing written off this month");

  const clear = stockAlertCards({ stock: [], alerts: { windowDays: 28, expiringSoon: { units: 0 }, expired: { units: 0 } } });
  assert.deepEqual(clear.map((card) => card.tone), ["green", "green", "green"]);
  assert.equal(clear[1].detail, "Nothing expires within 28 days");
});

test("the Written Off card reads this month and last month from the monthly figures", () => {
  const byMonth = [month("2026-10", "Oct", { unitsWrittenOff: 4 }), month("2026-11", "Nov", { unitsWrittenOff: 6 }),
    month("2026-12", "Dec", { unitsWrittenOff: 3 })];
  const card = writtenOffCard({ today: "2026-12-10", byMonth });
  assert.equal(card.tone, "navy");
  assert.equal(card.value, "3");
  assert.equal(card.detail, "This month · 6 last month");
  assert.equal(card.note, "");

  const none = writtenOffCard({ today: "2026-12-10", byMonth: [month("2026-11", "Nov", { unitsWrittenOff: 1 }), month("2026-12", "Dec")] });
  assert.deepEqual([none.tone, none.value, none.detail, none.note], ["green", "0", "None this month · 1 last month", ""]);
  assert.equal(writtenOffCard({}).detail, "Nothing written off this month");
});

test("attention items name the emergency, today's visits and expired stock", () => {
  const items = attentionItems(overview, new Date("2026-12-10T10:00:00Z"));
  assert.deepEqual(items.map((item) => item.key), ["emergency", "visits", "expired"]);
  assert.equal(items[0].text, "#3F2A9C1B · O- · 3 units needed");
  assert.equal(items[0].meta, "Holy Spirit Hospital · waiting 2 days");
  assert.equal(items[1].text, "3 donors booked to give today");
  assert.equal(items[2].text, "5 units in 2 batches to write off");
  assert.ok(items.every((item) => !item.calm));

  const calm = attentionItems({ cards: { openRequests: 0, visitsToday: 0, upcomingVisits: 2 }, alerts: { expired: { units: 0 } } });
  assert.ok(calm.every((item) => item.calm));
  assert.equal(calm[0].meta, "No open requests");
  assert.equal(calm[1].meta, "2 visits coming up");
});

test("monthColumns scales every series to the busiest month and totals each", () => {
  const rows = [month("2026-11", "Nov 2026", { unitsIn: 10, unitsSupplied: 4, unitsWrittenOff: 1 }),
    month("2026-12", "Dec 2026", { unitsIn: 20, unitsSupplied: 2 })];
  const view = monthColumns(rows, FLOW_SERIES);
  assert.equal(view.top, 20);
  assert.deepEqual(view.totals.map((total) => total.total), [30, 7]);
  assert.equal(view.months[0].label, "Nov");
  assert.deepEqual(view.months[0].bars.map((bar) => bar.value), [10, 5]);
  assert.equal(view.months[1].bars[0].height, 1);
  assert.equal(monthColumns([], FLOW_SERIES).top, 1);
  assert.equal(flowFoot(rows), "Out: 6 supplied · 1 written off");
});

test("bankOutcomeSlices keeps every answer in the legend and shares only those with requests", () => {
  const view = bankOutcomeSlices({ suppliedInFull: 3, suppliedInPart: 1, declined: 0 });
  assert.equal(view.total, 4);
  assert.equal(view.legend.length, 3);
  assert.deepEqual(view.slices.map((slice) => slice.percent), ["75%", "25%"]);
  assert.equal(bankOutcomeSlices(null).total, 0);
});

test("the trend line's axis ends on a round number in four equal steps", () => {
  assert.deepEqual(trendScale(151), { max: 200, ticks: [0, 50, 100, 150, 200] });
  assert.deepEqual(trendScale(98), { max: 100, ticks: [0, 25, 50, 75, 100] });
  assert.deepEqual(trendScale(36), { max: 40, ticks: [0, 10, 20, 30, 40] });
  assert.deepEqual(trendScale(0), { max: 4, ticks: [0, 1, 2, 3, 4] });
  assert.deepEqual(trendScale(undefined), { max: 4, ticks: [0, 1, 2, 3, 4] });
});

test("the trend line's points are spread evenly across the plot and scaled to the axis", () => {
  const pad = { top: 10, right: 10, bottom: 10, left: 10 };
  const { step, baseY, points } = trendPoints([0, 50, 100], 220, 120, 100, pad);
  assert.equal(step, 100);
  assert.equal(baseY, 110);
  assert.deepEqual(points.map((p) => [p.x, p.y]), [[10, 110], [110, 60], [210, 10]]);
});

test("a compact trend line labels only the highest and the latest month", () => {
  const values = [5, 9, 3, 9, 4];
  assert.deepEqual(labelledTrendPoints(values, false), [0, 1, 2, 3, 4]);
  assert.deepEqual(labelledTrendPoints(values, true), [1, 4]);
  assert.deepEqual(labelledTrendPoints([1, 2, 7], true), [2]);
  assert.deepEqual(labelledTrendPoints([], true), []);
  assert.equal(namesTrendMonth(1, false), true);
  assert.deepEqual([0, 1, 2, 3].map((i) => namesTrendMonth(i, true)), [true, false, true, false]);
});
