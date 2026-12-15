package com.bloodlink.account.dto;

import java.util.UUID;

import com.bloodlink.domain.BloodBank;
import com.bloodlink.domain.Hospital;
import com.bloodlink.domain.User;
import com.bloodlink.domain.enums.Role;

/**
 * The caller's own account as Profile Settings shows it, including the read-only phone, role and facility.
 * No password hash, and no status (always ACTIVE for anyone able to call this).
 */
public record AccountResponse(
    UUID id,
    String fullName,
    String email,
    String phone,
    Role role,
    /** Null for every role except BLOOD_BANK_STAFF. */
    UUID bloodBankId,
    String bloodBankName,
    /** Null for every role except HOSPITAL_STAFF. */
    UUID hospitalId,
    String hospitalName,
    /** True until the account holder replaces a password someone else set (Business Rule 27). */
    boolean mustChangePassword,
    /** The profile photo's version (Business Rule 41), null when there is none. */
    Long avatarVersion,
    /** Whether this server accepts new photos: false on the public demo, where Profile Settings says so. */
    boolean photoUploadsEnabled,
    /** When the account's recovery key was made (Business Rule 46); null when it has none. */
    java.time.Instant recoveryKeyCreatedAt,
    /** True while the account must still make a recovery key (Business Rule 46), as on the sign-in answer. */
    boolean recoveryKeyRequired
) {

    /**
     * Flattens the entity for the wire; touches lazy bank and hospital associations, so call it
     * inside the transaction that loaded the User (open-in-view is off).
     */
    public static AccountResponse from(User user, boolean photoUploadsEnabled, boolean recoveryKeyRequired) {
        BloodBank bank = user.getBloodBank();
        Hospital hospital = user.getHospital();

        return new AccountResponse(
            user.getId(),
            user.getFullName(),
            user.getEmail(),
            user.getPhone(),
            user.getRole(),
            bank == null ? null : bank.getId(),
            bank == null ? null : bank.getName(),
            hospital == null ? null : hospital.getId(),
            hospital == null ? null : hospital.getName(),
            user.isMustChangePassword(),
            user.avatarVersion(),
            photoUploadsEnabled,
            user.getRecoveryKeyCreatedAt(),
            recoveryKeyRequired
        );
    }
}
