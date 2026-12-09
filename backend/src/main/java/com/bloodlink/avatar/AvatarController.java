package com.bloodlink.avatar;

import java.io.IOException;
import java.io.InputStream;
import java.util.UUID;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.WebRequest;

import com.bloodlink.account.dto.AccountResponse;
import com.bloodlink.admin.dto.AdminUserResponse;
import com.bloodlink.domain.UserAvatar;
import com.bloodlink.security.AuthenticatedUser;
import com.bloodlink.web.error.InvalidFieldException;

import jakarta.servlet.http.HttpServletRequest;

/**
 * Profile photos (Business Rule 41). Setting and removing act only on the caller's own account ("/me", from the
 * token); reading names an account, and is answered only for its holder or an administrator; an administrator's
 * removal of someone else's photo sits under /api/admin/**, where SecurityConfig admits ADMIN only.
 */
@RestController
public class AvatarController {

    private final AvatarService avatarService;

    AvatarController(AvatarService avatarService) {
        this.avatarService = avatarService;
    }

    /**
     * Sets or replaces the caller's photo. The body is the picture's raw bytes (the browser sends a cropped JPEG), not
     * a form: no multipart parser to configure, and the size is bounded here while reading. Whatever Content-Type is
     * claimed, the server recognises the format from the bytes (AvatarImages). 400 on photo for anything unusable.
     */
    @PutMapping("/api/users/me/avatar")
    public AccountResponse upload(HttpServletRequest request, @AuthenticationPrincipal AuthenticatedUser principal)
        throws IOException {
        return avatarService.uploadMine(principal.getId(), readBounded(request));
    }

    /** Removes the caller's photo (nothing to remove is not an error). */
    @DeleteMapping("/api/users/me/avatar")
    public AccountResponse remove(@AuthenticationPrincipal AuthenticatedUser principal) {
        return avatarService.removeMine(principal.getId());
    }

    /**
     * One account's photo as a JPEG, for its holder or an administrator (anyone else: 404). The browser asks for it
     * with "?v=<version>" so a changed photo is a new address. "no-cache" with an ETag means the browser checks with
     * the server every time before reusing its copy: the check is cheap (304, no body), and a photo is never handed
     * from the browser's cache to someone who later signs in on the same machine without this permission check.
     */
    @GetMapping("/api/users/{userId}/avatar")
    public ResponseEntity<byte[]> read(
        @PathVariable UUID userId,
        @AuthenticationPrincipal AuthenticatedUser principal,
        WebRequest webRequest
    ) {
        UserAvatar avatar = avatarService.read(principal, userId);
        String etag = "\"" + avatar.getUpdatedAt().toEpochMilli() + "\"";
        CacheControl cache = CacheControl.noCache().cachePrivate();
        if (webRequest.checkNotModified(etag)) {
            return ResponseEntity.status(HttpStatus.NOT_MODIFIED).eTag(etag).cacheControl(cache).build();
        }
        return ResponseEntity.ok()
            .contentType(MediaType.IMAGE_JPEG)
            .contentLength(avatar.getByteSize())
            .eTag(etag)
            .cacheControl(cache)
            .header(HttpHeaders.CONTENT_DISPOSITION, "inline")
            .body(avatar.getImage());
    }

    /** An administrator removes another account's photo: audited, and the holder told. */
    @DeleteMapping("/api/admin/users/{userId}/avatar")
    public AdminUserResponse removeAsAdmin(
        @PathVariable UUID userId,
        @AuthenticationPrincipal AuthenticatedUser principal
    ) {
        return avatarService.removeAsAdmin(userId, principal);
    }

    /**
     * Reads the request body, never more than one byte past the limit: an oversized upload is refused without being
     * held in memory, whether or not it declared its length.
     */
    private static byte[] readBounded(HttpServletRequest request) throws IOException {
        long declared = request.getContentLengthLong();
        if (declared > AvatarImages.MAX_UPLOAD_BYTES) {
            throw new InvalidFieldException("photo", "This picture is too large. Choose one under 2 MB.");
        }
        try (InputStream body = request.getInputStream()) {
            return body.readNBytes(AvatarImages.MAX_UPLOAD_BYTES + 1);
        }
    }
}
