package com.bloodlink.booking;

import java.time.LocalDate;
import java.time.LocalTime;

import com.bloodlink.web.error.InvalidFieldException;

/**
 * The times a donation visit may be booked for (Business Rule 29): every half hour from 8:00 am to 4:00 pm, Sierra
 * Leone time (UTC, the injected clock's zone). A visit today must be at a time still to come. One copy of the rule,
 * shared by booking and by the wording of every booking notice; V40's CHECK holds the same slots in the database.
 */
public final class VisitTimes {

    /** The first and last times a visit may start, and the step between them. */
    public static final LocalTime FIRST = LocalTime.of(8, 0);
    public static final LocalTime LAST = LocalTime.of(16, 0);
    public static final int STEP_MINUTES = 30;

    private VisitTimes() {}

    /**
     * Refuses (a 400 on visitTime) a time outside 8:00 am to 4:00 pm, one not on the hour or half past, and, for a visit
     * today, one that has already passed ({@code now} is the current UTC time of day).
     */
    public static void requireBookable(LocalTime time, LocalDate date, LocalDate today, LocalTime now) {
        if (time.isBefore(FIRST) || time.isAfter(LAST)) {
            throw new InvalidFieldException("visitTime", "Choose a time between 8:00 am and 4:00 pm");
        }
        if (time.getMinute() % STEP_MINUTES != 0 || time.getSecond() != 0 || time.getNano() != 0) {
            throw new InvalidFieldException("visitTime", "Choose a time on the hour or at half past");
        }
        if (date.equals(today) && !time.isAfter(now)) {
            throw new InvalidFieldException("visitTime", "That time has already passed today. Choose a later time or another day");
        }
    }

    /** "9:30 am", "12:00 pm", "4:00 pm": how every booking notice says a time. */
    public static String inWords(LocalTime time) {
        int hour = time.getHour() % 12 == 0 ? 12 : time.getHour() % 12;
        return "%d:%02d %s".formatted(hour, time.getMinute(), time.getHour() < 12 ? "am" : "pm");
    }
}
