package com.bloodlink.donor;

import java.time.LocalDate;

import com.bloodlink.web.error.InvalidFieldException;

/**
 * Who may register as a blood donor by age (Business Rule 45, the project owner's decision): 18 to 65 years old on the
 * day they register, "today" being the UTC date from the injected Clock. Judged only at registration: a registered
 * donor who later turns 66 is not affected by this rule. frontend/src/lib/donorAge.js is its twin, word for word.
 */
public final class DonorAge {

    public static final String FIELD = "dateOfBirth";

    public static final int MIN_AGE = 18;
    public static final int MAX_AGE = 65;

    public static final String MISSING = "Enter your date of birth.";
    public static final String IN_FUTURE = "Your date of birth can't be in the future.";
    public static final String TOO_YOUNG = "You must be at least 18 years old to register as a blood donor.";
    public static final String TOO_OLD = "You must be 65 or younger to register as a blood donor.";

    private DonorAge() {
        // Utility class.
    }

    /**
     * Whole years between the birth date and today. Done by hand (years, less one if this year's birthday has not come
     * yet) so the browser's twin can repeat it exactly; someone born on 29 February turns a year older on 1 March in
     * a year without one, as java.time's Period does.
     */
    public static int ageOn(LocalDate dateOfBirth, LocalDate today) {
        int age = today.getYear() - dateOfBirth.getYear();
        boolean birthdayStillToCome = today.getMonthValue() < dateOfBirth.getMonthValue()
            || (today.getMonthValue() == dateOfBirth.getMonthValue() && today.getDayOfMonth() < dateOfBirth.getDayOfMonth());
        return birthdayStillToCome ? age - 1 : age;
    }

    /** Why the date of birth is refused, as one sentence, or null when the donor is 18 to 65 today. */
    public static String problemWith(LocalDate dateOfBirth, LocalDate today) {
        if (dateOfBirth == null) return MISSING;
        if (dateOfBirth.isAfter(today)) return IN_FUTURE;
        int age = ageOn(dateOfBirth, today);
        if (age < MIN_AGE) return TOO_YOUNG;
        if (age > MAX_AGE) return TOO_OLD;
        return null;
    }

    /** Refuses with a 400 on "dateOfBirth" when problemWith finds a problem. */
    public static void check(LocalDate dateOfBirth, LocalDate today) {
        String problem = problemWith(dateOfBirth, today);
        if (problem != null) {
            throw new InvalidFieldException(FIELD, problem);
        }
    }
}
