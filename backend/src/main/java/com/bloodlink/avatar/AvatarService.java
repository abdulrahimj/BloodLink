package com.bloodlink.avatar;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.account.dto.AccountResponse;
import com.bloodlink.admin.dto.AdminUserResponse;
import com.bloodlink.audit.AuditLogService;
import com.bloodlink.domain.User;
import com.bloodlink.domain.UserAvatar;
import com.bloodlink.domain.enums.AuditAction;
import com.bloodlink.domain.enums.Role;
import com.bloodlink.notification.NotificationService;
import com.bloodlink.repository.UserAvatarRepository;
import com.bloodlink.security.RecoveryKeyPolicy;
import com.bloodlink.repository.UserRepository;
import com.bloodlink.security.AuthenticatedUser;
import com.bloodlink.web.error.ConflictException;
import com.bloodlink.web.error.NotFoundException;

/**
 * Profile photos (Business Rule 41). Every account sets and removes its own; a photo is seen only by its holder and
 * by administrators (data minimisation: a donor's face is not shown to bank or hospital staff); an administrator may
 * remove another account's photo, which is audited and tells the holder. Never changes anything but the photo.
 * The account row is locked first in every change, so two changes to one account take turns.
 */
@Service
public class AvatarService {

    /** The ApiError code when uploads are turned off on this server (the public demo). */
    public static final String UPLOADS_DISABLED_CODE = "PHOTO_UPLOADS_DISABLED";

    private final UserRepository userRepository;
    private final UserAvatarRepository avatarRepository;
    private final AuditLogService auditLogService;
    private final NotificationService notificationService;
    private final Clock clock;
    private final boolean uploadsEnabled;
    private final RecoveryKeyPolicy recoveryKeyPolicy;

    AvatarService(
        UserRepository userRepository,
        UserAvatarRepository avatarRepository,
        AuditLogService auditLogService,
        NotificationService notificationService,
        Clock clock,
        @Value("${bloodlink.avatars.uploads-enabled:true}") boolean uploadsEnabled,
        RecoveryKeyPolicy recoveryKeyPolicy
    ) {
        this.recoveryKeyPolicy = recoveryKeyPolicy;
        this.userRepository = userRepository;
        this.avatarRepository = avatarRepository;
        this.auditLogService = auditLogService;
        this.notificationService = notificationService;
        this.clock = clock;
        this.uploadsEnabled = uploadsEnabled;
    }

    /** Whether this server accepts new photos (false on the public demo, BLOODLINK_AVATAR_UPLOADS_ENABLED=false). */
    public boolean uploadsEnabled() {
        return uploadsEnabled;
    }

    /**
     * Sets or replaces the caller's own photo. The picture is checked and re-encoded first (AvatarImages: a 400 on
     * photo for anything unusable), so nothing is locked or written for a refused file. With uploads turned off, a 409
     * coded PHOTO_UPLOADS_DISABLED. Returns the account with its new photo version.
     */
    @Transactional
    public AccountResponse uploadMine(UUID userId, byte[] upload) {
        if (!uploadsEnabled) {
            throw new ConflictException(UPLOADS_DISABLED_CODE, "Photo uploads are turned off on this server.");
        }
        byte[] jpeg = AvatarImages.normalise(upload);

        User user = lock(userId);
        // Whole milliseconds, so the version the browser is given is exactly what the database stores.
        Instant at = clock.instant().truncatedTo(ChronoUnit.MILLIS);
        avatarRepository.findById(userId).ifPresentOrElse(
            avatar -> avatar.replace(jpeg, at),
            () -> avatarRepository.save(new UserAvatar(userId, jpeg, at))
        );
        user.setAvatarUpdatedAt(at);
        return AccountResponse.from(user, uploadsEnabled, recoveryKeyPolicy.isRequiredFor(user));
    }

    /** Removes the caller's own photo. Allowed even with uploads turned off; with no photo, nothing changes. */
    @Transactional
    public AccountResponse removeMine(UUID userId) {
        User user = lock(userId);
        deletePhoto(user);
        return AccountResponse.from(user, uploadsEnabled, recoveryKeyPolicy.isRequiredFor(user));
    }

    /**
     * One account's photo, for its holder or an administrator. Anyone else gets the same 404 as an account with no
     * photo, so the endpoint cannot be used to learn whose photos exist.
     */
    @Transactional(readOnly = true)
    public UserAvatar read(AuthenticatedUser caller, UUID userId) {
        boolean allowed = caller.getId().equals(userId) || caller.getRole() == Role.ADMIN;
        if (!allowed) {
            throw new NotFoundException("No profile photo found.");
        }
        return avatarRepository.findById(userId)
            .orElseThrow(() -> new NotFoundException("No profile photo found."));
    }

    /**
     * An administrator removes another account's photo (an unsuitable picture). Never your own (409: Profile Settings
     * does that), never an account without one (409), an unknown id a 404. Audited as AVATAR_REMOVED_BY_ADMIN and the
     * holder told (AVATAR_REMOVED_BY_ADMIN, active accounts only), in the same transaction.
     */
    @Transactional
    public AdminUserResponse removeAsAdmin(UUID targetUserId, AuthenticatedUser admin) {
        if (admin.getId().equals(targetUserId)) {
            throw new ConflictException("Remove your own photo in Profile Settings.");
        }
        User user = userRepository.lockById(targetUserId)
            .orElseThrow(() -> new NotFoundException("No user found for this id."));
        if (user.getAvatarUpdatedAt() == null) {
            throw new ConflictException("This account has no profile photo.");
        }
        deletePhoto(user);
        auditLogService.record(admin.getId(), AuditAction.AVATAR_REMOVED_BY_ADMIN, user,
            "Profile photo removed by an administrator.");
        notificationService.notifyAvatarRemovedByAdmin(user);
        return AdminUserResponse.from(user);
    }

    /** Deletes the photo row (if any) and clears the account's version, keeping the two in step (V37). */
    private void deletePhoto(User user) {
        avatarRepository.findById(user.getId()).ifPresent(avatarRepository::delete);
        user.setAvatarUpdatedAt(null);
    }

    private User lock(UUID userId) {
        return userRepository.lockById(userId)
            .orElseThrow(() -> new NotFoundException("No account found for this user."));
    }
}
