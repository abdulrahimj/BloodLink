package com.bloodlink.hospital.dto;

import java.time.LocalDate;
import java.util.List;

/**
 * The hospital's request cohort report (Business Rule 38): the requests it raised in the range, and every unit they
 * received, whenever it arrived. Aggregate figures only, never individual request details. The fields after
 * {@code byStatus} were appended in December 2026 for the redesigned page, so earlier readers are unaffected.
 */
public record HospitalRequestReportResponse(
    LocalDate from,
    LocalDate to,
    long totalRequests,
    long unitsRequested,
    long unitsReceived,
    long openRequests,
    long openEmergencies,
    List<MonthRow> byMonth,
    List<BloodGroupRow> byBloodType,
    List<CountRow> byStatus,
    /** FULFILLED ÷ (FULFILLED + REJECTED), Business Rule 23's formula; null when none of the cohort is decided. */
    Double fulfilmentRate,
    /** The median hours from raised to fully supplied over the cohort's FULFILLED requests; null when none. */
    Double medianHoursToFill,
    /** ROUTINE, URGENT and EMERGENCY, always all three. */
    List<UrgencyRow> byUrgency,
    /** Units the cohort received from each blood bank, every bank listed, most first. */
    List<CountRow> unitsByBank
) {
    /** One UTC month of raising: requests and units asked for, units since received, requests since fulfilled. */
    public record MonthRow(String month, String label, long requestCount, long unitsRequested, long unitsReceived,
                           long fulfilledCount) {}
    public record BloodGroupRow(String bloodType, long requestedUnits, long receivedUnits) {}
    public record CountRow(String label, long count) {}
    public record UrgencyRow(String urgency, long raised, long fulfilled, long rejected, Double fulfilmentRate,
                             Double medianHoursToFill) {}
}
