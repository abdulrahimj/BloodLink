package com.bloodlink.hospital;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.bloodlink.hospital.dto.HospitalDashboardResponse;
import com.bloodlink.security.AuthenticatedUser;

/** The Hospital Dashboard's figures for the signed-in staff member's own hospital (Business Rule 43). */
@RestController
public class HospitalDashboardController {

    private final HospitalDashboardService dashboard;

    HospitalDashboardController(HospitalDashboardService dashboard) {
        this.dashboard = dashboard;
    }

    /** HOSPITAL_STAFF only (SecurityConfig, and again in the service): every card, chart and alert, in one answer. */
    @GetMapping("/api/hospital/dashboard")
    public HospitalDashboardResponse dashboard(@AuthenticationPrincipal AuthenticatedUser principal) {
        return dashboard.dashboard(principal);
    }
}
