package com.bloodlink.common;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.bloodlink.web.error.InvalidFieldException;

/**
 * The rule for a blood bank's or hospital's contact phone (Business Rules 19 and 45). Display only: nobody signs in
 * with it, so unlike a person's phone (Business Rule 13) it is **not** converted to +232 and 8 digits; it is kept as
 * entered, only tidied, because a front desk may be a landline or carry an extension. What it must look like: digits,
 * spaces, a + only at the start and straight before a digit, dashes between digits, brackets in pairs around digits ("(022)"), and optionally an
 * extension at the end ("ext. 12", "x12"); 8 to 15 digits before the extension (15 is the international maximum); at
 * most 32 characters, the column's width. frontend/src/lib/facilityForm.js is its twin, word for word.
 */
public final class FacilityPhone {

    public static final String FIELD = "contactPhone";

    public static final int MAX_LENGTH = 32;
    public static final int MIN_DIGITS = 8;
    public static final int MAX_DIGITS = 15;

    public static final String BLANK = "Enter a contact phone number.";
    public static final String TOO_LONG = "A contact phone can be at most 32 characters.";
    public static final String HAS_SYMBOL =
        "A contact phone can only contain numbers, spaces, a + at the start, - ( ) and an extension such as ext. 12.";
    public static final String BAD_PUNCTUATION =
        "Check the punctuation: a + goes only at the start, a dash sits between digits, and brackets go in pairs around digits, e.g. (022).";
    public static final String DIGIT_COUNT = "A contact phone needs 8 to 15 digits, e.g. 076 900 005 or +232 22 223 344.";

    /** An extension at the end, after a space: "ext. 12", "Ext 12", "x12", "x. 12" (ASCII case ignored), up to six digits. */
    private static final Pattern EXTENSION = Pattern.compile("^(.*?) +(?:ext|x)\\.? *([0-9]{1,6})$", Pattern.CASE_INSENSITIVE);
    private static final Pattern MAIN_CHARACTERS = Pattern.compile("^[0-9 +()\\-]+$");

    private FacilityPhone() {
        // Utility class.
    }

    /** Why the contact phone is refused, as one sentence, or null when it is acceptable. Judged after tidying. */
    public static String problemWith(String raw) {
        String phone = TypedText.tidy(raw);
        if (phone.isEmpty()) return BLANK;
        if (phone.length() > MAX_LENGTH) return TOO_LONG;

        Matcher extension = EXTENSION.matcher(phone);
        String main = extension.matches() ? extension.group(1) : phone;
        if (main.isEmpty() || !MAIN_CHARACTERS.matcher(main).matches()) return HAS_SYMBOL;

        // A + only first, the number starting with +, a digit or "(" and ending with a digit.
        if (main.indexOf('+', 1) >= 0) return BAD_PUNCTUATION;
        char first = main.charAt(0);
        if (!(first == '+' || first == '(' || isDigit(first)) || !isDigit(main.charAt(main.length() - 1))) {
            return BAD_PUNCTUATION;
        }
        boolean open = false;
        int digits = 0;
        for (int i = 0; i < main.length(); i++) {
            char c = main.charAt(i);
            if (isDigit(c)) {
                digits++;
            } else if (c == '-') {
                if (i == 0 || i == main.length() - 1 || !isDigit(main.charAt(i - 1)) || !isDigit(main.charAt(i + 1))) {
                    return BAD_PUNCTUATION;
                }
            } else if (c == '(') {
                if (open || i + 1 >= main.length() || !isDigit(main.charAt(i + 1))) return BAD_PUNCTUATION;
                open = true;
            } else if (c == ')') {
                if (!open || !isDigit(main.charAt(i - 1))) return BAD_PUNCTUATION;
                open = false;
            } else if (c == '+' && (i + 1 >= main.length() || !isDigit(main.charAt(i + 1)))) {
                // The + is first (checked above) and must be followed straight away by the country code.
                return BAD_PUNCTUATION;
            }
        }
        if (open) return BAD_PUNCTUATION;

        return digits >= MIN_DIGITS && digits <= MAX_DIGITS ? null : DIGIT_COUNT;
    }

    /** The phone as it is stored: tidied (spacing only) and checked. Throws InvalidFieldException on "contactPhone". */
    public static String normalize(String raw) {
        String problem = problemWith(raw);
        if (problem != null) {
            throw new InvalidFieldException(FIELD, problem);
        }
        return TypedText.tidy(raw);
    }

    private static boolean isDigit(char c) {
        return c >= '0' && c <= '9';
    }
}
