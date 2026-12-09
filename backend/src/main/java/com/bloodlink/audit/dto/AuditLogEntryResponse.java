package com.bloodlink.audit.dto;

import java.time.Instant;
import java.util.UUID;

import com.bloodlink.domain.AuditLog;
import com.bloodlink.domain.BloodInventoryBatch;
import com.bloodlink.domain.BloodRequest;
import com.bloodlink.domain.enums.AuditAction;
import com.bloodlink.domain.enums.Role;

/**
 * One row of the Audit Log page, with actor and subject ids and names (current names; details as written then).
 * targetType says if it is an account, a facility, a batch, a request or an unregistered number; a batch shows group, expiry and bank.
 */
public record AuditLogEntryResponse(
    UUID id,
    AuditAction action,
    UUID actorId,
    String actorName,
    TargetType targetType,
    UUID targetId,
    String targetName,
    Role targetRole,
    String details,
    Instant createdAt,
    /** The actor's profile photo version (Business Rule 41), null with no photo or no actor. */
    Long actorAvatarVersion
) {

    /** What kind of thing an entry's subject is. */
    public enum TargetType { USER, BLOOD_BANK, HOSPITAL, BATCH, REQUEST, PHONE_NUMBER }

    /** Shown as the actor of an entry the system made itself (SIGN_IN_LOCKED, Business Rule 34). */
    private static final String SYSTEM_ACTOR = "System";

    /** Must run inside the transaction that loaded the entry, since the actor and subject are lazy
     * (AuditLogRepository fetch-joins them). */
    public static AuditLogEntryResponse from(AuditLog entry) {
        TargetType type;
        UUID targetId;
        String targetName;
        Role targetRole = null;
        if (entry.getTargetBloodBank() != null) {
            type = TargetType.BLOOD_BANK;
            targetId = entry.getTargetBloodBank().getId();
            targetName = entry.getTargetBloodBank().getName();
        } else if (entry.getTargetHospital() != null) {
            type = TargetType.HOSPITAL;
            targetId = entry.getTargetHospital().getId();
            targetName = entry.getTargetHospital().getName();
        } else if (entry.getTargetBatch() != null) {
            type = TargetType.BATCH;
            targetId = entry.getTargetBatch().getId();
            targetName = describeBatch(entry.getTargetBatch());
        } else if (entry.getTargetBloodRequest() != null) {
            type = TargetType.REQUEST;
            targetId = entry.getTargetBloodRequest().getId();
            targetName = describeRequest(entry.getTargetBloodRequest());
        } else if (entry.getTarget() == null) {
            // A locked number with no account (Business Rule 34): the number itself is in the details.
            type = TargetType.PHONE_NUMBER;
            targetId = null;
            targetName = "Unregistered number";
        } else {
            type = TargetType.USER;
            targetId = entry.getTarget().getId();
            targetName = entry.getTarget().getFullName();
            targetRole = entry.getTarget().getRole();
        }

        return new AuditLogEntryResponse(
            entry.getId(),
            entry.getAction(),
            entry.getActor() == null ? null : entry.getActor().getId(),
            entry.getActor() == null ? SYSTEM_ACTOR : entry.getActor().getFullName(),
            type,
            targetId,
            targetName,
            targetRole,
            entry.getDetails(),
            entry.getCreatedAt(),
            entry.getActor() == null ? null : entry.getActor().avatarVersion()
        );
    }

    /** A request's stand-in for a name: its short reference, group and its hospital's current name. */
    private static String describeRequest(BloodRequest request) {
        return "Request #%s, %s — %s".formatted(
            request.getReference(), request.getBloodType().getLabel(), request.getHospital().getName());
    }

    /** A batch's stand-in for a name: its fixed group and expiry date, plus its bank's current name. */
    private static String describeBatch(BloodInventoryBatch batch) {
        return "%s batch, expiry %s — %s".formatted(
            batch.getBloodType().getLabel(), batch.getExpiryDate(), batch.getBloodBank().getName());
    }
}
