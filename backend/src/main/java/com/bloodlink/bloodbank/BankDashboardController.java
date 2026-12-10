package com.bloodlink.bloodbank;

import java.util.UUID;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import com.bloodlink.bloodbank.dto.BankDashboardResponse;
import com.bloodlink.security.AuthenticatedUser;

/** The Blood Bank Dashboard's figures for the signed-in staff member's own bank (Business Rule 44). */
@RestController
public class BankDashboardController {

    private final BankDashboardService dashboard;

    BankDashboardController(BankDashboardService dashboard) {
        this.dashboard = dashboard;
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
}
