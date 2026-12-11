package com.bloodlink.admin.dto;

import java.util.List;

/**
 * Read-only batch expiry and citywide critical-stock alerts for the Admin dashboard, and the units written off this
 * UTC month (appended last, so the earlier fields are unchanged).
 */
public record DashboardStockAlertsResponse(
    ExpiringSoon expiringSoon,
    BatchTotals expired,
    CriticalGroups criticalGroups,
    WrittenOff writtenOff
) {
    /** Units written off this UTC month across every bank (entries and banks involved), and last month's units. */
    public record WrittenOff(long units, long entries, long bloodBanks, long lastMonthUnits) {}

    public record ExpiringSoon(long units, long batches, long bloodBanks, int windowDays) {}

    public record BatchTotals(long units, long batches, long bloodBanks) {}

    public record CriticalGroups(int count, List<String> bloodGroups, long totalUnits, int criticalBelow) {
        public CriticalGroups {
            bloodGroups = List.copyOf(bloodGroups);
        }
    }
}