package com.bloodlink.security;

import jakarta.servlet.http.HttpServletRequest;

/**
 * What an account with no recovery key may still reach (Business Rule 46): reading its own account, making and saving a
 * key, keeping its session alive while it does (Business Rule 47), and the public endpoints, which never read a token.
 * Everything else is a 403 with {@link #ERROR_CODE}. Checked after the must-change gate (Business Rule 27), so an
 * account with a temporary password sets its own password first and makes its key straight after.
 */
public final class RecoveryKeyGate {

    /** The code on the 403, so the frontend can tell it from an ordinary permission refusal. */
    public static final String ERROR_CODE = "RECOVERY_KEY_REQUIRED";
    public static final String MESSAGE =
        "Make your recovery key before you use BloodLink. It lets you set a new password yourself if you forget it.";

    private RecoveryKeyGate() {
    }

    /** True when an account without a key may make this request; everything else is refused with a 403. */
    static boolean allows(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        String method = request.getMethod();
        return ("GET".equals(method) && "/api/users/me".equals(path))
            || ("POST".equals(method) && "/api/users/me/recovery-key/draft".equals(path))
            || ("POST".equals(method) && "/api/users/me/recovery-key".equals(path))
            || ("POST".equals(method) && "/api/users/me/session".equals(path))
            || "OPTIONS".equals(method)
            || PasswordChangeGate.isPublic(path);
    }
}
