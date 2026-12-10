export const FIRST_DONATION_MILESTONE = 5;

/** The donor history contains completed donations and is returned newest first. */
export function getDonationMilestone(donations) {
  const recordedDonations = Array.isArray(donations) ? donations : [];
  const count = recordedDonations.length;
  const earned = count >= FIRST_DONATION_MILESTONE;
  const milestoneDonation = earned
    ? [...recordedDonations].sort((a, b) => a.donationDate.localeCompare(b.donationDate))[FIRST_DONATION_MILESTONE - 1]
    : null;

  return {
    count,
    progress: Math.min(count, FIRST_DONATION_MILESTONE),
    earned,
    earnedOn: milestoneDonation?.donationDate ?? null,
  };
}
/**
 * The five steps towards the milestone, for the Certificate page's tracker: the donor's first five donations, oldest
 * first, each with its date, then empty steps still to come. [{ number, date, done }]
 */
export function milestoneSteps(donations) {
  const dates = (Array.isArray(donations) ? donations : [])
    .map((donation) => donation?.donationDate)
    .filter(Boolean)
    .sort();
  return Array.from({ length: FIRST_DONATION_MILESTONE }, (_, index) => ({
    number: index + 1,
    date: dates[index] ?? null,
    done: index < dates.length,
  }));
}

/** "2 more donations to unlock your certificate", or null once it is earned. */
export function donationsToGo(milestone) {
  const left = FIRST_DONATION_MILESTONE - (milestone?.progress ?? 0);
  if (left <= 0) return null;
  return `${left} more donation${left === 1 ? "" : "s"} to unlock your certificate`;
}

/**
 * The number printed on the certificate, "BL-2026-3F2A9C1B": the year of the fifth donation and the first eight
 * characters of the account id. A display label that reads the same on every print, not an identifier; null when
 * either part is missing.
 */
export function certificateNumber(userId, earnedOn) {
  if (!userId || !earnedOn) return null;
  return `BL-${String(earnedOn).slice(0, 4)}-${String(userId).replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}
