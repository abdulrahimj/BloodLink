package com.bloodlink.common;

import java.util.regex.Pattern;

import com.bloodlink.web.error.InvalidFieldException;

/**
 * Format check for a donor's optional email (Business Rule 18): name@domain.tld, no network lookup, to catch typos.
 * Stricter than @Email (which accepts name@gmail); non-Latin addresses are not supported.
 */
public final class EmailAddress {

    /**
     * Applied after trimming and lower-casing: local part of letters, digits and ._%+- with no edge or double dot;
     * domain labels without edge hyphens, each followed by a dot; a 2–24 letter top-level domain.
     */
    private static final Pattern FORMAT = Pattern.compile(
        "^(?!\\.)(?!.*\\.\\.)[a-z0-9._%+-]+(?<!\\.)"
            + "@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+"
            + "[a-z]{2,24}$"
    );

    private static final int MAX_LOCAL_PART = 64;
    private static final int MAX_LENGTH = 254;

    private static final String MESSAGE =
        "Enter a valid email address, like name@example.com — or leave it blank.";

    /** For staff and administrators, who must have an email (Business Rule 18), so "leave it blank" is not offered. */
    private static final String REQUIRED_MESSAGE = "Enter a valid email address, like name@example.com.";

    /** Shown when a staff or administrator email is left empty. */
    public static final String MISSING_MESSAGE = "Email address is required";

    private EmailAddress() {
        // Utility class.
    }

    /**
     * The same format check for an email that must be given (staff and administrators: Business Rule 14's creation and
     * Business Rule 16's Profile Settings, Business Rule 45): blank is a 400 on "email" saying it is required, and a
     * malformed one a 400 without "or leave it blank". Replaced the looser @Email those two used to rely on.
     */
    public static String normalizeRequired(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new InvalidFieldException("email", MISSING_MESSAGE);
        }
        try {
            return normalizeOptional(raw);
        } catch (InvalidFieldException ex) {
            throw new InvalidFieldException("email", REQUIRED_MESSAGE);
        }
    }

    /**
     * Normalises an optional email: blank becomes null (never "", which V13 forbids), else trimmed, lower-cased
     * and format-checked; throws InvalidFieldException on "email" (a 400) if malformed.
     */
    public static String normalizeOptional(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }

        String email = raw.trim().toLowerCase();
        int at = email.indexOf('@');
        boolean withinLimits = email.length() <= MAX_LENGTH && at > 0 && at <= MAX_LOCAL_PART;

        if (!withinLimits || !FORMAT.matcher(email).matches()) {
            throw new InvalidFieldException("email", MESSAGE);
        }
        return email;
    }
}
