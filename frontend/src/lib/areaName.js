/* BloodLink — the rule for a place typed as words (Business Rule 45): a donor's "Area or community" at registration and
   a new blood bank's or hospital's location. The twin of the server's AreaName word for word: at most 100 characters;
   Latin-alphabet letters (accents included), the digits 0-9, spaces and the marks , . - ' /; starts with a letter or
   number, ends with a letter, number or full stop, never two marks side by side, and at least two letters. The two uses
   differ only in their wording. The server still decides. */

import { tidyTypedText } from "./typedText.js";

export const AREA_MAX_LENGTH = 100;

export const AREA_MESSAGES = {
  blank: "Enter your area or community.",
  tooLong: "An area or community can be at most 100 characters.",
  otherScript: "Use English letters for the area. Accents such as é are fine.",
  symbol: "An area or community can only contain letters, numbers, spaces and the marks , . - ' /",
  punctuation:
    "Start with a letter or number, end with a letter, number or full stop, and don't put two marks such as ,, or -- side by side.",
  tooFewLetters: "Enter the name of your area or community, e.g. Wusum, Makeni.",
};

/** A blood bank's or hospital's location (Business Rule 19), worded for the administrator filling it in. */
export const LOCATION_MESSAGES = {
  blank: "Enter the location.",
  tooLong: "A location can be at most 100 characters.",
  otherScript: "Use English letters for the location. Accents such as é are fine.",
  symbol: "A location can only contain letters, numbers, spaces and the marks , . - ' /",
  punctuation: AREA_MESSAGES.punctuation,
  tooFewLetters: "Enter the location in words, e.g. Kabala Road, Makeni.",
};

const MARKS = ",.-'/";
const IS_LETTER = /^\p{L}$/u;
const IS_LATIN = /^\p{Script=Latin}$/u;
const IS_MARK = /^\p{M}$/u;

/** The server's sentence for why a donor's area is refused, or null when it is acceptable. Judged after tidying. */
export function areaProblem(raw) {
  return placeProblem(raw, AREA_MESSAGES);
}

/** The server's sentence for why a facility's location is refused, or null: the same rule, worded for a location. */
export function locationProblem(raw) {
  return placeProblem(raw, LOCATION_MESSAGES);
}

/** The rule itself: characters first (so the message names the real mistake), then their arrangement, then letters. */
function placeProblem(raw, m) {
  const area = tidyTypedText(raw);
  if (!area) return m.blank;
  if (area.length > AREA_MAX_LENGTH) return m.tooLong;

  let otherScript = false;
  let symbol = false;
  let letters = 0;
  for (const ch of area) {
    if (IS_LETTER.test(ch)) {
      letters += 1;
      if (!IS_LATIN.test(ch)) otherScript = true;
    } else if (IS_MARK.test(ch) || (ch >= "0" && ch <= "9") || ch === " " || MARKS.includes(ch)) {
      // An accent mark, a digit, a space or one of the allowed marks.
    } else {
      symbol = true;
    }
  }
  if (otherScript) return m.otherScript;
  if (symbol) return m.symbol;

  const first = area[0];
  const last = area[area.length - 1];
  if (MARKS.includes(first) || (MARKS.includes(last) && last !== ".")) return m.punctuation;
  for (let i = 1; i < area.length; i += 1) {
    if (MARKS.includes(area[i]) && MARKS.includes(area[i - 1])) return m.punctuation;
  }
  return letters >= 2 ? null : m.tooFewLetters;
}
