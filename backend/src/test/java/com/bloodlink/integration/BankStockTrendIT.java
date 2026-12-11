package com.bloodlink.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.auth.dto.AuthResponse;
import com.bloodlink.auth.dto.LoginRequest;
import com.bloodlink.common.PhoneNumber;
import com.bloodlink.bloodbank.dto.BankStockTrendResponse;
import com.bloodlink.domain.BloodBank;
import com.bloodlink.domain.BloodRequest;
import com.bloodlink.domain.BloodRequestContribution;
import com.bloodlink.domain.Hospital;
import com.bloodlink.domain.User;
import com.bloodlink.domain.enums.BloodType;
import com.bloodlink.domain.enums.RequestStatus;
import com.bloodlink.domain.enums.Role;
import com.bloodlink.domain.enums.UrgencyLevel;
import com.bloodlink.repository.BloodBankRepository;
import com.bloodlink.repository.BloodRequestContributionRepository;
import com.bloodlink.repository.BloodRequestRepository;
import com.bloodlink.repository.HospitalRepository;
import com.bloodlink.repository.UserRepository;

import jakarta.persistence.EntityManager;
import tools.jackson.databind.ObjectMapper;

/**
 * The Blood Inventory page's stock trend (Business Rule 44): this bank's usable units each day, rebuilt from its
 * batches, issues and write-offs (the Hospital Portal chart's known answers), another bank's stock left out, the blood
 * group filter and the refusals. On banks made for the test, rolled back; run -Dtest=BankStockTrendIT.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class BankStockTrendIT {

    private static final String PASSWORD = "Correct-horse-battery-2026";
    private String path;

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private EntityManager entityManager;
    @Autowired private UserRepository userRepository;
    @Autowired private HospitalRepository hospitalRepository;
    @Autowired private BloodBankRepository bloodBankRepository;
    @Autowired private BloodRequestRepository requestRepository;
    @Autowired private BloodRequestContributionRepository contributionRepository;

    private Hospital hospital;
    private BloodBank bank;
    private BloodBank otherBank;
    private LocalDate today;

    @BeforeEach
    void setUp() {
        String mark = UUID.randomUUID().toString().substring(0, 8);
        hospital = new Hospital();
        hospital.setName("Trend Hospital " + mark);
        hospital.setLocation("Makeni");
        hospital.setContactPhone("076 000 000");
        hospital = hospitalRepository.save(hospital);
        bank = new BloodBank();
        bank.setName("Trend Bank " + mark);
        bank.setLocation("Makeni");
        bank.setContactPhone("076 000 000");
        bank = bloodBankRepository.save(bank);
        otherBank = new BloodBank();
        otherBank.setName("Other Trend Bank " + mark);
        otherBank.setLocation("Makeni");
        otherBank.setContactPhone("076 000 000");
        otherBank = bloodBankRepository.save(otherBank);
        path = "/api/blood-banks/" + bank.getId() + "/stock-trend";
        today = LocalDate.now(ZoneOffset.UTC);
    }

    @Test
    void eachDayIsThisBanksUsableUnitsAndAnotherBanksStockIsLeftOut() throws Exception {
        // A: 10 units from 10 days ago, 3 written off 4 days ago, 2 issued to a hospital 2 days ago; 5 left.
        UUID a = batch(bank, "O-", 10, 5, at(-10, 12), today.plusDays(20));
        writeOff(a, 3, at(-4, 10));
        issue(a, 2, at(-2, 9));
        // B: 6 units from 5 days ago that expired 3 days ago. C: 4 units received today. D: another group.
        batch(bank, "O-", 6, 6, at(-5, 8), today.minusDays(3));
        batch(bank, "O-", 4, 4, today.atStartOfDay(ZoneOffset.UTC).toInstant().plusSeconds(1), today.plusDays(30));
        batch(bank, "A+", 7, 7, at(-6, 12), today.plusDays(30));
        // Another bank's O- never appears in this bank's trend.
        batch(otherBank, "O-", 50, 50, at(-20, 12), today.plusDays(30));
        entityManager.flush();

        String token = signIn(staff(Role.BLOOD_BANK_STAFF, bank));
        BankStockTrendResponse trend = read(token, "?bloodType=O-");

        assertThat(trend.bloodBankId()).isEqualTo(bank.getId());
        assertThat(trend.days()).isEqualTo(30);
        assertThat(trend.bloodType()).isEqualTo("O-");
        assertThat(trend.from()).isEqualTo(today.minusDays(29));
        assertThat(trend.to()).isEqualTo(today);
        assertThat(trend.dates()).hasSize(30).first().isEqualTo(today.minusDays(29));
        assertThat(trend.total()).hasSize(30);
        // Before A arrived (10 days ago): nothing. A alone for four days, then the hospital chart's known answers.
        assertThat(trend.total().subList(0, 19)).allMatch(units -> units == 0L);
        assertThat(trend.total().subList(19, 30)).containsExactly(10L, 10L, 10L, 10L, 10L, 16L, 13L, 13L, 5L, 5L, 9L);

        // All groups: D's 7 units join from day -6 on; still none of the other bank's.
        BankStockTrendResponse all = read(token, "");
        assertThat(all.bloodType()).isNull();
        assertThat(all.total().subList(19, 30)).containsExactly(10L, 10L, 10L, 10L, 17L, 23L, 20L, 20L, 12L, 12L, 16L);
    }

    @Test
    void onlyActiveStaffOfThisBankMayReadAndABadGroupIsRefusedNamingTheField() throws Exception {
        String token = signIn(staff(Role.BLOOD_BANK_STAFF, bank));
        mockMvc.perform(get(path + "?bloodType=Z+").header("Authorization", "Bearer " + token))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.fieldErrors.bloodType").exists());

        // Staff of another bank, and every other role, are refused.
        mockMvc.perform(get(path).header("Authorization", "Bearer " + signIn(staff(Role.BLOOD_BANK_STAFF, otherBank))))
            .andExpect(status().isForbidden());
        for (Role role : List.of(Role.HOSPITAL_STAFF, Role.DONOR, Role.ADMIN)) {
            mockMvc.perform(get(path).header("Authorization", "Bearer " + signIn(staff(role, null))))
                .andExpect(status().isForbidden());
        }
        mockMvc.perform(get(path)).andExpect(status().isUnauthorized());
    }

    private BankStockTrendResponse read(String token, String query) throws Exception {
        MvcResult result = mockMvc.perform(get(path + query).header("Authorization", "Bearer " + token))
            .andExpect(status().isOk()).andReturn();
        return objectMapper.readValue(result.getResponse().getContentAsString(), BankStockTrendResponse.class);
    }

    /** {@code days} from today (negative is past), at the given UTC hour. */
    private Instant at(int days, int hour) {
        return today.plusDays(days).atStartOfDay(ZoneOffset.UTC).plusHours(hour).toInstant();
    }

    private UUID batch(BloodBank owner, String group, int received, int remaining, Instant receivedAt, LocalDate expiry) {
        return (UUID) entityManager.createNativeQuery("""
                insert into blood_inventory_batches
                    (blood_bank_id, blood_type, units_received, units_remaining, expiry_date, received_at, last_updated, source)
                values (?1, ?2, ?3, ?4, ?5, ?6, ?6, 'MANUAL') returning id""")
            .setParameter(1, owner.getId()).setParameter(2, group).setParameter(3, received).setParameter(4, remaining)
            .setParameter(5, expiry).setParameter(6, receivedAt)
            .getSingleResult();
    }

    private void writeOff(UUID batch, int units, Instant at) {
        User staff = staff(Role.BLOOD_BANK_STAFF, bank);
        entityManager.createNativeQuery("""
                insert into batch_write_offs (batch_id, units, reason, written_off_by_user_id, written_off_at)
                values (?1, ?2, 'DAMAGED', ?3, ?4)""")
            .setParameter(1, batch).setParameter(2, units).setParameter(3, staff.getId()).setParameter(4, at)
            .executeUpdate();
    }

    /** A contribution of {@code units} to a request of this test's hospital, all drawn from {@code batch}. */
    private void issue(UUID batch, int units, Instant at) {
        BloodRequest request = new BloodRequest();
        request.setHospital(hospital);
        request.setBloodType(BloodType.O_NEGATIVE);
        request.setUnitsRequested(units);
        request.setUrgencyLevel(UrgencyLevel.ROUTINE);
        request.setStatus(RequestStatus.PENDING);
        request.setCreatedAt(at.minusSeconds(3600));
        request = requestRepository.save(request);
        BloodRequestContribution contribution = new BloodRequestContribution();
        contribution.setBloodRequest(request);
        contribution.setBloodBank(bank);
        contribution.setUnitsContributed(units);
        contribution.setContributedAt(at);
        contribution = contributionRepository.save(contribution);
        entityManager.flush();
        entityManager.createNativeQuery("""
                insert into contribution_allocations (contribution_id, batch_id, units_allocated) values (?1, ?2, ?3)""")
            .setParameter(1, contribution.getId()).setParameter(2, batch).setParameter(3, units)
            .executeUpdate();
    }

    /** An active account of the role; hospital staff work at this test's hospital, bank staff at {@code workplace}. */
    private User staff(Role role, BloodBank workplace) {
        User user = new User();
        user.setFullName("Trend " + role);
        user.setEmail("bank.trend.it." + UUID.randomUUID() + "@example.com");
        user.setPhone(PhoneNumber.normalize(uniqueLocalPhone()));
        user.setPasswordHash(passwordEncoder.encode(PASSWORD));
        user.setRole(role);
        user.setCreatedAt(Instant.now());
        if (role == Role.HOSPITAL_STAFF) user.setHospital(hospital);
        if (role == Role.BLOOD_BANK_STAFF) user.setBloodBank(workplace);
        return userRepository.save(user);
    }

    private String signIn(User user) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(new LoginRequest(user.getPhone(), PASSWORD))))
            .andExpect(status().isOk())
            .andReturn();
        return objectMapper.readValue(result.getResponse().getContentAsString(), AuthResponse.class).token();
    }

    /** Distinct local-format numbers within a run — see AdminAccountCreationIT. */
    private String uniqueLocalPhone() {
        long value = (PHONE_RUN_BASE + PHONE_SEQUENCE.incrementAndGet()) % 1_000_000L;
        return "077" + String.format("%06d", value);
    }

    private static final long PHONE_RUN_BASE = System.nanoTime() % 1_000_000L;
    private static final AtomicInteger PHONE_SEQUENCE = new AtomicInteger();
}
