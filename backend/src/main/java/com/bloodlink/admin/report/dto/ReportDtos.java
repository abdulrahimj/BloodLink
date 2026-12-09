package com.bloodlink.admin.report.dto;

import java.time.LocalDate;
import java.util.List;

import com.bloodlink.domain.enums.StockStatus;

/**
 * The Admin Reports response shapes (Business Rule 23), kept together because each is small.
 * Aggregates only: no field can hold a donor's personal details (ReportSummaryServiceTest checks).
 */
public final class ReportDtos {

    private ReportDtos() {
    }

    /** One labelled count — a blood group, status, urgency level or bank name. */
    public record CountRow(String label, long count) {}

    /** One blood group's units across every bank, and its status by Business Rule 3. */
    public record StockGroupRow(String bloodType, long units, StockStatus status) {}

    /** One bank's total units, how many of its eight groups are Critical or Low — the same per-group judgement its
     *  own inventory page makes — and the eight groups themselves (every one listed, 0 units when it holds none),
     *  for the Reports page's bank-by-group stock grid. */
    public record StockBankRow(String bankName, long totalUnits, int criticalGroups, int lowGroups,
                               List<StockGroupRow> groups) {}

    /** Section 1: usable stock only (Business Rules 23, 24); totalUnits and expiringSoonUnits exclude expired batches.
     * pastExpiryUnits is the expired units awaiting discard, reported separately (the name predates the rule). */
    public record StockReport(
        long totalUnits,
        long expiringSoonUnits,
        long pastExpiryUnits,
        int expiringSoonWindowDays,
        List<StockGroupRow> groups,
        List<StockBankRow> banks
    ) {}

    /**
     * Section 2. {@code fulfilmentRate} is fulfilled / (fulfilled + rejected), as a fraction, and null — "No data"
     * when nothing in the range has been decided. {@code byBloodType} holds units contributed during the selected
     * contribution date range: all banks in the admin report and the signed-in bank in the bank-scoped report.
     * Other request totals are based on requests raised in range.
     */
    public record RequestReport(
        LocalDate from,
        LocalDate to,
        long total,
        List<CountRow> byStatus,
        long decided,
        Double fulfilmentRate,
        long filledByMoreThanOneBank,
        List<CountRow> byBloodType,
        List<CountRow> byUrgency
    ) {}

    /** One calendar month: "2026-10", "Oct 2026", and its donation count. */
    public record MonthRow(String month, String label, long count) {}

    /** Section 3. Every month in the range appears, at zero if it had no donations. */
    public record DonationReport(
        LocalDate from,
        LocalDate to,
        long total,
        List<MonthRow> byMonth,
        List<CountRow> byBank,
        List<CountRow> byBloodType
    ) {}

    /** Section 4. {@code eligible + inRecovery == total}. */
    public record DonorReport(
        long total,
        long eligible,
        long inRecovery,
        List<CountRow> byBloodType
    ) {}
}
