import { test } from "node:test";
import assert from "node:assert/strict";

import { formatFullDate, formatShortDate } from "./dates.js";

test("the short date names the month in three letters, without shifting the day", () => {
  assert.equal(formatShortDate("2026-12-01"), "1 Dec 2026");
  assert.equal(formatShortDate("2027-02-14"), "14 Feb 2027");
  assert.equal(formatShortDate("2026-09-30"), "30 Sep 2026");
});

test("the full date still names the whole month", () => {
  assert.equal(formatFullDate("2026-05-12"), "12 May 2026");
});
