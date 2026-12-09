package com.bloodlink.donor.dto;

import com.bloodlink.domain.enums.StockStatus;

/**
 * GET /api/donors/me/group-need (Business Rule 42): how much of the donor's own blood group Makeni's blood banks hold
 * now, as one citywide figure. Usable units only (Business Rule 24), judged by Business Rule 3's thresholds. No bank is
 * named: banksShort only counts the banks holding fewer than lowBelow units of the group (those with none included).
 * With no blood group on the profile (Business Rule 28) bloodType, usableUnits, status and banksShort are null.
 */
public record DonorGroupNeedResponse(
    String bloodType,
    Integer usableUnits,
    StockStatus status,
    Integer banksShort,
    int bankCount,
    int criticalBelow,
    int lowBelow
) {}
