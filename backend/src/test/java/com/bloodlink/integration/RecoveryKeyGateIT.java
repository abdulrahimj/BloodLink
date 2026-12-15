package com.bloodlink.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Map;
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
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.auth.dto.LoginRequest;
import com.bloodlink.domain.User;
import com.bloodlink.domain.enums.AccountStatus;
import com.bloodlink.domain.enums.Role;
import com.bloodlink.repository.UserRepository;
import com.bloodlink.security.RecoveryKeyGate;

// Jackson 3 under Spring Boot 4 — see the same note on BloodRequestLifecycleIT.
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Business Rule 46's gate, switched on (the test profile turns it off because most tests build accounts without a
 * key): an account with no recovery key can read its account, make and save a key and renew its session, and is refused
 * everything else with RECOVERY_KEY_REQUIRED until it has saved one. A temporary password is replaced first (Business
 * Rule 27). Rolled back, on bloodlink_test.
 */
@SpringBootTest(properties = "bloodlink.recovery-keys.required=true")
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class RecoveryKeyGateIT {

    private static final String PASSWORD = "Correct-horse-battery-2026";
    private static final String NEW_PASSWORD = "Fresh-start-Makeni-2027";
    private static final AtomicInteger SEQUENCE = new AtomicInteger();
    private static final long RUN_BASE = System.nanoTime() % 900_000L;

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private UserRepository userRepository;

    @Test
    void anAccountWithNoKeyIsHeldAtMakingOneAndFreedOnceItIsSaved() throws Exception {
        User staff = seed(Role.BLOOD_BANK_STAFF, false);

        JsonNode signIn = body(login(staff.getPhone(), PASSWORD)
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.user.recoveryKeyRequired").value(true)));
        String token = signIn.get("token").asString();

        get(token, "/api/notifications")
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value(RecoveryKeyGate.ERROR_CODE));
        mockMvc.perform(patch("/api/users/me").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"fullName\": \"Mohamed Kamara\", \"email\": \"gate.it@example.com\"}"))
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value(RecoveryKeyGate.ERROR_CODE));

        // What the "Make your recovery key" screen needs is open.
        get(token, "/api/users/me")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.recoveryKeyRequired").value(true));
        mockMvc.perform(post("/api/users/me/session").header("Authorization", "Bearer " + token))
            .andExpect(status().isOk());
        JsonNode draft = body(draft(token, PASSWORD).andExpect(status().isOk()));
        save(token, draft).andExpect(status().isOk());

        // Saved: the same token now reaches everything, and the account no longer says a key is needed.
        get(token, "/api/notifications").andExpect(status().isOk());
        get(token, "/api/users/me").andExpect(jsonPath("$.recoveryKeyRequired").value(false));
        login(staff.getPhone(), PASSWORD).andExpect(jsonPath("$.user.recoveryKeyRequired").value(false));
        assertThat(userRepository.findById(staff.getId()).orElseThrow().getRecoveryKeyHash()).isNotNull();
    }

    @Test
    void aTemporaryPasswordIsReplacedFirstAndTheKeyIsAskedForNext() throws Exception {
        User admin = seed(Role.ADMIN, true);
        String token = body(login(admin.getPhone(), PASSWORD)
            .andExpect(jsonPath("$.user.mustChangePassword").value(true))
            .andExpect(jsonPath("$.user.recoveryKeyRequired").value(true))).get("token").asString();

        // The password gate answers first, and the password change itself is not held by the key gate.
        get(token, "/api/notifications").andExpect(jsonPath("$.code").value("PASSWORD_CHANGE_REQUIRED"));
        JsonNode changed = body(mockMvc.perform(patch("/api/users/me/password").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("currentPassword", PASSWORD, "newPassword", NEW_PASSWORD))))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.user.mustChangePassword").value(false))
            .andExpect(jsonPath("$.user.recoveryKeyRequired").value(true)));
        String fresh = changed.get("token").asString();

        get(fresh, "/api/notifications").andExpect(jsonPath("$.code").value(RecoveryKeyGate.ERROR_CODE));
        save(fresh, body(draft(fresh, NEW_PASSWORD).andExpect(status().isOk()))).andExpect(status().isOk());
        get(fresh, "/api/notifications").andExpect(status().isOk());
    }

    @Test
    void aNewDonorHasAKeyFromRegistrationSoIsNeverHeld() throws Exception {
        String phone = uniquePhone();
        String token = body(mockMvc.perform(post("/api/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"fullName\": \"Aminata Kamara\", \"phone\": \"" + phone + "\", \"email\": null"
                    + ", \"dateOfBirth\": \"1998-03-12\", \"gender\": \"FEMALE\", \"bloodType\": \"O+\""
                    + ", \"address\": \"Wusum, Makeni\", \"password\": \"" + PASSWORD + "\", \"acceptedTerms\": true}"))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.user.recoveryKeyRequired").value(false))).get("token").asString();

        get(token, "/api/notifications").andExpect(status().isOk());
    }

    @Test
    void anAdministratorsResetRemovesTheKeySoTheHolderMakesANewOne() throws Exception {
        User staff = seed(Role.HOSPITAL_STAFF, false);
        staff.replaceRecoveryKey(passwordEncoder.encode("K7MP4QXD9WRT"), java.time.Instant.parse("2026-12-01T09:00:00Z"));
        userRepository.saveAndFlush(staff);
        String adminToken = keyHoldingToken(seed(Role.ADMIN, false));

        String temporary = body(mockMvc.perform(post("/api/admin/users/{id}/password-reset", staff.getId())
                .header("Authorization", "Bearer " + adminToken))
            .andExpect(status().isOk())).get("temporaryPassword").asString();

        login(staff.getPhone(), temporary)
            .andExpect(jsonPath("$.user.mustChangePassword").value(true))
            .andExpect(jsonPath("$.user.recoveryKeyRequired").value(true));
    }

    // ---------- helpers ----------

    /** Signs a seeded account in and saves it a key, so the gate lets it through everywhere. */
    private String keyHoldingToken(User account) throws Exception {
        String token = body(login(account.getPhone(), PASSWORD).andExpect(status().isOk())).get("token").asString();
        save(token, body(draft(token, PASSWORD).andExpect(status().isOk()))).andExpect(status().isOk());
        return token;
    }

    private ResultActions login(String phone, String password) throws Exception {
        return mockMvc.perform(post("/api/auth/login")
            .contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsString(new LoginRequest(phone, password))));
    }

    private ResultActions get(String token, String path) throws Exception {
        return mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(path)
            .header("Authorization", "Bearer " + token));
    }

    private ResultActions draft(String token, String currentPassword) throws Exception {
        return mockMvc.perform(post("/api/users/me/recovery-key/draft")
            .header("Authorization", "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsString(Map.of("currentPassword", currentPassword))));
    }

    private ResultActions save(String token, JsonNode draft) throws Exception {
        return mockMvc.perform(post("/api/users/me/recovery-key")
            .header("Authorization", "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsString(Map.of(
                "recoveryKey", draft.get("recoveryKey").asString(),
                "expiresAt", draft.get("expiresAt").asString(),
                "proof", draft.get("proof").asString()))));
    }

    private JsonNode body(ResultActions result) throws Exception {
        return objectMapper.readTree(result.andReturn().getResponse().getContentAsString());
    }

    /** A staff or administrator account with no recovery key, as every account made before V43 is. */
    private User seed(Role role, boolean mustChangePassword) {
        User user = new User();
        user.setFullName("Recovery Gate IT");
        user.setEmail("recovery.gate.it." + UUID.randomUUID() + "@example.com");
        user.setPhone(uniquePhone());
        user.setPasswordHash(passwordEncoder.encode(PASSWORD));
        user.setRole(role);
        user.setStatus(AccountStatus.ACTIVE);
        user.setMustChangePassword(mustChangePassword);
        return userRepository.save(user);
    }

    /** Distinct Africell numbers within a run, in the stored format. */
    private static String uniquePhone() {
        return "+23277%06d".formatted((RUN_BASE + SEQUENCE.incrementAndGet()) % 1_000_000L);
    }
}
