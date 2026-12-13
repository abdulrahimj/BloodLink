package com.bloodlink.recovery.dto;

import java.time.Instant;

/**
 * POST /api/users/me/recovery-key/draft (Business Rule 46): a new key to show, not yet saved, with when it can no
 * longer be saved and the server's proof that it made it. All three go back with Save.
 */
public record RecoveryKeyDraftResponse(String recoveryKey, Instant expiresAt, String proof) {}
