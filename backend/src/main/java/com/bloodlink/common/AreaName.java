package com.bloodlink.common;

import java.util.regex.Pattern;

import com.bloodlink.web.error.InvalidFieldException;

/**
 * The rule for a donor's "Area or community" at registration (Business Rule 45), e.g. "Wusum, Makeni" or
 * "12 Lunsar Road": tidied first ({@link TypedText#tidy}), at most 100 characters, only Latin-alphabet letters
 * (accents included), the digits 0-9, spaces and the marks , . - ' /; it starts with a letter or number, ends with a
 * letter, number or full stop, never has two marks side by side, and holds at least two letters. Existing addresses
 * are never re-judged. frontend/src/lib/areaName.js is its twin, word for word.
 */
public final class AreaName {

    /** The request field: the Donor column is "address", shown on the form as "Area or community". */
    public static final String FIELD = "address";

    public static final int MAX_LENGTH = 100;

    public static final String BLANK = "Enter your area or community.";
    public static final String TOO_LONG = "An area or community can be at most 100 characters.";
    public static final String OTHER_SCRIPT = "Use English letters for the area. Accents such as é are fine.";
    public static final String HAS_SYMBOL =
        "An area or community can only contain letters, numbers, spaces and the marks , . - ' /";
    public static final String BAD_PUNCTUATION =
        "Start with a letter or number, end with a letter, number or full stop, and don't put two marks such as ,, or -- side by side.";
    public static final String TOO_FEW_LETTERS = "Enter the name of your area or community, e.g. Wusum, Makeni.";

    private static final String MARKS = ",.-'/";

    private static final Pattern IS_LETTER = Pattern.compile("\\p{L}");
    private static final Pattern IS_LATIN = Pattern.compile("\\p{IsLatin}");
    private static final Pattern IS_MARK = Pattern.compile("\\p{M}");

    private AreaName() {
        // Utility class.
    }

    /** Why the area is refused, as one sentence, or null when it is acceptable. Judged after tidying. */
    public static String problemWith(String raw) {
        String area = TypedText.tidy(raw);
        if (area.isEmpty()) {
            return BLANK;
        }
        if (area.length() > MAX_LENGTH) {
            return TOO_LONG;
        }

        boolean otherScript = false;
        boolean symbol = false;
        int letters = 0;
        for (int i = 0; i < area.length(); ) {
            int cp = area.codePointAt(i);
            i += Character.charCount(cp);
            String ch = new String(Character.toChars(cp));
            if (IS_LETTER.matcher(ch).matches()) {
                letters++;
                if (!IS_LATIN.matcher(ch).matches()) otherScript = true;
            } else if (IS_MARK.matcher(ch).matches() || (cp >= '0' && cp <= '9') || cp == ' ' || MARKS.indexOf(cp) >= 0) {
                // An accent mark, a digit, a space or one of the allowed marks.
            } else {
                symbol = true;
            }
        }
        if (otherScript) return OTHER_SCRIPT;
        if (symbol) return HAS_SYMBOL;

        // Every remaining character is allowed, so only its arrangement is left to judge.
        char first = area.charAt(0);
        char last = area.charAt(area.length() - 1);
        if (MARKS.indexOf(first) >= 0 || (MARKS.indexOf(last) >= 0 && last != '.')) {
            return BAD_PUNCTUATION;
        }
        for (int i = 1; i < area.length(); i++) {
            if (MARKS.indexOf(area.charAt(i)) >= 0 && MARKS.indexOf(area.charAt(i - 1)) >= 0) {
                return BAD_PUNCTUATION;
            }
        }
        return letters >= 2 ? null : TOO_FEW_LETTERS;
    }

    /** The area as it is stored: tidied and checked. Throws InvalidFieldException on "address" (a 400) when refused. */
    public static String normalize(String raw) {
        String problem = problemWith(raw);
        if (problem != null) {
            throw new InvalidFieldException(FIELD, problem);
        }
        return TypedText.tidy(raw);
    }
}
