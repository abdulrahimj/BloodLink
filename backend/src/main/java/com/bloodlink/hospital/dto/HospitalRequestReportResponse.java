package com.bloodlink.hospital.dto;

import java.time.LocalDate;
import java.util.List;

/** The hospital's request cohort report; contains aggregate figures only, never individual request details. */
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
    List<CountRow> byStatus
) {
    public record MonthRow(String month, String label, long requestCount, long unitsRequested) {}
    public record BloodGroupRow(String bloodType, long requestedUnits, long receivedUnits) {}
    public record CountRow(String label, long count) {}
}