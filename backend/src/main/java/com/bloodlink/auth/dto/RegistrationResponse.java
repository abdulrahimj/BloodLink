package com.bloodlink.auth.dto;

/**
 * POST /api/auth/register's answer: the sign-in shape (AuthResponse's fields, so the frontend stores the session the same
 * way) plus the donor's first recovery key (Business Rule 46), readable only here. The frontend shows the key once and
 * keeps it out of the stored session.
 */
public record RegistrationResponse(
    String token,
    String tokenType,
    long expiresIn,
    AuthResponse.UserSummary user,
    String recoveryKey
) {

    public static RegistrationResponse of(AuthResponse auth, String recoveryKey) {
        return new RegistrationResponse(auth.token(), auth.tokenType(), auth.expiresIn(), auth.user(), recoveryKey);
    }
}
