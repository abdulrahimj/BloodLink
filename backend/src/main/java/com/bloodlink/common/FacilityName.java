package com.bloodlink.common;

import java.util.regex.Pattern;

import com.bloodlink.web.error.InvalidFieldException;

/**
 * The rule for a new blood bank's or hospital's name (Business Rules 19 and 45), e.g. "Holy Spirit Blood Bank",
 * "34 Military Hospital" or "Princess Christian Maternity Hospital (PCMH)". Tidied first ({@link TypedText#tidy}); at
 * most 100 characters; only Latin-alphabet letters (accents included), the digits 0-9 (real facility names carry
 * them), spaces and the marks . , - ' & ( ); it starts with a letter or number, ends with a letter, number, full stop or
 * closing bracket, never has two of . , - ' &amp; side by side, puts brackets in single pairs around words, and holds
 * at least three letters. Uniqueness within a type is still AdminFacilityService's (Business Rule 19).
 * frontend/src/lib/facilityForm.js is its twin, word for word.
 */
public final class FacilityName {

    public static final String FIELD = "name";

    public static final int MAX_LENGTH = 100;

    public static final String BLANK = "Enter a name.";
    public static final String TOO_LONG = "A name can be at most 100 characters.";
    public static final String OTHER_SCRIPT = "Use English letters for the name. Accents such as é are fine.";
    public static final String HAS_SYMBOL =
        "A facility name can only contain letters, numbers, spaces and the marks . , - ' & ( )";
    public static final String BAD_PUNCTUATION =
        "Start with a letter or number, don't put two marks such as ,, or -- side by side, and put brackets in pairs around words, e.g. (PCMH).";
    public static final String TOO_FEW_LETTERS = "Enter the name in words, e.g. Holy Spirit Hospital.";

    /** Marks that may not touch each other; brackets are judged on their own. */
    private static final String MARKS = ".,-'&";

    private static final Pattern IS_LETTER = Pattern.compile("\\p{L}");
    private static final Pattern IS_LATIN = Pattern.compile("\\p{IsLatin}");
    private static final Pattern IS_MARK = Pattern.compile("\\p{M}");

    private FacilityName() {
        // Utility class.
    }

    /** Why the name is refused, as one sentence, or null when it is acceptable. Judged after tidying. */
    public static String problemWith(String raw) {
        String name = TypedText.tidy(raw);
        if (name.isEmpty()) return BLANK;
        if (name.length() > MAX_LENGTH) return TOO_LONG;

        boolean otherScript = false;
        boolean symbol = false;
        int letters = 0;
        for (int i = 0; i < name.length(); ) {
            int cp = name.codePointAt(i);
            i += Character.charCount(cp);
            String ch = new String(Character.toChars(cp));
            if (IS_LETTER.matcher(ch).matches()) {
                letters++;
                if (!IS_LATIN.matcher(ch).matches()) otherScript = true;
            } else if (IS_MARK.matcher(ch).matches() || isDigit(cp) || cp == ' ' || MARKS.indexOf(cp) >= 0
                || cp == '(' || cp == ')') {
                // An accent mark, a digit, a space, a bracket or one of the allowed marks.
            } else {
                symbol = true;
            }
        }
        if (otherScript) return OTHER_SCRIPT;
        if (symbol) return HAS_SYMBOL;

        // Every character is allowed now (all letters Latin), so only the arrangement is left.
        char first = name.charAt(0);
        char last = name.charAt(name.length() - 1);
        if (!isWordChar(first) || !(isWordChar(last) || last == '.' || last == ')')) return BAD_PUNCTUATION;
        boolean open = false;
        for (int i = 0; i < name.length(); i++) {
            char c = name.charAt(i);
            if (i > 0 && MARKS.indexOf(c) >= 0 && MARKS.indexOf(name.charAt(i - 1)) >= 0) return BAD_PUNCTUATION;
            if (c == '(') {
                // Not inside another pair, and a word starts straight after it.
                if (open || i + 1 >= name.length() || !isWordChar(name.charAt(i + 1))) return BAD_PUNCTUATION;
                open = true;
            } else if (c == ')') {
                // Closes an open pair, straight after a word (or its full stop).
                char before = name.charAt(i - 1);
                if (!open || !(isWordChar(before) || before == '.')) return BAD_PUNCTUATION;
                open = false;
            }
        }
        if (open) return BAD_PUNCTUATION;

        return letters >= 3 ? null : TOO_FEW_LETTERS;
    }

    /** The name as it is stored: tidied and checked. Throws InvalidFieldException on "name" (a 400) when refused. */
    public static String normalize(String raw) {
        String problem = problemWith(raw);
        if (problem != null) {
            throw new InvalidFieldException(FIELD, problem);
        }
        return TypedText.tidy(raw);
    }

    private static boolean isDigit(int cp) {
        return cp >= '0' && cp <= '9';
    }

    /** A letter (Latin, by the time this is asked), an accent mark following one, or a digit. */
    private static boolean isWordChar(char c) {
        String ch = String.valueOf(c);
        return isDigit(c) || IS_LETTER.matcher(ch).matches() || IS_MARK.matcher(ch).matches();
    }
}
