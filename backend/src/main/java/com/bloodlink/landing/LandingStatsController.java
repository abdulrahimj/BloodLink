package com.bloodlink.landing;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Public, no sign-in needed (SecurityConfig, PasswordChangeGate): the landing page's three figures (Business Rule 48),
 * totals only.
 */
@RestController
public class LandingStatsController {

    private final LandingStatsService landingStatsService;

    LandingStatsController(LandingStatsService landingStatsService) {
        this.landingStatsService = landingStatsService;
    }

    /** Registered donors, fulfilled requests and usable units across Makeni, at most five minutes old. */
    @GetMapping("/api/public/stats")
    public LandingStatsResponse stats() {
        return landingStatsService.stats();
    }
}
