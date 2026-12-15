package com.bloodlink.avatar;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

import java.awt.Color;
import java.time.Clock;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.bloodlink.audit.AuditLogService;
import com.bloodlink.notification.NotificationService;
import com.bloodlink.repository.UserAvatarRepository;
import com.bloodlink.repository.UserRepository;
import com.bloodlink.security.RecoveryKeyPolicy;
import com.bloodlink.web.error.ConflictException;

/** The upload switch (Business Rule 41): with uploads turned off, nothing is read or written. */
class AvatarServiceTest {

    @Test
    void withUploadsTurnedOffAnUploadIsRefusedWithItsCodeAndNothingIsTouched() {
        UserRepository users = mock(UserRepository.class);
        UserAvatarRepository avatars = mock(UserAvatarRepository.class);
        AvatarService service = new AvatarService(users, avatars, mock(AuditLogService.class),
            mock(NotificationService.class), Clock.systemUTC(), false, new RecoveryKeyPolicy(true));

        assertThatThrownBy(() -> service.uploadMine(UUID.randomUUID(), AvatarTestImages.png(300, 300, Color.RED)))
            .isInstanceOf(ConflictException.class)
            .hasMessage("Photo uploads are turned off on this server.")
            .extracting(e -> ((ConflictException) e).getCode()).isEqualTo(AvatarService.UPLOADS_DISABLED_CODE);
        verifyNoInteractions(users, avatars);
    }
}
