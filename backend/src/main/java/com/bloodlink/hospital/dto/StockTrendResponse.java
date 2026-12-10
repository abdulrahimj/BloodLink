package com.bloodlink.hospital.dto;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * Usable stock day by day for the Hospital Portal's Blood Availability chart (Business Rule 43): one figure per blood
 * bank and the citywide total for each date from {@code from} to {@code to} (both UTC, today included), for one blood
 * group or, when {@code bloodType} is null, all eight added together. Every list has one entry per date, in order.
 */
public record StockTrendResponse(
    LocalDate from,
    LocalDate to,
    int days,
    String bloodType,
    List<LocalDate> dates,
    List<BankSeries> banks,
    List<Long> total
) {

    /** One blood bank's usable units on each date, in the order of {@code dates}. */
    public record BankSeries(UUID bloodBankId, String name, List<Long> units) {}
}
