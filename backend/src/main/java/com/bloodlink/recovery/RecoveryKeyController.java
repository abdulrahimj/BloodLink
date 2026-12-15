package com.bloodlink.recovery;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.bloodlink.common.PhoneNumber;
import com.bloodlink.ratelimit.AuthRateLimits;
import com.bloodlink.ratelimit.ClientAddressResolver;
import com.bloodlink.recovery.dto.CreateRecoveryKeyPayload;
import com.bloodlink.recovery.dto.RecoveryKeyDraftResponse;
import com.bloodlink.recovery.dto.RecoveryKeySavedResponse;
import com.bloodlink.recovery.dto.SaveRecoveryKeyPayload;
import com.bloodlink.recovery.dto.RecoveryKeyResetPayload;
import com.bloodlink.recovery.dto.RecoveryKeyResponse;
import com.bloodlink.security.AuthenticatedUser;
import com.bloodlink.web.error.InvalidFieldException;
import com.bloodlink.web.error.RecoveryKeyMismatchException;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;

/** Business Rule 46's two endpoints: the public reset with a recovery key, and any signed-in account making a new key. */
@RestController
public class RecoveryKeyController {

    private final RecoveryKeyService recoveryKeyService;
    private final AuthRateLimits rateLimits;
    private final ClientAddressResolver clientAddress;

    RecoveryKeyController(RecoveryKeyService recoveryKeyService, AuthRateLimits rateLimits,
                          ClientAddressResolver clientAddress) {
        this.recoveryKeyService = recoveryKeyService;
        this.rateLimits = rateLimits;
        this.clientAddress = clientAddress;
    }

    /**
     * Public: phone, key and new password → 200 with the holder's NEW key, no-store. A malformed number (sign-in's 400 on
     * phone), a key of the wrong shape (400 on recoveryKey) or a new password breaking Business Rule 30 (400 on
     * newPassword) counts as nothing. Otherwise the attempt is judged by sign-in's limits (Business Rule 34): a wrong key
     * is a failed sign-in for that number, so three wrong tries, keys or passwords, lock it for 15 minutes, and a
     * success clears its count.
     */
    @PostMapping("/api/auth/recovery-key-reset")
    public ResponseEntity<RecoveryKeyResponse> reset(@Valid @RequestBody RecoveryKeyResetPayload payload,
                                                     HttpServletRequest httpRequest) {
        String phone = PhoneNumber.normalize(payload.phone());
        String key = RecoveryKeys.normalize(payload.recoveryKey());
        if (key == null) {
            throw new InvalidFieldException("recoveryKey", RecoveryKeys.FORMAT_MESSAGE);
        }
        try (var attempt = rateLimits.beginSignIn(phone, clientAddress.of(httpRequest))) {
            try {
                RecoveryKeyResponse response = recoveryKeyService.resetWithKey(phone, key, payload.newPassword());
                attempt.succeeded();
                return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(response);
            } catch (RecoveryKeyMismatchException mismatch) {
                attempt.failed();
                throw mismatch;
            }
        }
    }

    /** A new key for the signed-in account to see, not yet saved; current password required. 200, no-store. */
    @PostMapping("/api/users/me/recovery-key/draft")
    public ResponseEntity<RecoveryKeyDraftResponse> draftNewKey(@Valid @RequestBody CreateRecoveryKeyPayload payload,
                                                                @AuthenticationPrincipal AuthenticatedUser principal) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
            .body(recoveryKeyService.draftNewKey(principal.getId(), payload.currentPassword()));
    }

    /** Saves that draft, replacing the earlier key. 200 with when it was made, no-store. */
    @PostMapping("/api/users/me/recovery-key")
    public ResponseEntity<RecoveryKeySavedResponse> saveNewKey(@Valid @RequestBody SaveRecoveryKeyPayload payload,
                                                               @AuthenticationPrincipal AuthenticatedUser principal) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
            .body(recoveryKeyService.saveNewKey(principal.getId(), payload));
    }
}
