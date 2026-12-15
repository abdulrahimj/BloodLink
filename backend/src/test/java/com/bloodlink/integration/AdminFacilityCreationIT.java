package com.bloodlink.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.is;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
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

import com.bloodlink.auth.dto.AuthResponse;
import com.bloodlink.auth.dto.LoginRequest;
import com.bloodlink.bloodbank.dto.BloodBankResponse;
import com.bloodlink.common.FacilityName;
import com.bloodlink.common.FacilityPhone;
import com.bloodlink.common.PhoneNumber;
import com.bloodlink.domain.AuditLog;
import com.bloodlink.domain.BloodBank;
import com.bloodlink.domain.Hospital;
import com.bloodlink.domain.User;
import com.bloodlink.domain.enums.AuditAction;
import com.bloodlink.domain.enums.Role;
import com.bloodlink.repository.AuditLogRepository;
import com.bloodlink.repository.BloodBankRepository;
import com.bloodlink.repository.HospitalRepository;
import com.bloodlink.repository.UserRepository;

import jakarta.persistence.EntityManager;
// Jackson 3 under Spring Boot 4 — see the same note on BloodRequestLifecycleIT.
import tools.jackson.databind.ObjectMapper;

/**
 * Business Rule 19 end to end, where V14's case-insensitive index and audit constraints live: creating facilities
 * and, since December 2026, editing them (V44's audit actions).
 * @Transactional on bloodlink_test; run -Dtest=AdminFacilityCreationIT.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class AdminFacilityCreationIT {

    private static final String PASSWORD = "Correct-horse-battery-2026";

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private UserRepository userRepository;
    @Autowired private BloodBankRepository bloodBankRepository;
    @Autowired private HospitalRepository hospitalRepository;
    @Autowired private AuditLogRepository auditLogRepository;
    @Autowired private EntityManager entityManager;

    // ---------- successful creation ----------

    @Test
    void anAdministratorCreatesABloodBankAndItIsListedAndAudited() throws Exception {
        User admin = seed("Isatu Bangura", Role.ADMIN);
        String token = signIn(admin);
        String name = uniqueName("Kabala Road Blood Bank");

        MvcResult result = create(token, "/api/admin/blood-banks",
                facility("  " + name + "  ", "Kabala Road, Makeni", "076 111 222"))
            .andExpect(status().isCreated())
            // Stored trimmed; the contact phone in Business Rule 13's one format (Business Rule 45).
            .andExpect(jsonPath("$.name").value(name))
            .andExpect(jsonPath("$.location").value("Kabala Road, Makeni"))
            .andExpect(jsonPath("$.contactPhone").value("+23276111222"))
            .andReturn();
        UUID bankId = idOf(result);

        // Listed by the existing endpoint every picker uses — no separate admin list.
        mockMvc.perform(get("/api/blood-banks").header("Authorization", "Bearer " + token))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[*].name", hasItem(name)));

        // One BLOOD_BANK_CREATED entry, naming the administrator and the new bank.
        List<AuditLog> entries = auditLogRepository.findByTargetBloodBankId(bankId);
        assertThat(entries).hasSize(1);
        assertThat(entries.get(0).getAction()).isEqualTo(AuditAction.BLOOD_BANK_CREATED);
        assertThat(entries.get(0).getActor().getId()).isEqualTo(admin.getId());
        assertThat(entries.get(0).getTarget()).isNull();
        assertThat(entries.get(0).getDetails()).contains(name, "Kabala Road, Makeni", "+23276111222");

        // And the Audit Log page shows it, labelled as a blood bank rather than an
        // account, inside the paged envelope (Business Rule 17's pagination).
        mockMvc.perform(get("/api/admin/audit-log").header("Authorization", "Bearer " + token))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.content[0].action").value("BLOOD_BANK_CREATED"))
            .andExpect(jsonPath("$.content[0].targetType").value("BLOOD_BANK"))
            .andExpect(jsonPath("$.content[0].targetId").value(bankId.toString()))
            .andExpect(jsonPath("$.content[0].targetName").value(name))
            .andExpect(jsonPath("$.content[0].actorName").value("Isatu Bangura"));
    }

    @Test
    void anAdministratorCreatesAHospitalAndItIsListedAndAudited() throws Exception {
        User admin = seed("Isatu Bangura", Role.ADMIN);
        String token = signIn(admin);
        String name = uniqueName("Teko Barracks Hospital");

        MvcResult result = create(token, "/api/admin/hospitals",
                facility(name, "Teko Barracks, Makeni", "+232 76 333 444"))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.name").value(name))
            .andReturn();
        UUID hospitalId = idOf(result);

        mockMvc.perform(get("/api/hospitals").header("Authorization", "Bearer " + token))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[*].name", hasItem(name)));

        List<AuditLog> entries = auditLogRepository.findByTargetHospitalId(hospitalId);
        assertThat(entries).hasSize(1);
        assertThat(entries.get(0).getAction()).isEqualTo(AuditAction.HOSPITAL_CREATED);
        assertThat(entries.get(0).getActor().getId()).isEqualTo(admin.getId());

        mockMvc.perform(get("/api/admin/audit-log").header("Authorization", "Bearer " + token))
            .andExpect(jsonPath("$.content[0].action").value("HOSPITAL_CREATED"))
            .andExpect(jsonPath("$.content[0].targetType").value("HOSPITAL"))
            .andExpect(jsonPath("$.content[0].targetName").value(name));
    }

    @Test
    void aNewBloodBankShowsAllEightGroupsAtZeroWithNoSeedingStep() throws Exception {
        String token = signIn(seed("System Administrator", Role.ADMIN));
        UUID bankId = idOf(create(token, "/api/admin/blood-banks",
                facility(uniqueName("Magburaka Road Blood Bank"), "Magburaka Road, Makeni", "076 555 666"))
            .andExpect(status().isCreated())
            .andReturn());

        // No stock batch was written for it (blood_inventory_batches has held all stock
        // since V19)...
        entityManager.flush();
        Number rows = (Number) entityManager
            .createNativeQuery("select count(*) from blood_inventory_batches where blood_bank_id = :id")
            .setParameter("id", bankId)
            .getSingleResult();
        assertThat(rows.longValue()).isZero();

        // ...and the Inventory screen's endpoint still reports every group, at zero,
        // Critical by Business Rule 3 — the read path fills in what does not exist.
        mockMvc.perform(get("/api/inventory/{id}", bankId).header("Authorization", "Bearer " + token))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.length()").value(8))
            .andExpect(jsonPath("$[*].bloodType").value(containsInAnyOrder(
                "A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-")))
            .andExpect(jsonPath("$[*].unitsAvailable", everyItem(is(0))))
            .andExpect(jsonPath("$[*].status", everyItem(is("CRITICAL"))));

        // The Inventory page's stat cards read the summary endpoint; it works too.
        mockMvc.perform(get("/api/inventory/{id}/summary", bankId).header("Authorization", "Bearer " + token))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.totalUnits").value(0))
            .andExpect(jsonPath("$.criticalGroupsCount").value(8));
    }

    // ---------- duplicate names ----------

    @Test
    void aDuplicateBloodBankNameIsRefusedWith409EvenInDifferentCaseAndSpacing() throws Exception {
        String token = signIn(seed("System Administrator", Role.ADMIN));
        String name = uniqueName("Clock Tower Blood Bank");
        create(token, "/api/admin/blood-banks", facility(name, "Makeni", "076 000 001"))
            .andExpect(status().isCreated());
        long banksBefore = bloodBankRepository.count();

        create(token, "/api/admin/blood-banks", facility(name, "Elsewhere", "076 000 002"))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.message").value("A blood bank named \"" + name + "\" already exists."));
        // The same name typed differently is still the same facility.
        create(token, "/api/admin/blood-banks",
                facility("  " + name.toUpperCase().replace(" ", "  ") + " ", "Elsewhere", "076 000 003"))
            .andExpect(status().isConflict());

        assertThat(bloodBankRepository.count()).isEqualTo(banksBefore);
    }

    @Test
    void aDuplicateHospitalNameIsRefusedWith409IncludingASeededOne() throws Exception {
        String token = signIn(seed("System Administrator", Role.ADMIN));
        Hospital seeded = hospitalRepository.findAllByOrderByNameAsc().get(0);

        create(token, "/api/admin/hospitals", facility(seeded.getName().toLowerCase(), "Makeni", "076 000 004"))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.message").value(containsString("already exists")));
    }

    @Test
    void aHospitalMayShareANameWithABloodBank() throws Exception {
        // Uniqueness is per facility type: "Holy Spirit" really is both.
        String token = signIn(seed("System Administrator", Role.ADMIN));
        BloodBank seededBank = bloodBankRepository.findAllByOrderByNameAsc().get(0);

        create(token, "/api/admin/hospitals", facility(seededBank.getName(), "Makeni", "076 000 005"))
            .andExpect(status().isCreated());
    }

    @Test
    void theDatabaseItselfRefusesADuplicateNameThatSkipsTheService() {
        // V14's index is the real guarantee — proven by going around the service.
        BloodBank seeded = bloodBankRepository.findAllByOrderByNameAsc().get(0);
        BloodBank copy = new BloodBank();
        copy.setName(seeded.getName().toUpperCase());
        copy.setLocation("Makeni");
        copy.setContactPhone("076 000 006");

        assertThatThrownBy(() -> bloodBankRepository.saveAndFlush(copy))
            .hasStackTraceContaining("uq_blood_banks_name");
    }

    // ---------- validation ----------

    @Test
    void everyFieldIsRequired() throws Exception {
        String token = signIn(seed("System Administrator", Role.ADMIN));

        create(token, "/api/admin/hospitals", facility(" ", "", null))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.name").exists())
            .andExpect(jsonPath("$.fieldErrors.location").exists())
            .andExpect(jsonPath("$.fieldErrors.contactPhone").exists());
    }

    /** Business Rule 45: each field meets its shared rule, every problem is reported at once, and nothing is created. */
    @Test
    void badValuesAreRefusedFieldByFieldAndNothingIsCreated() throws Exception {
        String token = signIn(seed("System Administrator", Role.ADMIN));
        long banksBefore = bloodBankRepository.count();

        create(token, "/api/admin/blood-banks", facility("Blood Bank #1!", "12345", "076 900"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.name").value(FacilityName.HAS_SYMBOL))
            .andExpect(jsonPath("$.fieldErrors.location").value("Enter the location in words, e.g. Kabala Road, Makeni."))
            .andExpect(jsonPath("$.fieldErrors.contactPhone").value(FacilityPhone.INVALID));
        create(token, "/api/admin/hospitals", facility("Makeni (Hospital", "Makeni", "076a900005"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.name").value(FacilityName.BAD_PUNCTUATION))
            .andExpect(jsonPath("$.fieldErrors.location").doesNotExist())
            .andExpect(jsonPath("$.fieldErrors.contactPhone").value(FacilityPhone.INVALID));

        assertThat(bloodBankRepository.count()).isEqualTo(banksBefore);
    }

    /** The contact phone is a Sierra Leone number typed either way, stored as +232 and 8 digits; anything else is refused. */
    @Test
    void theContactPhoneIsStoredInTheOneFormatAndOtherNumbersAreRefused() throws Exception {
        String token = signIn(seed("System Administrator", Role.ADMIN));

        create(token, "/api/admin/hospitals",
                facility(uniqueName("Princess Christian Maternity Hospital (PCMH)").replace(")", "") + ")",
                    "  Kabala   Road,  Makeni ", " 076  900 005 "))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.location").value("Kabala Road, Makeni"))
            .andExpect(jsonPath("$.contactPhone").value("+23276900005"));
        for (String refused : new String[] {"(022) 223 344 ext. 12", "+44 20 7946 0958", "07690000"}) {
            create(token, "/api/admin/hospitals", facility(uniqueName("Teko Barracks Hospital"), "Makeni", refused))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.contactPhone").value(FacilityPhone.INVALID));
        }
    }

    // ---------- who may call it ----------

    @Test
    void nonAdministratorTokensAreRefusedWith403AndNothingIsCreated() throws Exception {
        User donor = seed("Aminata Sesay", Role.DONOR);
        User hospitalStaff = seed("Hospital Desk Clerk", Role.HOSPITAL_STAFF);
        hospitalStaff.setHospital(hospitalRepository.findAllByOrderByNameAsc().get(0));
        User bankStaff = seed("Lab Technician", Role.BLOOD_BANK_STAFF);
        bankStaff.setBloodBank(bloodBankRepository.findAllByOrderByNameAsc().get(0));
        long banksBefore = bloodBankRepository.count();
        long hospitalsBefore = hospitalRepository.count();

        for (User caller : List.of(donor, hospitalStaff, bankStaff)) {
            String token = signIn(caller);
            create(token, "/api/admin/blood-banks", facility(uniqueName("Refused Bank"), "Makeni", "076 000 007"))
                .andExpect(status().isForbidden());
            create(token, "/api/admin/hospitals", facility(uniqueName("Refused Hospital"), "Makeni", "076 000 008"))
                .andExpect(status().isForbidden());
        }

        assertThat(bloodBankRepository.count()).isEqualTo(banksBefore);
        assertThat(hospitalRepository.count()).isEqualTo(hospitalsBefore);
    }

    @Test
    void anUnauthenticatedCallerIsRefusedWith401() throws Exception {
        mockMvc.perform(post("/api/admin/blood-banks")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(facility("Nobody's Bank", "Makeni", "076 000 009"))))
            .andExpect(status().isUnauthorized());
    }

    // ---------- editing (December 2026) ----------

    @Test
    void anAdministratorEditsABloodBankAndEachChangeIsAudited() throws Exception {
        User admin = seed("Isatu Bangura", Role.ADMIN);
        String token = signIn(admin);
        String name = uniqueName("Kabala Road Blood Bank");
        UUID bankId = idOf(create(token, "/api/admin/blood-banks", facility(name, "Kabala Road, Makeni", "076 111 222"))
            .andExpect(status().isCreated()).andReturn());
        String renamed = uniqueName("Kabala Road Regional Blood Bank");

        edit(token, "/api/admin/blood-banks/" + bankId, facility("  " + renamed + " ", "Wusum, Makeni", "+232 77 123 456"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.id").value(bankId.toString()))
            .andExpect(jsonPath("$.name").value(renamed))
            .andExpect(jsonPath("$.location").value("Wusum, Makeni"))
            .andExpect(jsonPath("$.contactPhone").value("+23277123456"));

        entityManager.flush();
        entityManager.clear();
        BloodBank stored = bloodBankRepository.findById(bankId).orElseThrow();
        assertThat(stored.getName()).isEqualTo(renamed);
        assertThat(stored.getContactPhone()).isEqualTo("+23277123456");

        // One BLOOD_BANK_EDITED entry beside the BLOOD_BANK_CREATED one, saying what changed from what to what.
        List<AuditLog> edits = auditLogRepository.findByTargetBloodBankId(bankId).stream()
            .filter(entry -> entry.getAction() == AuditAction.BLOOD_BANK_EDITED).toList();
        assertThat(edits).hasSize(1);
        assertThat(edits.get(0).getActor().getId()).isEqualTo(admin.getId());
        assertThat(edits.get(0).getDetails()).isEqualTo("Name changed from " + name + " to " + renamed + ". "
            + "Location changed from Kabala Road, Makeni to Wusum, Makeni. "
            + "Contact phone changed from +23276111222 to +23277123456.");

        mockMvc.perform(get("/api/admin/audit-log").header("Authorization", "Bearer " + token))
            .andExpect(jsonPath("$.content[0].action").value("BLOOD_BANK_EDITED"))
            .andExpect(jsonPath("$.content[0].targetType").value("BLOOD_BANK"))
            .andExpect(jsonPath("$.content[0].targetName").value(renamed));
    }

    @Test
    void anEditThatChangesNothingWritesAndRecordsNothing() throws Exception {
        String token = signIn(seed("Isatu Bangura", Role.ADMIN));
        String name = uniqueName("Teko Barracks Hospital");
        UUID hospitalId = idOf(create(token, "/api/admin/hospitals", facility(name, "Teko Barracks, Makeni", "076 333 444"))
            .andExpect(status().isCreated()).andReturn());

        // The same values, the phone typed another way: still no change.
        edit(token, "/api/admin/hospitals/" + hospitalId, facility(name, "Teko Barracks, Makeni", "+232 76 333 444"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.contactPhone").value("+23276333444"));

        assertThat(auditLogRepository.findByTargetHospitalId(hospitalId))
            .extracting(AuditLog::getAction).containsExactly(AuditAction.HOSPITAL_CREATED);
    }

    @Test
    void anAdministratorEditsAHospitalAndTheEditIsAudited() throws Exception {
        User admin = seed("Isatu Bangura", Role.ADMIN);
        String token = signIn(admin);
        String name = uniqueName("Teko Barracks Hospital");
        UUID hospitalId = idOf(create(token, "/api/admin/hospitals", facility(name, "Teko Barracks, Makeni", "076 333 444"))
            .andExpect(status().isCreated()).andReturn());

        edit(token, "/api/admin/hospitals/" + hospitalId, facility(name, "Teko Road, Makeni", "076 333 444"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.location").value("Teko Road, Makeni"));

        List<AuditLog> edits = auditLogRepository.findByTargetHospitalId(hospitalId).stream()
            .filter(entry -> entry.getAction() == AuditAction.HOSPITAL_EDITED).toList();
        assertThat(edits).hasSize(1);
        assertThat(edits.get(0).getDetails()).isEqualTo("Location changed from Teko Barracks, Makeni to Teko Road, Makeni.");
    }

    @Test
    void aNameAnotherFacilityOfTheSameKindHoldsIsRefusedButChangingOnlyCapitalsIsNot() throws Exception {
        String token = signIn(seed("Isatu Bangura", Role.ADMIN));
        String taken = uniqueName("Lunsar Blood Bank");
        create(token, "/api/admin/blood-banks", facility(taken, "Lunsar", "076 111 223")).andExpect(status().isCreated());
        String name = uniqueName("Kabala Road Blood Bank");
        UUID bankId = idOf(create(token, "/api/admin/blood-banks", facility(name, "Kabala Road, Makeni", "076 111 222"))
            .andExpect(status().isCreated()).andReturn());

        edit(token, "/api/admin/blood-banks/" + bankId, facility(taken.toUpperCase(), "Kabala Road, Makeni", "076 111 222"))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.message", containsString("already exists")));

        // Its own name in other capitals is not a clash with itself.
        edit(token, "/api/admin/blood-banks/" + bankId, facility(name.toUpperCase(), "Kabala Road, Makeni", "076 111 222"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.name").value(name.toUpperCase()));
    }

    @Test
    void aChangedFieldMeetsItsRuleWhileAValueStoredBeforeTheRulesIsKept() throws Exception {
        String token = signIn(seed("Isatu Bangura", Role.ADMIN));
        // A bank entered before Business Rule 45, its phone as it was typed then.
        BloodBank old = new BloodBank();
        old.setName(uniqueName("Old Town Blood Bank"));
        old.setLocation("Old Town, Makeni");
        old.setContactPhone("076-111 999 ext 2");
        old = bloodBankRepository.saveAndFlush(old);

        // Renaming it keeps the old phone, sent back unchanged, without judging it.
        String renamed = uniqueName("Old Town Regional Blood Bank");
        edit(token, "/api/admin/blood-banks/" + old.getId(), facility(renamed, "Old Town, Makeni", "076-111 999 ext 2"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.contactPhone").value("076-111 999 ext 2"));

        // A field that changes is judged, a 400 on that field, and nothing is written.
        edit(token, "/api/admin/blood-banks/" + old.getId(), facility(renamed, "12345", "076-111 999 ext 2"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.location").exists());
        edit(token, "/api/admin/blood-banks/" + old.getId(), facility(renamed, "Old Town, Makeni", "076 111"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.contactPhone").value(FacilityPhone.INVALID));
        edit(token, "/api/admin/blood-banks/" + old.getId(), facility("", "Old Town, Makeni", "076-111 999 ext 2"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.name").value(FacilityName.BLANK));

        entityManager.flush();
        entityManager.clear();
        BloodBank stored = bloodBankRepository.findById(old.getId()).orElseThrow();
        assertThat(stored.getName()).isEqualTo(renamed);
        assertThat(stored.getLocation()).isEqualTo("Old Town, Makeni");
        assertThat(stored.getContactPhone()).isEqualTo("076-111 999 ext 2");
    }

    @Test
    void onlyAnAdministratorMayEditAndAnUnknownFacilityIsA404() throws Exception {
        BloodBank bank = bloodBankRepository.findAllByOrderByNameAsc().get(0);
        Hospital hospital = hospitalRepository.findAllByOrderByNameAsc().get(0);
        User donor = seed("Aminata Sesay", Role.DONOR);
        User bankStaff = seed("Lab Technician", Role.BLOOD_BANK_STAFF);
        bankStaff.setBloodBank(bank);

        for (User caller : List.of(donor, bankStaff)) {
            String token = signIn(caller);
            edit(token, "/api/admin/blood-banks/" + bank.getId(), facility("Refused Bank", "Makeni", "076 000 007"))
                .andExpect(status().isForbidden());
            edit(token, "/api/admin/hospitals/" + hospital.getId(), facility("Refused Hospital", "Makeni", "076 000 008"))
                .andExpect(status().isForbidden());
        }
        assertThat(bloodBankRepository.findById(bank.getId()).orElseThrow().getName()).isEqualTo(bank.getName());

        String adminToken = signIn(seed("Isatu Bangura", Role.ADMIN));
        edit(adminToken, "/api/admin/blood-banks/" + UUID.randomUUID(), facility("Nowhere Bank", "Makeni", "076 000 007"))
            .andExpect(status().isNotFound());
        edit(adminToken, "/api/admin/hospitals/" + UUID.randomUUID(), facility("Nowhere Hospital", "Makeni", "076 000 007"))
            .andExpect(status().isNotFound());
    }

    @Test
    void theDatabaseRefusesAFacilityEditThatPointsAtNoFacility() {
        User admin = seed("System Administrator", Role.ADMIN);
        entityManager.flush();

        assertThatThrownBy(() -> entityManager.createNativeQuery(
                "insert into audit_log (actor_user_id, action, details, target_user_id) "
                    + "values (:actor, 'BLOOD_BANK_EDITED', 'x', :actor)")
            .setParameter("actor", admin.getId())
            .executeUpdate())
            .hasStackTraceContaining("audit_log_target_matches_action");
    }

    // ---------- the audit log's loosened target column is still guarded ----------

    @Test
    void theDatabaseRefusesAnAccountActionWithNoAccount() {
        // V14 made target_user_id nullable for facility entries; its CHECK must stop
        // that being used to write an account action that points at nobody.
        User admin = seed("System Administrator", Role.ADMIN);
        entityManager.flush();

        assertThatThrownBy(() -> entityManager.createNativeQuery(
                "insert into audit_log (actor_user_id, action, details) values (:actor, 'ACCOUNT_CREATED', 'x')")
            .setParameter("actor", admin.getId())
            .executeUpdate())
            .hasStackTraceContaining("audit_log_target_matches_action");
    }

    // ---------- helpers ----------

    private ResultActions create(String token, String path, Map<String, Object> body) throws Exception {
        return mockMvc.perform(post(path)
            .header("Authorization", "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsString(body)));
    }

    private ResultActions edit(String token, String path, Map<String, Object> body) throws Exception {
        return mockMvc.perform(patch(path)
            .header("Authorization", "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsString(body)));
    }

    /** A request body; a HashMap-backed map so a null value can be sent as null. */
    private static Map<String, Object> facility(String name, String location, String contactPhone) {
        Map<String, Object> body = new HashMap<>();
        body.put("name", name);
        body.put("location", location);
        body.put("contactPhone", contactPhone);
        return body;
    }

    private UUID idOf(MvcResult result) throws Exception {
        // Both facility responses share this shape (id, name, location, contactPhone).
        return objectMapper.readValue(result.getResponse().getContentAsString(), BloodBankResponse.class).id();
    }

    private String signIn(User user) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(new LoginRequest(user.getPhone(), PASSWORD))))
            .andExpect(status().isOk())
            .andReturn();
        return objectMapper.readValue(result.getResponse().getContentAsString(), AuthResponse.class).token();
    }

    private User seed(String fullName, Role role) {
        User user = new User();
        user.setFullName(fullName);
        user.setEmail("facility.it." + UUID.randomUUID() + "@example.com");
        user.setPhone(PhoneNumber.normalize(uniqueLocalPhone()));
        user.setPasswordHash(passwordEncoder.encode(PASSWORD));
        user.setRole(role);
        return userRepository.save(user);
    }

    /** A facility name no earlier run can have left behind (they all roll back, but
     *  this keeps a failure in one test from being mistaken for a duplicate in another). */
    private static String uniqueName(String base) {
        return base + " " + UUID.randomUUID().toString().substring(0, 8);
    }

    /** Distinct local-format numbers within a run — see AdminAccountCreationIT. */
    private String uniqueLocalPhone() {
        long value = (PHONE_RUN_BASE + PHONE_SEQUENCE.incrementAndGet()) % 1_000_000L;
        return "076" + String.format("%06d", value);
    }

    private static final long PHONE_RUN_BASE = System.nanoTime() % 1_000_000L;
    private static final AtomicInteger PHONE_SEQUENCE = new AtomicInteger();
}
