import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GAUGE_TOP, appealCell, updatedParts, updatedTitle, columnScaleTop, expiredCell, expiringCell, gaugeFill, healthHeadline, inventoryColumns,
  levelOf, stockHealth, tableSummary, updatedText,
} from "./inventoryStock.js";

const row = (over) => ({ bloodType: "O+", unitsAvailable: 20, status: "LOW", expiringSoonUnits: 0, expiredUnits: 0,
  expiryDate: null, lastUpdated: null, appealAvailability: "NO_SHORTAGE", appealAccepted: false, batchCount: 1, ...over });

test("the column scale leaves room above the Low line and rounds to a tidy number", () => {
  assert.equal(columnScaleTop([5, 12]), 50);
  assert.equal(columnScaleTop([87]), 90);
  assert.equal(columnScaleTop([130]), 140);
  assert.equal(columnScaleTop([301]), 350);
  const view = inventoryColumns([row({ unitsAvailable: 25 }), row({ bloodType: "A-", unitsAvailable: 0, status: "CRITICAL" })]);
  assert.equal(view.top, 50);
  assert.equal(view.lowAt, 0.8);
  assert.equal(view.criticalAt, 0.3);
  assert.deepEqual(view.columns.map((c) => [c.bloodType, c.height, c.statusLabel]), [["O+", 0.5, "Low"], ["A-", 0, "Critical"]]);
});

test("stock health lists each level, most urgent first, with its units, share and groups", () => {
  const stock = [row({ bloodType: "A+", status: "SUFFICIENT" }), row({ bloodType: "B-", status: "CRITICAL" }), row({ bloodType: "O-", status: "CRITICAL" })];
  const health = stockHealth(stock, [{ status: "SUFFICIENT", units: 60 }, { status: "CRITICAL", units: 20 }, { status: "LOW", units: 0 }], 80);
  assert.deepEqual(health.map((h) => [h.label, h.units, h.share, h.groupsText]),
    [["Critical", 20, 25, "B-, O-"], ["Low", 0, 0, "No groups"], ["Sufficient", 60, 75, "A+"]]);
  assert.equal(stockHealth(stock, [], 0)[0].share, 0);
  assert.equal(healthHeadline(stock), "2 critical of 3 groups");
  assert.equal(healthHeadline([row({ status: "SUFFICIENT" })]), "Every blood group is at a safe level");
  assert.equal(levelOf("LOW").colour, "#D98A1F");
});

test("the gauge fills against one and a half times the Low line", () => {
  assert.equal(GAUGE_TOP, 60);
  assert.equal(gaugeFill(30), 0.5);
  assert.equal(gaugeFill(130), 1);
  assert.equal(gaugeFill(-1), 0);
});

test("expiring and expired cells say how many units, and when the first expires", () => {
  const today = "2026-12-10";
  assert.deepEqual(expiringCell(row({}), today), { units: 0, text: "None", when: null, urgent: false });
  assert.deepEqual(expiringCell(row({ expiringSoonUnits: 1, expiryDate: "2026-12-10" }), today),
    { units: 1, text: "1 unit", when: "First today", urgent: true });
  assert.equal(expiringCell(row({ expiringSoonUnits: 4, expiryDate: "2026-12-11" }), today).when, "First tomorrow");
  const later = expiringCell(row({ expiringSoonUnits: 12, expiryDate: "2026-12-24" }), today);
  assert.equal(later.when, "First on 24 Dec");
  assert.equal(later.urgent, false);
  assert.deepEqual(expiredCell(row({})), { units: 0, text: "None", note: null });
  assert.deepEqual(expiredCell(row({ expiredUnits: 5 })), { units: 5, text: "5 units", note: "Write off" });
});

test("the action cell follows the server's appeal state", () => {
  assert.deepEqual(appealCell(row({ appealAvailability: "AVAILABLE" })), { kind: "button", text: "Send appeal" });
  assert.equal(appealCell(row({ appealAvailability: "COOLING_DOWN" })).text, "Appeal sent");
  assert.equal(appealCell(row({ appealAvailability: "COOLING_DOWN", appealAccepted: true })).text, "Donor responded");
  assert.equal(appealCell(row({ status: "LOW", unitsAvailable: 35 })).kind, "quiet");
  assert.equal(appealCell(row({ status: "SUFFICIENT" })).kind, "none");
});

test("the update line and the table summary", () => {
  assert.equal(updatedText(null), "Never stocked");
  assert.match(updatedText("2026-12-06T12:04:00Z", new Date("2026-12-11T12:00:00Z")), /^Updated 6 Dec, \d\d:\d\d$/);
  assert.match(updatedText("2025-12-06T12:04:00Z", new Date("2026-12-11T12:00:00Z")), /^Updated 6 Dec 2025, /);
  assert.match(updatedTitle("2026-12-06T12:04:00Z"), /^Last changed 6 Dec 2026, /);
  assert.equal(updatedTitle(null), "No stock has been recorded for this group");
  assert.deepEqual(updatedParts(null), { day: "Never stocked", time: null });
  assert.equal(updatedParts("2026-12-06T12:04:00Z", new Date("2026-12-11T12:00:00Z")).day, "Updated 6 Dec");
  assert.equal(tableSummary([row({}), row({})], 117, 0), "2 blood groups · 117 units usable");
  assert.equal(tableSummary([row({})], 1, 5), "1 blood group · 1 unit usable · 5 units expired to write off");
});
