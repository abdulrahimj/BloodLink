/* BloodLink — a donor's recovery key (Business Rule 46): shown once after Create account, and used on the Sign in page
   to set a new password without staff or an administrator. The twin of the server's RecoveryKeys: a key is 12 capital
   letters and digits with the look-alikes left out (no O or 0, no I, L or 1), shown "K7MP-4QXD-9WRT"; spaces, hyphens
   and small letters are ignored when one is typed. The server still decides. */

import { phoneProblem } from "./phoneNumber.js";
import { passwordProblem } from "./passwordRules.js";

/** Word for word the server's RecoveryKeys.FORMAT_MESSAGE. */
export const RECOVERY_KEY_FORMAT_MESSAGE =
  "Enter your 12-character recovery key, like K7MP-4QXD-9WRT. Letters and numbers only.";

/** The browser's own hint when a look-alike is typed, since keys are copied from paper. */
export const RECOVERY_KEY_LOOKALIKE_MESSAGE =
  "A recovery key never contains O, 0, I, L or 1. Check the characters you copied.";

export const RECOVERY_MESSAGES = {
  keyBlank: "Enter your recovery key.",
  passwordBlank: "Choose a new password.",
  confirmBlank: "Type your new password again.",
  confirmMismatch: "Passwords do not match.",
};

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const LENGTH = 12;

/** What is left once spaces and hyphens are removed and letters made capitals. */
const compact = (typed) => String(typed ?? "").replace(/[\s-]/g, "").toUpperCase();

/** "K7MP4QXD9WRT" for a typed key the server would read, or null; the twin of RecoveryKeys.normalize. */
export function normalizeRecoveryKey(typed) {
  const value = compact(typed);
  return value.length === LENGTH && [...value].every((c) => ALPHABET.includes(c)) ? value : null;
}

/**
 * The key box's problem as it is filled in: a look-alike (O, 0, I, L, 1) or any other wrong character, and too many
 * characters, at once; too few only once the box is left (`finished`). Null while it could still become a key.
 */
export function liveRecoveryKeyProblem(typed, { finished = false } = {}) {
  const value = compact(typed);
  if (!value) return finished ? RECOVERY_MESSAGES.keyBlank : null;
  if (/[O0IL1]/.test(value)) return RECOVERY_KEY_LOOKALIKE_MESSAGE;
  if (![...value].every((c) => ALPHABET.includes(c)) || value.length > LENGTH) return RECOVERY_KEY_FORMAT_MESSAGE;
  if (value.length < LENGTH) return finished ? RECOVERY_KEY_FORMAT_MESSAGE : null;
  return null;
}

/**
 * Every problem in the "Use my recovery key" form, keyed as the server's fieldErrors are; {} when it can be sent. The
 * phone is judged by the sign-in format only (an account from before the mobile prefix list still recovers).
 */
export function recoveryResetProblems({ phone, recoveryKey, newPassword, confirmPassword }) {
  const problems = {
    phone: phoneProblem(phone),
    recoveryKey: liveRecoveryKeyProblem(recoveryKey, { finished: true }),
    newPassword: newPassword ? passwordProblem(newPassword) : RECOVERY_MESSAGES.passwordBlank,
    confirmPassword: !confirmPassword
      ? RECOVERY_MESSAGES.confirmBlank
      : confirmPassword !== newPassword ? RECOVERY_MESSAGES.confirmMismatch : null,
  };
  return Object.fromEntries(Object.entries(problems).filter(([, message]) => message));
}

/**
 * Profile Settings' new key (Business Rule 46) can be saved only once it is kept: copied with the Copy button or
 * downloaded. `kept` is "copied", "downloaded" or null; `copyFailed` when the browser refused to copy.
 */
export function canSaveNewKey(kept) {
  return kept === "copied" || kept === "downloaded";
}

/** The line under the key saying what to do before Save, and what was done. */
export function keptKeyLine(kept, copyFailed = false) {
  if (kept === "copied") return "Copied. Paste it somewhere safe, then save it.";
  if (kept === "downloaded") return "Downloaded. Keep the file somewhere safe, then save it.";
  if (copyFailed) return "Your browser didn't let us copy it. Use Download instead, then save it.";
  return "Copy or download your new key first. Save unlocks after that.";
}

/** "12 Dec 2026" in UTC, the day a key was made. */
export function formatKeyDate(createdAt) {
  return new Date(createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** Profile Settings' line: "Recovery key made on 12 Dec 2026." or, with none, that they have none yet. */
export function recoveryKeyStatusLine(createdAt) {
  return createdAt ? `Recovery key made on ${formatKeyDate(createdAt)}.` : "You don't have a recovery key yet.";
}

/**
 * The text file Download saves. The phone number is left out on purpose: a lost file then holds only half of what a
 * reset needs.
 */
export function recoveryKeyFileText(recoveryKey, createdAt) {
  return [
    "BloodLink recovery key",
    "",
    `    ${recoveryKey}`,
    "",
    createdAt ? `Made on ${formatKeyDate(createdAt)}.` : null,
    "If you forget your password, open BloodLink's Sign in page, choose \"Forgot password?\", then",
    "\"Use my recovery key\", and enter your phone number, this key and a new password.",
    "The key works once. After you use it, BloodLink gives you a new one.",
    "Keep it private: anyone with this key and your phone number can set a new password.",
    "",
  ].filter((line) => line !== null).join("\r\n");
}
