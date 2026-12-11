import { test } from "node:test";
import assert from "node:assert/strict";
import { columnScaleTop, healthHeadline, inventoryColumns, levelOf, stockHealth } from "./inventoryStock.js";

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
