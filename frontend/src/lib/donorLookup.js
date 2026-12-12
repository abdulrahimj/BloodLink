/* BloodLink — the Record Donation modal's donor lookup (Business Rule 8's Donor Lookup, Business Rule 45): the number
   typed is checked as it is typed by lib/phoneNumber.js, the twin of the server's PhoneNumber.normalize (Business Rule
   13), so a mistyped number is caught before Find donor is pressed; the server still decides, and alone knows whether
   a donor holds the number. */

import { PHONE_MESSAGE, normalizePhone } from "./phoneNumber.js";

export const LOOKUP_BLANK_MESSAGE = "Enter the donor's phone number.";

/** Why Find donor cannot run yet, as one sentence, or null when the number could be looked up. */
export function lookupPhoneProblem(raw) {
  if (!String(raw ?? "").trim()) return LOOKUP_BLANK_MESSAGE;
  return normalizePhone(raw) ? null : PHONE_MESSAGE;
}

/**
 * Whether the donor on screen is still the one the box names. Once the number is edited to anything else (another
 * number, or one not finished), the found donor must go: leaving them beside a different number is how a donation gets
 * recorded for the wrong person. The same number typed another way (076... for +232...) keeps them.
 */
export function donorMatchesTypedPhone(donor, raw) {
  return Boolean(donor) && normalizePhone(raw) === donor.phone;
}
