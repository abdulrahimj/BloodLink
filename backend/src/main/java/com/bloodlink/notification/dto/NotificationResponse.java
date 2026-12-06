package com.bloodlink.notification.dto;

import java.time.Instant;
import java.util.UUID;

import com.bloodlink.domain.Notification;
import com.bloodlink.domain.enums.NotificationType;

/**
 * One notification in the single shape both GET /api/notifications and the WebSocket push use,
 * so live and page-load notifications render the same.
 */
public record NotificationResponse(
    UUID id,
    String message,
    NotificationType type,
    boolean read,
    boolean accepted,
    String response,
    String responseReason,
    String bloodType,
    String bloodBankName,
    Instant createdAt
) {

    public static NotificationResponse from(Notification notification) {
        return new NotificationResponse(
            notification.getId(),
            notification.getMessage(),
            notification.getType(),
            notification.isRead(),
            notification.isAccepted(),
            notification.getAppealResponse(),
            notification.getAppealResponseReason(),
            notification.getBloodType() == null ? null : notification.getBloodType().getLabel(),
            notification.getSourceBloodBank() == null ? null : notification.getSourceBloodBank().getName(),
            notification.getCreatedAt()
        );
    }
}
