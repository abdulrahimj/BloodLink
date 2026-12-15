package com.bloodlink.recovery;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.Locale;

import org.springframework.security.crypto.password.PasswordEncoder;

import com.bloodlink.domain.User;

/**
 * An account's recovery key (Business Rule 46): 12 characters shown as three groups of four, "K7MP-4QXD-9WRT".
 * Drawn from 31 capital letters and digits with the look-alikes left out (no O or 0, no I, L or 1), since it is copied
 * from paper; 31^12 is about 8 × 10^17 keys, and the sign-in lock allows three wrong tries per number every 15 minutes.
 * Only its BCrypt hash is stored. The browser's twin, frontend/src/lib/recoveryKey.js, reads a typed key the same way.
 */
public final class RecoveryKeys {

    /** Deliberately missing: O, 0, I, L and 1. */
    static final String ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

    /** Characters in a key, without its hyphens. */
    static final int LENGTH = 12;

    /** Characters per group when shown. */
    private static final int GROUP = 4;

    /** Under the box when what was typed cannot be a key at all (counted as no attempt). */
    public static final String FORMAT_MESSAGE =
        "Enter your 12-character recovery key, like K7MP-4QXD-9WRT. Letters and numbers only.";

    /** SecureRandom: the key is a credential, so it must not be predictable from when it was made. */
    private static final SecureRandom RANDOM = new SecureRandom();

    private RecoveryKeys() {
        // Utility class.
    }

    /** A fresh key, each character drawn uniformly, in its shown form "XXXX-XXXX-XXXX". */
    static String generate() {
        StringBuilder key = new StringBuilder(LENGTH);
        for (int i = 0; i < LENGTH; i++) {
            key.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        }
        return format(key.toString());
    }

    /**
     * A typed key as it is hashed: spaces and hyphens removed, small letters made capitals ("k7mp 4qxd-9wrt" is the same
     * key). Null when the rest is not exactly 12 characters of the alphabet, so a typo of shape is caught before any
     * attempt is counted.
     */
    public static String normalize(String typed) {
        if (typed == null) return null;
        String compact = typed.replaceAll("[\\s-]", "").toUpperCase(Locale.ROOT);
        if (compact.length() != LENGTH) return null;
        for (char c : compact.toCharArray()) {
            if (ALPHABET.indexOf(c) < 0) return null;
        }
        return compact;
    }

    /** "K7MP4QXD9WRT" → "K7MP-4QXD-9WRT". */
    static String format(String compact) {
        StringBuilder shown = new StringBuilder();
        for (int i = 0; i < compact.length(); i += GROUP) {
            if (i > 0) shown.append('-');
            shown.append(compact, i, Math.min(i + GROUP, compact.length()));
        }
        return shown.toString();
    }

    /**
     * Gives an account a new key, replacing any earlier one (which stops working at once): stores its hash and when it was
     * made, and returns the key in its shown form, the only time it is readable. The caller saves the user.
     */
    public static String issue(User user, PasswordEncoder encoder, Instant at) {
        String key = generate();
        store(user, encoder, normalize(key), at);
        return key;
    }

    /** Stores the hash of an already-normalised key on the account, replacing any earlier key (a saved draft). */
    public static void store(User user, PasswordEncoder encoder, String normalizedKey, Instant at) {
        user.replaceRecoveryKey(encoder.encode(normalizedKey), at);
    }

    /**
     * Removes the account's key, which stops working at once: an administrator's password reset does this, in case the
     * key was what someone else had. The holder then makes a new one (RecoveryKeyGate). The caller saves the user.
     */
    public static void clear(User user) {
        user.replaceRecoveryKey(null, null);
    }
}
