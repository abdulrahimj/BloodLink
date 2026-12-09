package com.bloodlink.admin.report;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import com.bloodlink.admin.report.dto.ReportDtos.CountRow;
import com.bloodlink.admin.report.dto.ReportDtos.DonationReport;
import com.bloodlink.admin.report.dto.ReportDtos.DonorReport;
import com.bloodlink.admin.report.dto.ReportDtos.MonthRow;
import com.bloodlink.admin.report.dto.ReportDtos.RequestReport;
import com.bloodlink.admin.report.dto.ReportDtos.StockBankRow;
import com.bloodlink.admin.report.dto.ReportDtos.StockGroupRow;
import com.bloodlink.admin.report.dto.ReportDtos.StockReport;
import com.bloodlink.admin.report.dto.ReportDtos.AppealSummary;
import com.bloodlink.admin.report.dto.ReportDtos.UrgencyRow;
import com.bloodlink.admin.report.dto.ReportDtos.WriteOffReport;

/**
 * The Admin Reports CSV downloads (Business Rule 23), built from the same objects the page shows.
 * Formula injection defused with an apostrophe, text cells quoted, UTF-8 with a BOM and CRLF rows.
 */
public final class ReportCsv {

    /** The UTF-8 byte-order mark (U+FEFF), built from its code point so it is visible here. */
    private static final String BOM = String.valueOf((char) 0xFEFF);
    private static final String NEWLINE = "\r\n";

    private final StringBuilder out = new StringBuilder(BOM);

    private ReportCsv() {
    }

    /**
     * One text cell, safe for a spreadsheet: apostrophe-prefixed if it would otherwise
     * be read as a formula, then quoted. Null is an empty cell.
     */
    static String text(String value) {
        if (value == null) {
            return "";
        }
        String safe = !value.isEmpty() && "=+-@\t\r".indexOf(value.charAt(0)) >= 0 ? "'" + value : value;
        return "\"" + safe.replace("\"", "\"\"") + "\"";
    }

    /** Writes one row: numbers bare, everything else through {@link #text}. */
    private ReportCsv row(Object... cells) {
        for (int i = 0; i < cells.length; i++) {
            if (i > 0) out.append(',');
            Object cell = cells[i];
            out.append(cell instanceof Number number ? number.toString() : text(cell == null ? null : cell.toString()));
        }
        out.append(NEWLINE);
        return this;
    }

    private ReportCsv blank() {
        out.append(NEWLINE);
        return this;
    }

    private ReportCsv countTable(String heading, String countHeading, List<CountRow> rows) {
        blank().row(heading, countHeading);
        rows.forEach(r -> row(r.label(), r.count()));
        return this;
    }

    private byte[] bytes() {
        return out.toString().getBytes(StandardCharsets.UTF_8);
    }

    /** "75.0%", or "No data" when nothing was decided — the same wording as the page. */
    static String percent(Double rate) {
        return rate == null ? "No data" : String.format(Locale.ENGLISH, "%.1f%%", rate * 100);
    }

    // ---------- one file per section ----------

    public static byte[] stock(StockReport report, LocalDate today) {
        return stock(report, today, "all blood banks");
    }

    public static byte[] stock(StockReport report, LocalDate today, String scope) {
        ReportCsv csv = new ReportCsv()
            .row("BloodLink report", "Stock overview (" + scope + ")")
            .row("As of", today.toString())
            .blank()
            .row("Measure", "Units")
            // Usable stock only (Business Rules 23 and 24): expired units are not stock, and
            // appear only on their own row, never inside the two figures before it.
            .row("Total usable units", report.totalUnits())
            .row("Usable units expiring within " + report.expiringSoonWindowDays() + " days", report.expiringSoonUnits())
            .row("Expired units awaiting discard (not counted as stock)", report.pastExpiryUnits())
            .blank()
            .row("Blood group", "Usable units", "Status");
        for (StockGroupRow group : report.groups()) {
            csv.row(group.bloodType(), group.units(), group.status().name());
        }
        csv.blank().row("Blood bank", "Usable units", "Critical groups", "Low groups");
        for (StockBankRow bank : report.banks()) {
            csv.row(bank.bankName(), bank.totalUnits(), bank.criticalGroups(), bank.lowGroups());
        }
        // The page's bank-by-group grid: one row per bank, one column per blood group, usable units.
        if (!report.banks().isEmpty()) {
            List<Object> header = new ArrayList<>();
            header.add("Usable units by blood bank and group");
            report.banks().get(0).groups().forEach(g -> header.add(g.bloodType()));
            csv.blank().row(header.toArray());
            for (StockBankRow bank : report.banks()) {
                List<Object> cells = new ArrayList<>();
                cells.add(bank.bankName());
                bank.groups().forEach(g -> cells.add(g.units()));
                csv.row(cells.toArray());
            }
        }
        return csv.bytes();
    }

    public static byte[] requests(RequestReport report) {
        return requests(report, null);
    }

    public static byte[] requests(RequestReport report, String scope) {
        ReportCsv csv = new ReportCsv().row("BloodLink report", "Hospital requests");
        if (scope != null) csv.row("Scope", scope);
        return csv
            .row("From", report.from().toString())
            .row("To", report.to().toString())
            .blank()
            .row("Measure", "Value")
            .row("Requests raised", report.total())
            .row("Decided (fulfilled + rejected)", report.decided())
            .row("Fulfilment rate (fulfilled / decided)", percent(report.fulfilmentRate()))
            .row("Filled by more than one blood bank", report.filledByMoreThanOneBank())
            .countTable("Status", "Requests", report.byStatus())
            .countTable("Units contributed by blood group", "Units contributed", report.byBloodType())
            .countTable("Urgency", "Requests", report.byUrgency())
            .requestDetail(report)
            .bytes();
    }

    /** The request section's deeper tables: time to fill, urgency, months, demand, hospitals, each bank's share. */
    private ReportCsv requestDetail(RequestReport report) {
        if (report.urgency() == null) {
            return this;
        }
        blank().row("Median hours from raised to filled", report.medianHoursToFill() == null ? "No data" : report.medianHoursToFill());
        blank().row("Urgency", "Raised", "Fulfilled", "Rejected", "Fulfilment rate", "Median hours to fill");
        for (UrgencyRow u : report.urgency()) {
            row(u.urgency(), u.raised(), u.fulfilled(), u.rejected(), percent(u.fulfilmentRate()),
                u.medianHoursToFill() == null ? "No data" : u.medianHoursToFill());
        }
        blank().row("Month", "Requests raised", "Requests filled");
        report.byMonth().forEach(m -> row(m.label(), m.raised(), m.fulfilled()));
        blank().row("Blood group (requests not cancelled)", "Units requested", "Units received");
        report.demandByBloodType().forEach(d -> row(d.bloodType(), d.unitsRequested(), d.unitsReceived()));
        blank().row("Hospital", "Requests raised", "Fulfilled", "Rejected", "Units requested (not cancelled)", "Units received");
        report.byHospital().forEach(h -> row(h.hospitalName(), h.requests(), h.fulfilled(), h.rejected(), h.unitsRequested(), h.unitsReceived()));
        if (report.unitsByBank() != null) {
            countTable("Blood bank", "Units given in the period", report.unitsByBank());
        }
        return this;
    }

    public static byte[] donations(DonationReport report) {
        return donations(report, null);
    }

    public static byte[] donations(DonationReport report, String scope) {
        ReportCsv csv = new ReportCsv()
            .row("BloodLink report", "Donations");
        if (scope != null) csv.row("Scope", scope);
        csv
            .row("From", report.from().toString())
            .row("To", report.to().toString())
            .row("Total donations", report.total())
            .blank()
            .row("Month", "Donations");
        for (MonthRow month : report.byMonth()) {
            csv.row(month.label(), month.count());
        }
        csv.countTable("Blood bank", "Donations", report.byBank())
            .countTable("Blood group (as tested)", "Donations", report.byBloodType());
        csv.blank()
            .row("Measure", "Value")
            .row("First-time donations (the donor's first anywhere)", report.firstTimeDonations())
            .row("Repeat donations", report.total() - report.firstTimeDonations())
            .row("Different donors who gave", report.uniqueDonors())
            .blank()
            .row("Month", "First-time donations");
        report.firstTimeByMonth().forEach(m -> csv.row(m.label(), m.count()));
        if (report.appeals() != null) {
            AppealSummary a = report.appeals();
            csv.blank()
                .row("Donation appeals", "Appeals sent", "Donors reached", "Donors who said they could donate")
                .row("All blood groups", a.appealsSent(), a.donorsReached(), a.donorsAccepted());
            a.byBloodType().forEach(g -> csv.row(g.bloodType(), g.appealsSent(), g.donorsReached(), g.donorsAccepted()));
        }
        return csv.bytes();
    }

    public static byte[] donors(DonorReport report, LocalDate today) {
        return donors(report, today, null);
    }

    public static byte[] donors(DonorReport report, LocalDate today, String scope) {
        ReportCsv csv = new ReportCsv().row("BloodLink report", "Donors");
        if (scope != null) csv.row("Scope", scope);
        return csv
            .row("As of", today.toString())
            .blank()
            .row("Measure", "Donors")
            .row("Registered donors", report.total())
            .row("Eligible to donate now", report.eligible())
            .row("In the 90-day recovery period", report.inRecovery())
            .eligibleTable(report)
            .bytes();
    }

    /** Donors per blood group, with how many of them can donate today. */
    private ReportCsv eligibleTable(DonorReport report) {
        blank().row("Blood group", "Donors", "Eligible to donate now");
        for (int i = 0; i < report.byBloodType().size(); i++) {
            CountRow group = report.byBloodType().get(i);
            long eligible = report.eligibleByBloodType() == null ? 0 : report.eligibleByBloodType().get(i).count();
            row(group.label(), group.count(), eligible);
        }
        return this;
    }

    /** Section 5: units written off in the range. */
    public static byte[] writeOffs(WriteOffReport report, String scope) {
        ReportCsv csv = new ReportCsv().row("BloodLink report", "Write-offs");
        if (scope != null) csv.row("Scope", scope);
        csv.row("From", report.from().toString())
            .row("To", report.to().toString())
            .blank()
            .row("Measure", "Value")
            .row("Units written off", report.totalUnits())
            .row("Write-offs recorded", report.entries())
            .blank()
            .row("Reason", "Units", "Write-offs");
        report.byReason().forEach(r -> csv.row(r.label(), r.units(), r.entries()));
        csv.countTable("Blood group", "Units written off", report.byBloodType())
            .countTable("Blood bank", "Units written off", report.byBank())
            .blank().row("Month", "Units written off");
        report.byMonth().forEach(m -> csv.row(m.label(), m.count()));
        return csv.bytes();
    }

    /** "bloodlink-report-requests-2026-05-01-to-2026-10-15.csv". */
    public static String fileName(String section, LocalDate from, LocalDate to) {
        return "bloodlink-report-" + section + "-" + from + "-to-" + to + ".csv";
    }

    /** "bloodlink-report-stock-2026-10-15.csv", for the sections with no date range. */
    public static String fileName(String section, LocalDate asOf) {
        return "bloodlink-report-" + section + "-" + asOf + ".csv";
    }

    public static String bankFileName(String section, String bankId, LocalDate from, LocalDate to) {
        return "bloodlink-report-bank-" + bankId + "-" + section + "-" + from + "-to-" + to + ".csv";
    }

    public static String bankFileName(String section, String bankId, LocalDate asOf) {
        return "bloodlink-report-bank-" + bankId + "-" + section + "-" + asOf + ".csv";
    }
}
