package com.bloodlink.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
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
import com.bloodlink.hospital.dto.HospitalDashboardResponse;
import com.bloodlink.repository.BloodBankRepository;
import com.bloodlink.repository.BloodRequestContributionRepository;
import com.bloodlink.repository.BloodRequestRepository;
import com.bloodlink.repository.HospitalRepository;
import com.bloodlink.repository.UserRepository;

import jakarta.persistence.EntityManager;
import tools.jackson.databind.ObjectMapper;

/**
 * The Hospital Dashboard's figures (Business Rule 43) from the real queries, on a hospital and a bank made for the
 * test, so every number has a known answer: the cards, the oldest open request, the twelve months, the groups, the
 * outcomes and the suppliers, and nothing from another hospital. Rolled back; run -Dtest=HospitalDashboardIT.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class HospitalDashboardIT {

    private static final String PASSWORD = "Correct-horse-battery-2026";
    private static final String PATH = "/api/hospital/dashboard";

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private EntityManager entityManager;
    @Autowired private UserRepository userRepository;
    @Autowired private HospitalRepository hospitalRepository;
    @Autowired private BloodBankRepository bloodBankRepository;
    @Autowired private BloodRequestRepository requestRepository;
    @Autowired private BloodRequestContributionRepository contributionRepository;

    private String mark;
    private Hospital hospital;
    private BloodBank bank;

    @BeforeEach
    void setUp() {
        mark = UUID.randomUUID().toString().substring(0, 8);
        hospital = hospital("Dashboard Hospital " + mark);
        bank = new BloodBank();
        bank.setName("Dashboard Bank " + mark);
        bank.setLocation("Makeni");
        bank.setContactPhone("076 000 000");
        bank = bloodBankRepository.save(bank);
    }

    @Test
    void theDashboardCountsOnlyThisHospitalsRequestsWithKnownAnswers() throws Exception {
        // "This month" and the twelve-month window are UTC, as the service judges them.
        Instant monthStart = YearMonth.now(ZoneOffset.UTC).atDay(1).atStartOfDay(ZoneOffset.UTC).toInstant();
        Instant recent = later(monthStart, Instant.now().minusSeconds(5));
        Instant lastMonth = YearMonth.now(ZoneOffset.UTC).minusMonths(1).atDay(1).atStartOfDay(ZoneOffset.UTC)
            .toInstant().plus(12, ChronoUnit.HOURS);
        Instant outside = lastMonth.atZone(ZoneOffset.UTC).minusMonths(12).toInstant();

        // Open: an emergency raised last month with 2 of 5 units in this month; a routine one raised this month.
        BloodRequest oldestOpen = request(BloodType.O_NEGATIVE, 5, UrgencyLevel.EMERGENCY,
            RequestStatus.PARTIALLY_FULFILLED, lastMonth);
        contribution(oldestOpen, 2, recent);
        request(BloodType.A_POSITIVE, 3, UrgencyLevel.ROUTINE, RequestStatus.PENDING, recent);
        // Finished: filled last month, rejected this month, and one filled before the window that must not count.
        BloodRequest filled = request(BloodType.B_POSITIVE, 4, UrgencyLevel.URGENT, RequestStatus.PENDING, lastMonth);
        contribution(filled, 4, lastMonth.plus(1, ChronoUnit.DAYS));
        filled.close(RequestStatus.FULFILLED, lastMonth.plus(1, ChronoUnit.DAYS));
        BloodRequest rejected = request(BloodType.AB_NEGATIVE, 2, UrgencyLevel.ROUTINE, RequestStatus.PENDING, recent);
        rejected.close(RequestStatus.REJECTED, recent);
        BloodRequest old = request(BloodType.O_NEGATIVE, 9, UrgencyLevel.ROUTINE, RequestStatus.PENDING, outside);
        contribution(old, 9, outside);
        old.close(RequestStatus.FULFILLED, outside);
        // Another hospital's open emergency, which this dashboard must never see.
        BloodRequest elsewhere = request(BloodType.O_NEGATIVE, 7, UrgencyLevel.EMERGENCY, RequestStatus.PENDING, recent);
        elsewhere.setHospital(hospital("Elsewhere Hospital " + mark));
        entityManager.flush();

        HospitalDashboardResponse dashboard = read(signIn(staff(Role.HOSPITAL_STAFF)));

        assertThat(dashboard.to()).isEqualTo(LocalDate.now(ZoneOffset.UTC));
        assertThat(dashboard.from()).isEqualTo(YearMonth.now(ZoneOffset.UTC).minusMonths(11).atDay(1));

        HospitalDashboardResponse.Cards cards = dashboard.cards();
        assertThat(cards.requestsThisMonth()).isEqualTo(2);
        assertThat(cards.openRequests()).isEqualTo(2);
        assertThat(cards.unitsAwaiting()).isEqualTo(6);          // (5 - 2) + 3
        assertThat(cards.unitsReceivedThisMonth()).isEqualTo(2);
        assertThat(cards.openEmergencies()).isEqualTo(1);
        assertThat(cards.fulfilled()).isEqualTo(1);
        assertThat(cards.rejected()).isEqualTo(1);
        assertThat(cards.fulfilmentRate()).isEqualTo(0.5);
        assertThat(cards.totalRequests()).isEqualTo(5);         // every one of this hospital's, the old one included
        assertThat(cards.unitsReceivedTotal()).isEqualTo(15);   // 2 + 4 + 9, whenever they arrived

        HospitalDashboardResponse.OpenRequest oldest = dashboard.attention().oldestOpen();
        assertThat(oldest.reference()).isEqualTo(oldestOpen.getReference());
        assertThat(oldest.bloodType()).isEqualTo("O-");
        assertThat(oldest.urgencyLevel()).isEqualTo("EMERGENCY");
        assertThat(oldest.unitsOutstanding()).isEqualTo(3);
        assertThat(dashboard.attention().oldestEmergencySince()).isEqualTo(lastMonth);

        assertThat(dashboard.byMonth()).hasSize(12);
        assertThat(dashboard.byMonth().get(11).raised()).isEqualTo(2);
        assertThat(dashboard.byMonth().get(11).fulfilled()).isZero();
        assertThat(dashboard.byMonth().get(10).raised()).isEqualTo(2);
        assertThat(dashboard.byMonth().get(10).fulfilled()).isEqualTo(1);

        assertThat(dashboard.byBloodType()).hasSize(8)
            .extracting(row -> row.bloodType() + " " + row.requestedUnits() + "/" + row.receivedUnits())
            .contains("O- 5/2", "A+ 3/0", "B+ 4/4", "AB- 2/0", "O+ 0/0");

        assertThat(dashboard.byStatus())
            .extracting(row -> row.status() + " " + row.count())
            .containsExactlyInAnyOrder("PENDING 1", "PARTIALLY_FULFILLED 1", "FULFILLED 1", "REJECTED 1", "CANCELLED 0");

        // Every bank is listed, the one that supplied this hospital first; the pre-window units are left out.
        assertThat(dashboard.suppliers()).hasSize((int) bloodBankRepository.count());
        assertThat(dashboard.suppliers().get(0).bloodBankName()).isEqualTo(bank.getName());
        assertThat(dashboard.suppliers().get(0).units()).isEqualTo(6);

        assertThat(dashboard.stock().groups()).hasSize(8);
    }

    @Test
    void aHospitalWithNoRequestsGetsZerosAndNoRateRatherThanAnError() throws Exception {
        HospitalDashboardResponse dashboard = read(signIn(staff(Role.HOSPITAL_STAFF)));

        assertThat(dashboard.cards().openRequests()).isZero();
        assertThat(dashboard.cards().fulfilmentRate()).isNull();
        assertThat(dashboard.attention().oldestOpen()).isNull();
        assertThat(dashboard.attention().oldestEmergencySince()).isNull();
        assertThat(dashboard.byMonth()).hasSize(12).allMatch(row -> row.raised() == 0 && row.fulfilled() == 0);
        assertThat(dashboard.suppliers()).allMatch(row -> row.units() == 0);
    }

    @Test
    void onlyHospitalStaffCanReadTheDashboard() throws Exception {
        for (Role role : List.of(Role.ADMIN, Role.DONOR, Role.BLOOD_BANK_STAFF)) {
            mockMvc.perform(get(PATH).header("Authorization", "Bearer " + signIn(staff(role))))
                .andExpect(status().isForbidden());
        }
        mockMvc.perform(get(PATH)).andExpect(status().isUnauthorized());
    }

    // ---------- helpers ----------

    private HospitalDashboardResponse read(String token) throws Exception {
        MvcResult result = mockMvc.perform(get(PATH).header("Authorization", "Bearer " + token))
            .andExpect(status().isOk()).andReturn();
        return objectMapper.readValue(result.getResponse().getContentAsString(), HospitalDashboardResponse.class);
    }

    private static Instant later(Instant a, Instant b) {
        return a.isAfter(b) ? a : b;
    }

    private Hospital hospital(String name) {
        Hospital created = new Hospital();
        created.setName(name);
        created.setLocation("Makeni");
        created.setContactPhone("076 000 000");
        return hospitalRepository.save(created);
    }

    private BloodRequest request(BloodType type, int units, UrgencyLevel urgency, RequestStatus status, Instant createdAt) {
        BloodRequest request = new BloodRequest();
        request.setHospital(hospital);
        request.setBloodType(type);
        request.setUnitsRequested(units);
        request.setUrgencyLevel(urgency);
        request.setStatus(status);
        request.setCreatedAt(createdAt);
        return requestRepository.save(request);
    }

    private void contribution(BloodRequest request, int units, Instant at) {
        BloodRequestContribution contribution = new BloodRequestContribution();
        contribution.setBloodRequest(request);
        contribution.setBloodBank(bank);
        contribution.setUnitsContributed(units);
        contribution.setContributedAt(at);
        contributionRepository.save(contribution);
    }

    /** An active account of the role; hospital staff work at this test's hospital, bank staff at its bank. */
    private User staff(Role role) {
        User user = new User();
        user.setFullName("Dashboard " + role);
        user.setEmail("hospital.dashboard.it." + UUID.randomUUID() + "@example.com");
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
        return "078" + String.format("%06d", value);
    }

    private static final long PHONE_RUN_BASE = System.nanoTime() % 1_000_000L;
    private static final AtomicInteger PHONE_SEQUENCE = new AtomicInteger();
}
