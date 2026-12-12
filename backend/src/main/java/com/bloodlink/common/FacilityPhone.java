package com.bloodlink.common;

import com.bloodlink.web.error.InvalidFieldException;
import com.bloodlink.web.error.InvalidPhoneNumberException;

/**
 * The rule for a new blood bank's or hospital's contact phone (Business Rules 19 and 45, the project owner's decision):
 * a Sierra Leone number, 8 digits after the country code, typed local (076900005) or international (+232 76 900 005),
 * exactly as a sign-in phone. It is judged by {@link PhoneNumber#normalize}, the one implementation of Business Rule 13,
 * and stored in its one format (+232 and 8 digits), so every number in the system is written the same way. Unlike a
 * sign-in phone it is not unique (two facilities may share a switchboard) and nothing signs in with it. Only the field
 * and the blank message differ. frontend/src/lib/facilityForm.js is its twin, word for word.
 */
public final class FacilityPhone {

    public static final String FIELD = "contactPhone";

    public static final String BLANK = "Enter a contact phone number.";

    /** Business Rule 13's own sentence, naming both accepted formats. */
    public static final String INVALID = PhoneNumber.MESSAGE;

    private FacilityPhone() {
        // Utility class.
    }

    /** Why the contact phone is refused, as one sentence, or null when it is acceptable. */
    public static String problemWith(String raw) {
        if (raw == null || raw.isBlank()) {
            return BLANK;
        }
        try {
            PhoneNumber.normalize(raw);
            return null;
        } catch (InvalidPhoneNumberException refused) {
            return INVALID;
        }
    }

    /** The phone as it is stored, +232 and 8 digits. Throws InvalidFieldException on "contactPhone" (a 400) when refused. */
    public static String normalize(String raw) {
        String problem = problemWith(raw);
        if (problem != null) {
            throw new InvalidFieldException(FIELD, problem);
        }
        return PhoneNumber.normalize(raw);
    }
}
