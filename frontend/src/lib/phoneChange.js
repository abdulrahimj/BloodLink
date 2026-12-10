/* BloodLink — an administrator or a donor changing their own sign-in phone number in Profile Settings (Business Rule
   16's one exception; donors since December 2026), always with their current password. Only "something typed" is checked here: the number's format is the server's PhoneNumber.normalize
   (Business Rule 13), one implementation, and the server decides everything else. */

import { formatPhoneForDisplay } from "./phoneDisplay.js";

/** Administrators and donors change their own number; a staff member's is set by an administrator. */
export function canChangeOwnPhone(account) {
  return account?.role === "ADMIN" || account?.role === "DONOR";
}

/** The line beside "Change number": an administrator's change is in the Audit Log; a donor is told what happens next. */
export function phoneChangeNote(account) {
  return account?.role === "ADMIN"
    ? "Recorded in the Audit Log."
    : "You stay signed in here. Use the new number the next time you sign in.";
}

/** The boxes left empty, as field errors under them; {} when both are filled in. */
export function phoneChangeProblems({ phone, currentPassword }) {
  const problems = {};
  if (!phone?.trim()) problems.phone = "Enter your new phone number.";
  if (!currentPassword) problems.currentPassword = "Enter your current password.";
  return problems;
}

/** Shown once the change is saved: the stored number, grouped for reading, and what happens next. */
export function phoneChangedMessage(storedPhone) {
  return `Your phone number is now ${formatPhoneForDisplay(storedPhone)}. Sign in with it from now on; `
    + "you stay signed in here.";
}
