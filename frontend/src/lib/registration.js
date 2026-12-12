/* BloodLink — the Register form's checks as the donor fills it in (Business Rule 45): each field judged by the twin of
   the server's rule, which problems to show and when, and what is still needed before Create account is enabled.
   The server still decides everything. */

import { areaProblem } from "./areaName.js";
import { dateOfBirthProblem } from "./donorAge.js";
import { optionalEmailProblem } from "./emailAddress.js";
import { passwordProblem } from "./passwordRules.js";
import { nameProblem } from "./personName.js";
import { livePhoneState, phoneProblem } from "./phoneNumber.js";

export const TERMS_MESSAGE = "Please accept the terms and conditions to continue.";

/** The words for each field in the "still needed" line, in the form's own order. */
const FIELD_WORDS = [
  ["fullName", "full name"],
  ["phone", "phone number"],
  ["email", "email"],
  ["dateOfBirth", "date of birth"],
  ["gender", "gender"],
  ["address", "area or community"],
  ["password", "password"],
  ["confirmPassword", "password confirmation"],
  ["acceptedTerms", "the terms box"],
];

/**
 * Every field's problem right now, keyed by the API's field names ({} when the form may be sent). Blood group is not
 * here: "I don't know yet", or no choice at all, is allowed (Business Rule 28).
 */
export function registrationProblems(form, agreed, today) {
  const problems = {
    fullName: nameProblem(form.fullName),
    phone: phoneProblem(form.phone, { newNumber: true }),
    email: optionalEmailProblem(form.email),
    dateOfBirth: dateOfBirthProblem(form.dateOfBirth, today),
    gender: form.gender ? null : "Choose your gender.",
    address: areaProblem(form.address),
    password: form.password ? passwordProblem(form.password) : "Create a password.",
    confirmPassword: !form.confirmPassword
      ? "Type your password again."
      : form.confirmPassword !== form.password ? "Passwords do not match." : null,
    acceptedTerms: agreed ? null : TERMS_MESSAGE,
  };
  return Object.fromEntries(Object.entries(problems).filter(([, message]) => message));
}

/**
 * The message to show under one field, or null: the server's own answer first (until the field changes), then the
 * browser's check once the donor has left the field or pressed Create. The phone is shown as it is typed: a wrong
 * character or too many digits at once, a number still too short only once they have finished.
 */
export function visibleProblem(field, { form, problems, touched, submitted, serverErrors }) {
  if (serverErrors?.[field]) return serverErrors[field];
  const finished = Boolean(touched[field] || submitted);
  if (field === "phone") {
    return livePhoneState(form.phone, { finished, newNumber: true }).message ?? (finished ? problems.phone ?? null : null);
  }
  return finished ? problems[field] ?? null : null;
}

/** Up to this many missing parts are named; more get one general sentence, so the line stays one line. */
const MAX_NAMED = 3;

/**
 * The line under the disabled Create account button: nothing until the donor has `started` (an empty form explains
 * itself, and the page must still fit a 1100×720 window); then "To continue, complete: gender and the terms box." for
 * up to three missing parts, or one general sentence for more; null once nothing is missing.
 */
export function stillNeededLine(problems, { started = true } = {}) {
  const words = FIELD_WORDS.filter(([field]) => problems[field]).map(([, word]) => word);
  if (words.length === 0 || !started) return null;
  if (words.length > MAX_NAMED) {
    return problems.acceptedTerms
      ? "Fill in the form and tick the terms box to continue."
      : "Fill in every field above to continue.";
  }
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
  return `To continue, complete: ${list}.`;
}

/** Whether the donor has begun: a box left, a choice made or anything typed (the date and the terms box included). */
export function hasStarted(form, agreed, touched) {
  return agreed || Object.values(touched).some(Boolean) || Object.values(form).some((value) => String(value ?? "").trim() !== "");
}
