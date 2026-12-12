/* BloodLink — the email format check (Business Rules 18 and 45), the twin of the server's EmailAddress word for word:
   name@domain.tld, lower-cased, no edge or double dots, at most 64 characters before the @ and 254 in all. Optional for
   donors, required for staff and administrators. No network check. The server still decides. */

const FORMAT =
  /^(?!\.)(?!.*\.\.)[a-z0-9._%+-]+(?<!\.)@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

export const EMAIL_MESSAGES = {
  optional: "Enter a valid email address, like name@example.com — or leave it blank.",
  required: "Enter a valid email address, like name@example.com.",
  missing: "Email address is required",
};

function wellFormed(raw) {
  const email = raw.trim().toLowerCase();
  const at = email.indexOf("@");
  return email.length <= 254 && at > 0 && at <= 64 && FORMAT.test(email);
}

/** A donor's email: blank is fine (no email), anything else must be well formed. Null when acceptable. */
export function optionalEmailProblem(raw) {
  if (!raw || !raw.trim()) return null;
  return wellFormed(raw) ? null : EMAIL_MESSAGES.optional;
}

/** A staff or administrator email: required and well formed. Null when acceptable. */
export function requiredEmailProblem(raw) {
  if (!raw || !raw.trim()) return EMAIL_MESSAGES.missing;
  return wellFormed(raw) ? null : EMAIL_MESSAGES.required;
}
