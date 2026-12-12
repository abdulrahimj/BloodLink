package com.bloodlink.recovery.dto;

import com.bloodlink.common.StrongPassword;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * POST /api/auth/recovery-key-reset (Business Rule 46): the sign-in phone, the recovery key and the new password, which
 * meets Business Rule 30. Bounded so an oversized value is a cheap 400 before any hash is computed.
 */
public record RecoveryKeyResetPayload(

    @NotBlank(message = "Enter your phone number.")
    @Size(max = 32, message = "Phone number must be 32 characters or fewer")
    String phone,

    @NotBlank(message = "Enter your recovery key.")
    @Size(max = 40, message = "A recovery key is 12 letters and numbers.")
    String recoveryKey,

    @NotBlank(message = "Enter a new password.")
    @StrongPassword
    String newPassword
) {}
