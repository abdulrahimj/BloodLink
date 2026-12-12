package com.bloodlink.auth.dto;

import java.time.LocalDate;

import com.bloodlink.common.StrongPassword;
import com.bloodlink.common.ValidAreaName;
import com.bloodlink.common.ValidPersonName;
import com.bloodlink.domain.enums.BloodType;
import com.bloodlink.domain.enums.Gender;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Payload for POST /api/auth/register, a donor signing up; no role field, so nobody can mint an admin.
 * bloodType is the clinical label ("A+"), nullable for "I don't know yet".
 */
public record RegisterRequest(

    /** Business Rule 45's name rule (PersonName): two names, letters only, blank included. */
    @ValidPersonName
    String fullName,

    @NotBlank(message = "Phone number is required")
    @Size(max = 32)
    String phone,

    /**
     * Optional (Business Rule 18): blank means no email; AuthService checks the format (EmailAddress.normalizeOptional)
     * because @Email is too loose. Only the length is bounded here.
     */
    @Size(max = 255, message = "Email address must be 255 characters or fewer")
    String email,

    /** Required; the 18-to-65 rule (DonorAge, Business Rule 45) needs today's date, so AuthService applies it. */
    @NotNull(message = "Enter your date of birth.")
    LocalDate dateOfBirth,

    @NotNull(message = "Gender is required")
    Gender gender,

    /**
     * Nullable for "I don't know yet"; when given, must look like a real label so a garbage value
     * gets a field-level 400 on bloodType (the service still resolves it with BloodType.fromLabel).
     */
    @Pattern(regexp = BloodType.LABEL_PATTERN, message = "Enter a valid blood group, e.g. \"O+\", or leave blank")
    String bloodType,

    /** Business Rule 45's area rule (AreaName), blank included. */
    @ValidAreaName
    String address,

    @NotBlank(message = "Password is required")
    @StrongPassword
    String password,

    /**
     * The terms and conditions box (Business Rule 45): it must be true, or the registration is a 400 on this field and
     * nothing is written. The date it was accepted is stored on the Donor row.
     */
    @NotNull(message = RegisterRequest.TERMS_MESSAGE)
    @AssertTrue(message = RegisterRequest.TERMS_MESSAGE)
    Boolean acceptedTerms
) {

    public static final String TERMS_MESSAGE = "Please accept the terms and conditions to continue.";
}
