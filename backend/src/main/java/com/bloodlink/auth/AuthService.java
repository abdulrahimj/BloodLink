package com.bloodlink.auth;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;

import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.auth.dto.AuthResponse;
import com.bloodlink.auth.dto.LoginRequest;
import com.bloodlink.auth.dto.RegisterRequest;
import com.bloodlink.auth.dto.RegistrationResponse;
import com.bloodlink.common.AreaName;
import com.bloodlink.common.EmailAddress;
import com.bloodlink.common.PersonName;
import com.bloodlink.common.PhoneNumber;
import com.bloodlink.domain.Donor;
import com.bloodlink.domain.User;
import com.bloodlink.domain.enums.AccountStatus;
import com.bloodlink.domain.enums.BloodType;
import com.bloodlink.domain.enums.Role;
import com.bloodlink.donor.DonorAge;
import com.bloodlink.recovery.RecoveryKeys;
import com.bloodlink.repository.DonorRepository;
import com.bloodlink.repository.UserRepository;
import com.bloodlink.security.AuthenticatedUser;
import com.bloodlink.security.JwtService;
import com.bloodlink.security.RecoveryKeyPolicy;
import com.bloodlink.web.error.AccountSuspendedException;
import com.bloodlink.web.error.ConflictException;
import com.bloodlink.web.error.InvalidCredentialsException;
import com.bloodlink.web.error.InvalidFieldException;

/**
 * The two entry points into the system: creating a donor account, and exchanging
 * credentials for an access token.
 */
@Service
public class AuthService {

    private final UserRepository userRepository;
    private final DonorRepository donorRepository;
    private final PasswordEncoder passwordEncoder;
    private final AuthenticationManager authenticationManager;
    private final JwtService jwtService;
    /** UTC (TimeConfig): "today" for the donor's age and the date the terms were accepted (Business Rule 45). */
    private final Clock clock;
    /** Whether a signed-in account must still make a recovery key (Business Rule 46), told on the sign-in answer. */
    private final RecoveryKeyPolicy recoveryKeyPolicy;

    AuthService(
        UserRepository userRepository,
        DonorRepository donorRepository,
        PasswordEncoder passwordEncoder,
        AuthenticationManager authenticationManager,
        JwtService jwtService,
        Clock clock,
        RecoveryKeyPolicy recoveryKeyPolicy
    ) {
        this.recoveryKeyPolicy = recoveryKeyPolicy;
        this.userRepository = userRepository;
        this.donorRepository = donorRepository;
        this.passwordEncoder = passwordEncoder;
        this.authenticationManager = authenticationManager;
        this.jwtService = jwtService;
        this.clock = clock;
    }

    /**
     * Registers a donor and signs them in: User and Donor rows in one transaction, role always DONOR.
     * Phone via PhoneNumber.normalize (as login does), optional email via EmailAddress.normalizeOptional, before checks.
     * Business Rule 45: name and area through PersonName / AreaName (the payload's constraints already judged them; this
     * stores the tidied form and guards any caller that skipped them), the donor 18 to 65 today (DonorAge), the terms
     * accepted, and today's date recorded as when they were. Every check runs before anything is written.
     */
    @Transactional
    public RegistrationResponse register(RegisterRequest request) {
        // Also the format gate: an unusable number is a 400 naming the phone field,
        // raised before any row is written, rather than an account nobody can sign into. A new number must also start
        // with a Sierra Leone mobile prefix (Business Rule 13).
        String phone = PhoneNumber.normalizeNewNumber(request.phone());
        // Optional (Business Rule 18): null when blank, else trimmed, lower-cased and format-checked (400 on email).
        String email = EmailAddress.normalizeOptional(request.email());
        String fullName = PersonName.normalize(request.fullName());
        String address = AreaName.normalize(request.address());
        LocalDate today = LocalDate.now(clock);
        DonorAge.check(request.dateOfBirth(), today);
        // The payload's @AssertTrue already refused anything else; repeated so no caller can skip the agreement.
        if (!Boolean.TRUE.equals(request.acceptedTerms())) {
            throw new InvalidFieldException("acceptedTerms", RegisterRequest.TERMS_MESSAGE);
        }

        // Checked up front so a duplicate is an actionable 409 rather than a 500;
        // the unique constraints remain the real guarantee under concurrency.
        if (userRepository.existsByPhone(phone)) {
            throw new ConflictException("An account already exists for this phone number.");
        }
        // Only an address that exists can clash; no email is never a conflict, so the check is skipped.
        if (email != null && userRepository.existsByEmail(email)) {
            throw new ConflictException("This email is already registered");
        }

        User user = new User();
        user.setFullName(fullName);
        user.setEmail(email);
        user.setPhone(phone);
        // BCrypt: salted and deliberately slow, so the stored value is never reversible.
        Instant now = Instant.now(clock);
        user.replacePassword(passwordEncoder.encode(request.password()), now);
        user.setRole(Role.DONOR);
        // Business Rule 46: the donor's first recovery key, hashed like the password and readable only in this answer.
        String recoveryKey = RecoveryKeys.issue(user, passwordEncoder, now);
        // Reassigned from save(): the generated UUID and created_at are only present
        // on the returned instance, and the token issued below needs the id.
        user = userRepository.save(user);

        Donor donor = new Donor();
        donor.setUser(user);
        donor.setBloodType(parseBloodType(request.bloodType()));
        donor.setDateOfBirth(request.dateOfBirth());
        donor.setGender(request.gender());
        donor.setAddress(address);
        // The day, not the time (the project owner's decision): the date the donor ticked the terms box.
        donor.setTermsAcceptedOn(today);
        // lastDonationDate stays null: a new donor has never donated, which
        // Business Rule 2 already reads as eligible.
        donorRepository.save(donor);

        return RegistrationResponse.of(
            AuthResponse.of(jwtService.issueToken(user), jwtService.getExpirySeconds(), user, recoveryKeyPolicy.isRequiredFor(user)), recoveryKey);
    }

    /**
     * Verifies phone and password and returns a token; the phone is normalised exactly as registration stored it.
     * Status is checked only after the password is proven, so a suspended account cannot be detected without it.
     */
    @Transactional(readOnly = true)
    public AuthResponse login(LoginRequest request) {
        String phone = PhoneNumber.normalize(request.phone());

        try {
            var authentication = authenticationManager.authenticate(
                new UsernamePasswordAuthenticationToken(phone, request.password())
            );

            // The provider has already loaded and verified the account; re-read it as an
            // entity so the response can carry the full name and email for the sidebar.
            AuthenticatedUser principal = (AuthenticatedUser) authentication.getPrincipal();
            User user = userRepository.findById(principal.getId())
                .orElseThrow(() -> new InvalidCredentialsException("Invalid phone number or password."));

            if (user.getStatus() != AccountStatus.ACTIVE) {
                throw new AccountSuspendedException(
                    "This account has been suspended. Contact an administrator."
                );
            }

            return AuthResponse.of(jwtService.issueToken(user), jwtService.getExpirySeconds(), user, recoveryKeyPolicy.isRequiredFor(user));

        } catch (AuthenticationException ex) {
            // One message for both "unknown phone" and "wrong password", so the response
            // cannot be used to discover which phone numbers are registered.
            throw new InvalidCredentialsException("Invalid phone number or password.");
        }
    }

    /**
     * Maps the wire label ("A+") to BloodType; blank means "I don't know yet", stored as null
     * until a tested donation establishes it (Business Rule 4).
     */
    private BloodType parseBloodType(String label) {
        if (label == null || label.isBlank()) {
            return null;
        }
        // Propagates IllegalArgumentException for an unrecognised label, which the
        // global handler turns into a 400 rather than a 500.
        return BloodType.fromLabel(label.trim());
    }
}
