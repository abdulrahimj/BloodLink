/* BloodLink — any account holder changing their own sign-in phone number in Profile Settings (Business Rule 16's one
   exception: administrators first, then donors, hospital staff and blood bank staff, December 2026), always with
   their current password. Only "something typed" is checked here: the number's format is the server's PhoneNumber.normalize
   (Business Rule 13), one implementation, and the server decides everything else. */

import { formatPhoneForDisplay } from "./phoneDisplay.js";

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
