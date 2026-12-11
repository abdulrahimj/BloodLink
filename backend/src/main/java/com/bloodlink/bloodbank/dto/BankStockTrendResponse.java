package com.bloodlink.bloodbank.dto;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * One blood bank's usable stock at the end of each day, for the Blood Inventory page's trend (Business Rule 44): one
 * figure per date from {@code from} to {@code to} (both UTC, today included), for one blood group or, when
 * {@code bloodType} is null, all eight added together. {@code total} has one entry per date, in order; its last entry
 * is today's usable stock. Named {@code total} as the Hospital Portal's trend names its citywide line, so the page
 * can share that page's summary wording.
 */
public record BankStockTrendResponse(
    UUID bloodBankId,
    String bloodBankName,
    LocalDate from,
    LocalDate to,
    int days,
    String bloodType,
    List<LocalDate> dates,
    List<Long> total
) {}
