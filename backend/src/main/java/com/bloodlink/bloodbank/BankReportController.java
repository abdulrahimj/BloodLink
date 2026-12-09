package com.bloodlink.bloodbank;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.UUID;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.bloodlink.admin.report.ReportCsv;
import com.bloodlink.admin.report.ReportRange;
import com.bloodlink.admin.report.dto.ReportDtos.DonationReport;
import com.bloodlink.admin.report.dto.ReportDtos.DonorReport;
import com.bloodlink.admin.report.dto.ReportDtos.RequestReport;
import com.bloodlink.admin.report.dto.ReportDtos.StockReport;
import com.bloodlink.admin.report.dto.ReportDtos.WriteOffReport;
import com.bloodlink.domain.BloodBank;
import com.bloodlink.security.AuthenticatedUser;

/** Read-only aggregate reports scoped to the authenticated bank staff member's own bank. */
@RestController
@RequestMapping("/api/blood-banks/{bloodBankId}/reports/summary")
public class BankReportController {
    private final ActingBankResolver bankResolver;
    private final BankReportSummaryService reports;

    BankReportController(ActingBankResolver bankResolver, BankReportSummaryService reports) {
        this.bankResolver = bankResolver;
        this.reports = reports;
    }

    @GetMapping("/stock")
    public StockReport stock(@PathVariable UUID bloodBankId, @AuthenticationPrincipal AuthenticatedUser principal) {
        var bank = ownBank(bloodBankId, principal);
        return reports.stock(bank.getId(), bank.getName(), reports.stockDate());
    }

    @GetMapping("/requests")
    public RequestReport requests(@PathVariable UUID bloodBankId,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
        @AuthenticationPrincipal AuthenticatedUser principal) {
        ownBank(bloodBankId, principal);
        return reports.requests(bloodBankId, range(from, to));
    }

    @GetMapping("/donations")
    public DonationReport donations(@PathVariable UUID bloodBankId,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
        @AuthenticationPrincipal AuthenticatedUser principal) {
        var bank = ownBank(bloodBankId, principal);
        return reports.donations(bank.getId(), bank.getName(), range(from, to));
    }

    @GetMapping("/donors")
    public DonorReport donors(@PathVariable UUID bloodBankId, @AuthenticationPrincipal AuthenticatedUser principal) {
        ownBank(bloodBankId, principal);
        return reports.donors(bloodBankId, LocalDate.now(ZoneOffset.UTC));
    }

    @GetMapping("/write-offs")
    public WriteOffReport writeOffs(@PathVariable UUID bloodBankId,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
        @AuthenticationPrincipal AuthenticatedUser principal) {
        var bank = ownBank(bloodBankId, principal);
        return reports.writeOffs(bank.getId(), bank.getName(), range(from, to));
    }

    @GetMapping("/write-offs/export")
    public ResponseEntity<byte[]> exportWriteOffs(@PathVariable UUID bloodBankId,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
        @AuthenticationPrincipal AuthenticatedUser principal) {
        var bank = ownBank(bloodBankId, principal);
        ReportRange range = range(from, to);
        return csv(ReportCsv.writeOffs(reports.writeOffs(bank.getId(), bank.getName(), range), bank.getName()),
            ReportCsv.bankFileName("write-offs", bloodBankId.toString(), range.from(), range.to()));
    }

    @GetMapping("/stock/export")
    public ResponseEntity<byte[]> exportStock(@PathVariable UUID bloodBankId, @AuthenticationPrincipal AuthenticatedUser principal) {
        var bank = ownBank(bloodBankId, principal);
        LocalDate today = reports.stockDate();
        return csv(ReportCsv.stock(reports.stock(bank.getId(), bank.getName(), today), today, bank.getName()),
            ReportCsv.bankFileName("stock", bank.getId().toString(), today));
    }

    @GetMapping("/requests/export")
    public ResponseEntity<byte[]> exportRequests(@PathVariable UUID bloodBankId,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
        @AuthenticationPrincipal AuthenticatedUser principal) {
        ownBank(bloodBankId, principal);
        ReportRange range = range(from, to);
        return csv(ReportCsv.requests(reports.requests(bloodBankId, range), "Requests this bank contributed to or declined"),
            ReportCsv.bankFileName("requests", bloodBankId.toString(), range.from(), range.to()));
    }

    @GetMapping("/donations/export")
    public ResponseEntity<byte[]> exportDonations(@PathVariable UUID bloodBankId,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
        @AuthenticationPrincipal AuthenticatedUser principal) {
        var bank = ownBank(bloodBankId, principal);
        ReportRange range = range(from, to);
        return csv(ReportCsv.donations(reports.donations(bank.getId(), bank.getName(), range), bank.getName()),
            ReportCsv.bankFileName("donations", bloodBankId.toString(), range.from(), range.to()));
    }

    @GetMapping("/donors/export")
    public ResponseEntity<byte[]> exportDonors(@PathVariable UUID bloodBankId, @AuthenticationPrincipal AuthenticatedUser principal) {
        ownBank(bloodBankId, principal);
        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        return csv(ReportCsv.donors(reports.donors(bloodBankId, today), today, "Donors who have donated at this bank"),
            ReportCsv.bankFileName("donors", bloodBankId.toString(), today));
    }

    private BloodBank ownBank(UUID requestedId, AuthenticatedUser principal) {
        BloodBank bank = bankResolver.resolveOwnBank(principal, "view this bank's reports");
        if (!bank.getId().equals(requestedId)) {
            throw new AccessDeniedException("You can only view reports for your own blood bank.");
        }
        return bank;
    }

    private static ReportRange range(LocalDate from, LocalDate to) {
        return ReportRange.resolve(from, to, LocalDate.now(ZoneOffset.UTC));
    }

    private static ResponseEntity<byte[]> csv(byte[] body, String fileName) {
        return ResponseEntity.ok().contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
            .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(fileName).build().toString())
            .body(body);
    }
}
