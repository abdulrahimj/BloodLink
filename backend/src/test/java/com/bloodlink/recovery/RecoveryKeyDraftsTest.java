package com.bloodlink.recovery;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.bloodlink.web.error.InvalidFieldException;

/** Business Rule 46: a draft key can be saved only as the server made it, for that account, within 15 minutes. */
class RecoveryKeyDraftsTest {

    private static final byte[] SECRET = "a-test-secret-for-recovery-drafts-32b".getBytes();
    private static final Instant MADE = Instant.parse("2026-12-13T09:00:00Z");
    private static final UUID DONOR = UUID.randomUUID();

    private static RecoveryKeyDrafts at(Instant now) {
        return new RecoveryKeyDrafts(Clock.fixed(now, ZoneOffset.UTC), SECRET);
    }

    @Test
    void aDraftCanBeSavedWithinFifteenMinutesTypedAnyWay() {
        RecoveryKeyDrafts.Draft draft = at(MADE).create(DONOR);
        assertThat(draft.recoveryKey()).matches("[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}");
        assertThat(draft.expiresAt()).isEqualTo(MADE.plus(RecoveryKeyDrafts.LIFETIME));

        String normalized = RecoveryKeys.normalize(draft.recoveryKey());
        assertThat(at(MADE.plusSeconds(14 * 60 + 59)).verify(DONOR, draft.recoveryKey(), draft.expiresAt(), draft.proof()))
            .isEqualTo(normalized);
        assertThat(at(MADE).verify(DONOR, draft.recoveryKey().toLowerCase().replace('-', ' '), draft.expiresAt(), draft.proof()))
            .isEqualTo(normalized);
    }

    @Test
    void aDraftPastFifteenMinutesIsRefusedAsExpired() {
        RecoveryKeyDrafts.Draft draft = at(MADE).create(DONOR);
        assertThatThrownBy(() -> at(MADE.plus(RecoveryKeyDrafts.LIFETIME)).verify(DONOR, draft.recoveryKey(), draft.expiresAt(), draft.proof()))
            .isInstanceOf(InvalidFieldException.class).hasMessage(RecoveryKeyDrafts.EXPIRED);
    }

    @Test
    void anAlteredKeyExpiryAccountOrProofIsRefused() {
        RecoveryKeyDrafts drafts = at(MADE);
        RecoveryKeyDrafts.Draft draft = drafts.create(DONOR);
        String otherKey = "K7MP-4QXD-9WRT".equals(draft.recoveryKey()) ? "K7MP-4QXD-9WRA" : "K7MP-4QXD-9WRT";

        assertRefused(() -> drafts.verify(DONOR, otherKey, draft.expiresAt(), draft.proof()));
        // A later expiry, to stretch the time allowed, breaks the proof.
        assertRefused(() -> drafts.verify(DONOR, draft.recoveryKey(), draft.expiresAt().plusSeconds(3600), draft.proof()));
        assertRefused(() -> drafts.verify(UUID.randomUUID(), draft.recoveryKey(), draft.expiresAt(), draft.proof()));
        assertRefused(() -> drafts.verify(DONOR, draft.recoveryKey(), draft.expiresAt(), draft.proof() + "x"));
        assertRefused(() -> drafts.verify(DONOR, "not a key", draft.expiresAt(), draft.proof()));
        assertRefused(() -> drafts.verify(DONOR, draft.recoveryKey(), null, draft.proof()));
        // Another server (or this one after a restart) has another secret.
        RecoveryKeyDrafts restarted = new RecoveryKeyDrafts(Clock.fixed(MADE, ZoneOffset.UTC), "a-different-secret-for-the-restart!".getBytes());
        assertRefused(() -> restarted.verify(DONOR, draft.recoveryKey(), draft.expiresAt(), draft.proof()));
    }

    private static void assertRefused(org.assertj.core.api.ThrowableAssert.ThrowingCallable call) {
        assertThatThrownBy(call).isInstanceOf(InvalidFieldException.class).hasMessage(RecoveryKeyDrafts.NOT_VALID);
    }
}
