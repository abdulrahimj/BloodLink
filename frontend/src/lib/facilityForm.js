/* BloodLink — the checks on the Admin Console's "Create New" blood bank or hospital form (Business Rules 19 and 45):
   the twins, word for word, of the server's FacilityName and FacilityPhone, plus AreaName's location wording
   (lib/areaName.js). The contact phone is display only, so it is checked for shape and kept as typed, never converted
   to +232 as a person's phone is. The server still decides. */

import { tidyTypedText } from "./typedText.js";
import { locationProblem } from "./areaName.js";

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

export const FACILITY_PHONE_MAX_LENGTH = 32;

export const FACILITY_PHONE_MESSAGES = {
  blank: "Enter a contact phone number.",
  tooLong: "A contact phone can be at most 32 characters.",
  symbol: "A contact phone can only contain numbers, spaces, a + at the start, - ( ) and an extension such as ext. 12.",
  punctuation:
    "Check the punctuation: a + goes only at the start, a dash sits between digits, and brackets go in pairs around digits, e.g. (022).",
  digitCount: "A contact phone needs 8 to 15 digits, e.g. 076 900 005 or +232 22 223 344.",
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

/** An extension at the end, after a space: "ext. 12", "Ext 12", "x12", "x. 12", up to six digits. */
const EXTENSION = /^(.*?) +(?:ext|x)\.? *([0-9]{1,6})$/i;
const MAIN_CHARACTERS = /^[0-9 +()-]+$/;

/** The server's sentence for why a contact phone is refused, or null when it is acceptable. Judged after tidying. */
export function facilityPhoneProblem(raw) {
  const m = FACILITY_PHONE_MESSAGES;
  const phone = tidyTypedText(raw);
  if (!phone) return m.blank;
  if (phone.length > FACILITY_PHONE_MAX_LENGTH) return m.tooLong;

  const extension = EXTENSION.exec(phone);
  const main = extension ? extension[1] : phone;
  if (!main || !MAIN_CHARACTERS.test(main)) return m.symbol;

  if (main.indexOf("+", 1) >= 0) return m.punctuation;
  const first = main[0];
  if (!(first === "+" || first === "(" || isDigit(first)) || !isDigit(main[main.length - 1])) return m.punctuation;
  let open = false;
  let digits = 0;
  for (let i = 0; i < main.length; i += 1) {
    const c = main[i];
    if (isDigit(c)) {
      digits += 1;
    } else if (c === "-") {
      if (i === 0 || i === main.length - 1 || !isDigit(main[i - 1]) || !isDigit(main[i + 1])) return m.punctuation;
    } else if (c === "(") {
      if (open || i + 1 >= main.length || !isDigit(main[i + 1])) return m.punctuation;
      open = true;
    } else if (c === ")") {
      if (!open || !isDigit(main[i - 1])) return m.punctuation;
      open = false;
    } else if (c === "+" && (i + 1 >= main.length || !isDigit(main[i + 1]))) {
      return m.punctuation;
    }
  }
  if (open) return m.punctuation;
  return digits >= 8 && digits <= 15 ? null : m.digitCount;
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
