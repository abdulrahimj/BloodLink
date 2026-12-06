package com.bloodlink.admin.dto;

import java.util.List;

/** Read-only batch expiry and citywide critical-stock alerts for the Admin dashboard. */
public record DashboardStockAlertsResponse(
    ExpiringSoon expiringSoon,
    BatchTotals expired,
    CriticalGroups criticalGroups
) {
    public record ExpiringSoon(long units, long batches, long bloodBanks, int windowDays) {}

    public record BatchTotals(long units, long batches, long bloodBanks) {}

    public record CriticalGroups(int count, List<String> bloodGroups, long totalUnits, int criticalBelow) {
        public CriticalGroups {
            bloodGroups = List.copyOf(bloodGroups);
        }
    }
}