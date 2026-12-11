package com.bloodlink.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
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
import com.bloodlink.bloodbank.dto.BankDashboardResponse;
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
import com.bloodlink.repository.BloodBankRepository;
import com.bloodlink.repository.BloodRequestContributionRepository;
import com.bloodlink.repository.BloodRequestRepository;
import com.bloodlink.repository.HospitalRepository;
import com.bloodlink.repository.UserRepository;

import jakarta.persistence.EntityManager;
import tools.jackson.databind.ObjectMapper;

/**
 * The Blood Bank Dashboard's figures (Business Rule 44) from the real queries, on banks, a hospital, donors, batches,
 * requests and visits made for the test, so every number has a known answer, and nothing from another bank is
 * counted. Then who may read it. Rolled back; run -Dtest=BankDashboardIT.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class BankDashboardIT {

    private static final String PASSWORD = "Correct-horse-battery-2026";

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
    private BloodBank otherBank;
    private User staff;

    @BeforeEach
    void setUp() {
        mark = UUID.randomUUID().toString().substring(0, 8);
        hospital = new Hospital();
        hospital.setName("Overview Hospital " + mark);
        hospital.setLocation("Makeni");
        hospital.setContactPhone("076 000 000");
        hospital = hospitalRepository.save(hospital);
        bank = bank("Overview Bank " + mark);
        otherBank = bank("Overview Other Bank " + mark);
        staff = account(Role.BLOOD_BANK_STAFF, bank);
    }

    @Test
    void theOverviewCountsOnlyThisBanksFiguresWithKnownAnswers() throws Exception {
        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        Instant now = Instant.now().minusSeconds(5);

        // Stock: O+ 20 units expiring in 10 days and 30 more (5 then written off) in 100; A- 5 units expired 3 days
        // ago; and the other bank's O+, which must not count.
        batch(bank, "O+", 20, 20, today.plusDays(10), now);
        UUID writtenOffFrom = batch(bank, "O+", 30, 25, today.plusDays(100), now);
        writeOff(writtenOffFrom, 5, now);
        batch(bank, "A-", 5, 5, today.minusDays(3), now.minus(60, ChronoUnit.DAYS));
        batch(otherBank, "O+", 50, 50, today.plusDays(20), now);

        // Donors: one gave today, one on the 1st of last month, one 200 days ago (eligible); one only elsewhere.
        UUID givenToday = donor(today);
        UUID givenLastMonth = donor(YearMonth.from(today).minusMonths(1).atDay(1));
        UUID longAgo = donor(today.minusDays(200));
        UUID elsewhere = donor(today.minusDays(200));
        donation(givenToday, bank, today);
        donation(givenLastMonth, bank, YearMonth.from(today).minusMonths(1).atDay(1));
        donation(longAgo, bank, today.minusDays(200));
        donation(elsewhere, otherBank, today.minusDays(200));

        // Visits: today morning, tomorrow afternoon, in five days; a cancelled one and the other bank's do not count.
        booking(givenToday, bank, today, "MORNING", "BOOKED");
        booking(givenLastMonth, bank, today.plusDays(1), "AFTERNOON", "BOOKED");
        booking(longAgo, bank, today.plusDays(5), "MORNING", "BOOKED");
        booking(elsewhere, bank, today.plusDays(1), "MORNING", "CANCELLED");

        // Requests: an emergency with 2 of 5 from the other bank, an older routine one, one this bank declined, one it
        // filled alone and one it shared.
        BloodRequest emergency = request(BloodType.O_NEGATIVE, 5, UrgencyLevel.EMERGENCY, RequestStatus.PARTIALLY_FULFILLED,
            now.minus(2, ChronoUnit.DAYS));
        contribution(emergency, otherBank, 2, now.minus(1, ChronoUnit.DAYS));
        BloodRequest older = request(BloodType.A_POSITIVE, 4, UrgencyLevel.ROUTINE, RequestStatus.PENDING,
            now.minus(5, ChronoUnit.DAYS));
        BloodRequest declined = request(BloodType.B_POSITIVE, 3, UrgencyLevel.URGENT, RequestStatus.PENDING, now);
        decline(declined, bank, now);
        BloodRequest alone = request(BloodType.O_POSITIVE, 4, UrgencyLevel.ROUTINE, RequestStatus.PENDING, now);
        contribution(alone, bank, 4, now);
        alone.close(RequestStatus.FULFILLED, now);
        BloodRequest shared = request(BloodType.O_POSITIVE, 3, UrgencyLevel.ROUTINE, RequestStatus.PENDING, now);
        contribution(shared, bank, 1, now);
        contribution(shared, otherBank, 2, now);
        shared.close(RequestStatus.FULFILLED, now);
        // Given over a year ago: outside the 12 months the charts cover, but part of the all-time units issued.
        BloodRequest lastYear = request(BloodType.O_POSITIVE, 3, UrgencyLevel.ROUTINE, RequestStatus.PENDING,
            now.minus(400, ChronoUnit.DAYS));
        contribution(lastYear, bank, 3, now.minus(400, ChronoUnit.DAYS));
        lastYear.close(RequestStatus.FULFILLED, now.minus(400, ChronoUnit.DAYS));
        entityManager.flush();

        BankDashboardResponse overview = read(bank.getId(), signIn(staff));

        assertThat(overview.bloodBankName()).isEqualTo(bank.getName());
        assertThat(overview.today()).isEqualTo(today);
        assertThat(overview.from()).isEqualTo(YearMonth.from(today).minusMonths(11).atDay(1));

        BankDashboardResponse.Cards cards = overview.cards();
        assertThat(cards.usableUnits()).isEqualTo(45);           // 20 + 25; the expired A- is not stock
        assertThat(cards.expiringSoonUnits()).isEqualTo(20);
        assertThat(cards.openRequests()).isEqualTo(2);           // the declined one has left this bank's list
        assertThat(cards.openEmergencies()).isEqualTo(1);
        assertThat(cards.unitsStillNeeded()).isEqualTo(7);       // (5 - 2) + 4
        assertThat(cards.donationsThisMonth()).isEqualTo(1);
        assertThat(cards.donationsLastMonth()).isEqualTo(1);
        assertThat(cards.donationsTotal()).isEqualTo(3);         // today, last month, 200 days ago; not the other bank's
        assertThat(cards.unitsIssuedTotal()).isEqualTo(8);       // 4 alone + 1 shared + 3 a year ago; not the other bank's
        assertThat(cards.unitsIssuedThisMonth()).isEqualTo(5);
        assertThat(cards.upcomingVisits()).isEqualTo(3);
        assertThat(cards.visitsToday()).isEqualTo(1);
        assertThat(cards.nextVisitDate()).isEqualTo(today.plusDays(1));
        assertThat(cards.nextVisitTimeOfDay()).isEqualTo("AFTERNOON");
        assertThat(cards.registeredDonors()).isEqualTo(3);
        assertThat(cards.eligibleDonors()).isEqualTo(1);

        assertThat(overview.stock()).hasSize(8)
            .extracting(group -> group.bloodType() + " " + group.units() + " " + group.status())
            .contains("O+ 45 SUFFICIENT", "A- 0 CRITICAL");

        assertThat(overview.alerts().windowDays()).isEqualTo(28);
        assertThat(overview.alerts().expiringSoon()).isEqualTo(
            new BankDashboardResponse.ExpiryAlert(20, 1, 1, today.plusDays(10)));
        assertThat(overview.alerts().expired()).isEqualTo(
            new BankDashboardResponse.ExpiryAlert(5, 1, 1, today.minusDays(3)));

        assertThat(overview.attention().oldestEmergency().reference()).isEqualTo(emergency.getReference());
        assertThat(overview.attention().oldestEmergency().unitsOutstanding()).isEqualTo(3);
        assertThat(overview.attention().oldestEmergency().hospitalName()).isEqualTo(hospital.getName());
        assertThat(overview.attention().oldestOpen().reference()).isEqualTo(older.getReference());

        List<BankDashboardResponse.MonthRow> months = overview.byMonth();
        assertThat(months).hasSize(12);
        BankDashboardResponse.MonthRow thisMonth = months.get(11);
        assertThat(thisMonth.month()).isEqualTo(YearMonth.from(today).toString());
        assertThat(thisMonth.donations()).isEqualTo(1);
        assertThat(thisMonth.unitsIn()).isEqualTo(50);
        assertThat(thisMonth.unitsSupplied()).isEqualTo(5);      // 4 alone + 1 shared; the other bank's are not ours
        assertThat(thisMonth.unitsWrittenOff()).isEqualTo(5);
        assertThat(months.stream().mapToLong(BankDashboardResponse.MonthRow::donations).sum()).isEqualTo(3);
        assertThat(months.stream().mapToLong(BankDashboardResponse.MonthRow::unitsIn).sum()).isEqualTo(55);

        assertThat(overview.outcomes()).isEqualTo(new BankDashboardResponse.Outcomes(1, 1, 1));
    }

    @Test
    void aNewBankGetsZerosAndNoAttentionItemsRatherThanAnError() throws Exception {
        BankDashboardResponse overview = read(bank.getId(), signIn(staff));

        assertThat(overview.cards().usableUnits()).isZero();
        assertThat(overview.cards().unitsIssuedTotal()).isZero();
        assertThat(overview.cards().nextVisitDate()).isNull();
        assertThat(overview.alerts().expired()).isEqualTo(new BankDashboardResponse.ExpiryAlert(0, 0, 0, null));
        assertThat(overview.byMonth()).hasSize(12).allMatch(row -> row.donations() == 0 && row.unitsIn() == 0);
        assertThat(overview.outcomes()).isEqualTo(new BankDashboardResponse.Outcomes(0, 0, 0));
        assertThat(overview.stock()).hasSize(8).allMatch(group -> group.status().equals("CRITICAL"));
    }

    @Test
    void onlyThisBanksOwnActiveStaffCanReadIt() throws Exception {
        String path = "/api/blood-banks/" + bank.getId() + "/overview";
        mockMvc.perform(get(path).header("Authorization", "Bearer " + signIn(account(Role.BLOOD_BANK_STAFF, otherBank))))
            .andExpect(status().isForbidden());
        for (Role role : List.of(Role.ADMIN, Role.HOSPITAL_STAFF, Role.DONOR)) {
            mockMvc.perform(get(path).header("Authorization", "Bearer " + signIn(account(role, null))))
                .andExpect(status().isForbidden());
        }
        mockMvc.perform(get(path)).andExpect(status().isUnauthorized());
    }

    // ---------- helpers ----------

    private BankDashboardResponse read(UUID bankId, String token) throws Exception {
        MvcResult result = mockMvc.perform(get("/api/blood-banks/" + bankId + "/overview")
                .header("Authorization", "Bearer " + token))
            .andExpect(status().isOk()).andReturn();
        return objectMapper.readValue(result.getResponse().getContentAsString(), BankDashboardResponse.class);
    }

    private BloodBank bank(String name) {
        BloodBank created = new BloodBank();
        created.setName(name);
        created.setLocation("Makeni");
        created.setContactPhone("076 000 000");
        return bloodBankRepository.save(created);
    }

    private UUID batch(BloodBank owner, String type, int received, int remaining, LocalDate expiry, Instant receivedAt) {
        return (UUID) entityManager.createNativeQuery("""
                insert into blood_inventory_batches
                    (blood_bank_id, blood_type, units_received, units_remaining, expiry_date, received_at, last_updated, source)
                values (?1, ?2, ?3, ?4, ?5, ?6, ?6, 'MANUAL') returning id
                """)
            .setParameter(1, owner.getId()).setParameter(2, type).setParameter(3, received)
            .setParameter(4, remaining).setParameter(5, expiry).setParameter(6, at(receivedAt))
            .getSingleResult();
    }

    private void writeOff(UUID batchId, int units, Instant at) {
        entityManager.createNativeQuery("""
                insert into batch_write_offs (batch_id, units, reason, written_off_by_user_id, written_off_at)
                values (?1, ?2, 'DAMAGED', ?3, ?4)
                """)
            .setParameter(1, batchId).setParameter(2, units).setParameter(3, staff.getId()).setParameter(4, at(at))
            .executeUpdate();
    }

    /** A donor account and profile, last donation on that date. */
    private UUID donor(LocalDate lastDonation) {
        User user = account(Role.DONOR, null);
        return (UUID) entityManager.createNativeQuery("""
                insert into donors (user_id, blood_type, date_of_birth, gender, last_donation_date, address)
                values (?1, 'O+', date '1990-01-01', 'FEMALE', ?2, 'Makeni') returning id
                """)
            .setParameter(1, user.getId()).setParameter(2, lastDonation).getSingleResult();
    }

    private void donation(UUID donorId, BloodBank at, LocalDate date) {
        entityManager.createNativeQuery("""
                insert into donations (donor_id, blood_bank_id, donation_date, units_donated, blood_type)
                values (?1, ?2, ?3, 1, 'O+')
                """)
            .setParameter(1, donorId).setParameter(2, at.getId()).setParameter(3, date).executeUpdate();
    }

    private void booking(UUID donorId, BloodBank at, LocalDate date, String timeOfDay, String status) {
        entityManager.createNativeQuery("""
                insert into donation_bookings (donor_id, blood_bank_id, booking_date, time_of_day, status, closed_at)
                values (?1, ?2, ?3, ?4, ?5, case when ?5 = 'BOOKED' then null else now() end)
                """)
            .setParameter(1, donorId).setParameter(2, at.getId()).setParameter(3, date)
            .setParameter(4, timeOfDay).setParameter(5, status).executeUpdate();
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

    private void contribution(BloodRequest request, BloodBank from, int units, Instant at) {
        BloodRequestContribution contribution = new BloodRequestContribution();
        contribution.setBloodRequest(request);
        contribution.setBloodBank(from);
        contribution.setUnitsContributed(units);
        contribution.setContributedAt(at);
        contributionRepository.save(contribution);
    }

    private void decline(BloodRequest request, BloodBank by, Instant at) {
        entityManager.flush();
        entityManager.createNativeQuery(
                "insert into blood_request_declines (blood_request_id, blood_bank_id, declined_at) values (?1, ?2, ?3)")
            .setParameter(1, request.getId()).setParameter(2, by.getId()).setParameter(3, at(at)).executeUpdate();
    }

    private static OffsetDateTime at(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }

    /** An active account of the role; bank staff at the bank given, hospital staff at this test's hospital. */
    private User account(Role role, BloodBank at) {
        User user = new User();
        user.setFullName("Overview " + role);
        user.setEmail("bank.overview.it." + UUID.randomUUID() + "@example.com");
        user.setPhone(PhoneNumber.normalize(uniqueLocalPhone()));
        user.setPasswordHash(passwordEncoder.encode(PASSWORD));
        user.setRole(role);
        user.setCreatedAt(Instant.now());
        if (role == Role.HOSPITAL_STAFF) user.setHospital(hospital);
        if (role == Role.BLOOD_BANK_STAFF) user.setBloodBank(at);
        User saved = userRepository.save(user);
        entityManager.flush();
        return saved;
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
