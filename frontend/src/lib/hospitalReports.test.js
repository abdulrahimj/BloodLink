import test from "node:test";
import assert from "node:assert/strict";
import {
  isHospitalReportEmpty, requestTrendPoints, monthlyUnitRows, bloodGroupRows, unitsNotReceived, receivedSummary,
  decidedCount, fulfilmentNote, openNote, emergencyCount, busiestMonthText, suppliedTotal,
} from "./hospitalReports.js";

const report = {
  totalRequests: 3, unitsRequested: 15, unitsReceived: 5, openRequests: 1, openEmergencies: 1,
  byMonth: [
    { month: "2026-10", label: "Oct 2026", requestCount: 0, unitsRequested: 0, unitsReceived: 0, fulfilledCount: 0 },
    { month: "2026-11", label: "Nov 2026", requestCount: 3, unitsRequested: 15, unitsReceived: 5, fulfilledCount: 1 },
  ],
  byBloodType: [{ bloodType: "A+", requestedUnits: 5, receivedUnits: 2 }, { bloodType: "O-", requestedUnits: 3, receivedUnits: 4 },
    { bloodType: "AB+", requestedUnits: 0, receivedUnits: 0 }],
  byStatus: [{ label: "PENDING", count: 0 }, { label: "PARTIALLY_FULFILLED", count: 1 }, { label: "FULFILLED", count: 1 },
    { label: "REJECTED", count: 1 }, { label: "CANCELLED", count: 0 }],
  unitsByBank: [{ label: "Holy Spirit Blood Bank", count: 3 }, { label: "Makeni Regional Blood Bank", count: 2 }],
};

test("the chart rows follow the months and groups the server sent", () => {
  assert.deepEqual(requestTrendPoints(report).map((p) => [p.label, p.count]), [["Oct 2026", 0], ["Nov 2026", 3]]);
  assert.deepEqual(monthlyUnitRows(report).map((r) => r.values), [[0, 0], [15, 5]]);
  assert.deepEqual(bloodGroupRows(report).map((g) => [g.bloodType, g.short, g.cover]),
    [["A+", 3, "40%"], ["O-", 0, "133%"], ["AB+", 0, "—"]]);
});

test("the summaries read the period's totals", () => {
  assert.equal(isHospitalReportEmpty(report), false);
  assert.equal(isHospitalReportEmpty({ ...report, totalRequests: 0 }), true);
  assert.equal(unitsNotReceived(report), 10);
  assert.equal(unitsNotReceived({ unitsRequested: 2, unitsReceived: 3 }), 0);
  assert.equal(receivedSummary(report), "5 of 15 units received (33%)");
  assert.equal(receivedSummary({ unitsRequested: 0 }), "No units requested");
  assert.equal(decidedCount(report), 2);
  assert.equal(fulfilmentNote(report), "Fulfilled out of 2 decided requests");
  assert.equal(fulfilmentNote({ byStatus: [] }), "None fulfilled or rejected yet");
  assert.equal(openNote(report), "1 emergency among them");
  assert.equal(openNote({ openRequests: 2, openEmergencies: 0 }), "No emergencies among them");
  assert.equal(openNote({ openRequests: 3, openEmergencies: 2 }), "2 emergencies among them");
  assert.equal(emergencyCount(1), "1 emergency");
  assert.equal(openNote({ openRequests: 0 }), "Every request has finished");
  assert.equal(busiestMonthText(report), "Busiest month: Nov 2026, 3 requests");
  assert.equal(busiestMonthText({ byMonth: [{ label: "Oct 2026", requestCount: 0 }] }), "Calendar months, UTC");
  assert.equal(suppliedTotal(report), 5);
});
