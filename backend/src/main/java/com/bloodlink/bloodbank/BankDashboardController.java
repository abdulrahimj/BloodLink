package com.bloodlink.bloodbank;

import java.util.UUID;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.bloodlink.bloodbank.dto.BankDashboardResponse;
import com.bloodlink.bloodbank.dto.BankStockTrendResponse;
import com.bloodlink.security.AuthenticatedUser;

/**
 * The Blood Bank Dashboard's figures, and the Blood Inventory page's stock trend, for the signed-in staff member's own
 * bank (Business Rule 44).
 */
@RestController
public class BankDashboardController {

    private final BankDashboardService dashboard;
    private final BankStockTrendService stockTrend;

    BankDashboardController(BankDashboardService dashboard, BankStockTrendService stockTrend) {
        this.dashboard = dashboard;
        this.stockTrend = stockTrend;
    }

    /**
     * Active BLOOD_BANK_STAFF of this bank only. SecurityConfig admits any signed-in role to GET /api/blood-banks/**,
     * so the service refuses everyone else (403) before anything is read.
     */
    @GetMapping("/api/blood-banks/{bloodBankId}/overview")
    public BankDashboardResponse overview(@PathVariable UUID bloodBankId,
                                          @AuthenticationPrincipal AuthenticatedUser principal) {
        return dashboard.overview(bloodBankId, principal);
    }

    /**
     * This bank's usable units at the end of each of the last 30 days, for one blood group ({@code bloodType}) or all
     * eight. Active BLOOD_BANK_STAFF of this bank only, refused in the service as above.
     */
    @GetMapping("/api/blood-banks/{bloodBankId}/stock-trend")
    public BankStockTrendResponse stockTrend(@PathVariable UUID bloodBankId,
                                             @RequestParam(required = false) String bloodType,
                                             @AuthenticationPrincipal AuthenticatedUser principal) {
        return stockTrend.trend(bloodBankId, principal, bloodType);
    }
}
