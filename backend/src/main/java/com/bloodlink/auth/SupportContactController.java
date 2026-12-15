package com.bloodlink.auth;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.bloodlink.auth.dto.SupportContactResponse;

/**
 * Public, no sign-in needed (SecurityConfig): the support phone number the Sign in page's "Forgot password?" shows under
 * the recovery key form, for someone who has lost their key (Business Rule 46). Display only, shown as entered.
 */
@RestController
public class SupportContactController {

    private final String supportPhone;

    SupportContactController(@Value("${bloodlink.support-phone:${BLOODLINK_SUPPORT_PHONE:}}") String supportPhone) {
        this.supportPhone = supportPhone == null || supportPhone.isBlank() ? null : supportPhone.trim();
    }

    /** The configured support phone, or null so the page shows no number. */
    @GetMapping("/api/auth/support-contact")
    public SupportContactResponse supportContact() {
        return new SupportContactResponse(supportPhone);
    }
}
