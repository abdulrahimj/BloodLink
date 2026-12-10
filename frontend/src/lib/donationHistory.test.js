import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bankColours, dateTile, describeGap, describeYear, donationsPerYear, donationYears, filterDonations, groupByYear,
  describeAverageGap, historyCards, historyHighlights, numberedDonations,
} from "./donationHistory.js";

const HOLY = "Holy Spirit Blood Bank";
const MAKENI = "Makeni Regional Blood Bank";
// As the server sends it: newest first.
const HISTORY = [
  { donationDate: "2026-09-10", bloodType: "O+", unitsDonated: 1, bloodBankName: MAKENI },
  { donationDate: "2026-01-10", bloodType: "O+", unitsDonated: 1, bloodBankName: MAKENI },
  { donationDate: "2025-02-06", bloodType: "O+", unitsDonated: 2, bloodBankName: HOLY },
  { donationDate: "2023-06-13", bloodType: "O+", unitsDonated: 1, bloodBankName: MAKENI },
];

test("donations are numbered from the first ever, newest shown first, with the gap since the one before", () => {
  const numbered = numberedDonations(HISTORY);
  assert.deepEqual(numbered.map((d) => d.number), [4, 3, 2, 1]);
  assert.deepEqual(numbered.map((d) => d.daysSincePrevious), [243, 338, 604, null]);
  assert.deepEqual(numberedDonations([{ donationDate: "bad" }, null]), []);
  assert.equal(describeGap(null), "Your first donation");
  assert.equal(describeGap(0), "Same day as the one before");
  assert.equal(describeGap(1), "1 day later");
  assert.equal(describeGap(243), "243 days later");
});

test("the date tile names the day, the short month and the weekday", () => {
  assert.deepEqual(dateTile("2026-09-10"), { day: "10", month: "Sep", weekday: "Thursday" });
  assert.deepEqual(dateTile("2024-02-29"), { day: "29", month: "Feb", weekday: "Thursday" });
  assert.deepEqual(dateTile(undefined), { day: "", month: "", weekday: "" });
});

test("filters narrow by year, month and bank, and the timeline groups by year, newest first", () => {
  const numbered = numberedDonations(HISTORY);
  assert.deepEqual(donationYears(HISTORY), ["2026", "2025", "2023"]);
  assert.equal(filterDonations(numbered, { year: "2026" }).length, 2);
  assert.equal(filterDonations(numbered, { month: "01" }).length, 1);
  assert.deepEqual(filterDonations(numbered, { bank: HOLY }).map((d) => d.number), [2]);
  assert.equal(filterDonations(numbered, {}).length, 4);
  const groups = groupByYear(numbered);
  assert.deepEqual(groups.map((g) => [g.year, g.count, g.units]), [["2026", 2, 2], ["2025", 1, 2], ["2023", 1, 1]]);
  assert.equal(describeYear(groups[0]), "2 donations · 2 units");
  assert.equal(describeYear(groups[2]), "1 donation · 1 unit");
});

test("the by-year bars run from the first year to this one, empty years included", () => {
  assert.deepEqual(donationsPerYear(HISTORY, "2026-12-10").map((r) => [r.year, r.count, r.units]),
    [["2023", 1, 1], ["2024", 0, 0], ["2025", 1, 2], ["2026", 2, 2]]);
  assert.deepEqual(donationsPerYear([], "2026-12-10"), []);
});

test("banks keep one colour each, most used first", () => {
  const { slices, colourOf } = bankColours(HISTORY);
  assert.deepEqual(slices.map((s) => [s.name, s.count]), [[MAKENI, 3], [HOLY, 1]]);
  assert.notEqual(colourOf.get(MAKENI), colourOf.get(HOLY));
});

test("the cards count donations, units, banks and the days since the last donation", () => {
  assert.deepEqual(historyCards(HISTORY, "2026-12-10"), {
    donations: 4, donationsNote: "Since Jun 2023", units: 5, unitsNote: "About 2.3 litres in all", banks: 2,
    banksNote: `Most at ${MAKENI}`, lastDate: "2026-09-10", lastNote: "91 days ago",
  });
  const none = historyCards([], "2026-12-10");
  assert.equal(none.donations, 0);
  assert.equal(none.donationsNote, "No donations yet");
  assert.equal(none.unitsNote, "Units of whole blood");
  assert.equal(none.lastNote, "Book a visit on the Dashboard");
  assert.equal(none.banksNote, "None visited yet");
  assert.equal(historyCards(HISTORY.slice(0, 1), "2026-09-11").lastNote, "Yesterday");
  assert.equal(historyCards(HISTORY.slice(0, 1), "2026-09-11").banksNote, MAKENI);
  assert.equal(historyCards(HISTORY.slice(0, 1), "2026-09-11").unitsNote, "About 450 ml in all");
});

test("highlights give the first donation, the usual gap and the busiest year", () => {
  assert.deepEqual(historyHighlights(HISTORY), { firstDate: "2023-06-13", averageGapDays: 395, busiestYear: "2026", busiestCount: 2 });
  assert.deepEqual(historyHighlights(HISTORY.slice(-1)), { firstDate: "2023-06-13", averageGapDays: null, busiestYear: "2023", busiestCount: 1 });
  assert.equal(historyHighlights([]), null);
  assert.equal(describeAverageGap(395), "About every 395 days");
  assert.equal(describeAverageGap(1), "About every 1 day");
  assert.equal(describeAverageGap(null), "After your second donation");
});
