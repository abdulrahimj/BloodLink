/* BloodLink — the Sign in form's checks before sending (Business Rule 45). The phone is the sign-in credential, judged
   by lib/phoneNumber.js, the twin of the server's PhoneNumber.normalize (Business Rule 13), with the server's own
   message; it describes only what was typed, so it reveals nothing about which numbers are registered (the server's
   400 does the same). The password is only required, never judged against Business Rule 30: a password set before
   that rule must still sign in, and only the server can say whether it is right. The server still decides. */

import { PHONE_MESSAGE, normalizePhone } from "./phoneNumber.js";

export const SIGN_IN_MESSAGES = {
  phoneBlank: "Enter your phone number.",
  passwordBlank: "Enter your password.",
};

/** Every problem in the form, keyed as the server's fieldErrors are; {} when it can be sent. */
export function signInProblems({ phone, password }) {
  const problems = {};
  if (!String(phone ?? "").trim()) problems.phone = SIGN_IN_MESSAGES.phoneBlank;
  else if (!normalizePhone(phone)) problems.phone = PHONE_MESSAGE;
  // Only spaces is blank, as the server's @NotBlank judges it; spaces inside a real password are kept as typed.
  if (!String(password ?? "").trim()) problems.password = SIGN_IN_MESSAGES.passwordBlank;
  return problems;
}
