package com.bloodlink.common;

import java.util.regex.Pattern;

import com.bloodlink.web.error.InvalidFieldException;

/**
 * The rule for a place typed as words (Business Rule 45): a donor's "Area or community" at registration, e.g. "Wusum,
 * Makeni" or "12 Lunsar Road", and a new blood bank's or hospital's location (Business Rules 19 and 45). Tidied first
 * ({@link TypedText#tidy}), at most 100 characters, only Latin-alphabet letters (accents included), the digits 0-9,
 * spaces and the marks , . - ' /; it starts with a letter or number, ends with a letter, number or full stop, never has
 * two marks side by side, and holds at least two letters. The two uses differ only in their wording and field. Existing
 * values are never re-judged. frontend/src/lib/areaName.js is its twin, word for word.
 */
public final class AreaName {

    /** The request field for a donor: the Donor column is "address", shown on the form as "Area or community". */
    public static final String FIELD = "address";

    /** The request field for a facility's location. */
    public static final String LOCATION_FIELD = "location";

    public static final int MAX_LENGTH = 100;

    public static final String BLANK = "Enter your area or community.";
    public static final String TOO_LONG = "An area or community can be at most 100 characters.";
    public static final String OTHER_SCRIPT = "Use English letters for the area. Accents such as é are fine.";
    public static final String HAS_SYMBOL =
        "An area or community can only contain letters, numbers, spaces and the marks , . - ' /";
    public static final String BAD_PUNCTUATION =
        "Start with a letter or number, end with a letter, number or full stop, and don't put two marks such as ,, or -- side by side.";
    public static final String TOO_FEW_LETTERS = "Enter the name of your area or community, e.g. Wusum, Makeni.";

    /** The sentences for each mistake, so a donor's area and a facility's location can share one rule. */
    record Wording(String blank, String tooLong, String otherScript, String symbol, String punctuation, String tooFewLetters) {}

    private static final Wording DONOR_AREA =
        new Wording(BLANK, TOO_LONG, OTHER_SCRIPT, HAS_SYMBOL, BAD_PUNCTUATION, TOO_FEW_LETTERS);

    /** A blood bank's or hospital's location (Business Rule 19), worded for the administrator filling it in. */
    static final Wording FACILITY_LOCATION = new Wording(
        "Enter the location.",
        "A location can be at most 100 characters.",
        "Use English letters for the location. Accents such as é are fine.",
        "A location can only contain letters, numbers, spaces and the marks , . - ' /",
        BAD_PUNCTUATION,
        "Enter the location in words, e.g. Kabala Road, Makeni.");

    private static final String MARKS = ",.-'/";

    private static final Pattern IS_LETTER = Pattern.compile("\\p{L}");
    private static final Pattern IS_LATIN = Pattern.compile("\\p{IsLatin}");
    private static final Pattern IS_MARK = Pattern.compile("\\p{M}");

    private AreaName() {
        // Utility class.
    }

    /** Why a donor's area is refused, as one sentence, or null when it is acceptable. Judged after tidying. */
    public static String problemWith(String raw) {
        return problem(raw, DONOR_AREA);
    }

    /** A donor's area as it is stored: tidied and checked. Throws InvalidFieldException on "address" (a 400). */
    public static String normalize(String raw) {
        return normalize(raw, DONOR_AREA, FIELD);
    }

    /** Why a facility's location is refused, or null: the same rule, worded for a location. */
    public static String locationProblem(String raw) {
        return problem(raw, FACILITY_LOCATION);
    }

    /** A facility's location as it is stored: tidied and checked. Throws InvalidFieldException on "location" (a 400). */
    public static String normalizeLocation(String raw) {
        return normalize(raw, FACILITY_LOCATION, LOCATION_FIELD);
    }

    private static String normalize(String raw, Wording wording, String field) {
        String problem = problem(raw, wording);
        if (problem != null) {
            throw new InvalidFieldException(field, problem);
        }
        return TypedText.tidy(raw);
    }

    /** The rule itself: characters first (so the message names the real mistake), then their arrangement, then letters. */
    private static String problem(String raw, Wording w) {
        String area = TypedText.tidy(raw);
        if (area.isEmpty()) {
            return w.blank();
        }
        if (area.length() > MAX_LENGTH) {
            return w.tooLong();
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
        if (otherScript) return w.otherScript();
        if (symbol) return w.symbol();

        // Every remaining character is allowed, so only its arrangement is left to judge.
        char first = area.charAt(0);
        char last = area.charAt(area.length() - 1);
        if (MARKS.indexOf(first) >= 0 || (MARKS.indexOf(last) >= 0 && last != '.')) {
            return w.punctuation();
        }
        for (int i = 1; i < area.length(); i++) {
            if (MARKS.indexOf(area.charAt(i)) >= 0 && MARKS.indexOf(area.charAt(i - 1)) >= 0) {
                return w.punctuation();
            }
        }
        return letters >= 2 ? null : w.tooFewLetters();
    }
}
