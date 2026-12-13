package com.bloodlink.recovery.dto;

import java.time.Instant;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * POST /api/users/me/recovery-key (Business Rule 46): saves a draft key, sent back exactly as the draft answer gave
 * it. The server checks the proof, so a key it did not make for this account cannot be saved.
 */
public record SaveRecoveryKeyPayload(

    @NotBlank(message = "This recovery key couldn't be saved. Close this box and make a new one.")
    @Size(max = 40, message = "This recovery key couldn't be saved. Close this box and make a new one.")
    String recoveryKey,

    @NotNull(message = "This recovery key couldn't be saved. Close this box and make a new one.")
    Instant expiresAt,

    @NotBlank(message = "This recovery key couldn't be saved. Close this box and make a new one.")
    @Size(max = 100, message = "This recovery key couldn't be saved. Close this box and make a new one.")
    String proof
) {}
