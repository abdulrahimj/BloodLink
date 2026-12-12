/* BloodLink — the checks on the Admin Console's "Create New" blood bank or hospital form (Business Rules 19 and 45):
   the twins, word for word, of the server's FacilityName and FacilityPhone, plus AreaName's location wording
   (lib/areaName.js). The contact phone is a Sierra Leone number, 8 digits after the country code, judged by
   lib/phoneNumber.js exactly as a sign-in phone (Business Rule 13), and the server stores it as +232 and 8 digits.
   The server still decides. */

import { tidyTypedText } from "./typedText.js";
import { locationProblem } from "./areaName.js";
import { PHONE_MESSAGE, normalizePhone } from "./phoneNumber.js";

export const FACILITY_NAME_MAX_LENGTH = 100;

export const FACILITY_NAME_MESSAGES = {
  blank: "Enter a name.",
  tooLong: "A name can be at most 100 characters.",
  otherScript: "Use English letters for the name. Accents such as é are fine.",
  symbol: "A facility name can only contain letters, numbers, spaces and the marks . , - ' & ( )",
  punctuation:
    "Start with a letter or number, don't put two marks such as ,, or -- side by side, and put brackets in pairs around words, e.g. (PCMH).",
  tooFewLetters: "Enter the name in words, e.g. Holy Spirit Hospital.",
};

export const FACILITY_PHONE_MESSAGES = {
  blank: "Enter a contact phone number.",
  invalid: PHONE_MESSAGE,
};

/** Marks that may not touch each other in a name; brackets are judged on their own. */
const NAME_MARKS = ".,-'&";
const IS_LETTER = /^\p{L}$/u;
const IS_LATIN = /^\p{Script=Latin}$/u;
const IS_MARK = /^\p{M}$/u;

const isDigit = (c) => c >= "0" && c <= "9";
/** A letter (Latin, by the time this is asked), an accent mark following one, or a digit. */
const isWordChar = (c) => isDigit(c) || IS_LETTER.test(c) || IS_MARK.test(c);

/** The server's sentence for why a facility name is refused, or null when it is acceptable. Judged after tidying. */
export function facilityNameProblem(raw) {
  const m = FACILITY_NAME_MESSAGES;
  const name = tidyTypedText(raw);
  if (!name) return m.blank;
  if (name.length > FACILITY_NAME_MAX_LENGTH) return m.tooLong;

  let otherScript = false;
  let symbol = false;
  let letters = 0;
  for (const ch of name) {
    if (IS_LETTER.test(ch)) {
      letters += 1;
      if (!IS_LATIN.test(ch)) otherScript = true;
    } else if (IS_MARK.test(ch) || isDigit(ch) || ch === " " || NAME_MARKS.includes(ch) || ch === "(" || ch === ")") {
      // An accent mark, a digit, a space, a bracket or one of the allowed marks.
    } else {
      symbol = true;
    }
  }
  if (otherScript) return m.otherScript;
  if (symbol) return m.symbol;

  const first = name[0];
  const last = name[name.length - 1];
  if (!isWordChar(first) || !(isWordChar(last) || last === "." || last === ")")) return m.punctuation;
  let open = false;
  for (let i = 0; i < name.length; i += 1) {
    const c = name[i];
    if (i > 0 && NAME_MARKS.includes(c) && NAME_MARKS.includes(name[i - 1])) return m.punctuation;
    if (c === "(") {
      if (open || i + 1 >= name.length || !isWordChar(name[i + 1])) return m.punctuation;
      open = true;
    } else if (c === ")") {
      const before = name[i - 1];
      if (!open || !(isWordChar(before) || before === ".")) return m.punctuation;
      open = false;
    }
  }
  if (open) return m.punctuation;
  return letters >= 3 ? null : m.tooFewLetters;
}

/** The server's sentence for why a contact phone is refused, or null: the sign-in phone rule (Business Rule 13). */
export function facilityPhoneProblem(raw) {
  if (!String(raw ?? "").trim()) return FACILITY_PHONE_MESSAGES.blank;
  return normalizePhone(raw) ? null : FACILITY_PHONE_MESSAGES.invalid;
}

/** Every field's problem on the form, keyed as the server's fieldErrors are; an empty object means it can be sent. */
export function facilityFormProblems(form) {
  const problems = {};
  const name = facilityNameProblem(form.name);
  const location = locationProblem(form.location);
  const contactPhone = facilityPhoneProblem(form.contactPhone);
  if (name) problems.name = name;
  if (location) problems.location = location;
  if (contactPhone) problems.contactPhone = contactPhone;
  return problems;
}

/** The form as it is sent: each field tidied (spacing only), so what is stored is what the administrator saw. */
export function facilityPayload(form) {
  return {
    name: tidyTypedText(form.name),
    location: tidyTypedText(form.location),
    contactPhone: tidyTypedText(form.contactPhone),
  };
}
