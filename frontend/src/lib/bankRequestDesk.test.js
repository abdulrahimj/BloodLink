import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bankCover, bankProgress, bankRequestTotals, canGiveUnits, emptyFilterText, filterCounts, filterRequests,
  hasGiven, stepGiveUnits, visitDetails, visitTotals, visitsByDay,
} from "./bankRequestDesk.js";

const BANK = "bank-1";
const stock = [
  { bloodType: "O+", unitsAvailable: 10 },
  { bloodType: "A-", unitsAvailable: 1 },
  { bloodType: "B-", unitsAvailable: 0 },
];
const requests = [
  { id: "r1", bloodType: "O+", unitsRequested: 4, unitsContributed: 1, unitsOutstanding: 3, urgencyLevel: "EMERGENCY",
    contributions: [{ bloodBankId: "bank-2", bloodBankName: "Holy Spirit Blood Bank", unitsContributed: 1 }] },
  { id: "r2", bloodType: "A-", unitsRequested: 3, unitsContributed: 0, unitsOutstanding: 3, urgencyLevel: "URGENT", contributions: [] },
  { id: "r3", bloodType: "B-", unitsRequested: 2, unitsContributed: 0, unitsOutstanding: 2, urgencyLevel: "EMERGENCY", contributions: [] },
];

test("bankCover says whether this bank can cover all, part or none of what is still needed", () => {
  assert.deepEqual(bankCover(requests[0], stock), { inStock: 10, mostWeCanGive: 3, level: "all", label: "You hold 10 O+ · can cover all 3" });
  assert.deepEqual(bankCover(requests[1], stock), { inStock: 1, mostWeCanGive: 1, level: "part", label: "You hold 1 A- · can give 1 of 3" });
  assert.deepEqual(bankCover(requests[2], stock), { inStock: 0, mostWeCanGive: 0, level: "none", label: "No usable B- here" });
  assert.equal(bankCover({ bloodType: "AB+", unitsOutstanding: 2 }, []).level, "none");
});

test("bankRequestTotals counts open requests, emergencies, units needed and requests this bank can help with", () => {
  assert.deepEqual(bankRequestTotals(requests, stock), { open: 3, emergencies: 2, outstanding: 8, canHelp: 2 });
  assert.deepEqual(bankRequestTotals([], stock), { open: 0, emergencies: 0, outstanding: 0, canHelp: 0 });
});

test("the filters keep the server's order and count each view", () => {
  assert.deepEqual(filterRequests(requests, stock, "ALL").map((r) => r.id), ["r1", "r2", "r3"]);
  assert.deepEqual(filterRequests(requests, stock, "EMERGENCY").map((r) => r.id), ["r1", "r3"]);
  assert.deepEqual(filterRequests(requests, stock, "CAN_HELP").map((r) => r.id), ["r1", "r2"]);
  assert.deepEqual(filterCounts(requests, stock), { ALL: 3, EMERGENCY: 2, CAN_HELP: 2 });
  assert.equal(emptyFilterText("EMERGENCY").title, "No emergencies waiting");
  assert.equal(emptyFilterText("ALL").title, "No open requests");
});

test("bankProgress adds each bank's units up and calls this bank's own units 'you'", () => {
  const request = { unitsRequested: 6, unitsContributed: 4, unitsOutstanding: 2, contributions: [
    { bloodBankId: "bank-2", bloodBankName: "Holy Spirit Blood Bank", unitsContributed: 1 },
    { bloodBankId: BANK, bloodBankName: "Makeni Regional Blood Bank", unitsContributed: 2 },
    { bloodBankId: "bank-2", bloodBankName: "Holy Spirit Blood Bank", unitsContributed: 1 },
  ] };
  const progress = bankProgress(request, BANK);
  assert.equal(progress.label, "4 of 6 received · 2 to come");
  assert.deepEqual(progress.sources, [
    { ours: false, label: "2 from Holy Spirit Blood Bank" },
    { ours: true, label: "2 from you" },
  ]);
  assert.equal(bankProgress(requests[1], BANK).label, "Waiting for a blood bank to respond");
});

test("hasGiven tells a request this bank has given to from one it has not", () => {
  assert.equal(hasGiven(requests[0], "bank-2"), true);
  assert.equal(hasGiven(requests[0], BANK), false);
  assert.equal(hasGiven({ contributions: undefined }, BANK), false);
});

test("the units box steps between 1 and the most this bank can give", () => {
  assert.equal(stepGiveUnits(2, 1, 3), 3);
  assert.equal(stepGiveUnits(3, 1, 3), 3);
  assert.equal(stepGiveUnits(1, -1, 3), 1);
  assert.equal(stepGiveUnits("", 1, 3), 1);
  assert.equal(stepGiveUnits(9, -1, 3), 3);
  assert.equal(stepGiveUnits(1, 1, 0), 0);
  assert.equal(canGiveUnits(2, 3), true);
  assert.equal(canGiveUnits(4, 3), false);
  assert.equal(canGiveUnits("1.5", 3), false);
  assert.equal(canGiveUnits(1, 0), false);
});

test("visits are counted for today and the week, and grouped by day", () => {
  const now = new Date("2026-12-10T09:00:00Z");
  const visits = [
    { id: "v1", bookingDate: "2026-12-10", visitTime: "09:00", donorName: "Aminata", bloodType: "O+" },
    { id: "v2", bookingDate: "2026-12-10", visitTime: "14:30", donorName: "Ibrahim", bloodType: null },
    { id: "v3", bookingDate: "2026-12-11", visitTime: "08:00", donorName: "Fatmata", bloodType: "A-" },
    { id: "v4", bookingDate: "2026-12-20", visitTime: "12:00", donorName: "Mohamed", bloodType: "B+" },
  ];
  assert.deepEqual(visitTotals(visits, now), { today: 2, week: 3, all: 4 });
  const days = visitsByDay(visits, now);
  assert.deepEqual(days.map((d) => [d.label, d.count, d.isToday]), [
    ["Today", "2 visits", true], ["Tomorrow", "1 visit", false], ["Sun 20 Dec", "1 visit", false],
  ]);
  assert.deepEqual(visitDetails(visits[1]), { time: "2:30 pm", period: "afternoon", group: "?", groupLabel: "Blood group not recorded yet" });
  assert.deepEqual(visitDetails(visits[0]), { time: "9:00 am", period: "morning", group: "O+", groupLabel: "Blood group O+" });
  assert.equal(visitDetails(visits[3]).period, "afternoon", "noon counts as afternoon");
  assert.deepEqual(visitsByDay([], now), []);
});
