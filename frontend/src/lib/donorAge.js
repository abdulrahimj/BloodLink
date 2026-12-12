/* BloodLink — who may register as a donor by age (Business Rule 45, the project owner's decision): 18 to 65 years old
   today, in UTC. The twin of the server's DonorAge word for word. Dates are the date box's "YYYY-MM-DD" strings. The
   server still decides. */

export const MIN_DONOR_AGE = 18;
export const MAX_DONOR_AGE = 65;

export const AGE_MESSAGES = {
  missing: "Enter your date of birth.",
  future: "Your date of birth can't be in the future.",
  tooYoung: "You must be at least 18 years old to register as a blood donor.",
  tooOld: "You must be 65 or younger to register as a blood donor.",
};

/** Today's date in UTC, "YYYY-MM-DD". */
export function todayUtc(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

/** [year, month, day] from "YYYY-MM-DD", or null for anything that is not a real calendar date. */
function parts(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return [year, month, day];
}

const iso = (year, month, day) =>
  `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/** Whole years from birth to today: years, less one if this year's birthday is still to come (as the server counts). */
export function ageOn(dateOfBirth, today) {
  const [by, bm, bd] = parts(dateOfBirth);
  const [ty, tm, td] = parts(today);
  const stillToCome = tm < bm || (tm === bm && td < bd);
  return ty - by - (stillToCome ? 1 : 0);
}

/** The server's sentence for why the date of birth is refused, or null when the donor is 18 to 65 today. */
export function dateOfBirthProblem(dateOfBirth, today = todayUtc()) {
  if (!parts(dateOfBirth)) return AGE_MESSAGES.missing;
  if (dateOfBirth > today) return AGE_MESSAGES.future;
  const age = ageOn(dateOfBirth, today);
  if (age < MIN_DONOR_AGE) return AGE_MESSAGES.tooYoung;
  if (age > MAX_DONOR_AGE) return AGE_MESSAGES.tooOld;
  return null;
}

/** The same date `years` earlier; 29 February becomes 28 February in a year without one (as java.time does). */
function minusYears(today, years) {
  const [y, m, d] = parts(today);
  const year = y - years;
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return iso(year, m, Math.min(d, lastDay));
}

/**
 * The earliest and latest birth dates the date box offers: `max` is 18 years ago today, `min` the day after 66 years
 * ago (someone born then is 65). Only a convenience for the date picker; dateOfBirthProblem decides.
 */
export function dateOfBirthBounds(today = todayUtc()) {
  const [y, m, d] = parts(minusYears(today, MAX_DONOR_AGE + 1));
  const dayAfter = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  return { min: dayAfter, max: minusYears(today, MIN_DONOR_AGE) };
}
