/* BloodLink — the Admin Console's "Manage" box (Business Rule 31): which of its three sections an administrator may
   use on an account, and the box's wording. The server enforces every one of these rules anyway. */

import { PHONE_MESSAGE, normalizePhone } from "./phoneNumber.js";
import { mobilePrefixProblem } from "./mobilePrefixes.js";
import { formatPhoneForDisplay } from "./phoneDisplay.js";

/** Shown on the signed-in administrator's own row instead of the password and status sections. */
export const OWN_ACCOUNT_NOTE = "This is your own account. Change your phone number and password in Profile Settings. "
  + "You cannot suspend your own account.";

/** The Password section's explanation, above the Reset password button. */
export const RESET_PASSWORD_HINT = "Creates a temporary password. The user must choose a new one at next sign-in.";

/** Shown under the temporary password, which the box displays exactly once. */
export const TEMPORARY_PASSWORD_NOTE = "Give this to the user. It will not be shown again.";

/**
 * What the box offers for one account: details, password reset and status. Your own account gets none of the three;
 * the last-active-administrator rule is the server's alone (its 409 is shown if it ever applies).
 */
export function manageAccountOptions(account, { currentUserId } = {}) {
  const isSelf = account?.id === currentUserId;
  return {
    isSelf,
    canEditDetails: !isSelf,
    canResetPassword: !isSelf,
    // Business Rule 41: only another account's photo, and only when it has one; your own is removed in Profile Settings.
    canRemovePhoto: !isSelf && account?.avatarVersion != null,
    showStatus: !isSelf,
    statusAction: account?.status === "SUSPENDED" ? "ACTIVE" : "SUSPENDED",
  };
}

/**
 * "Reset the password for Aminata Sesay (+23276900005)? Their current password and recovery key will stop working."
 * The key goes too (Business Rule 46): one someone else may hold must not set a password after the reset.
 */
export function resetConfirmationText(account) {
  return `Reset the password for ${account.fullName} (${account.phone})? `
    + "Their current password and recovery key will stop working.";
}

/**
 * The line under the Manage box's facility field once a different facility is chosen, so the move is read before
 * it is saved: "Moves Aminata Sesay from Holy Spirit Hospital to Makeni Regional Hospital when you save."
 * Null while the field still holds the account's own facility (nothing would change). An account with no facility
 * yet (only possible for one written by hand) reads "Assigns … to X".
 */
export function facilityMoveSummary(account, currentFacilityName, chosenFacilityName) {
  if (!chosenFacilityName || chosenFacilityName === currentFacilityName) return null;
  if (!currentFacilityName) return `Assigns ${account.fullName} to ${chosenFacilityName} when you save.`;
  return `Moves ${account.fullName} from ${currentFacilityName} to ${chosenFacilityName} when you save.`;
}

/** The Profile photo section's explanation, above Remove photo (Business Rule 41). */
export const REMOVE_PHOTO_HINT = "For a photo that is unsuitable. They are told, and the removal is recorded in the Audit Log.";

/** The Remove photo confirmation, naming who and what happens. */
export function removePhotoConfirmationText(account) {
  return `Remove the profile photo of ${account.fullName}? Their initials will show instead, and they will be told `
    + "an administrator removed it. They can choose a new photo.";
}

/** The Suspend confirmation, naming who and what happens. */
export function suspendConfirmationText(account) {
  return `Suspend ${account.fullName} (${account.phone})? They will be signed out immediately and unable to sign in `
    + "until an administrator reactivates the account.";
}

/* ---------- Details: the phone and facility checks (Business Rules 17 and 45) ---------- */

/** The server's own sentences for a staff account left without its facility (AdminUserService.assignFacility). */
export const DETAILS_MESSAGES = {
  phoneBlank: "Enter their phone number.",
  hospitalId: "Choose the hospital this staff member works at.",
  bloodBankId: "Choose the blood bank this staff member works at.",
};

/**
 * Every problem in the Details form, keyed as the server's fieldErrors are; an empty object means it can be saved. The
 * phone is judged by the sign-in phone rule (lib/phoneNumber.js, the twin of PhoneNumber.normalize, Business Rule 13);
 * a hospital is required for hospital staff and a blood bank for blood bank staff (Business Rule 14's rule).
 */
export function accountDetailsProblems(account, { phone, hospitalId, bloodBankId }) {
  const problems = {};
  if (!String(phone ?? "").trim()) problems.phone = DETAILS_MESSAGES.phoneBlank;
  else if (!normalizePhone(phone)) problems.phone = PHONE_MESSAGE;
  // A new number must start with a Sierra Leone mobile prefix (Business Rule 13); keeping their own never fails it.
  else if (normalizePhone(phone) !== account.phone && mobilePrefixProblem(normalizePhone(phone))) {
    problems.phone = mobilePrefixProblem(normalizePhone(phone));
  }
  return { ...problems, ...missingFacilityProblems(account.role, { hospitalId, bloodBankId }) };
}

/**
 * The facility a role needs and has not been given (Business Rule 14, the twin of AdminUserService.assignFacility's
 * "required" half): a hospital for hospital staff, a blood bank for blood bank staff, nothing for an administrator.
 * Keyed as the server's fieldErrors are, with the server's own sentences; shared by the Manage box's Details and the
 * Create staff account form. The other half (a facility the role must not carry) cannot arise from either form, which
 * sends only the one the role calls for.
 */
export function missingFacilityProblems(role, { hospitalId, bloodBankId }) {
  if (role === "HOSPITAL_STAFF" && !hospitalId) return { hospitalId: DETAILS_MESSAGES.hospitalId };
  if (role === "BLOOD_BANK_STAFF" && !bloodBankId) return { bloodBankId: DETAILS_MESSAGES.bloodBankId };
  return {};
}

/**
 * Whether Save would change anything. The phone is compared as it would be stored, so their own number typed another
 * way ("076 900 005" for +23276900005) is not a change; only the facility the role uses counts.
 */
export function accountDetailsChanged(account, { phone, hospitalId, bloodBankId }) {
  const typed = normalizePhone(phone) ?? String(phone ?? "").trim();
  if (typed !== account.phone) return true;
  if (account.role === "HOSPITAL_STAFF" && (hospitalId || "") !== (account.hospitalId ?? "")) return true;
  if (account.role === "BLOOD_BANK_STAFF" && (bloodBankId || "") !== (account.bloodBankId ?? "")) return true;
  return false;
}

/** The green line under a whole new number: what they will sign in with from now on, grouped for reading. */
export function newPhoneNote(account, phone) {
  const normalized = normalizePhone(phone);
  if (!normalized || normalized === account.phone || mobilePrefixProblem(normalized)) return null;
  return `They will sign in with ${formatPhoneForDisplay(normalized)} from their next sign-in.`;
}
