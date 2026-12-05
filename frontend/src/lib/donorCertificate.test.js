import assert from "node:assert/strict";
import test from "node:test";

import { getDonationMilestone } from "./donorCertificate.js";

function donationsWithDates(dates) {
  return dates.map((donationDate) => ({ donationDate }));
}

test("milestone progress is zero when there are no recorded donations", () => {
  assert.deepEqual(getDonationMilestone([]), {
    count: 0,
    progress: 0,
    earned: false,
    earnedOn: null,
  });
});

test("four recorded donations show progress without awarding a certificate", () => {
  const milestone = getDonationMilestone(donationsWithDates([
    "2026-04-04", "2026-03-03", "2026-02-02", "2026-01-01",
  ]));

  assert.equal(milestone.count, 4);
  assert.equal(milestone.progress, 4);
  assert.equal(milestone.earned, false);
  assert.equal(milestone.earnedOn, null);
});

test("the fifth completed donation earns the milestone on its recorded date", () => {
  const milestone = getDonationMilestone(donationsWithDates([
    "2026-05-05", "2026-04-04", "2026-03-03", "2026-02-02", "2026-01-01",
  ]));

  assert.equal(milestone.count, 5);
  assert.equal(milestone.progress, 5);
  assert.equal(milestone.earned, true);
  assert.equal(milestone.earnedOn, "2026-05-05");
});

test("extra donations do not change the first milestone date or cap its progress", () => {
  const milestone = getDonationMilestone(donationsWithDates([
    "2026-07-07", "2026-06-06", "2026-05-05", "2026-04-04", "2026-03-03", "2026-02-02", "2026-01-01",
  ]));

  assert.equal(milestone.count, 7);
  assert.equal(milestone.progress, 5);
  assert.equal(milestone.earned, true);
  assert.equal(milestone.earnedOn, "2026-05-05");
});