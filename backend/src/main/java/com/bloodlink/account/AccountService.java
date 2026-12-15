package com.bloodlink.account;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.account.dto.AccountResponse;
import com.bloodlink.account.dto.ChangePasswordPayload;
import com.bloodlink.account.dto.ChangePhonePayload;
import com.bloodlink.audit.AuditLogService;
import com.bloodlink.account.dto.UpdateAccountPayload;
import com.bloodlink.auth.dto.AuthResponse;
import com.bloodlink.common.EmailAddress;
import com.bloodlink.common.PersonName;
import com.bloodlink.common.PhoneNumber;
import com.bloodlink.domain.User;
import com.bloodlink.domain.enums.AuditAction;
import com.bloodlink.domain.enums.Role;
import com.bloodlink.repository.UserRepository;
import com.bloodlink.security.JwtService;
import com.bloodlink.security.PasswordChangedEvent;
import com.bloodlink.security.RecoveryKeyPolicy;
import com.bloodlink.web.error.ConflictException;
import com.bloodlink.web.error.IncorrectCurrentPasswordException;
import com.bloodlink.web.error.InvalidFieldException;
import com.bloodlink.web.error.NotFoundException;

/**
 * The caller's own account for every role (Business Rule 16): read it, edit name and email, change password.
 * Acts only on the id from the token; phone, role, facility and status are refused whole with a 400 naming the field.
 * The one exception: an administrator may change their own phone, on its own endpoint and with their current password.
 */
@Service
public class AccountService {

    /**
     * Why each administrator-managed field is refused, checked in this order so the most important is reported first.
     * Anything unlisted gets a generic refusal; the phone message points at no admin edit because none exists.
     */
    private static final Map<String, String> ADMIN_MANAGED_FIELDS = Map.of(
        "phone", "Your phone number is how you sign in, so it cannot be changed here.",
        "role", "Your role is assigned by an administrator and cannot be changed here.",
        "bloodBankId", "Your blood bank is assigned by an administrator and cannot be changed here.",
        "hospitalId", "Your hospital is assigned by an administrator and cannot be changed here.",
        "status", "Account status is managed by an administrator and cannot be changed here."
    );
    private static final List<String> ADMIN_MANAGED_ORDER =
        List.of("phone", "role", "bloodBankId", "hospitalId", "status");

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final ApplicationEventPublisher eventPublisher;
    private final AuditLogService auditLogService;
    /** Whether new profile photos are accepted (Business Rule 41), reported to Profile Settings with the account. */
    private final boolean photoUploadsEnabled;
    /** Whether this account must still make a recovery key (Business Rule 46), reported with the account. */
    private final RecoveryKeyPolicy recoveryKeyPolicy;

    AccountService(
        UserRepository userRepository,
        PasswordEncoder passwordEncoder,
        JwtService jwtService,
        ApplicationEventPublisher eventPublisher,
        AuditLogService auditLogService,
        @Value("${bloodlink.avatars.uploads-enabled:true}") boolean photoUploadsEnabled,
        RecoveryKeyPolicy recoveryKeyPolicy
    ) {
        this.recoveryKeyPolicy = recoveryKeyPolicy;
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.eventPublisher = eventPublisher;
        this.auditLogService = auditLogService;
        this.photoUploadsEnabled = photoUploadsEnabled;
    }

    /** The account as Profile Settings shows it, with this server's photo-upload setting. */
    public AccountResponse response(User user) {
        return AccountResponse.from(user, photoUploadsEnabled, recoveryKeyPolicy.isRequiredFor(user));
    }

    /** The caller's own account, for the Profile Settings screen. */
    @Transactional(readOnly = true)
    public AccountResponse getMyAccount(UUID userId) {
        return response(load(userId));
    }

    /**
     * A fresh token for the signed-in caller, in sign-in's shape, read from the account as it is now (Business Rule
     * 47: the page renews while the person is active). Writes nothing; the filter has already checked the token,
     * the account's status and its last password change.
     */
    @Transactional(readOnly = true)
    public AuthResponse renewSession(UUID userId) {
        User user = load(userId);
        return AuthResponse.of(jwtService.issueToken(user), jwtService.getExpirySeconds(), user, recoveryKeyPolicy.isRequiredFor(user));
    }

    /**
     * Changes the caller's name and email, normalised as registration does; no current password (not credentials).
     * Email follows the role (Business Rule 18): a donor may leave it blank, every other role must keep one.
     */
    @Transactional
    public AccountResponse updateMyDetails(UUID userId, UpdateAccountPayload payload) {
        rejectUnrecognised(payload.unrecognised(), "fullName", "email");

        User user = load(userId);
        String email = emailFor(user, payload.email());

        // Only an email that actually changes can collide: re-saving your own is fine, and no email never collides.
        if (email != null && !email.equals(user.getEmail()) && userRepository.existsByEmail(email)) {
            throw new ConflictException("An account already exists for this email address.");
        }

        // Business Rule 45: the tidied name, judged by the one shared rule (the payload's constraint already did).
        user.setFullName(PersonName.normalize(payload.fullName()));
        user.setEmail(email);
        return response(userRepository.save(user));
    }

    /**
     * Changes the caller's own sign-in phone number, whatever their role (Business Rule 16's one exception: first
     * administrators, then donors, hospital staff and blood bank staff, December 2026, the project owner's decisions).
     * A staff member's facility is not touched: it stays an administrator's edit. The current password is always
     * required. In this order, nothing written on any
     * refusal: the number through Business Rule 13's PhoneNumber.normalize (400 on phone); the current password, since
     * the phone is a credential (401 on currentPassword); the same number as now (400); a prefix no Sierra Leone mobile network uses (400); one another account holds (409).
     * The row is locked first, so an administrator's edit of this account (Business Rule 17) cannot interleave with it.
     * Audited as ACCOUNT_EDITED with the account holder as both actor and subject. Tokens name the account by id, so
     * every session keeps working; only the next sign-in uses the new number.
     */
    @Transactional
    public AccountResponse changeMyPhone(UUID userId, ChangePhonePayload payload) {
        rejectUnrecognised(payload.unrecognised(), "phone", "currentPassword");

        User user = userRepository.lockById(userId)
            .orElseThrow(() -> new NotFoundException("No account found for this user."));
        String phone = PhoneNumber.normalize(payload.phone());
        if (!passwordEncoder.matches(payload.currentPassword(), user.getPasswordHash())) {
            throw new IncorrectCurrentPasswordException("Your current password is incorrect.");
        }
        String oldPhone = user.getPhone();
        if (phone.equals(oldPhone)) {
            throw new InvalidFieldException("phone", "This is already your phone number.");
        }
        // A new number must start with a Sierra Leone mobile prefix (Business Rule 13); 400 on phone.
        PhoneNumber.requireMobilePrefix(phone);
        if (userRepository.existsByPhone(phone)) {
            throw new ConflictException("An account already exists for this phone number.");
        }

        user.setPhone(phone);
        User saved = userRepository.save(user);
        auditLogService.record(saved.getId(), AuditAction.ACCOUNT_EDITED, saved,
            "Phone changed from " + oldPhone + " to " + phone + " by the account holder in Profile Settings.");
        return response(saved);
    }


    /**
     * Changes the password after verifying the current one (401 if wrong, nothing written); clears must-change (Rule 27).
     * Every older token stops working (Business Rule 32), so the answer carries a fresh one for this device.
     */
    @Transactional
    public AuthResponse changeMyPassword(UUID userId, ChangePasswordPayload payload) {
        rejectUnrecognised(payload.unrecognised(), "currentPassword", "newPassword");

        User user = load(userId);

        if (!passwordEncoder.matches(payload.currentPassword(), user.getPasswordHash())) {
            throw new IncorrectCurrentPasswordException("Your current password is incorrect.");
        }
        if (passwordEncoder.matches(payload.newPassword(), user.getPasswordHash())) {
            throw new InvalidFieldException("newPassword", "Choose a new password that is different from your current one.");
        }

        Instant changedAt = Instant.now();
        user.replacePassword(passwordEncoder.encode(payload.newPassword()), changedAt);
        user.setMustChangePassword(false);
        User saved = userRepository.save(user);
        eventPublisher.publishEvent(new PasswordChangedEvent(saved.getId(), changedAt));

        // Issued at the change's own time, so it is never judged older than it.
        return AuthResponse.of(jwtService.issueToken(saved, changedAt), jwtService.getExpirySeconds(), saved,
            recoveryKeyPolicy.isRequiredFor(saved));
    }

    /**
     * Refuses (400 on that field) any property this endpoint does not accept; the payloads capture them so this can.
     * A null value still counts: "phone": null is an attempt to clear the phone.
     */
    private static void rejectUnrecognised(Map<String, Object> unrecognised, String... allowed) {
        if (unrecognised == null || unrecognised.isEmpty()) {
            return;
        }

        for (String field : ADMIN_MANAGED_ORDER) {
            if (unrecognised.containsKey(field)) {
                throw new InvalidFieldException(field, ADMIN_MANAGED_FIELDS.get(field));
            }
        }

        // A field sent to the wrong endpoint is a client using the wrong form, so say where it belongs.
        // Sorted so the same request always reports the same field.
        String field = new TreeSet<>(unrecognised.keySet()).first();
        throw new InvalidFieldException(
            field,
            "'" + field + "' cannot be changed here. This request accepts only: " + String.join(", ", allowed) + "."
        );
    }

    /**
     * The email to store by role (Business Rule 18): a donor's goes through registration's shared function.
     * Staff and administrators must have one; a 400 on the field explains it better than V13's constraint error.
     */
    private static String emailFor(User user, String raw) {
        if (user.getRole() == Role.DONOR) {
            return EmailAddress.normalizeOptional(raw);
        }
        // Business Rule 45: the same format check as a donor's, but required (it used to be only trimmed and lower-cased).
        return EmailAddress.normalizeRequired(raw);
    }

    /** The caller's row. A missing one is a 404, though a valid token for a
     *  since-deleted account would already have been refused by the filter. */
    private User load(UUID userId) {
        return userRepository.findById(userId)
            .orElseThrow(() -> new NotFoundException("No account found for this user."));
    }
}
