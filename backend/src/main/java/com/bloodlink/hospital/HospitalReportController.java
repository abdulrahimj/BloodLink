package com.bloodlink.hospital;

import java.time.LocalDate;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.bloodlink.hospital.dto.HospitalRequestReportResponse;
import com.bloodlink.security.AuthenticatedUser;

/** Aggregate request reports for the hospital attached to the signed-in staff account. */
@RestController
@RequestMapping("/api/hospital/reports")
public class HospitalReportController {

    private final HospitalReportSummaryService reports;

    HospitalReportController(HospitalReportSummaryService reports) {
        this.reports = reports;
    }

    @GetMapping("/requests")
    public HospitalRequestReportResponse requests(
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
        @AuthenticationPrincipal AuthenticatedUser principal
    ) {
        return reports.requests(principal, from, to);
    }
}