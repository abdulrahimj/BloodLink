package com.bloodlink.hospital.dto;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

import com.bloodlink.admin.dto.DashboardStockResponse;

/**
 * GET /api/hospital/dashboard (Business Rule 43): the Hospital Dashboard's figures for the caller's own hospital, all
 * counted by the database. Aggregates only, plus the reference of its oldest open request; no patient reference, note
 * or name. The charts cover the last twelve calendar months, this one included ({@code from} to {@code to}, UTC).
 */
public record HospitalDashboardResponse(
    LocalDate from,
    LocalDate to,
    Cards cards,
    Attention attention,
    /** Citywide usable stock per group, the Admin Dashboard's own figure (Business Rule 39). */
    DashboardStockResponse stock,
    List<MonthRow> byMonth,
    List<BloodGroupRow> byBloodType,
    List<StatusRow> byStatus,
    List<SupplierRow> suppliers
) {

    /**
     * The summary cards' figures. "This month" is the UTC calendar month. The fulfilment rate is FULFILLED ÷ (FULFILLED +
     * REJECTED) over requests raised in the twelve months, null when none was decided (Business Rule 23's formula).
     */
    public record Cards(
        long requestsThisMonth,
        long openRequests,
        /** Units still outstanding on the open requests (requested minus received). */
        long unitsAwaiting,
        /** Units received from any bank, by when they arrived, this month. */
        long unitsReceivedThisMonth,
        long openEmergencies,
        Double fulfilmentRate,
        long fulfilled,
        long rejected,
        /** Every request this hospital has raised, whatever its status (appended December 2026). */
        long totalRequests,
        /** Every unit any bank has given this hospital, all time (appended December 2026). */
        long unitsReceivedTotal
    ) {}

    /** The "Needs attention" figures: the oldest open request, and when the oldest open emergency was raised. */
    public record Attention(OpenRequest oldestOpen, Instant oldestEmergencySince) {}

    /** One open request, by its display reference (Business Rule 35), never its patient reference. */
    public record OpenRequest(String reference, String bloodType, String urgencyLevel, long unitsOutstanding,
                              Instant createdAt) {}

    /** One month: requests raised (by created_at) and requests filled (FULFILLED, by closed_at). */
    public record MonthRow(String month, String label, long raised, long fulfilled) {}

    /** Units asked for against units received per group, over requests raised in the period, cancelled ones left out. */
    public record BloodGroupRow(String bloodType, long requestedUnits, long receivedUnits) {}

    /** Requests raised in the period by their status now; every status listed. */
    public record StatusRow(String status, long count) {}

    /** Units each blood bank sent this hospital in the period (by when they arrived); every bank listed, most first. */
    public record SupplierRow(String bloodBankName, long units) {}
}
