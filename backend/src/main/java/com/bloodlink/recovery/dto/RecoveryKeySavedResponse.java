package com.bloodlink.recovery.dto;

import java.time.Instant;

/** POST /api/users/me/recovery-key (Business Rule 46): when the saved key was made. The key itself is not repeated. */
public record RecoveryKeySavedResponse(Instant createdAt) {}
