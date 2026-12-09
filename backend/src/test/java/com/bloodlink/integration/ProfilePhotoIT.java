package com.bloodlink.integration;

import static com.bloodlink.avatar.AvatarTestImages.decode;
import static com.bloodlink.avatar.AvatarTestImages.jpeg;
import static com.bloodlink.avatar.AvatarTestImages.near;
import static com.bloodlink.avatar.AvatarTestImages.png;
import static com.bloodlink.avatar.AvatarTestImages.withGpsMetadata;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.awt.Color;
import java.nio.charset.StandardCharsets;
import java.util.List;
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

import com.bloodlink.auth.dto.AuthResponse;
import com.bloodlink.auth.dto.LoginRequest;
import com.bloodlink.common.PhoneNumber;
import com.bloodlink.domain.AuditLog;
import com.bloodlink.domain.Notification;
import com.bloodlink.domain.User;
import com.bloodlink.domain.enums.AccountStatus;
import com.bloodlink.domain.enums.AuditAction;
import com.bloodlink.domain.enums.NotificationType;
import com.bloodlink.domain.enums.Role;
import com.bloodlink.repository.AuditLogRepository;
import com.bloodlink.repository.BloodBankRepository;
import com.bloodlink.repository.HospitalRepository;
import com.bloodlink.repository.UserAvatarRepository;
import com.bloodlink.repository.UserRepository;

import jakarta.persistence.EntityManager;
// Jackson 3 under Spring Boot 4 — see the same note on BloodRequestLifecycleIT.
import tools.jackson.databind.ObjectMapper;

/**
 * Business Rule 41 end to end through the real filter chain: profile photos are set, replaced, read, removed, and
 * removed by an administrator. Rolled back like every bloodlink_test consumer.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class ProfilePhotoIT {

    private static final String PASSWORD = "Correct-horse-battery-2026";

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private UserRepository userRepository;
    @Autowired private UserAvatarRepository avatarRepository;
    @Autowired private AuditLogRepository auditLogRepository;
    @Autowired private BloodBankRepository bloodBankRepository;
    @Autowired private HospitalRepository hospitalRepository;
    @Autowired private EntityManager entityManager;

    @Test
    void anAccountSetsReplacesAndReadsItsOwnPhotoAsA256PixelJpeg() throws Exception {
        User donor = seed("Aminata Kamara", Role.DONOR);
        String token = signIn(donor);

        upload(token, png(600, 400, Color.RED), "image/png")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.id").value(donor.getId().toString()))
            .andExpect(jsonPath("$.avatarVersion").isNumber())
            .andExpect(jsonPath("$.photoUploadsEnabled").value(true));
        byte[] first = photo(token, donor.getId());
        assertThat(decode(first).getWidth()).isEqualTo(256);
        assertThat(near(decode(first).getRGB(128, 128), Color.RED)).isTrue();

        // Replaced in place: still one row, now blue.
        upload(token, jpeg(300, 300, Color.BLUE), "image/jpeg").andExpect(status().isOk());
        assertThat(near(decode(photo(token, donor.getId())).getRGB(128, 128), Color.BLUE)).isTrue();
        assertThat(avatarRepository.count()).isPositive();
        assertThat(avatarRepository.findById(donor.getId())).isPresent();

        // Sign-in and the account both carry the version, so the header can show the photo at once.
        Long version = reload(donor).avatarVersion();
        login(donor.getPhone(), PASSWORD).andExpect(jsonPath("$.user.avatarVersion").value(version));
        mockMvc.perform(get("/api/users/me").header("Authorization", bearer(token)))
            .andExpect(jsonPath("$.avatarVersion").value(version));
    }

    @Test
    void theBrowserReusesAnUnchangedPhotoOnlyAfterAskingTheServer() throws Exception {
        User staff = seed("Fatmata Koroma", Role.HOSPITAL_STAFF);
        String token = signIn(staff);
        upload(token, png(300, 300, Color.GREEN), "image/png").andExpect(status().isOk());

        MvcResult result = mockMvc.perform(get("/api/users/{id}/avatar", staff.getId()).header("Authorization", bearer(token)))
            .andExpect(status().isOk())
            .andExpect(header().string("Content-Type", "image/jpeg"))
            .andExpect(header().string("Cache-Control", org.hamcrest.Matchers.containsString("no-cache")))
            .andExpect(header().string("Cache-Control", org.hamcrest.Matchers.containsString("private")))
            .andReturn();
        String etag = result.getResponse().getHeader("ETag");
        assertThat(etag).isNotBlank();

        mockMvc.perform(get("/api/users/{id}/avatar", staff.getId())
                .header("Authorization", bearer(token)).header("If-None-Match", etag))
            .andExpect(status().isNotModified());
    }

    @Test
    void aPhonesGpsPositionNeverReachesTheDatabase() throws Exception {
        User donor = seed("Ibrahim Sesay", Role.DONOR);
        upload(signIn(donor), withGpsMetadata(jpeg(500, 500, Color.ORANGE)), "image/jpeg").andExpect(status().isOk());
        entityManager.flush();

        byte[] stored = avatarRepository.findById(donor.getId()).orElseThrow().getImage();
        assertThat(new String(stored, StandardCharsets.ISO_8859_1)).doesNotContain("GPS").doesNotContain("Exif");
    }

    @Test
    void anUnusableFileIsRefusedOnThePhotoFieldAndNothingIsStored() throws Exception {
        User donor = seed("Kadiatu Conteh", Role.DONOR);
        String token = signIn(donor);

        upload(token, "<html>not a picture</html>".getBytes(StandardCharsets.UTF_8), "image/png")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.photo").value(org.hamcrest.Matchers.containsString("isn't a picture")));
        upload(token, png(3000, 100, Color.RED), "image/png")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.photo").value(org.hamcrest.Matchers.containsString("too large")));
        upload(token, new byte[2 * 1024 * 1024 + 1], "image/jpeg")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.photo").value("This picture is too large. Choose one under 2 MB."));

        assertThat(reload(donor).getAvatarUpdatedAt()).isNull();
        assertThat(avatarRepository.findById(donor.getId())).isEmpty();
    }

    @Test
    void onlyTheHolderAndAdministratorsCanSeeAPhoto() throws Exception {
        User donor = seed("Mariama Bangura", Role.DONOR);
        upload(signIn(donor), png(300, 300, Color.RED), "image/png").andExpect(status().isOk());

        // Another donor, bank staff and hospital staff: the same 404 as an account with no photo.
        for (Role role : List.of(Role.DONOR, Role.BLOOD_BANK_STAFF, Role.HOSPITAL_STAFF)) {
            mockMvc.perform(get("/api/users/{id}/avatar", donor.getId())
                    .header("Authorization", bearer(signIn(seed("Other " + role, role)))))
                .andExpect(status().isNotFound());
        }
        mockMvc.perform(get("/api/users/{id}/avatar", donor.getId()).header("Authorization", bearer(signIn(seed("Isatu Bangura", Role.ADMIN)))))
            .andExpect(status().isOk());
        mockMvc.perform(get("/api/users/{id}/avatar", donor.getId())).andExpect(status().isUnauthorized());
    }

    @Test
    void theHolderRemovesTheirPhotoAndTheirInitialsShowAgain() throws Exception {
        User staff = seed("Mohamed Kamara", Role.BLOOD_BANK_STAFF);
        String token = signIn(staff);
        upload(token, png(300, 300, Color.RED), "image/png").andExpect(status().isOk());

        mockMvc.perform(delete("/api/users/me/avatar").header("Authorization", bearer(token)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.avatarVersion").value(nullValue()));
        // Removing again is not an error.
        mockMvc.perform(delete("/api/users/me/avatar").header("Authorization", bearer(token))).andExpect(status().isOk());

        mockMvc.perform(get("/api/users/{id}/avatar", staff.getId()).header("Authorization", bearer(token)))
            .andExpect(status().isNotFound());
        assertThat(avatarRepository.findById(staff.getId())).isEmpty();
        assertThat(auditLogRepository.findByTargetIdOldestFirst(staff.getId())).isEmpty();
    }

    @Test
    void anAdministratorRemovesSomeonesPhotoAuditedAndTheHolderToldAndTheirOwnPhotoShowsInTheLog() throws Exception {
        User admin = seed("Isatu Bangura", Role.ADMIN);
        User donor = seed("Aminata Kamara", Role.DONOR);
        String adminToken = signIn(admin);
        upload(adminToken, png(300, 300, Color.BLUE), "image/png").andExpect(status().isOk());
        upload(signIn(donor), png(300, 300, Color.RED), "image/png").andExpect(status().isOk());

        // The User Accounts table carries each account's version.
        mockMvc.perform(get("/api/admin/users").param("q", "Aminata Kamara").header("Authorization", bearer(adminToken)))
            .andExpect(jsonPath("$.content[?(@.id == '" + donor.getId() + "')].avatarVersion").isNotEmpty());

        mockMvc.perform(delete("/api/admin/users/{id}/avatar", donor.getId()).header("Authorization", bearer(adminToken)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.id").value(donor.getId().toString()))
            .andExpect(jsonPath("$.avatarVersion").value(nullValue()));
        entityManager.flush();

        assertThat(avatarRepository.findById(donor.getId())).isEmpty();
        List<AuditLog> entries = auditLogRepository.findByTargetIdOldestFirst(donor.getId());
        assertThat(entries).singleElement().satisfies(entry -> {
            assertThat(entry.getAction()).isEqualTo(AuditAction.AVATAR_REMOVED_BY_ADMIN);
            assertThat(entry.getActor().getId()).isEqualTo(admin.getId());
            assertThat(entry.getDetails()).isEqualTo("Profile photo removed by an administrator.");
        });
        assertThat(notifications(donor)).singleElement().satisfies(n -> assertThat(n.getMessage())
            .isEqualTo("An administrator removed your profile photo. You can choose a new one in Profile Settings."));

        Long adminVersion = reload(admin).avatarVersion();
        mockMvc.perform(get("/api/admin/audit-log").header("Authorization", bearer(adminToken)))
            .andExpect(jsonPath("$.content[0].action").value("AVATAR_REMOVED_BY_ADMIN"))
            .andExpect(jsonPath("$.content[0].actorAvatarVersion").value(adminVersion));
    }

    @Test
    void theAdministratorRemovalRefusesTheirOwnPhotoAnAccountWithoutOneAndOtherRoles() throws Exception {
        User admin = seed("Isatu Bangura", Role.ADMIN);
        String adminToken = signIn(admin);
        upload(adminToken, png(300, 300, Color.BLUE), "image/png").andExpect(status().isOk());
        User donor = seed("Aminata Kamara", Role.DONOR);

        mockMvc.perform(delete("/api/admin/users/{id}/avatar", admin.getId()).header("Authorization", bearer(adminToken)))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.message").value("Remove your own photo in Profile Settings."));
        mockMvc.perform(delete("/api/admin/users/{id}/avatar", donor.getId()).header("Authorization", bearer(adminToken)))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.message").value("This account has no profile photo."));
        mockMvc.perform(delete("/api/admin/users/{id}/avatar", UUID.randomUUID()).header("Authorization", bearer(adminToken)))
            .andExpect(status().isNotFound());
        mockMvc.perform(delete("/api/admin/users/{id}/avatar", admin.getId())
                .header("Authorization", bearer(signIn(seed("Mohamed Kamara", Role.BLOOD_BANK_STAFF)))))
            .andExpect(status().isForbidden());

        assertThat(reload(admin).getAvatarUpdatedAt()).isNotNull();
    }

    @Test
    void anAccountThatMustChangeItsPasswordCannotSetAPhotoFirst() throws Exception {
        User staff = seed("Fatmata Koroma", Role.HOSPITAL_STAFF);
        staff.setMustChangePassword(true);
        userRepository.save(staff);

        upload(signIn(staff), png(300, 300, Color.RED), "image/png")
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value("PASSWORD_CHANGE_REQUIRED"));
    }

    private ResultActions upload(String token, byte[] bytes, String contentType) throws Exception {
        return mockMvc.perform(put("/api/users/me/avatar")
            .header("Authorization", bearer(token))
            .contentType(contentType)
            .content(bytes));
    }

    private byte[] photo(String token, UUID userId) throws Exception {
        return mockMvc.perform(get("/api/users/{id}/avatar", userId).header("Authorization", bearer(token)))
            .andExpect(status().isOk())
            .andReturn().getResponse().getContentAsByteArray();
    }

    private ResultActions login(String phone, String password) throws Exception {
        return mockMvc.perform(post("/api/auth/login")
            .contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsString(new LoginRequest(phone, password))));
    }

    private String signIn(User user) throws Exception {
        MvcResult result = login(user.getPhone(), PASSWORD).andExpect(status().isOk()).andReturn();
        return objectMapper.readValue(result.getResponse().getContentAsString(), AuthResponse.class).token();
    }

    private static String bearer(String token) {
        return "Bearer " + token;
    }

    private User reload(User user) {
        entityManager.flush();
        entityManager.clear();
        return userRepository.findById(user.getId()).orElseThrow();
    }

    private List<Notification> notifications(User user) {
        entityManager.flush();
        return entityManager.createQuery(
                "select n from Notification n where n.recipient.id = :id and n.type = :type", Notification.class)
            .setParameter("id", user.getId())
            .setParameter("type", NotificationType.AVATAR_REMOVED_BY_ADMIN)
            .getResultList();
    }

    /** An ACTIVE account with PASSWORD; staff get the first hospital or blood bank, as their role requires. */
    private User seed(String fullName, Role role) {
        User user = new User();
        user.setFullName(fullName);
        user.setEmail("photo.it." + UUID.randomUUID() + "@example.com");
        user.setPhone(PhoneNumber.normalize(uniqueLocalPhone()));
        user.setPasswordHash(passwordEncoder.encode(PASSWORD));
        user.setRole(role);
        user.setStatus(AccountStatus.ACTIVE);
        if (role == Role.HOSPITAL_STAFF) user.setHospital(hospitalRepository.findAllByOrderByNameAsc().get(0));
        if (role == Role.BLOOD_BANK_STAFF) user.setBloodBank(bloodBankRepository.findAllByOrderByNameAsc().get(0));
        return userRepository.save(user);
    }

    private static String uniqueLocalPhone() {
        long value = (PHONE_RUN_BASE + PHONE_SEQUENCE.incrementAndGet()) % 1_000_000L;
        return "077" + String.format("%06d", value);
    }

    private static final long PHONE_RUN_BASE = System.nanoTime() % 1_000_000L;
    private static final AtomicInteger PHONE_SEQUENCE = new AtomicInteger();
}
