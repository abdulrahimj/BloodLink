/* BloodLink — the rule for a donor's "Area or community" at registration (Business Rule 45), the twin of the server's
   AreaName word for word: at most 100 characters; Latin-alphabet letters (accents included), the digits 0-9, spaces and
   the marks , . - ' /; starts with a letter or number, ends with a letter, number or full stop, never two marks side by
   side, and at least two letters. The server still decides. */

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

const MARKS = ",.-'/";
const IS_LETTER = /^\p{L}$/u;
const IS_LATIN = /^\p{Script=Latin}$/u;
const IS_MARK = /^\p{M}$/u;

/** The server's sentence for why the area is refused, or null when it is acceptable. Judged after tidying. */
export function areaProblem(raw) {
  const area = tidyTypedText(raw);
  if (!area) return AREA_MESSAGES.blank;
  if (area.length > AREA_MAX_LENGTH) return AREA_MESSAGES.tooLong;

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
  if (otherScript) return AREA_MESSAGES.otherScript;
  if (symbol) return AREA_MESSAGES.symbol;

  const first = area[0];
  const last = area[area.length - 1];
  if (MARKS.includes(first) || (MARKS.includes(last) && last !== ".")) return AREA_MESSAGES.punctuation;
  for (let i = 1; i < area.length; i += 1) {
    if (MARKS.includes(area[i]) && MARKS.includes(area[i - 1])) return AREA_MESSAGES.punctuation;
  }
  return letters >= 2 ? null : AREA_MESSAGES.tooFewLetters;
}
