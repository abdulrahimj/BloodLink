/* BloodLink — the sign-in phone number checked as it is typed (Business Rule 45, the project owner's request), the
   twin of the server's PhoneNumber.normalize (Business Rule 13): local (076900005) or international (+232 76 900 005),
   spaces ignored, stored as +232 and 8 digits. Same accepted numbers, same message; the server still decides. */

export const PHONE_MESSAGE =
  "Enter a valid Sierra Leone phone number — 8 digits after the country code, e.g. 076900005 or +232 76 900 005.";

const COUNTRY_CODE = "+232";
const NATIONAL_DIGITS = 8;

// Java's \s: exactly these, so a pasted number is compacted the same way on both sides.
const compact = (raw) => String(raw ?? "").replace(/[ \t\n\v\f\r]/g, "");

/** "+23276900005" for a number the server would accept, or null; the twin of PhoneNumber.normalize. */
export function normalizePhone(raw) {
  const value = compact(raw);
  if (!/^\+?[0-9]+$/.test(value)) return null;
  const normalized = value.startsWith("0") ? COUNTRY_CODE + value.slice(1) : value;
  return new RegExp(`^\\+232[0-9]{${NATIONAL_DIGITS}}$`).test(normalized) ? normalized : null;
}

/** Whether more typing could still make an acceptable number: every character fits the start of +232 and 8 digits. */
function couldBecomeValid(value) {
  if (!/^\+?[0-9]*$/.test(value)) return false;
  const asInternational = value.startsWith("0") ? COUNTRY_CODE + value.slice(1) : value;
  if (asInternational.length > COUNTRY_CODE.length + NATIONAL_DIGITS) return false;
  const prefixLength = Math.min(asInternational.length, COUNTRY_CODE.length);
  return asInternational.slice(0, prefixLength) === COUNTRY_CODE.slice(0, prefixLength);
}

/**
 * The box's state as the donor types: "empty"; "valid" (with `normalized`); "typing", a correct start still short of
 * a whole number, which is only an error once they have `finished` (left the box or pressed Create); or "invalid",
 * shown at once for a letter, a symbol, too many digits or a start no Sierra Leone number has.
 */
export function livePhoneState(raw, { finished = false } = {}) {
  const value = compact(raw);
  if (!value) return { status: "empty", message: null, normalized: null };
  const normalized = normalizePhone(value);
  if (normalized) return { status: "valid", message: null, normalized };
  if (couldBecomeValid(value) && !finished) return { status: "typing", message: null, normalized: null };
  return { status: "invalid", message: PHONE_MESSAGE, normalized: null };
}

/** For the form's overall check: null when acceptable, otherwise the sentence to show. */
export function phoneProblem(raw) {
  if (!compact(raw)) return "Enter your phone number.";
  return normalizePhone(raw) ? null : PHONE_MESSAGE;
}
