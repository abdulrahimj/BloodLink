import { test } from "node:test";
import assert from "node:assert/strict";
import { healthHeadline, levelOf, stockHealth, stockTrendHeadline, stockTrendLowest } from "./inventoryStock.js";

const row = (over) => ({ bloodType: "O+", unitsAvailable: 20, status: "LOW", expiringSoonUnits: 0, expiredUnits: 0,
  expiryDate: null, lastUpdated: null, appealAvailability: "NO_SHORTAGE", appealAccepted: false, batchCount: 1, ...over });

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

test("the stock trend card says today's units, the change since the first day and the lowest day", () => {
  const trend = { dates: ["2026-11-12", "2026-11-13", "2026-11-14"], total: [160, 98, 172] };
  assert.equal(stockTrendHeadline(trend), "172 units today · ▲ 12 units (+8%) since 12 Nov");
  assert.deepEqual(stockTrendLowest(trend), { units: 98, date: "2026-11-13" });
  assert.equal(stockTrendHeadline({ dates: ["2026-11-12", "2026-11-13"], total: [5, 1] }), "1 unit today · ▼ 4 units since 12 Nov");
  assert.equal(stockTrendHeadline({ dates: [], total: [] }), "");
  assert.equal(stockTrendLowest(null), null);
});
