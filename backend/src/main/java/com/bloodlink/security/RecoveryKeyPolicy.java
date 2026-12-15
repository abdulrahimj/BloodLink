package com.bloodlink.security;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import com.bloodlink.domain.User;
import com.bloodlink.repository.AccountAccess;

/**
 * Business Rule 46: every account must hold a recovery key, so anyone can set a new password without an administrator.
 * An account without one is held to "make your recovery key" (RecoveryKeyGate) until it saves one.
 *
 * The rule is on unless {@code bloodlink.recovery-keys.required=false}. Only the integration tests switch it off,
 * because most of them build accounts directly, without a key; RecoveryKeyGateIT switches it back on. When it is off,
 * nothing is held and the sign-in answer's recoveryKeyRequired reads false, so the page and the server agree.
 */
@Component
public class RecoveryKeyPolicy {

    private final boolean required;

    public RecoveryKeyPolicy(@Value("${bloodlink.recovery-keys.required:true}") boolean required) {
        this.required = required;
    }

    /** True when this account must make a recovery key before it can use BloodLink. */
    public boolean isRequiredFor(User user) {
        return required && user.getRecoveryKeyHash() == null;
    }

    /** The same judgement for the per-request lookup, which reads no whole User. */
    public boolean isRequiredFor(AccountAccess access) {
        return required && access.recoveryKeyMissing();
    }
}
