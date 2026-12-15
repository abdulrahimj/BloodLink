/* BloodLink — the screens a signed-in account passes before its portal (Business Rules 27 and 46): a temporary password
   is replaced first, then an account with no recovery key makes one. The server enforces both gates on every request;
   these only choose the screen and word it. */

import { mustChangePassword } from "./passwordChange.js";

/** True when the account must make a recovery key before reaching anything else (and its password is its own). */
export function recoveryKeyRequired(user) {
  return Boolean(user?.recoveryKeyRequired) && !mustChangePassword(user);
}

/**
 * Which screen a signed-in account sees: "password" (Set your own password), "recoveryKey" (Make your recovery key)
 * or "portal". The order is the server's: the password gate answers before the key gate.
 */
export function gateScreen(user) {
  if (mustChangePassword(user)) return "password";
  if (recoveryKeyRequired(user)) return "recoveryKey";
  return "portal";
}

/** The page's words, kept here so they are tested and not scattered through the component. */
export const MAKE_KEY_TEXT = {
  title: "Make your recovery key",
  intro: "BloodLink now gives every account a recovery key. If you ever forget your password, it lets you set a new "
    + "one yourself from the Sign in page, without waiting for anyone.",
  passwordLabel: "Your password",
  passwordBlank: "Enter your password.",
  keyTitle: "Your recovery key",
  keyIntro: "Copy or download this key, then save it. Keep it somewhere safe and private: with your phone number it "
    + "sets a new password.",
  saveLabel: "Save and continue",
  draftFailed: "Your recovery key couldn't be made just now. Check your connection and try again.",
  startAgain: "Make a new key",
};

/** The password box's problem before anything is sent, or null. */
export function makeKeyPasswordProblem(password) {
  return password ? null : MAKE_KEY_TEXT.passwordBlank;
}
