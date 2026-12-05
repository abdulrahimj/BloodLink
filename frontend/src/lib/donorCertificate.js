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