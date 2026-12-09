package com.bloodlink.domain;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

/**
 * One account's profile photo (Business Rule 41, V37), in its own table so no account query loads image bytes.
 * Always the server's own re-encoded 256×256 JPEG (AvatarImages), never the file someone uploaded. Keyed by the
 * account's id: at most one photo per account, replaced in place.
 */
@Entity
@Table(name = "user_avatars")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class UserAvatar {

    /** The account's id, also this row's key. */
    @Id
    @Column(name = "user_id", nullable = false, updatable = false)
    private UUID userId;

    /** The JPEG bytes (at most 256 KB, V37); only read when a photo is served, since users.avatar_updated_at answers
     *  "has a photo?" everywhere else. */
    @Column(name = "image", nullable = false)
    private byte[] image;

    @Column(name = "content_type", nullable = false, length = 32)
    private String contentType;

    @Column(name = "byte_size", nullable = false)
    private int byteSize;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    public UserAvatar(UUID userId, byte[] jpeg, Instant at) {
        this.userId = userId;
        replace(jpeg, at);
    }

    /** Swaps in a new photo; the size is taken from the bytes, so the two can never disagree (V37's CHECK). */
    public void replace(byte[] jpeg, Instant at) {
        this.image = jpeg;
        this.contentType = "image/jpeg";
        this.byteSize = jpeg.length;
        this.updatedAt = at;
    }
}
