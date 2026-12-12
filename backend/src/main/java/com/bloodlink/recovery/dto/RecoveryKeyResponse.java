package com.bloodlink.recovery.dto;

import java.time.Instant;

/**
 * A newly made recovery key, in its shown form ("K7MP-4QXD-9WRT"), and when it was made. Sent with Cache-Control:
 * no-store; this answer is the only time the key is readable (Business Rule 46).
 */
public record RecoveryKeyResponse(String recoveryKey, Instant createdAt) {}
