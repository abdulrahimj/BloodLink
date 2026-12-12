package com.bloodlink.common;

import java.text.Normalizer;
import java.util.regex.Pattern;

/**
 * The tidying every checked free-text field gets before it is judged and stored (names and the donor's area): the
 * same characters in one Unicode form (NFC, so "é" typed two ways is one letter), curly apostrophes made straight, any
 * run of spaces, tabs, line breaks or no-break spaces made one space, and spaces at either end removed. Only spacing
 * and those look-alikes change: a character that does not belong is left for the rule to refuse, never deleted.
 * frontend/src/lib/typedText.js is its twin, character for character.
 */
public final class TypedText {

    /** Whitespace collapsed to one space; spelled out (not \s) so JavaScript's twin matches exactly the same set. */
    private static final Pattern SPACES = Pattern.compile("[ \\t\\n\\r\\f\\x0B\\u00A0]+");

    private TypedText() {
        // Utility class.
    }

    /** The tidied text, "" for null; never throws. */
    public static String tidy(String raw) {
        if (raw == null) {
            return "";
        }
        String text = Normalizer.normalize(raw, Normalizer.Form.NFC)
            // A phone keyboard often types the curly apostrophe; one spelling keeps searches and duplicates honest.
            .replace('‘', '\'')
            .replace('’', '\'');
        text = SPACES.matcher(text).replaceAll(" ");
        // Only the plain space is trimmed (it is the only space left), exactly as the twin does.
        int start = 0;
        int end = text.length();
        while (start < end && text.charAt(start) == ' ') start++;
        while (end > start && text.charAt(end - 1) == ' ') end--;
        return text.substring(start, end);
    }
}
