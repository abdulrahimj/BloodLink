import assert from "node:assert/strict";
import test from "node:test";

import { certificateNumber, donationsToGo, getDonationMilestone, milestoneSteps } from "./donorCertificate.js";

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
test("the tracker lists the first five donations oldest first, then the steps still to come", () => {
  const steps = milestoneSteps(donationsWithDates(["2026-03-03", "2026-01-01", "2026-02-02"]));
  assert.deepEqual(steps.map((step) => [step.number, step.date, step.done]), [
    [1, "2026-01-01", true], [2, "2026-02-02", true], [3, "2026-03-03", true], [4, null, false], [5, null, false],
  ]);
  assert.equal(milestoneSteps(null).length, 5);
  assert.equal(milestoneSteps(donationsWithDates(["2026-06-06", "2026-05-05", "2026-04-04", "2026-03-03", "2026-02-02", "2026-01-01"]))[4].date, "2026-05-05");
});

test("the donations still needed are counted down, singular at one, and gone once earned", () => {
  assert.equal(donationsToGo(getDonationMilestone([])), "5 more donations to unlock your certificate");
  assert.equal(donationsToGo(getDonationMilestone(donationsWithDates(["2026-01-01", "2026-02-02", "2026-03-03", "2026-04-04"]))),
    "1 more donation to unlock your certificate");
  assert.equal(donationsToGo(getDonationMilestone(donationsWithDates(["2026-01-01", "2026-02-02", "2026-03-03", "2026-04-04", "2026-05-05"]))), null);
});

test("the certificate number joins the milestone year and the start of the account id", () => {
  assert.equal(certificateNumber("3f2a9c1b-0000-4000-8000-000000000000", "2026-05-05"), "BL-2026-3F2A9C1B");
  assert.equal(certificateNumber(null, "2026-05-05"), null);
  assert.equal(certificateNumber("3f2a9c1b-0000", null), null);
});
