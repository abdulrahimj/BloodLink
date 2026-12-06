package com.bloodlink.admin;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.bloodlink.admin.dto.DashboardStockResponse;
import com.bloodlink.admin.report.ReportSummaryService;

/** Read-only citywide dashboard endpoints; SecurityConfig restricts this path to ADMIN. */
@RestController
@RequestMapping("/api/admin/dashboard")
public class AdminDashboardController {

    private final ReportSummaryService reportSummaryService;

    AdminDashboardController(ReportSummaryService reportSummaryService) {
        this.reportSummaryService = reportSummaryService;
    }

    /** Current usable stock per blood group, with the same totals and thresholds as Admin Reports. */
    @GetMapping("/stock")
    public DashboardStockResponse stock() {
        return reportSummaryService.dashboardStock(reportSummaryService.stockDate());
    }
}