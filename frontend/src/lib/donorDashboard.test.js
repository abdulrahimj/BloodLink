import { test } from "node:test";
import assert from "node:assert/strict";

import {
  appealAnswer, appealColumns, appealTally, bankShares, bloodGroupGiving, daysBetween, describeGroupNeed, describeRecovery,
  describeRecoveryText, describeTrend, formatDay, formatMonthYear, latestAppeal, milestoneSegments, milestoneSummary,
  monthlyDonationSeries, nextDonationCard, RED_CELL_RECIPIENTS, recoveryBands, unitsSummary,
} from "./donorDashboard.js";

test("days are counted in UTC whole days", () => {
  assert.equal(daysBetween("2026-12-01", "2026-12-09"), 8);
  assert.equal(daysBetween("2026-12-09", "2026-12-01"), -8);
  assert.equal(daysBetween("2026-02-28", "2026-03-01"), 1);
  assert.equal(formatDay("2027-01-12"), "12 Jan 2027");
  assert.equal(formatDay(null), "");
  assert.equal(formatMonthYear("2025-02-03"), "February 2025");
});

test("the trend covers twelve months ending this month, oldest first, with empty months as zero", () => {
  const series = monthlyDonationSeries([
    { donationDate: "2026-12-02", unitsDonated: 1 },
    { donationDate: "2026-08-15", unitsDonated: 2 },
    { donationDate: "2026-08-20", unitsDonated: 1 },
    { donationDate: "2025-12-31", unitsDonated: 1 }, // the month before the window
    { donationDate: "not a date", unitsDonated: 1 },
  ], "2026-12-09");
  assert.equal(series.length, 12);
  assert.equal(series[0].key, "2026-01");
  assert.equal(series[11].key, "2026-12");
  assert.deepEqual(series.find((m) => m.key === "2026-08"), { key: "2026-08", label: "Aug", year: 2026, count: 2, units: 3 });
  assert.equal(series[11].count, 1);
  assert.equal(series.reduce((sum, m) => sum + m.count, 0), 3);
});

test("the trend crosses a year boundary", () => {
  const series = monthlyDonationSeries([], "2026-02-10");
  assert.equal(series[0].key, "2025-03");
  assert.equal(series[0].label, "Mar");
  assert.equal(series[11].key, "2026-02");
  assert.equal(describeTrend(series), "No donations in the last 12 months.");
});

test("recovery bands run from each donation to day 91, clipped to the chart and merged where they overlap", () => {
  const series = monthlyDonationSeries([], "2026-12-09");
  // 1 Mar is month 2.0 on an axis that starts in January; day 91 is 31 May, month 4 + 30/31.
  const [band] = recoveryBands([{ donationDate: "2026-03-01" }], series);
  assert.equal(band.start, 2);
  assert.ok(Math.abs(band.end - (4 + 30 / 31)) < 1e-9);

  // A donation in November 2025 still shades the start of January; one this month runs off the end.
  const clipped = recoveryBands([{ donationDate: "2025-11-20" }, { donationDate: "2026-12-01" }], series);
  assert.equal(clipped.length, 2);
  assert.equal(clipped[0].start, 0);
  assert.equal(clipped[1].end, 12);

  const merged = recoveryBands([{ donationDate: "2026-03-01" }, { donationDate: "2026-04-01" }], series);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].start, 2);
  assert.ok(merged[0].end > 5);
  assert.deepEqual(recoveryBands([{ donationDate: "2024-01-01" }], series), []);
});

test("a donor who never gave can donate now, and is told so", () => {
  const recovery = describeRecovery({ eligibilityStatus: "ELIGIBLE", lastDonationDate: null, eligibleSince: "2026-11-01" },
    "2026-12-09");
  assert.equal(recovery.state, "first");
  assert.equal(recovery.progress, 1);
  assert.match(describeRecoveryText(recovery).title, /donate now/);
  assert.deepEqual(nextDonationCard(recovery), { tone: "green", figure: "Now", note: "Ready today" });
});

test("a donor past their recovery is eligible again, with the days since", () => {
  const recovery = describeRecovery(
    { eligibilityStatus: "ELIGIBLE", lastDonationDate: "2026-08-01", eligibleSince: "2026-10-31" }, "2026-12-09");
  assert.equal(recovery.state, "eligible");
  assert.equal(recovery.daysSince, 130);
  assert.equal(describeRecoveryText(recovery).detail,
    "Your 90-day recovery ended on 31 Oct 2026. It has been 130 days since your last donation.");
});

test("a recovering donor sees the day of recovery and a countdown to the server's date", () => {
  const recovery = describeRecovery(
    { eligibilityStatus: "INELIGIBLE", lastDonationDate: "2026-11-05", eligibleSince: "2027-02-04" }, "2026-12-09");
  assert.equal(recovery.state, "recovering");
  assert.equal(recovery.day, 34);
  assert.equal(recovery.daysLeft, 57);
  assert.ok(recovery.progress > 0.37 && recovery.progress < 0.38);
  assert.equal(describeRecoveryText(recovery).detail, "You can donate again on 4 Feb 2027, in 57 days.");
  assert.deepEqual(nextDonationCard(recovery), { tone: "amber", figure: "57 days", note: "From 4 Feb 2027" });

  // On the donation day itself: day 0, and never fewer than one day left.
  const sameDay = describeRecovery(
    { eligibilityStatus: "INELIGIBLE", lastDonationDate: "2026-12-09", eligibleSince: "2027-03-10" }, "2026-12-09");
  assert.equal(sameDay.day, 0);
  assert.equal(sameDay.daysLeft, 91);
  const lastDay = describeRecovery(
    { eligibilityStatus: "INELIGIBLE", lastDonationDate: "2026-09-10", eligibleSince: "2026-12-10" }, "2026-12-09");
  assert.equal(lastDay.day, 90);
  assert.equal(nextDonationCard(lastDay).figure, "1 day");
});

test("appeal answers count the new response field and the older accepted flag", () => {
  const appeals = [
    { type: "DONATION_APPEAL", response: "ACCEPTED", createdAt: "2026-12-01T10:00:00Z" },
    { type: "DONATION_APPEAL", response: "DECLINED", createdAt: "2026-12-03T10:00:00Z" },
    { type: "DONATION_APPEAL", accepted: true, createdAt: "2026-11-01T10:00:00Z" },
    { type: "DONATION_APPEAL", createdAt: "2026-12-08T10:00:00Z", id: "newest" },
    { type: "LOW_STOCK_ALERT", createdAt: "2026-12-09T10:00:00Z" },
  ];
  assert.equal(appealAnswer(appeals[2]), "ACCEPTED");
  assert.equal(appealAnswer(appeals[3]), null);
  const tally = appealTally(appeals);
  assert.deepEqual(tally, { received: 4, accepted: 2, declined: 1, unanswered: 1 });
  assert.deepEqual(appealColumns(tally).map((c) => [c.label, c.value]),
    [["Received", 4], ["Said yes", 2], ["Said no", 1], ["Not answered", 1]]);
  assert.equal(latestAppeal(appeals.slice(0, 4)).id, "newest");
  assert.equal(latestAppeal([]), null);
  assert.deepEqual(appealTally(null), { received: 0, accepted: 0, declined: 0, unanswered: 0 });
});

test("bank shares rank by donations, keep each bank's colour by name, and fold extras into Other", () => {
  const history = [
    { bloodBankName: "Makeni Regional Blood Bank" },
    { bloodBankName: "Holy Spirit Blood Bank" },
    { bloodBankName: "Holy Spirit Blood Bank" },
  ];
  const shares = bankShares(history);
  assert.equal(shares.total, 3);
  assert.deepEqual(shares.slices.map((s) => [s.name, s.count, s.pct, s.colour]), [
    ["Holy Spirit Blood Bank", 2, 67, "#1C3A5E"],
    ["Makeni Regional Blood Bank", 1, 33, "#C8102E"],
  ]);
  // Reversing the counts does not repaint either bank.
  const reversed = bankShares([...history, { bloodBankName: "Makeni Regional Blood Bank" },
    { bloodBankName: "Makeni Regional Blood Bank" }]);
  assert.equal(reversed.slices[0].name, "Makeni Regional Blood Bank");
  assert.equal(reversed.slices[0].colour, "#C8102E");

  const many = bankShares(["A", "B", "C", "D", "E", "E"].map((name) => ({ bloodBankName: name })));
  assert.equal(many.slices.length, 4);
  assert.equal(many.slices[3].name, "Other (2 banks)");
  assert.equal(many.slices[3].count, 2);
  assert.equal(new Set(many.slices.map((s) => s.colour)).size, 4);
  assert.deepEqual(bankShares([]), { total: 0, slices: [] });
});

test("the group gauge shows the server's level, one citywide figure, and never runs off its dial", () => {
  const low = describeGroupNeed({ bloodType: "B+", usableUnits: 27, status: "LOW", criticalBelow: 15, lowBelow: 40 });
  assert.equal(low.state, "ready");
  assert.equal(low.label, "Low");
  assert.equal(low.headline, "B+ stock is running low");
  assert.equal("banksNote" in low, false);
  assert.equal(low.scaleMax, 80);
  assert.equal(low.marker, 27 / 80);
  assert.deepEqual(low.zones.map((z) => z.level), ["critical", "low", "healthy"]);

  const plenty = describeGroupNeed({ bloodType: "O+", usableUnits: 230, status: "SUFFICIENT", criticalBelow: 15, lowBelow: 40 });
  assert.equal(plenty.label, "Healthy");
  assert.equal(plenty.scaleMax, 300);
  assert.ok(plenty.marker < 1);
  assert.equal(plenty.headline, "O+ stock is healthy right now");

  const critical = describeGroupNeed({ bloodType: "AB-", usableUnits: 3, status: "CRITICAL", criticalBelow: 15, lowBelow: 40 });
  assert.equal(critical.headline, "Makeni urgently needs AB- donors");

  assert.deepEqual(describeGroupNeed({ bloodType: null, usableUnits: null }), { state: "unknown" });
  assert.deepEqual(describeGroupNeed(null), { state: "unknown" });
});

test("the milestone card counts towards five donations", () => {
  assert.deepEqual(milestoneSummary({ progress: 3, earned: false }),
    { percent: 60, figure: "3 of 5", note: "2 more donations" });
  assert.equal(milestoneSummary({ progress: 4, earned: false }).note, "1 more donation");
  assert.deepEqual(milestoneSummary({ progress: 5, earned: true }),
    { percent: 100, figure: "Earned", note: "View and print it" });
  assert.equal(milestoneSummary(null).figure, "0 of 5");
});

test("the blood group card lists who the donor's red cells can be given to, their own group first", () => {
  assert.deepEqual(bloodGroupGiving("O+"), {
    note: "Gives to 4 groups",
    chips: [{ label: "O+", kind: "self" }, { label: "A+", kind: "other" }, { label: "B+", kind: "other" },
      { label: "AB+", kind: "other" }],
  });
  assert.equal(bloodGroupGiving("A+").note, "Gives to 2 groups");
  assert.equal(bloodGroupGiving("AB+").note, "Gives to AB+ only");
  assert.deepEqual(bloodGroupGiving("O-"), { note: "Universal donor", chips: [{ label: "All 8 groups", kind: "self" }] });
  assert.deepEqual(bloodGroupGiving(null).chips, [{ label: "Not tested yet", kind: "pending" }]);
  assert.equal(bloodGroupGiving(null).note, "Tested when you give");
  // Every group can be given to its own group and to AB+, the universal recipient.
  Object.entries(RED_CELL_RECIPIENTS).forEach(([group, recipients]) => {
    assert.ok(recipients.includes(group), group);
    assert.ok(recipients.includes("AB+"), group);
  });
});

test("the units card says about how much blood that is and counts this year's units", () => {
  const history = [
    { donationDate: "2026-12-04", unitsDonated: 1 },
    { donationDate: "2026-07-23", unitsDonated: 1 },
    { donationDate: "2025-11-06", unitsDonated: 1 },
  ];
  assert.deepEqual(unitsSummary(history, 3, "2026-12-10"), { note: "About 1.4 litres in all", thisYear: 2, caption: "2 this year" });
  assert.equal(unitsSummary(history, 10, "2026-12-10").note, "About 4.5 litres in all");
  assert.equal(unitsSummary(history, 2, "2026-12-10").note, "About 900 ml in all");
  assert.equal(unitsSummary([], 0, "2026-12-10").note, "Units of whole blood");
  assert.equal(unitsSummary(history, 3, "2027-01-02").caption, "0 this year");
});

test("the certificate card lights one of five segments per donation", () => {
  assert.deepEqual(milestoneSegments({ progress: 3, earned: false }), [true, true, true, false, false]);
  assert.deepEqual(milestoneSegments({ progress: 5, earned: true }), [true, true, true, true, true]);
  assert.deepEqual(milestoneSegments(null), [false, false, false, false, false]);
});
