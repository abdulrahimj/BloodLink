/* BloodLink — any account holder changing their own sign-in phone number in Profile Settings (Business Rule 16's one
   exception: administrators first, then donors, hospital staff and blood bank staff, December 2026), always with
   their current password. The new number is checked as it is typed (Business Rule 45) by lib/phoneNumber.js, the twin of
   the server's PhoneNumber.normalize (Business Rule 13); the server still decides, and alone knows whether another account
   holds the number or the password is right. */

import { formatPhoneForDisplay } from "./phoneDisplay.js";
import { PHONE_MESSAGE, normalizePhone } from "./phoneNumber.js";
import { mobilePrefixProblem } from "./mobilePrefixes.js";

/** The sentences, word for word the server's own (AccountService.changeMyPhone) where it has one. */
export const PHONE_CHANGE_MESSAGES = {
  phoneBlank: "Enter your new phone number.",
  sameNumber: "This is already your phone number.",
  passwordBlank: "Enter your current password.",
};

/** The workplace shown read-only beside the number: { label, name } for staff, null for administrators and donors. */
export function workplaceOf(account) {
  if (account?.hospitalName) return { label: "Hospital", name: account.hospitalName };
  if (account?.bloodBankName) return { label: "Blood bank", name: account.bloodBankName };
  return null;
}

/** The line under the number for staff: their workplace, and that only an administrator moves them. */
export function workplaceNote(workplace) {
  return workplace ? `${workplace.name}. Only an administrator can change it.` : null;
}

/** The line beside "Change number": an administrator's change is in the Audit Log; anyone else is told what happens next. */
export function phoneChangeNote(account) {
  return account?.role === "ADMIN"
    ? "Recorded in the Audit Log."
    : "You stay signed in here. Use the new number the next time you sign in.";
}

/**
 * Every problem in the form, as field errors under the boxes; {} when it can be sent. The new number must meet the
 * sign-in phone rule and differ from the account's own number however it is typed (076... or +232...); the current
 * password must be typed (only the server can say whether it is right).
 */
export function phoneChangeProblems({ phone, currentPassword }, account) {
  const problems = {};
  const normalized = normalizePhone(phone);
  if (!phone?.trim()) problems.phone = PHONE_CHANGE_MESSAGES.phoneBlank;
  else if (!normalized) problems.phone = PHONE_MESSAGE;
  else if (account?.phone && normalized === account.phone) problems.phone = PHONE_CHANGE_MESSAGES.sameNumber;
  // A new number must start with a Sierra Leone mobile prefix (Business Rule 13), as the server checks next.
  else if (mobilePrefixProblem(normalized)) problems.phone = mobilePrefixProblem(normalized);
  if (!currentPassword) problems.currentPassword = PHONE_CHANGE_MESSAGES.passwordBlank;
  return problems;
}

/** The green line under a whole new number: what they will sign in with, grouped for reading; null otherwise. */
export function newSignInPhoneNote(phone, account) {
  const normalized = normalizePhone(phone);
  if (!normalized || normalized === account?.phone || mobilePrefixProblem(normalized)) return null;
  return `You'll sign in with ${formatPhoneForDisplay(normalized)}`;
}

/** Shown once the change is saved: the stored number, grouped for reading, and what happens next. */
export function phoneChangedMessage(storedPhone) {
  return `Your phone number is now ${formatPhoneForDisplay(storedPhone)}. Sign in with it from now on; `
    + "you stay signed in here.";
}
