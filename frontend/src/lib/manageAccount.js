/* BloodLink — the Admin Console's "Manage" box (Business Rule 31): which of its three sections an administrator may
   use on an account, and the box's wording. The server enforces every one of these rules anyway. */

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

/** "Reset the password for Aminata Sesay (+23276900005)? Their current password will stop working." */
export function resetConfirmationText(account) {
  return `Reset the password for ${account.fullName} (${account.phone})? Their current password will stop working.`;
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
