package com.bloodlink.admin.dto;

import java.util.List;

/** Citywide usable stock totals and dashboard health counts. */
public record DashboardStockResponse(
    long totalUsableUnits,
    int criticalGroups,
    int lowGroups,
    int healthyGroups,
    int criticalBelow,
    int lowBelow,
    List<Group> groups
) {
    /** One blood group's usable units and dashboard status. */
    public record Group(String bloodType, long units, String status) {}
}