/* BloodLink — the one rule for a person's full name (Business Rule 45), the twin of the server's PersonName word for
   word: used by Register, Profile Settings and the Admin Console's Create staff account form. At most 100 characters;
   only letters of the Latin alphabet (accents such as é included), spaces, hyphens, apostrophes and full stops; each
   name starts with a letter, a hyphen or apostrophe sits between letters and a full stop follows one; at least two real
   names (initials do not count). Capitals are kept as typed. The server still decides. */

import { tidyTypedText } from "./typedText.js";

export const NAME_MAX_LENGTH = 100;

export const NAME_MESSAGES = {
  blank: "Enter a full name.",
  tooLong: "A name can be at most 100 characters.",
  number: "A name can't contain numbers.",
  otherScript: "Use English letters for the name. Accents such as é are fine.",
  symbol: "A name can only contain letters, spaces, hyphens (-), apostrophes (') and full stops (.).",
  punctuation:
    "Each name must start with a letter. Put a hyphen or apostrophe only between letters, and a full stop only after one.",
  twoNames: "Enter both a first name and a last name.",
};

const IS_LETTER = /^\p{L}$/u;
const IS_LATIN = /^\p{Script=Latin}$/u;
const IS_MARK = /^\p{M}$/u;
const IS_NUMBER = /^\p{N}$/u;

// By the time a name's shape is judged every letter is known to be Latin, so a letter here is any letter plus accents.
const LETTER = "\\p{L}\\p{M}*";
const SEGMENT = `(?:${LETTER})+(?:['-](?:${LETTER})+)*`;
const WORD = new RegExp(`^${SEGMENT}(?:\\.${SEGMENT})*\\.?$`, "u");

/** A real name rather than initials: some part between its full stops has two or more letters ("Jr." yes, "M.S." no). */
function isFullName(word) {
  return word.split(".").some((part) => [...part].filter((ch) => IS_LETTER.test(ch)).length >= 2);
}

/** The server's sentence for why the name is refused, or null when it is acceptable. Judged after tidying. */
export function nameProblem(raw) {
  const name = tidyTypedText(raw);
  if (!name) return NAME_MESSAGES.blank;
  if (name.length > NAME_MAX_LENGTH) return NAME_MESSAGES.tooLong;

  let number = false;
  let otherScript = false;
  let symbol = false;
  for (const ch of name) {
    if (IS_LETTER.test(ch)) {
      if (!IS_LATIN.test(ch)) otherScript = true;
    } else if (IS_MARK.test(ch) || " -'.".includes(ch)) {
      // An accent mark, a space or one of the three allowed marks.
    } else if (IS_NUMBER.test(ch)) {
      number = true;
    } else {
      symbol = true;
    }
  }
  if (number) return NAME_MESSAGES.number;
  if (otherScript) return NAME_MESSAGES.otherScript;
  if (symbol) return NAME_MESSAGES.symbol;

  let fullNames = 0;
  for (const word of name.split(" ")) {
    if (!WORD.test(word)) return NAME_MESSAGES.punctuation;
    if (isFullName(word)) fullNames += 1;
  }
  return fullNames >= 2 ? null : NAME_MESSAGES.twoNames;
}

/** The name as it will be stored (tidied), for sending; the server tidies it too. */
export function tidyName(raw) {
  return tidyTypedText(raw);
}
