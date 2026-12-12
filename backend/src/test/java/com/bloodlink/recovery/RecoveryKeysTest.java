package com.bloodlink.recovery;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.HashSet;
import java.util.Set;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

import com.bloodlink.domain.User;

/** The recovery key's shape and reading (Business Rule 46); the same cases as frontend/src/lib/recoveryKey.test.js. */
class RecoveryKeysTest {

    @Test
    void aKeyIsThreeGroupsOfFourWithNoLookAlikes() {
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < 500; i++) {
            String key = RecoveryKeys.generate();
            assertThat(key).matches("[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}");
            assertThat(key).doesNotContain("O", "0", "I", "L", "1");
            seen.add(key);
        }
        // 500 draws from about 8 × 10^17 keys: any repeat would mean the generator is broken.
        assertThat(seen).hasSize(500);
    }

    @Test
    void aTypedKeyIsReadWithoutSpacesHyphensOrCase() {
        assertThat(RecoveryKeys.normalize("K7MP-4QXD-9WRT")).isEqualTo("K7MP4QXD9WRT");
        assertThat(RecoveryKeys.normalize(" k7mp 4qxd 9wrt ")).isEqualTo("K7MP4QXD9WRT");
        assertThat(RecoveryKeys.normalize("k7mp4qxd9wrt")).isEqualTo("K7MP4QXD9WRT");
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "K7MP-4QXD-9WR", "K7MP-4QXD-9WRTX", "K7MP-4QXD-9WR0", "K7MP-4QXD-9WRO", "K7MP-4QXD-9WR1",
        "K7MP-4QXD-9WRI", "K7MP-4QXD-9WRL", "K7MP_4QXD_9WRT", "K7MP-4QXD-9WR!"})
    void anythingElseIsNotAKey(String typed) {
        assertThat(RecoveryKeys.normalize(typed)).isNull();
    }

    @Test
    void issuingStoresOnlyTheHashAndTheDateAndReplacesTheOldKey() {
        BCryptPasswordEncoder encoder = new BCryptPasswordEncoder(4);
        User user = new User();
        Instant first = Instant.parse("2026-12-12T09:00:00Z");
        String oldKey = RecoveryKeys.issue(user, encoder, first);
        assertThat(user.getRecoveryKeyHash()).doesNotContain(RecoveryKeys.normalize(oldKey));
        assertThat(encoder.matches(RecoveryKeys.normalize(oldKey), user.getRecoveryKeyHash())).isTrue();
        assertThat(user.getRecoveryKeyCreatedAt()).isEqualTo(first);

        String newKey = RecoveryKeys.issue(user, encoder, first.plusSeconds(60));
        assertThat(encoder.matches(RecoveryKeys.normalize(oldKey), user.getRecoveryKeyHash())).isFalse();
        assertThat(encoder.matches(RecoveryKeys.normalize(newKey), user.getRecoveryKeyHash())).isTrue();
    }
}
