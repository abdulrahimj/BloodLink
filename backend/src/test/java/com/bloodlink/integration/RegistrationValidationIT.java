package com.bloodlink.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.HashMap;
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

import com.bloodlink.auth.dto.AuthResponse;
import com.bloodlink.auth.dto.LoginRequest;
import com.bloodlink.common.PhoneNumber;
import com.bloodlink.domain.Donor;
import com.bloodlink.domain.User;
import com.bloodlink.domain.enums.Role;
import com.bloodlink.repository.DonorRepository;
import com.bloodlink.repository.HospitalRepository;
import com.bloodlink.repository.UserRepository;

// Jackson 3 under Spring Boot 4 — see the same note on BloodRequestLifecycleIT.
import tools.jackson.databind.ObjectMapper;

/**
 * Business Rule 45 end to end, through the real endpoints and database: registration's name, area, age and terms rules
 * (with the terms date stored), and the same name rule and strict email on staff creation and Profile Settings.
 * Every refusal writes nothing. Rolled back, on bloodlink_test.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class RegistrationValidationIT {

    private static final String PASSWORD = "Correct-horse-battery-2026";

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private UserRepository userRepository;
    @Autowired private DonorRepository donorRepository;
    @Autowired private HospitalRepository hospitalRepository;

    // ---------- donor registration ----------

    @Test
    void aValidRegistrationStoresTheTidiedNameAndAreaAndTodaysDateAsWhenTheTermsWereAccepted() throws Exception {
        String phone = uniqueLocalPhone();
        Map<String, Object> body = registration(phone);
        body.put("fullName", "  Aminata   Kamara ");
        body.put("address", " Wusum,  Makeni ");

        register(body).andExpect(status().isCreated());

        User user = userRepository.findByPhone(PhoneNumber.normalize(phone)).orElseThrow();
        Donor donor = donorRepository.findByUserId(user.getId()).orElseThrow();
        assertThat(user.getFullName()).isEqualTo("Aminata Kamara");
        assertThat(donor.getAddress()).isEqualTo("Wusum, Makeni");
        assertThat(donor.getTermsAcceptedOn()).isEqualTo(LocalDate.now(ZoneOffset.UTC));
    }

    @Test
    void aBadNameAreaAndUntickedTermsAreRefusedTogetherWithTheirOwnSentencesAndNothingIsWritten() throws Exception {
        String phone = uniqueLocalPhone();
        Map<String, Object> body = registration(phone);
        body.put("fullName", "John123");
        body.put("address", "12345");
        body.put("acceptedTerms", false);

        register(body)
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.fullName").value("A name can't contain numbers."))
            .andExpect(jsonPath("$.fieldErrors.address").value("Enter the name of your area or community, e.g. Wusum, Makeni."))
            .andExpect(jsonPath("$.fieldErrors.acceptedTerms").value("Please accept the terms and conditions to continue."));

        assertThat(userRepository.findByPhone(PhoneNumber.normalize(phone))).isEmpty();
    }

    @Test
    void aRegistrationThatDoesNotMentionTheTermsIsRefused() throws Exception {
        String phone = uniqueLocalPhone();
        Map<String, Object> body = registration(phone);
        body.remove("acceptedTerms");

        register(body)
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.acceptedTerms").value("Please accept the terms and conditions to continue."));

        assertThat(userRepository.findByPhone(PhoneNumber.normalize(phone))).isEmpty();
    }

    @Test
    void aSingleNameOrSymbolsAreRefused() throws Exception {
        Map<String, Object> single = registration(uniqueLocalPhone());
        single.put("fullName", "Aminata");
        register(single)
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.fullName").value("Enter both a first name and a last name."));

        Map<String, Object> symbols = registration(uniqueLocalPhone());
        symbols.put("fullName", "F@tmata Conteh");
        register(symbols)
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.fullName")
                .value("A name can only contain letters, spaces, hyphens (-), apostrophes (') and full stops (.)."));
    }

    @Test
    void someoneUnderEighteenOrOverSixtyFiveCannotRegister() throws Exception {
        LocalDate today = LocalDate.now(ZoneOffset.UTC);

        String young = uniqueLocalPhone();
        Map<String, Object> tooYoung = registration(young);
        tooYoung.put("dateOfBirth", today.minusYears(18).plusDays(1).toString()); // 18 tomorrow
        register(tooYoung)
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.dateOfBirth")
                .value("You must be at least 18 years old to register as a blood donor."));

        String old = uniqueLocalPhone();
        Map<String, Object> tooOld = registration(old);
        tooOld.put("dateOfBirth", today.minusYears(66).toString()); // 66 today
        register(tooOld)
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.dateOfBirth").value("You must be 65 or younger to register as a blood donor."));

        assertThat(userRepository.findByPhone(PhoneNumber.normalize(young))).isEmpty();
        assertThat(userRepository.findByPhone(PhoneNumber.normalize(old))).isEmpty();

        // The edges themselves are accepted: 18 today, and 65 with the 66th birthday tomorrow.
        Map<String, Object> eighteen = registration(uniqueLocalPhone());
        eighteen.put("dateOfBirth", today.minusYears(18).toString());
        register(eighteen).andExpect(status().isCreated());
        Map<String, Object> sixtyFive = registration(uniqueLocalPhone());
        sixtyFive.put("dateOfBirth", today.minusYears(66).plusDays(1).toString());
        register(sixtyFive).andExpect(status().isCreated());
    }

    // ---------- the same name rule elsewhere ----------

    @Test
    void anAdministratorCannotCreateAStaffAccountWithABadNameOrALooseEmail() throws Exception {
        String adminToken = signIn(seedAdmin());
        UUID hospitalId = hospitalRepository.findAll().getFirst().getId();

        createStaff(adminToken, "Clerk 7", "clerk." + UUID.randomUUID() + "@example.com", hospitalId)
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.fullName").value("A name can't contain numbers."));

        // @Email used to accept this one; the shared strict check does not.
        createStaff(adminToken, "Fatmata Conteh", "fatmata@gmail", hospitalId)
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.email").value("Enter a valid email address, like name@example.com."));

        createStaff(adminToken, "  Fatmata   Conteh ", "Fatmata." + UUID.randomUUID() + "@Example.com", hospitalId)
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.account.fullName").value("Fatmata Conteh"));
    }

    @Test
    void profileSettingsRefusesABadNameAndAStaffMembersMalformedEmail() throws Exception {
        String adminToken = signIn(seedAdmin());

        updateDetails(adminToken, "{\"fullName\": \"Admin 2\", \"email\": \"admin." + UUID.randomUUID() + "@example.com\"}")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.fullName").value("A name can't contain numbers."));

        // Staff email used to be stored with no format check at all.
        updateDetails(adminToken, "{\"fullName\": \"System Administrator\", \"email\": \"admin@localhost\"}")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.email").value("Enter a valid email address, like name@example.com."));

        updateDetails(adminToken, "{\"fullName\": \"Mohamed S. Kamara\", \"email\": \"admin." + UUID.randomUUID() + "@example.com\"}")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.fullName").value("Mohamed S. Kamara"));
    }

    // ---------- Sierra Leone mobile prefixes (Business Rule 13) ----------

    @Test
    void aNewNumberMustStartWithAMobilePrefixButAnOlderUnlistedNumberKeepsWorking() throws Exception {
        String refused = "Check the number: no Sierra Leone mobile network (Orange, Africell or Qcell) uses numbers starting 071.";
        long accountsBefore = userRepository.count();

        // Registration: refused with the sentence, nothing written.
        register(registration("071 123 456"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.phone").value(refused));
        assertThat(userRepository.count()).isEqualTo(accountsBefore);

        // An administrator creating an account: the same.
        String adminToken = signIn(seedAdmin());
        var hospitalRows = hospitalRepository.findAll();
        UUID[] hospitals = {hospitalRows.get(0).getId(), hospitalRows.get(1).getId()};
        createStaff(adminToken, "Fatmata Conteh", "fatmata." + UUID.randomUUID() + "@example.com", hospitals[0], "+232 71 123 456")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.phone").value(refused));

        // An account stored before the list, on a prefix it does not have (022): it still signs in, typed either way...
        User older = new User();
        older.setFullName("Older Clerk");
        older.setEmail("older." + UUID.randomUUID() + "@example.com");
        older.setPhone("+23222" + uniqueLocalPhone().substring(3));
        older.setPasswordHash(passwordEncoder.encode(PASSWORD));
        older.setRole(Role.HOSPITAL_STAFF);
        older.setHospital(hospitalRows.get(0));
        older = userRepository.save(older);
        signIn("0" + older.getPhone().substring(4));
        String olderToken = signIn(older.getPhone());

        // ...an administrator can move it to another hospital keeping that number, but not give it another unlisted one...
        editDetails(adminToken, older.getId(), older.getPhone(), hospitals[1]).andExpect(status().isOk());
        editDetails(adminToken, older.getId(), "071 123 456", hospitals[1])
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.phone").value(refused));

        // ...and its holder cannot change to one either, while a listed number (Africell's 030) is accepted.
        changeOwnPhone(olderToken, "071 123 456")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.phone").value(refused));
        String africell = "030" + uniqueLocalPhone().substring(3);
        changeOwnPhone(olderToken, africell)
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.phone").value("+23230" + africell.substring(3)));
    }

    // ---------- helpers ----------

    /** A registration every rule accepts, as a mutable map so each test changes just the part it is about. */
    private Map<String, Object> registration(String phone) {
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
        return body;
    }

    private ResultActions register(Map<String, Object> body) throws Exception {
        return mockMvc.perform(post("/api/auth/register")
            .contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsString(body)));
    }

    private ResultActions createStaff(String adminToken, String fullName, String email, UUID hospitalId) throws Exception {
        return createStaff(adminToken, fullName, email, hospitalId, uniqueLocalPhone());
    }

    private ResultActions createStaff(String adminToken, String fullName, String email, UUID hospitalId, String phone)
        throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("fullName", fullName);
        body.put("phone", phone);
        body.put("email", email);
        body.put("role", "HOSPITAL_STAFF");
        body.put("hospitalId", hospitalId);
        return mockMvc.perform(post("/api/admin/users")
            .header("Authorization", "Bearer " + adminToken)
            .contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsString(body)));
    }

    /** An administrator's edit of another account (Business Rule 17): the full desired state, phone and hospital. */
    private ResultActions editDetails(String adminToken, UUID userId, String phone, UUID hospitalId) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("phone", phone);
        body.put("hospitalId", hospitalId);
        return mockMvc.perform(patch("/api/admin/users/" + userId + "/details")
            .header("Authorization", "Bearer " + adminToken)
            .contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsString(body)));
    }

    /** The account holder's own phone change in Profile Settings (Business Rule 16), with their current password. */
    private ResultActions changeOwnPhone(String token, String phone) throws Exception {
        return mockMvc.perform(patch("/api/users/me/phone")
            .header("Authorization", "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsString(Map.of("phone", phone, "currentPassword", PASSWORD))));
    }

    private ResultActions updateDetails(String token, String json) throws Exception {
        return mockMvc.perform(patch("/api/users/me")
            .header("Authorization", "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .content(json));
    }

    private String signIn(String phone) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(new LoginRequest(phone, PASSWORD))))
            .andExpect(status().isOk())
            .andReturn();
        return objectMapper.readValue(result.getResponse().getContentAsString(), AuthResponse.class).token();
    }

    private String seedAdmin() {
        User admin = new User();
        admin.setFullName("System Administrator");
        admin.setEmail("admin.it." + UUID.randomUUID() + "@example.com");
        String phone = uniqueLocalPhone();
        admin.setPhone(PhoneNumber.normalize(phone));
        admin.setPasswordHash(passwordEncoder.encode(PASSWORD));
        admin.setRole(Role.ADMIN);
        userRepository.save(admin);
        return phone;
    }

    /** Distinct local-format numbers within a run — see AdminAccountCreationIT. */
    private String uniqueLocalPhone() {
        long value = (PHONE_RUN_BASE + PHONE_SEQUENCE.incrementAndGet()) % 1_000_000L;
        return "077" + String.format("%06d", value);
    }

    private static final long PHONE_RUN_BASE = System.nanoTime() % 1_000_000L;
    private static final AtomicInteger PHONE_SEQUENCE = new AtomicInteger();
}
