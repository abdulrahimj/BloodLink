package com.bloodlink.common;

import java.util.regex.Pattern;

import com.bloodlink.web.error.InvalidFieldException;

/**
 * The one rule for a person's full name, wherever one is entered (Business Rule 45): donor registration, Profile
 * Settings, an administrator creating a staff account and the first-administrator settings. Existing names are never
 * re-judged; the rule runs only when a name is entered or changed. frontend/src/lib/personName.js is its twin, word
 * for word.
 * <ul>
 *   <li>Tidied first ({@link TypedText#tidy}): spacing collapsed, curly apostrophes made straight.</li>
 *   <li>At most 100 characters.</li>
 *   <li>Only letters of the Latin alphabet (accents such as é included), spaces, hyphens, apostrophes and full stops:
 *       no numbers, symbols, emoji, or invisible characters (which could make one name look like another).</li>
 *   <li>Each name starts with a letter; a hyphen or apostrophe sits between letters ("Mary-Jane", "O'Neil"); a full
 *       stop follows a letter ("Mohamed S. Kamara", "Jr.").</li>
 *   <li>At least two names of two or more letters each: a first name and a last name, in the one field.</li>
 * </ul>
 * Capital letters are kept exactly as typed.
 */
public final class PersonName {

    /** The request field every name payload uses, so a refusal lands under the right box. */
    public static final String FIELD = "fullName";

    public static final int MAX_LENGTH = 100;

    /** A first name and a last name; initials do not count towards it. */
    public static final int MIN_NAMES = 2;

    public static final String BLANK = "Enter a full name.";
    public static final String TOO_LONG = "A name can be at most 100 characters.";
    public static final String HAS_NUMBER = "A name can't contain numbers.";
    public static final String OTHER_SCRIPT = "Use English letters for the name. Accents such as é are fine.";
    public static final String HAS_SYMBOL =
        "A name can only contain letters, spaces, hyphens (-), apostrophes (') and full stops (.).";
    public static final String BAD_PUNCTUATION =
        "Each name must start with a letter. Put a hyphen or apostrophe only between letters, and a full stop only after one.";
    public static final String NEEDS_TWO_NAMES = "Enter both a first name and a last name.";

    /** One letter: a Latin-alphabet letter and any accents typed after it as separate marks. */
    private static final String LETTER = "(?:[\\p{L}&&\\p{IsLatin}]\\p{M}*)";
    /** Letters, joined by single hyphens or apostrophes: "Mary-Jane", "O'Neil". */
    private static final String SEGMENT = LETTER + "+(?:['-]" + LETTER + "+)*";
    /** One name: segments joined by full stops, optionally ending in one ("S.", "M.S.", "Jr."). */
    private static final Pattern WORD = Pattern.compile(SEGMENT + "(?:\\." + SEGMENT + ")*\\.?");

    private static final Pattern IS_LETTER = Pattern.compile("\\p{L}");
    private static final Pattern IS_LATIN = Pattern.compile("\\p{IsLatin}");
    private static final Pattern IS_MARK = Pattern.compile("\\p{M}");
    private static final Pattern IS_NUMBER = Pattern.compile("\\p{N}");

    private PersonName() {
        // Utility class.
    }

    /**
     * Why the name is refused, as one sentence, or null when it is acceptable. Judged after tidying, so stray spaces
     * never cause a refusal. Never repeats the name.
     */
    public static String problemWith(String raw) {
        String name = TypedText.tidy(raw);
        if (name.isEmpty()) {
            return BLANK;
        }
        if (name.length() > MAX_LENGTH) {
            return TOO_LONG;
        }

        // Every character on its own first, so the message names the real mistake (a number, another alphabet, a symbol).
        boolean number = false;
        boolean otherScript = false;
        boolean symbol = false;
        for (int i = 0; i < name.length(); ) {
            int cp = name.codePointAt(i);
            i += Character.charCount(cp);
            String ch = new String(Character.toChars(cp));
            if (IS_LETTER.matcher(ch).matches()) {
                if (!IS_LATIN.matcher(ch).matches()) otherScript = true;
            } else if (IS_MARK.matcher(ch).matches() || " -'.".indexOf(cp) >= 0) {
                // An accent mark, a space or one of the three allowed marks.
            } else if (IS_NUMBER.matcher(ch).matches()) {
                number = true;
            } else {
                symbol = true;
            }
        }
        if (number) return HAS_NUMBER;
        if (otherScript) return OTHER_SCRIPT;
        if (symbol) return HAS_SYMBOL;

        // Then each name's shape, and whether there are two real names among them.
        int fullNames = 0;
        for (String word : name.split(" ")) {
            if (!WORD.matcher(word).matches()) {
                return BAD_PUNCTUATION;
            }
            if (isFullName(word)) {
                fullNames++;
            }
        }
        return fullNames >= MIN_NAMES ? null : NEEDS_TWO_NAMES;
    }

    /**
     * The name as it is stored: tidied and checked. Throws InvalidFieldException on "fullName" (a 400) when refused.
     */
    public static String normalize(String raw) {
        String problem = problemWith(raw);
        if (problem != null) {
            throw new InvalidFieldException(FIELD, problem);
        }
        return TypedText.tidy(raw);
    }

    /**
     * Whether one name is a real name rather than initials: some part between its full stops has two or more letters
     * (accents not counted separately). "Kamara" and "Jr." are; "S." and "M.S." are not.
     */
    private static boolean isFullName(String word) {
        for (String part : word.split("\\.")) {
            int letters = 0;
            for (int i = 0; i < part.length(); ) {
                int cp = part.codePointAt(i);
                i += Character.charCount(cp);
                if (IS_LETTER.matcher(new String(Character.toChars(cp))).matches()) letters++;
            }
            if (letters >= 2) return true;
        }
        return false;
    }
}
