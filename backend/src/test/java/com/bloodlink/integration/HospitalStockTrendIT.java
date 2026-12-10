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
import com.bloodlink.domain.BloodBank;
import com.bloodlink.domain.BloodRequest;
import com.bloodlink.domain.BloodRequestContribution;
import com.bloodlink.domain.Hospital;
import com.bloodlink.domain.User;
import com.bloodlink.domain.enums.BloodType;
import com.bloodlink.domain.enums.RequestStatus;
import com.bloodlink.domain.enums.Role;
import com.bloodlink.domain.enums.UrgencyLevel;
import com.bloodlink.hospital.dto.StockTrendResponse;
import com.bloodlink.repository.BloodBankRepository;
import com.bloodlink.repository.BloodRequestContributionRepository;
import com.bloodlink.repository.BloodRequestRepository;
import com.bloodlink.repository.HospitalRepository;
import com.bloodlink.repository.UserRepository;

import jakarta.persistence.EntityManager;
import tools.jackson.databind.ObjectMapper;

/**
 * Blood Availability's stock chart (Business Rule 43): each day's usable units rebuilt from a bank's batches, issues
 * and write-offs, with known answers for every day of a week; the blood group filter; and the refusals. On a bank made
 * for the test, rolled back; run -Dtest=HospitalStockTrendIT.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class HospitalStockTrendIT {

    private static final String PASSWORD = "Correct-horse-battery-2026";
    private static final String PATH = "/api/hospital/stock-trend";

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
        today = LocalDate.now(ZoneOffset.UTC);
    }

    @Test
    void eachDayCountsBatchesThatHadArrivedAndNotExpiredLessWhatWasIssuedOrWrittenOff() throws Exception {
        // A: 10 units from 10 days ago, 3 written off 4 days ago, 2 issued to a hospital 2 days ago; 5 left.
        UUID a = batch("O-", 10, 5, at(-10, 12), today.plusDays(20));
        writeOff(a, 3, at(-4, 10));
        issue(a, 2, at(-2, 9));
        // B: 6 units from 5 days ago that expired 3 days ago (still on the shelf, never counted after its date).
        batch("O-", 6, 6, at(-5, 8), today.minusDays(3));
        // C: 4 units received today. D: another group, left out when O- is asked for.
        batch("O-", 4, 4, today.atStartOfDay(ZoneOffset.UTC).toInstant().plusSeconds(1), today.plusDays(30));
        batch("A+", 7, 7, at(-6, 12), today.plusDays(30));
        entityManager.flush();

        String token = signIn(staff(Role.HOSPITAL_STAFF));
        StockTrendResponse trend = read(token, "?days=7&bloodType=O-");

        assertThat(trend.days()).isEqualTo(7);
        assertThat(trend.bloodType()).isEqualTo("O-");
        assertThat(trend.from()).isEqualTo(today.minusDays(6));
        assertThat(trend.to()).isEqualTo(today);
        assertThat(trend.dates()).hasSize(7).first().isEqualTo(today.minusDays(6));
        // Day -6: A. -5: A + B. -4: A less the write-off + B. -3: the same (B's last day). -2: A less the issue too.
        // -1: the same. Today: A's 5 left + C's 4, which is A's and C's units remaining now.
        assertThat(series(trend)).containsExactly(10L, 16L, 13L, 13L, 5L, 5L, 9L);

        // All groups: D's 7 units join from day -6 on.
        assertThat(series(read(token, "?days=7"))).containsExactly(17L, 23L, 20L, 20L, 12L, 12L, 16L);
        // Every bank is listed, and the citywide total adds them up day by day.
        StockTrendResponse all = read(token, "");
        assertThat(all.days()).isEqualTo(30);
        assertThat(all.dates()).hasSize(30);
        for (int i = 0; i < 30; i++) {
            final int day = i;
            assertThat(all.total().get(i)).isEqualTo(all.banks().stream().mapToLong(s -> s.units().get(day)).sum());
        }
    }

    @Test
    void badValuesAreRefusedNamingTheFieldAndOnlyActiveHospitalStaffMayRead() throws Exception {
        String token = signIn(staff(Role.HOSPITAL_STAFF));
        mockMvc.perform(get(PATH + "?days=14").header("Authorization", "Bearer " + token))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.fieldErrors.days").exists());
        mockMvc.perform(get(PATH + "?bloodType=Z+").header("Authorization", "Bearer " + token))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.fieldErrors.bloodType").exists());

        for (Role role : List.of(Role.BLOOD_BANK_STAFF, Role.DONOR, Role.ADMIN)) {
            mockMvc.perform(get(PATH).header("Authorization", "Bearer " + signIn(staff(role))))
                .andExpect(status().isForbidden());
        }
        mockMvc.perform(get(PATH)).andExpect(status().isUnauthorized());
    }

    private long[] series(StockTrendResponse trend) {
        return trend.banks().stream().filter(s -> s.bloodBankId().equals(bank.getId())).findFirst().orElseThrow()
            .units().stream().mapToLong(Long::longValue).toArray();
    }

    private StockTrendResponse read(String token, String query) throws Exception {
        MvcResult result = mockMvc.perform(get(PATH + query).header("Authorization", "Bearer " + token))
            .andExpect(status().isOk()).andReturn();
        return objectMapper.readValue(result.getResponse().getContentAsString(), StockTrendResponse.class);
    }

    /** {@code days} from today (negative is past), at the given UTC hour. */
    private Instant at(int days, int hour) {
        return today.plusDays(days).atStartOfDay(ZoneOffset.UTC).plusHours(hour).toInstant();
    }

    private UUID batch(String group, int received, int remaining, Instant receivedAt, LocalDate expiry) {
        return (UUID) entityManager.createNativeQuery("""
                insert into blood_inventory_batches
                    (blood_bank_id, blood_type, units_received, units_remaining, expiry_date, received_at, last_updated, source)
                values (?1, ?2, ?3, ?4, ?5, ?6, ?6, 'MANUAL') returning id""")
            .setParameter(1, bank.getId()).setParameter(2, group).setParameter(3, received).setParameter(4, remaining)
            .setParameter(5, expiry).setParameter(6, receivedAt)
            .getSingleResult();
    }

    private void writeOff(UUID batch, int units, Instant at) {
        User staff = staff(Role.BLOOD_BANK_STAFF);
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

    /** An active account of the role; hospital staff work at this test's hospital, bank staff at its bank. */
    private User staff(Role role) {
        User user = new User();
        user.setFullName("Trend " + role);
        user.setEmail("hospital.trend.it." + UUID.randomUUID() + "@example.com");
        user.setPhone(PhoneNumber.normalize(uniqueLocalPhone()));
        user.setPasswordHash(passwordEncoder.encode(PASSWORD));
        user.setRole(role);
        user.setCreatedAt(Instant.now());
        if (role == Role.HOSPITAL_STAFF) user.setHospital(hospital);
        if (role == Role.BLOOD_BANK_STAFF) user.setBloodBank(bank);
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
