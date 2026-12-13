package com.bloodlink.recovery.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** POST /api/users/me/recovery-key/draft (Business Rule 46): the current password, since a new key replaces a credential. */
public record CreateRecoveryKeyPayload(

    @NotBlank(message = "Enter your current password.")
    @Size(max = 100, message = "Current password must be 100 characters or fewer")
    String currentPassword
) {}
