package com.bloodlink.account.dto;

import java.util.Map;

import com.fasterxml.jackson.annotation.JsonAnySetter;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * PATCH /api/users/me/phone (Business Rule 16, administrators and donors only): the new sign-in number, and the current password,
 * because the phone is a credential and an open session alone must not be enough to change it. The number is checked
 * by the shared PhoneNumber.normalize (Business Rule 13), not here; currentPassword is capped at 100 like the password change.
 */
public record ChangePhonePayload(

    @NotBlank(message = "Enter your new phone number")
    @Size(max = 32, message = "Phone number must be 32 characters or fewer")
    String phone,

    @NotBlank(message = "Enter your current password")
    @Size(max = 100, message = "Current password must be 100 characters or fewer")
    String currentPassword,

    /** As on UpdateAccountPayload: any other property is captured so it can be refused rather than quietly ignored. */
    @JsonAnySetter
    Map<String, Object> unrecognised
) {}
