package com.bloodlink.recovery;

import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.audit.AuditLogService;
import com.bloodlink.domain.User;
import com.bloodlink.domain.enums.AccountStatus;
import com.bloodlink.domain.enums.AuditAction;
import com.bloodlink.recovery.dto.RecoveryKeyDraftResponse;
import com.bloodlink.recovery.dto.RecoveryKeyResponse;
import com.bloodlink.recovery.dto.RecoveryKeySavedResponse;
import com.bloodlink.recovery.dto.SaveRecoveryKeyPayload;
import com.bloodlink.repository.UserRepository;
import com.bloodlink.security.PasswordChangedEvent;
import com.bloodlink.web.error.AccountSuspendedException;
import com.bloodlink.web.error.IncorrectCurrentPasswordException;
import com.bloodlink.web.error.NotFoundException;
import com.bloodlink.web.error.RecoveryKeyMismatchException;

/**
 * Business Rule 46: anyone, of any role, sets a new password with their recovery key, without an administrator, and
 * makes a new key from Profile Settings (or from the "Make your recovery key" screen while they have none). The key is a
 * credential like the password: only its hash is stored, it is readable once, and using it replaces it.
 */
@Service
public class RecoveryKeyService {

    /** One answer for every mismatch: unknown number, an account with no key, or the wrong key. */
    public static final String MISMATCH = "That phone number and recovery key don't match. Check both and try again.";

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final ApplicationEventPublisher eventPublisher;
    private final AuditLogService auditLogService;
    private final Clock clock;
    private final RecoveryKeyDrafts drafts;

    /**
     * A hash compared against when the number has no key, so an unknown number takes as long to refuse as a wrong key
     * and the answer's speed reveals nothing.
     */
    private final String standInHash;

    RecoveryKeyService(UserRepository userRepository, PasswordEncoder passwordEncoder,
                       ApplicationEventPublisher eventPublisher, AuditLogService auditLogService, Clock clock,
                       RecoveryKeyDrafts drafts) {
        this.drafts = drafts;
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.eventPublisher = eventPublisher;
        this.auditLogService = auditLogService;
        this.clock = clock;
        this.standInHash = passwordEncoder.encode(RecoveryKeys.normalize(RecoveryKeys.generate()));
    }

    /**
     * Sets a new password for the account holding this number, whatever its role, if the key is theirs. In this order,
     * nothing written on a refusal: the account row is locked; the key is compared (an unknown number or an account with
     * no key is compared against a stand-in and refused the same way, 401 on recoveryKey); a suspended account is then
     * refused as sign-in refuses it (403), since the key was right. Then the password is replaced (every older session
     * stops working, Business Rule 32), a forced change is lifted (they chose this password themselves), a NEW key
     * replaces the used one, and the reset is audited with the holder as actor and subject. Returns the new key, once.
     * The phone is already normalised and the key's shape already checked by the controller, which counts the attempt.
     */
    @Transactional
    public RecoveryKeyResponse resetWithKey(String phone, String normalizedKey, String newPassword) {
        User user = userRepository.findByPhone(phone)
            .flatMap(found -> userRepository.lockById(found.getId()))
            .orElse(null);
        boolean holdsKey = user != null && user.getRecoveryKeyHash() != null;
        // Always one BCrypt comparison, whoever the number belongs to.
        boolean matches = passwordEncoder.matches(normalizedKey, holdsKey ? user.getRecoveryKeyHash() : standInHash);
        if (!holdsKey || !matches) {
            throw new RecoveryKeyMismatchException(MISMATCH);
        }
        if (user.getStatus() != AccountStatus.ACTIVE) {
            throw new AccountSuspendedException("This account has been suspended. Contact an administrator.");
        }

        Instant now = clock.instant();
        user.replacePassword(passwordEncoder.encode(newPassword), now);
        user.setMustChangePassword(false);
        String newKey = RecoveryKeys.issue(user, passwordEncoder, now);
        User saved = userRepository.save(user);
        eventPublisher.publishEvent(new PasswordChangedEvent(saved.getId(), now));
        auditLogService.record(saved.getId(), AuditAction.PASSWORD_RESET_WITH_RECOVERY_KEY, saved,
            "Password reset with the account's recovery key from the Sign in page. The key was used up and a new one issued.");
        return new RecoveryKeyResponse(newKey, now);
    }

    /**
     * A new recovery key for the signed-in account to see, NOT yet saved: after a password change, or because the
     * account has none yet (made before keys existed for its role, or removed by an administrator's reset). Any role.
     * The current password is required (401 on currentPassword), since anyone holding a key can set the password.
     * Nothing is written: an earlier key keeps working until this one is saved (saveNewKey), which the page allows only
     * after it is copied or downloaded.
     */
    @Transactional(readOnly = true)
    public RecoveryKeyDraftResponse draftNewKey(UUID userId, String currentPassword) {
        User user = account(userRepository.findById(userId));
        if (!passwordEncoder.matches(currentPassword, user.getPasswordHash())) {
            throw new IncorrectCurrentPasswordException("Your current password is incorrect.");
        }
        RecoveryKeyDrafts.Draft draft = drafts.create(user.getId());
        return new RecoveryKeyDraftResponse(draft.recoveryKey(), draft.expiresAt(), draft.proof());
    }

    /**
     * Saves a draft key once the holder has copied or downloaded it (the page enables Save only then): checks the
     * server's proof (made for this account, by this server, within 15 minutes; otherwise a 400 on recoveryKey, nothing
     * written), then stores its hash, replacing the earlier key, which stops working now and not before. Any role.
     * Sessions are untouched; an account that had no key may use BloodLink from the next request (RecoveryKeyGate).
     */
    @Transactional
    public RecoveryKeySavedResponse saveNewKey(UUID userId, SaveRecoveryKeyPayload payload) {
        User user = account(userRepository.lockById(userId));
        String key = drafts.verify(user.getId(), payload.recoveryKey(), payload.expiresAt(), payload.proof());
        Instant now = clock.instant();
        RecoveryKeys.store(user, passwordEncoder, key, now);
        userRepository.save(user);
        return new RecoveryKeySavedResponse(now);
    }

    /** The caller's own account (every role has a recovery key). */
    private static User account(Optional<User> found) {
        return found.orElseThrow(() -> new NotFoundException("No account found for this user."));
    }
}
