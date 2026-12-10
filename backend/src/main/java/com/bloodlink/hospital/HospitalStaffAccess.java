package com.bloodlink.hospital;

import java.util.UUID;

import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Component;

import com.bloodlink.domain.User;
import com.bloodlink.domain.enums.AccountStatus;
import com.bloodlink.domain.enums.Role;
import com.bloodlink.repository.UserRepository;
import com.bloodlink.security.AuthenticatedUser;
import com.bloodlink.web.error.NotFoundException;

/**
 * The one check behind the hospital's own figures (its Reports page, Business Rule 38, and its Dashboard, Business
 * Rule 43): ACTIVE HOSPITAL_STAFF assigned to a hospital, or a 403. The hospital always comes from the account,
 * never from the request, so staff can only ever read their own hospital's figures.
 */
@Component
class HospitalStaffAccess {

    private final UserRepository users;

    HospitalStaffAccess(UserRepository users) {
        this.users = users;
    }

    /** The caller's own hospital's id; refused (403) for any other role, a suspended account or no hospital. */
    UUID hospitalIdFor(AuthenticatedUser principal) {
        if (principal.getRole() != Role.HOSPITAL_STAFF) {
            throw new AccessDeniedException("Only hospital staff can view their hospital's figures.");
        }
        User user = users.findById(principal.getId()).orElseThrow(() -> new NotFoundException("Account not found."));
        if (user.getStatus() != AccountStatus.ACTIVE) {
            throw new AccessDeniedException("This account is suspended.");
        }
        if (user.getHospital() == null) {
            throw new AccessDeniedException("This account is not assigned to a hospital.");
        }
        return user.getHospital().getId();
    }
}
