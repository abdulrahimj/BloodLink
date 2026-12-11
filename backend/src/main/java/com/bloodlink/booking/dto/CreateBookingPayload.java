package com.bloodlink.booking.dto;

import java.time.LocalDate;
import java.util.UUID;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

/**
 * POST /api/bookings: one bank, one date (today to today + 30, checked in DonationBookingService), and a time (VisitTimes).
 */
public record CreateBookingPayload(

    @NotNull(message = "Choose a blood bank")
    UUID bloodBankId,

    @NotNull(message = "Choose a date")
    LocalDate bookingDate,

    /**
     * "09:30", 24-hour: shaped here (a 400 on visitTime), then judged by VisitTimes (on the hour or half past, 08:00 to
     * 16:00, later than now for a visit today).
     */
    @NotBlank(message = "Choose a time")
    @Pattern(regexp = "([01][0-9]|2[0-3]):[0-5][0-9]", message = "Choose a time")
    String visitTime
) {}
