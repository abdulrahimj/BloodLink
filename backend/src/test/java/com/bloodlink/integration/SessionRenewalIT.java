package com.bloodlink.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.auth.dto.LoginRequest;
import com.bloodlink.domain.User;
import com.bloodlink.domain.enums.AccountStatus;
import com.bloodlink.domain.enums.Role;
import com.bloodlink.repository.UserRepository;
import com.bloodlink.security.JwtService;

import io.jsonwebtoken.Claims;

// Jackson 3 under Spring Boot 4 — see the same note on BloodRequestLifecycleIT.
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Business Rule 47 on the server: a token lasts 10 minutes, the page trades a valid one for a fresh one while the
 * person is active (POST /api/users/me/session), and a token left unrenewed for 10 minutes is refused everywhere.
 * Rolled back, on bloodlink_test.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class SessionRenewalIT {

    private static final String PASSWORD = "Correct-horse-battery-2026";
    private static final long TEN_MINUTES = 600;
    private static final AtomicInteger SEQUENCE = new AtomicInteger();
    private static final long RUN_BASE = System.nanoTime() % 900_000L;

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private UserRepository userRepository;
    @Autowired private JwtService jwtService;

    @Test
    void aSignInTokenLastsTenMinutes() throws Exception {
        User donor = seed(Role.DONOR, AccountStatus.ACTIVE, false);
        MvcResult result = login(donor.getPhone())
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.expiresIn").value(TEN_MINUTES))
            .andReturn();
        Claims claims = jwtService.parseClaims(token(result));
        assertThat(Duration.between(claims.getIssuedAt().toInstant(), claims.getExpiration().toInstant()))
            .isEqualTo(Duration.ofMinutes(10));
    }

    @Test
    void aValidTokenIsTradedForAFreshOneThatLastsTenMinutesFromNow() throws Exception {
        User staff = seed(Role.BLOOD_BANK_STAFF, AccountStatus.ACTIVE, false);
        // Signed in nine minutes ago and still valid: renewing moves the end to ten minutes from now.
        String old = jwtService.issueToken(staff, Instant.now().minus(Duration.ofMinutes(9)));

        MvcResult result = renew(old)
            .andExpect(status().isOk())
            .andExpect(header().string("Cache-Control", "no-store"))
            .andExpect(jsonPath("$.tokenType").value("Bearer"))
            .andExpect(jsonPath("$.expiresIn").value(TEN_MINUTES))
            .andExpect(jsonPath("$.user.id").value(staff.getId().toString()))
            .andReturn();
        String fresh = token(result);
        Instant freshEnd = jwtService.parseClaims(fresh).getExpiration().toInstant();
        assertThat(freshEnd).isAfter(Instant.now().plus(Duration.ofMinutes(9)));

        mockMvc.perform(get("/api/users/me").header("Authorization", "Bearer " + fresh)).andExpect(status().isOk());
    }

    @Test
    void aTokenLeftUnrenewedForTenMinutesIsRefusedEverywhereAndCannotBeRenewed() throws Exception {
        User donor = seed(Role.DONOR, AccountStatus.ACTIVE, false);
        String stale = jwtService.issueToken(donor, Instant.now().minus(Duration.ofMinutes(11)));

        renew(stale).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/users/me").header("Authorization", "Bearer " + stale)).andExpect(status().isUnauthorized());
        renew(null).andExpect(status().isUnauthorized());
    }

    @Test
    void aSuspendedAccountCannotRenew() throws Exception {
        User donor = seed(Role.DONOR, AccountStatus.SUSPENDED, false);
        renew(jwtService.issueToken(donor)).andExpect(status().isUnauthorized());
    }

    @Test
    void anAccountThatMustChangeItsPasswordMayRenewWhileOnThatScreen() throws Exception {
        User admin = seed(Role.ADMIN, AccountStatus.ACTIVE, true);
        renew(jwtService.issueToken(admin))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.user.mustChangePassword").value(true));
    }

    private ResultActions renew(String token) throws Exception {
        var request = post("/api/users/me/session");
        if (token != null) request.header("Authorization", "Bearer " + token);
        return mockMvc.perform(request);
    }

    private ResultActions login(String phone) throws Exception {
        return mockMvc.perform(post("/api/auth/login")
            .contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsString(new LoginRequest(phone, PASSWORD))));
    }

    private String token(MvcResult result) throws Exception {
        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        return body.get("token").asString();
    }

    private User seed(Role role, AccountStatus status, boolean mustChangePassword) {
        User user = new User();
        user.setFullName("Session Renewal IT");
        user.setEmail("session.it." + UUID.randomUUID() + "@example.com");
        user.setPhone(uniquePhone());
        user.setPasswordHash(passwordEncoder.encode(PASSWORD));
        user.setRole(role);
        user.setStatus(status);
        user.setMustChangePassword(mustChangePassword);
        return userRepository.save(user);
    }

    /** Distinct Orange numbers within a run, in the stored format. */
    private static String uniquePhone() {
        return "+23278%06d".formatted((RUN_BASE + SEQUENCE.incrementAndGet()) % 1_000_000L);
    }
}
