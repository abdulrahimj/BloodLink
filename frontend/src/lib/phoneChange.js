/* BloodLink — an administrator changing their own sign-in phone number in Profile Settings (Business Rule 16's one
   exception). Only "something typed" is checked here: the number's format is the server's PhoneNumber.normalize
   (Business Rule 13), one implementation, and the server decides everything else. */

import { formatPhoneForDisplay } from "./phoneDisplay.js";

/** Only administrators change their own number; everyone else's is set by an administrator. */
export function canChangeOwnPhone(account) {
  return account?.role === "ADMIN";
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
