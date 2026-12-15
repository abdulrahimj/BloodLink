package com.bloodlink.repository;

import java.time.Instant;
import java.util.Date;

import com.bloodlink.domain.enums.AccountStatus;

/**
 * What every authenticated request and socket connection is judged on, in one lookup by primary key: ACTIVE or not,
 * must still replace a temporary password (Business Rule 27), when the password last changed (Business Rule 32), and
 * whether the account still has no recovery key (Business Rule 46).
 */
public record AccountAccess(AccountStatus status, boolean mustChangePassword, Instant passwordChangedAt,
                            boolean recoveryKeyMissing) {

    /** For callers that do not care about the password-change time (null: no restriction) or the recovery key. */
    public AccountAccess(AccountStatus status, boolean mustChangePassword) {
        this(status, mustChangePassword, null, false);
    }

    /** For callers that do not care about the recovery key. */
    public AccountAccess(AccountStatus status, boolean mustChangePassword, Instant passwordChangedAt) {
        this(status, mustChangePassword, passwordChangedAt, false);
    }

    public boolean isActive() {
        return status == AccountStatus.ACTIVE;
    }

    /**
     * True when a token issued at this time predates the last password change. Whole seconds, as a token's issued-at
     * is: one issued in the same second as the change still works. No issued-at at all counts as older.
     */
    public boolean tokenIssuedBeforePasswordChange(Date issuedAt) {
        return issuedBefore(issuedAt, passwordChangedAt);
    }

    /** The same comparison for a known change time; shared with the socket registry so the two cannot disagree. */
    public static boolean issuedBefore(Date issuedAt, Instant passwordChangedAt) {
        if (passwordChangedAt == null) {
            return false;
        }
        return issuedAt == null || issuedAt.toInstant().getEpochSecond() < passwordChangedAt.getEpochSecond();
    }
}
