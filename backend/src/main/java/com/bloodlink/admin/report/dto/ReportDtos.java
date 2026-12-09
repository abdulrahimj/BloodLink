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
        List<CountRow> byUrgency,
        Double medianHoursToFill,
        List<UrgencyRow> urgency,
        List<RequestMonthRow> byMonth,
        List<DemandRow> demandByBloodType,
        List<HospitalRow> byHospital,
        List<CountRow> unitsByBank
    ) {}

    /** One urgency level's requests raised in the range: how they ended, the fulfilment rate (null when none was
     *  decided) and the median hours from being raised to being filled (null when none was filled). */
    public record UrgencyRow(String urgency, long raised, long fulfilled, long rejected, Double fulfilmentRate,
                             Double medianHoursToFill) {}

    /** One calendar month: requests raised in it (by created_at) and requests filled in it (by closed_at). */
    public record RequestMonthRow(String month, String label, long raised, long fulfilled) {}

    /** One blood group's demand: units asked for by the requests raised in the range that were not cancelled, and
     *  the units those requests have received from every bank. */
    public record DemandRow(String bloodType, long unitsRequested, long unitsReceived) {}

    /** One hospital's requests raised in the range: how many, how they ended, and units (cancelled ones left out). */
    public record HospitalRow(String hospitalName, long requests, long fulfilled, long rejected, long unitsRequested,
                              long unitsReceived) {}

    /** One calendar month: "2026-10", "Oct 2026", and its donation count. */
    public record MonthRow(String month, String label, long count) {}

    /** Section 3. Every month in the range appears, at zero if it had no donations. */
    public record DonationReport(
        LocalDate from,
        LocalDate to,
        long total,
        List<MonthRow> byMonth,
        List<CountRow> byBank,
        List<CountRow> byBloodType,
        long firstTimeDonations,
        long uniqueDonors,
        List<MonthRow> firstTimeByMonth,
        AppealSummary appeals
    ) {}

    /** Donation appeals sent in the range: appeals, donors they reached, donors who said they could donate. */
    public record AppealSummary(long appealsSent, long donorsReached, long donorsAccepted, List<AppealGroupRow> byBloodType) {}

    /** One blood group's appeals. */
    public record AppealGroupRow(String bloodType, long appealsSent, long donorsReached, long donorsAccepted) {}

    /** Section 4. {@code eligible + inRecovery == total}; {@code eligibleByBloodType} follows {@code byBloodType}'s rows. */
    public record DonorReport(
        long total,
        long eligible,
        long inRecovery,
        List<CountRow> byBloodType,
        List<CountRow> eligibleByBloodType
    ) {}

    /** Section 5: units written off in the range (Business Rule 24), by reason, blood group, bank and month. */
    public record WriteOffReport(
        LocalDate from,
        LocalDate to,
        long totalUnits,
        long entries,
        List<WriteOffReasonRow> byReason,
        List<CountRow> byBloodType,
        List<CountRow> byBank,
        List<MonthRow> byMonth
    ) {}

    /** One reason ("EXPIRED", "Expired"): units written off for it and how many write-offs that took. */
    public record WriteOffReasonRow(String reason, String label, long units, long entries) {}
}
