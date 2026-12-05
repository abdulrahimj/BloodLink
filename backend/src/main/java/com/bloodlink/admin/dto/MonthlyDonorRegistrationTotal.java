package com.bloodlink.admin.dto;

/** One month's registered donor count; month is a short label for January–December 2026. */
public record MonthlyDonorRegistrationTotal(String month, long totalDonors) {}