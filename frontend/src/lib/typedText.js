/* BloodLink — the tidying every checked free-text field gets before it is judged (Business Rule 45), the twin of the
   server's TypedText character for character: one Unicode form (NFC), curly apostrophes made straight, any run of
   spaces, tabs, line breaks or no-break spaces made one space, and spaces at either end removed. A character that does
   not belong is left for the rule to refuse, never deleted. */

// Spelled out (not \s, which in JavaScript covers more characters than Java's) so both sides collapse the same set.
const SPACES = /[ \t\n\r\f\v ]+/g;

/** The tidied text, "" for null or undefined. Only the plain space is trimmed, as the server does. */
export function tidyTypedText(raw) {
  if (raw == null) return "";
  return String(raw)
    .normalize("NFC")
    .replace(/[‘’]/g, "'")
    .replace(SPACES, " ")
    .replace(/^ +| +$/g, "");
}
