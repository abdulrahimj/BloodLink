/* BloodLink — what the Sign in page's "Forgot password?" says to someone who has lost their recovery key (Business
   Rule 46): an administrator can still reset a password (Business Rule 31), and BloodLink's support phone, when the
   server has one set (BLOODLINK_SUPPORT_PHONE), is a tap away. */

/** The one line under the recovery key form. */
export const NO_KEY_LINE = "Lost your recovery key? A BloodLink administrator can reset your password.";

/** A tel: link for a phone number as stored or configured: digits and a leading + only; null when there is none. */
export function telHref(phone) {
  const trimmed = String(phone ?? "").trim();
  const digits = trimmed.replace(/[^\d]/g, "");
  return digits ? `tel:${trimmed.startsWith("+") ? "+" : ""}${digits}` : null;
}
