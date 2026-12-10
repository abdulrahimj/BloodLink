package com.bloodlink.hospital;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.bloodlink.hospital.dto.StockTrendResponse;
import com.bloodlink.security.AuthenticatedUser;

/** Usable stock day by day, per blood bank and citywide, for the Blood Availability chart (Business Rule 43). */
@RestController
public class HospitalStockTrendController {

    private final HospitalStockTrendService trend;

    HospitalStockTrendController(HospitalStockTrendService trend) {
        this.trend = trend;
    }

    /** HOSPITAL_STAFF only (SecurityConfig, and again in the service). {@code days} 7 | 30 | 90; {@code bloodType} optional. */
    @GetMapping("/api/hospital/stock-trend")
    public StockTrendResponse trend(@AuthenticationPrincipal AuthenticatedUser principal,
                                    @RequestParam(required = false) String bloodType,
                                    @RequestParam(required = false) Integer days) {
        return trend.trend(principal, bloodType, days);
    }
}
