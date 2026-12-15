package com.bloodlink.recovery;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.UUID;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import com.bloodlink.web.error.InvalidFieldException;

/**
 * A new recovery key shown in Profile Settings before it is saved (Business Rule 46): the holder sees it, copies or
 * downloads it, and only then saves it, so the key they hold is always the one that works. Nothing is stored while
 * it waits. Instead the server stamps the draft with a proof, an HMAC-SHA256 (a keyed fingerprint only this server can
 * make) over the account, the key and the time the draft runs out, and Save sends all three back. A key the server did
 * not make, made for another account, or past its 15 minutes, cannot be saved.
 *
 * The HMAC secret is drawn at random when the server starts and kept only in memory, so a restart simply makes open
 * drafts unsaveable (the holder makes another). One server, as the notification socket registry assumes.
 */
@Component
public class RecoveryKeyDrafts {

    /** How long a draft can wait to be saved. */
    public static final Duration LIFETIME = Duration.ofMinutes(15);

    public static final String EXPIRED =
        "This recovery key wasn't saved in time, so it was not kept. Close this box and make a new one.";
    public static final String NOT_VALID =
        "This recovery key couldn't be saved. Close this box and make a new one.";

    private static final String ALGORITHM = "HmacSHA256";

    private final byte[] secret;
    private final Clock clock;

    @Autowired
    RecoveryKeyDrafts(Clock clock) {
        this(clock, randomSecret());
    }

    /** For tests: a known secret, so two instances with different clocks agree. */
    RecoveryKeyDrafts(Clock clock, byte[] secret) {
        this.clock = clock;
        this.secret = secret.clone();
    }

    /** A draft for this account: a fresh key (shown "K7MP-4QXD-9WRT"), when it runs out, and its proof. */
    public Draft create(UUID userId) {
        String key = RecoveryKeys.generate();
        Instant expiresAt = clock.instant().plus(LIFETIME).truncatedTo(ChronoUnit.SECONDS);
        return new Draft(key, expiresAt, proof(userId, RecoveryKeys.normalize(key), expiresAt));
    }

    /**
     * The draft's key, normalised, when this server made it for this account and it has not run out; otherwise a 400
     * on recoveryKey (EXPIRED, or NOT_VALID for anything altered). The proof is compared in constant time.
     */
    public String verify(UUID userId, String typedKey, Instant expiresAt, String proof) {
        String key = RecoveryKeys.normalize(typedKey);
        if (key == null || expiresAt == null || proof == null) {
            throw new InvalidFieldException("recoveryKey", NOT_VALID);
        }
        byte[] expected = proof(userId, key, expiresAt).getBytes(StandardCharsets.US_ASCII);
        if (!MessageDigest.isEqual(expected, proof.getBytes(StandardCharsets.US_ASCII))) {
            throw new InvalidFieldException("recoveryKey", NOT_VALID);
        }
        if (!clock.instant().isBefore(expiresAt)) {
            throw new InvalidFieldException("recoveryKey", EXPIRED);
        }
        return key;
    }

    /** Base64url HMAC over "account:key:expiry seconds". */
    private String proof(UUID userId, String normalizedKey, Instant expiresAt) {
        try {
            Mac mac = Mac.getInstance(ALGORITHM);
            mac.init(new SecretKeySpec(secret, ALGORITHM));
            String message = userId + ":" + normalizedKey + ":" + expiresAt.getEpochSecond();
            return Base64.getUrlEncoder().withoutPadding()
                .encodeToString(mac.doFinal(message.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HMAC-SHA256 is not available", e);
        }
    }

    private static byte[] randomSecret() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        return bytes;
    }

    /** A key waiting to be saved: shown once, never stored until Save. */
    public record Draft(String recoveryKey, Instant expiresAt, String proof) {}
}
