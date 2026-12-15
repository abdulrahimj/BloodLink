package com.bloodlink.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.HashMap;
import java.util.List;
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
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.auth.dto.LoginRequest;
import com.bloodlink.domain.AuditLog;
import com.bloodlink.domain.User;
import com.bloodlink.domain.enums.AccountStatus;
import com.bloodlink.domain.enums.AuditAction;
import com.bloodlink.domain.enums.Role;
import com.bloodlink.recovery.RecoveryKeyDrafts;
import com.bloodlink.recovery.RecoveryKeyService;
import com.bloodlink.recovery.RecoveryKeys;
import com.bloodlink.repository.AuditLogRepository;
import com.bloodlink.repository.UserRepository;

// Jackson 3 under Spring Boot 4 — see the same note on BloodRequestLifecycleIT.
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Business Rule 46 end to end: the recovery key given at registration, the public reset with it, and any account making a
 * new key in Profile Settings. Every refusal writes nothing. Rolled back, on bloodlink_test. (The sign-in lock a wrong
 * key counts towards is proven in RateLimitIT, where the limits are real.)
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class RecoveryKeyIT {

    private static final String PASSWORD = "Correct-horse-battery-2026";
    private static final String NEW_PASSWORD = "Fresh-start-Makeni-2027";
    private static final String KEY_SHAPE = "[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}";
    private static final AtomicInteger SEQUENCE = new AtomicInteger();
    private static final long RUN_BASE = System.nanoTime() % 900_000L;

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private UserRepository userRepository;
    @Autowired private AuditLogRepository auditLogRepository;

    @Test
    void registrationGivesAKeyOnceStoresOnlyItsHashAndProfileSettingsSaysWhenItWasMade() throws Exception {
        String phone = uniquePhone();
        MvcResult result = register(phone)
            .andExpect(status().isCreated())
            .andExpect(header().string("Cache-Control", "no-store"))
            .andExpect(jsonPath("$.token").isNotEmpty())
            .andExpect(jsonPath("$.recoveryKey").value(org.hamcrest.Matchers.matchesPattern(KEY_SHAPE)))
            .andReturn();
        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        String key = body.get("recoveryKey").asString();

        User donor = userRepository.findByPhone(phone).orElseThrow();
        assertThat(donor.getRecoveryKeyHash()).doesNotContain(RecoveryKeys.normalize(key));
        assertThat(passwordEncoder.matches(RecoveryKeys.normalize(key), donor.getRecoveryKeyHash())).isTrue();
        assertThat(donor.getRecoveryKeyCreatedAt()).isNotNull();

        mockMvc.perform(get("/api/users/me").header("Authorization", "Bearer " + body.get("token").asString()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.recoveryKeyCreatedAt").isNotEmpty());
    }

    @Test
    void theKeySetsANewPasswordIsUsedUpAndAuditedAndANewKeyIsGiven() throws Exception {
        String phone = uniquePhone();
        String key = registerAndGetKey(phone);

        // Typed in small letters with spaces, and the phone in local form: still the same key and number.
        String local = "0" + phone.substring(4);
        MvcResult result = reset(local, key.toLowerCase().replace('-', ' '), NEW_PASSWORD)
            .andExpect(status().isOk())
            .andExpect(header().string("Cache-Control", "no-store"))
            .andExpect(jsonPath("$.recoveryKey").value(org.hamcrest.Matchers.matchesPattern(KEY_SHAPE)))
            .andReturn();
        String newKey = objectMapper.readTree(result.getResponse().getContentAsString()).get("recoveryKey").asString();
        assertThat(newKey).isNotEqualTo(key);

        // The new password signs in; the old one no longer does.
        login(phone, NEW_PASSWORD).andExpect(status().isOk());
        login(phone, PASSWORD).andExpect(status().isUnauthorized());

        // The used key is refused; the new one works.
        reset(phone, key, "Another-new-one-2027").andExpect(status().isUnauthorized());
        reset(phone, newKey, "Another-new-one-2027").andExpect(status().isOk());

        User donor = userRepository.findByPhone(phone).orElseThrow();
        List<AuditLog> entries = auditLogRepository.findByTargetIdOldestFirst(donor.getId());
        assertThat(entries).extracting(AuditLog::getAction)
            .containsExactly(AuditAction.PASSWORD_RESET_WITH_RECOVERY_KEY, AuditAction.PASSWORD_RESET_WITH_RECOVERY_KEY);
        assertThat(entries.getFirst().getActor().getId()).isEqualTo(donor.getId());
        assertThat(entries.getFirst().getDetails()).doesNotContain(key, newKey, NEW_PASSWORD);
    }

    @Test
    void anUnknownNumberANumberWithNoKeyAndAWrongKeyAllGetTheSameAnswerAndChangeNothing() throws Exception {
        String phone = uniquePhone();
        registerAndGetKey(phone);
        User staff = seed(Role.HOSPITAL_STAFF, AccountStatus.ACTIVE);
        String donorHash = userRepository.findByPhone(phone).orElseThrow().getPasswordHash();
        String someKey = "K7MP-4QXD-9WRT";

        for (String number : List.of(uniquePhone(), staff.getPhone(), phone)) {
            reset(number, someKey, NEW_PASSWORD)
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.fieldErrors.recoveryKey").value(RecoveryKeyService.MISMATCH));
        }
        assertThat(userRepository.findByPhone(phone).orElseThrow().getPasswordHash()).isEqualTo(donorHash);
    }

    @Test
    void aKeyOfTheWrongShapeAWeakPasswordOrAMalformedNumberIsA400() throws Exception {
        String phone = uniquePhone();
        String key = registerAndGetKey(phone);

        reset(phone, "K7MP-4QXD-9WR0", NEW_PASSWORD)
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.recoveryKey").value(RecoveryKeys.FORMAT_MESSAGE));
        reset(phone, key, "weak")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.newPassword").exists());
        reset("07690000", key, NEW_PASSWORD)
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.phone").exists());
        // The key was never spent.
        reset(phone, key, NEW_PASSWORD).andExpect(status().isOk());
    }

    @Test
    void aSuspendedDonorWithTheRightKeyIsRefusedAsSignInRefusesThem() throws Exception {
        String phone = uniquePhone();
        String key = registerAndGetKey(phone);
        User donor = userRepository.findByPhone(phone).orElseThrow();
        donor.setStatus(AccountStatus.SUSPENDED);
        userRepository.saveAndFlush(donor);
        String hash = donor.getPasswordHash();

        reset(phone, key, NEW_PASSWORD).andExpect(status().isForbidden());
        assertThat(userRepository.findByPhone(phone).orElseThrow().getPasswordHash()).isEqualTo(hash);
    }

    @Test
    void aNewKeyIsShownFirstAndReplacesTheOldOneOnlyWhenSaved() throws Exception {
        String phone = uniquePhone();
        String oldKey = registerAndGetKey(phone);
        String token = loginToken(phone, PASSWORD);
        String oldHash = userRepository.findByPhone(phone).orElseThrow().getRecoveryKeyHash();

        draft(token, "Wrong-password-2026")
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.fieldErrors.currentPassword").exists());

        MvcResult result = draft(token, PASSWORD)
            .andExpect(status().isOk())
            .andExpect(header().string("Cache-Control", "no-store"))
            .andExpect(jsonPath("$.recoveryKey").value(org.hamcrest.Matchers.matchesPattern(KEY_SHAPE)))
            .andExpect(jsonPath("$.expiresAt").isNotEmpty())
            .andExpect(jsonPath("$.proof").isNotEmpty())
            .andReturn();
        JsonNode draft = objectMapper.readTree(result.getResponse().getContentAsString());
        String key = draft.get("recoveryKey").asString();

        // Shown, not saved: nothing changed, and the old key still works.
        assertThat(userRepository.findByPhone(phone).orElseThrow().getRecoveryKeyHash()).isEqualTo(oldHash);

        // Saved with an altered key: refused, nothing written.
        String otherKey = "K7MP-4QXD-9WRT".equals(key) ? "K7MP-4QXD-9WRA" : "K7MP-4QXD-9WRT";
        save(token, otherKey, draft.get("expiresAt").asString(), draft.get("proof").asString())
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.recoveryKey").value(RecoveryKeyDrafts.NOT_VALID));
        assertThat(userRepository.findByPhone(phone).orElseThrow().getRecoveryKeyHash()).isEqualTo(oldHash);

        save(token, key, draft.get("expiresAt").asString(), draft.get("proof").asString())
            .andExpect(status().isOk())
            .andExpect(header().string("Cache-Control", "no-store"))
            .andExpect(jsonPath("$.createdAt").isNotEmpty())
            .andExpect(jsonPath("$.recoveryKey").doesNotExist());

        reset(phone, oldKey, NEW_PASSWORD).andExpect(status().isUnauthorized());
        reset(phone, key, NEW_PASSWORD).andExpect(status().isOk());
    }

    @Test
    void aDraftMadeForOneDonorCannotBeSavedByAnother() throws Exception {
        String first = uniquePhone();
        String second = uniquePhone();
        registerAndGetKey(first);
        registerAndGetKey(second);
        JsonNode draft = objectMapper.readTree(draft(loginToken(first, PASSWORD), PASSWORD)
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());

        save(loginToken(second, PASSWORD), draft.get("recoveryKey").asString(), draft.get("expiresAt").asString(),
                draft.get("proof").asString())
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.recoveryKey").value(RecoveryKeyDrafts.NOT_VALID));
    }

    @Test
    void staffAndAdministratorsMakeSaveAndUseAKeyAsDonorsDo() throws Exception {
        // Business Rule 46, widened: every role has a key and resets its own password with it.
        for (Role role : List.of(Role.HOSPITAL_STAFF, Role.BLOOD_BANK_STAFF, Role.ADMIN)) {
            User account = seed(role, AccountStatus.ACTIVE);
            String token = loginToken(account.getPhone(), PASSWORD);

            JsonNode draft = objectMapper.readTree(draft(token, PASSWORD)
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
            String key = draft.get("recoveryKey").asString();
            save(token, key, draft.get("expiresAt").asString(), draft.get("proof").asString())
                .andExpect(status().isOk());

            reset(account.getPhone(), key, NEW_PASSWORD).andExpect(status().isOk());
            login(account.getPhone(), NEW_PASSWORD).andExpect(status().isOk());
            List<AuditLog> entries = auditLogRepository.findByTargetIdOldestFirst(account.getId());
            assertThat(entries).extracting(AuditLog::getAction).containsExactly(AuditAction.PASSWORD_RESET_WITH_RECOVERY_KEY);
        }
    }

    // ---------- helpers ----------

    private ResultActions register(String phone) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("fullName", "Aminata Kamara");
        body.put("phone", phone);
        body.put("email", null);
        body.put("dateOfBirth", "1998-03-12");
        body.put("gender", "FEMALE");
        body.put("bloodType", "O+");
        body.put("address", "Wusum, Makeni");
        body.put("password", PASSWORD);
        body.put("acceptedTerms", true);
        return mockMvc.perform(post("/api/auth/register")
            .contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsString(body)));
    }

    private String registerAndGetKey(String phone) throws Exception {
        MvcResult result = register(phone).andExpect(status().isCreated()).andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString()).get("recoveryKey").asString();
    }

    private ResultActions reset(String phone, String key, String newPassword) throws Exception {
        return mockMvc.perform(post("/api/auth/recovery-key-reset")
            .contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsString(Map.of("phone", phone, "recoveryKey", key, "newPassword", newPassword))));
    }

    private ResultActions draft(String token, String currentPassword) throws Exception {
        return mockMvc.perform(post("/api/users/me/recovery-key/draft")
            .header("Authorization", "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsString(Map.of("currentPassword", currentPassword))));
    }

    private ResultActions save(String token, String key, String expiresAt, String proof) throws Exception {
        return mockMvc.perform(post("/api/users/me/recovery-key")
            .header("Authorization", "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsString(Map.of("recoveryKey", key, "expiresAt", expiresAt, "proof", proof))));
    }

    private ResultActions login(String phone, String password) throws Exception {
        return mockMvc.perform(post("/api/auth/login")
            .contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsString(new LoginRequest(phone, password))));
    }

    private String loginToken(String phone, String password) throws Exception {
        MvcResult result = login(phone, password).andExpect(status().isOk()).andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString()).get("token").asString();
    }

    private User seed(Role role, AccountStatus status) {
        User user = new User();
        user.setFullName("Recovery Key IT");
        user.setEmail("recovery.it." + UUID.randomUUID() + "@example.com");
        user.setPhone(uniquePhone());
        user.setPasswordHash(passwordEncoder.encode(PASSWORD));
        user.setRole(role);
        user.setStatus(status);
        return userRepository.save(user);
    }

    /** Distinct Orange numbers within a run, in the stored format. */
    private static String uniquePhone() {
        return "+23279%06d".formatted((RUN_BASE + SEQUENCE.incrementAndGet()) % 1_000_000L);
    }
}
