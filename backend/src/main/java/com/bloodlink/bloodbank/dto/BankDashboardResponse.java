package com.bloodlink.bloodbank.dto;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * GET /api/blood-banks/{bloodBankId}/overview (Business Rule 44): the Blood Bank Dashboard's figures for the caller's
 * own bank, all counted by the database. Aggregates only, plus the display reference and hospital of its oldest open
 * requests; no donor's name and no patient reference. The charts cover the last twelve calendar months, this one
 * included ({@code from} to {@code to}, UTC); {@code today} is the UTC date every figure is judged on.
 */
public record BankDashboardResponse(
    UUID bloodBankId,
    String bloodBankName,
    LocalDate today,
    LocalDate from,
    LocalDate to,
    Cards cards,
    /** All eight groups, usable units only (Business Rule 24), with Business Rule 3's level. */
    List<StockGroup> stock,
    int criticalBelow,
    int lowBelow,
    Alerts alerts,
    Attention attention,
    List<MonthRow> byMonth,
    Outcomes outcomes
) {

    /**
     * The five summary cards. Open requests are the ones this bank's dashboard lists (open, not declined by it,
     * Business Rule 20); visits are BOOKED ones dated today or later (Business Rule 29); registered donors are its
     * roster (Business Rule 21) and eligible ones those Business Rule 2 lets give today.
     */
    public record Cards(
        long usableUnits,
        long expiringSoonUnits,
        long openRequests,
        long openEmergencies,
        /** Units still outstanding over those open requests (requested minus received from every bank). */
        long unitsStillNeeded,
        long donationsThisMonth,
        long donationsLastMonth,
        long upcomingVisits,
        long visitsToday,
        /** The first booked visit after today, or null. */
        LocalDate nextVisitDate,
        /** Its time, "09:30" (Business Rule 29). */
        String nextVisitTime,
        long registeredDonors,
        long eligibleDonors,
        /** Every donation ever recorded at this bank, to today (the Donations card's figure); appended last. */
        long donationsTotal,
        /** Every unit this bank has ever given to hospital requests (its contributions, Business Rule 20), to now. */
        long unitsIssuedTotal,
        /** Of those, the units given this UTC calendar month. */
        long unitsIssuedThisMonth
    ) {}

    /** One group's usable units and level (CRITICAL, LOW or SUFFICIENT, Business Rule 3). */
    public record StockGroup(String bloodType, int units, String status) {}

    /** Expiring soon: usable batches with units expiring within {@code windowDays}; expired: past expiry, units left. */
    public record Alerts(ExpiryAlert expiringSoon, ExpiryAlert expired, int windowDays) {}

    /** Units, batches and groups affected, and the earliest expiry date among them (null when none). */
    public record ExpiryAlert(long units, long batches, long bloodGroups, LocalDate earliestExpiry) {}

    /** The oldest open emergency and the oldest open request this bank can still act on (null when none). */
    public record Attention(OpenRequest oldestEmergency, OpenRequest oldestOpen) {}

    /** One open request, by its display reference (Business Rule 35), never its patient reference. */
    public record OpenRequest(String reference, String hospitalName, String bloodType, String urgencyLevel,
                              long unitsOutstanding, Instant createdAt) {}

    /**
     * One month: donations recorded here (by donation date), units into stock (new batches from donations and Add New
     * Batch, by when received), units supplied to hospitals (this bank's contributions) and units written off.
     */
    public record MonthRow(String month, String label, long donations, long unitsIn, long unitsSupplied,
                           long unitsWrittenOff) {}

    /**
     * Requests this bank answered in the period (its first contribution or its decline, whichever came first), by its
     * answer: all the units it asked for given by this bank, some of them, or declined.
     */
    public record Outcomes(long suppliedInFull, long suppliedInPart, long declined) {}
}
