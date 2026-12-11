package com.bloodlink.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Arrays;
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

import com.bloodlink.admin.dto.MonthlyDonorRegistrationTotal;
import com.bloodlink.admin.dto.DashboardStockAlertsResponse;
import com.bloodlink.admin.dto.DashboardStockResponse;
import com.bloodlink.admin.report.dto.ReportDtos.AppealGroupRow;
import com.bloodlink.admin.report.dto.ReportDtos.CountRow;
import com.bloodlink.admin.report.dto.ReportDtos.DemandRow;
import com.bloodlink.admin.report.dto.ReportDtos.HospitalRow;
import com.bloodlink.admin.report.dto.ReportDtos.RequestMonthRow;
import com.bloodlink.admin.report.dto.ReportDtos.UrgencyRow;
import com.bloodlink.admin.report.dto.ReportDtos.WriteOffReasonRow;
import com.bloodlink.admin.report.dto.ReportDtos.WriteOffReport;
import com.bloodlink.admin.report.dto.ReportDtos.DonationReport;
import com.bloodlink.admin.report.dto.ReportDtos.DonorReport;
import com.bloodlink.admin.report.dto.ReportDtos.RequestReport;
import com.bloodlink.admin.report.dto.ReportDtos.StockBankRow;
import com.bloodlink.admin.report.dto.ReportDtos.StockReport;
import com.bloodlink.auth.dto.AuthResponse;
import com.bloodlink.auth.dto.LoginRequest;
import com.bloodlink.common.PhoneNumber;
import com.bloodlink.domain.BatchWriteOff;
import com.bloodlink.domain.BloodBank;
import com.bloodlink.domain.BloodInventoryBatch;
import com.bloodlink.domain.BloodRequest;
import com.bloodlink.domain.BloodRequestContribution;
import com.bloodlink.domain.Donation;
import com.bloodlink.domain.Donor;
import com.bloodlink.domain.Notification;
import com.bloodlink.domain.User;
import com.bloodlink.domain.enums.BloodType;
import com.bloodlink.domain.enums.Gender;
import com.bloodlink.domain.enums.NotificationType;
import com.bloodlink.domain.enums.RequestStatus;
import com.bloodlink.domain.enums.Role;
import com.bloodlink.domain.enums.StockStatus;
import com.bloodlink.domain.enums.UrgencyLevel;
import com.bloodlink.domain.enums.WriteOffReason;
import com.bloodlink.repository.BatchWriteOffRepository;
import com.bloodlink.repository.BloodBankRepository;
import com.bloodlink.repository.BloodInventoryBatchRepository;
import com.bloodlink.repository.BloodRequestContributionRepository;
import com.bloodlink.repository.BloodRequestRepository;
import com.bloodlink.repository.DonationRepository;
import com.bloodlink.repository.DonorRepository;
import com.bloodlink.repository.HospitalRepository;
import com.bloodlink.repository.NotificationRepository;
import com.bloodlink.repository.UserRepository;
import com.bloodlink.stock.StockPolicy;

import jakarta.persistence.EntityManager;
// Jackson 3 under Spring Boot 4 — see the same note on BloodRequestLifecycleIT.
import tools.jackson.databind.ObjectMapper;

/**
 * The Admin Reports numbers from the real aggregate queries against seed data with known answers (Business Rule 23):
 * 2001-dated requests/donations, new banks for stock, donor counts as deltas. Rolled back; run -Dtest=ReportsIT.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class ReportsIT {

    private static final String PASSWORD = "Correct-horse-battery-2026";
    private static final LocalDate TODAY = LocalDate.now();
    /** The stock section is as of today in UTC, StockPolicy's "today" (Business Rule 24). */
    private static final LocalDate STOCK_TODAY = LocalDate.now(ZoneOffset.UTC);

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private EntityManager entityManager;
    @Autowired private UserRepository userRepository;
    @Autowired private DonorRepository donorRepository;
    @Autowired private DonationRepository donationRepository;
    @Autowired private BloodBankRepository bloodBankRepository;
    @Autowired private HospitalRepository hospitalRepository;
    @Autowired private BloodInventoryBatchRepository batchRepository;
    @Autowired private BloodRequestRepository requestRepository;
    @Autowired private BloodRequestContributionRepository contributionRepository;
    @Autowired private NotificationRepository notificationRepository;
    @Autowired private BatchWriteOffRepository batchWriteOffRepository;

    private String mark;
    private String adminToken;

    @BeforeEach
    void setUp() throws Exception {
        mark = UUID.randomUUID().toString().substring(0, 8);
        adminToken = signIn(user("Report Administrator", Role.ADMIN));
    }

    // ---------- 1. stock ----------

    @Test
    void stockPerBankCountsCriticalAndLowAtTheThresholdEdgesAndMissingGroupsAsCritical() throws Exception {
        BloodBank seeded = bank("Report Stock Bank " + mark);
        BloodBank empty = bank("Report Empty Bank " + mark);
        stock(seeded, BloodType.A_POSITIVE, 14, STOCK_TODAY.plusDays(100));   // Critical (just under 15)
        stock(seeded, BloodType.A_NEGATIVE, 15, STOCK_TODAY.plusDays(100));   // Low (exactly 15)
        stock(seeded, BloodType.B_POSITIVE, 39, STOCK_TODAY.plusDays(100));   // Low (just under 40)
        stock(seeded, BloodType.B_NEGATIVE, 40, STOCK_TODAY.plusDays(100));   // Sufficient (exactly 40)
        flush();

        StockReport report = stockReport();

        // Critical = 5: the one row under 15 (A+) plus the 4 groups with no row at all,
        // which are zero units — Critical, exactly as the bank's own page shows them.
        assertThat(bankSummary(report, seeded)).isEqualTo(seeded.getName() + " 108 5 2");
        assertThat(bankSummary(report, empty)).isEqualTo(empty.getName() + " 0 8 0");
        // The bank's eight groups add up to its total.
        assertThat(bankRow(report, seeded).groups()).hasSize(8);
        assertThat(bankRow(report, seeded).groups().stream().mapToLong(g -> g.units()).sum()).isEqualTo(108L);
    }

    @Test
    void dashboardStockZeroFillsAllGroupsAndExcludesExpiredBatches() throws Exception {
        BloodBank bank = bank("Dashboard Stock Bank " + mark);
        stock(bank, BloodType.A_POSITIVE, 14, STOCK_TODAY.plusDays(20));
        stock(bank, BloodType.A_NEGATIVE, 15, STOCK_TODAY.plusDays(20));
        stock(bank, BloodType.B_POSITIVE, 39, STOCK_TODAY.plusDays(20));
        stock(bank, BloodType.B_NEGATIVE, 40, STOCK_TODAY.plusDays(20));
        stock(bank, BloodType.O_POSITIVE, 5, STOCK_TODAY.minusDays(1));
        flush();

        DashboardStockResponse dashboard = dashboardStock();

        assertThat(dashboard.totalUsableUnits()).isEqualTo(108);
        assertThat(dashboard.criticalGroups()).isEqualTo(5);
        assertThat(dashboard.lowGroups()).isEqualTo(2);
        assertThat(dashboard.healthyGroups()).isEqualTo(1);
        assertThat(dashboard.criticalBelow()).isEqualTo(StockStatus.CRITICAL_BELOW);
        assertThat(dashboard.lowBelow()).isEqualTo(StockStatus.LOW_BELOW);
        assertThat(dashboard.groups()).extracting(DashboardStockResponse.Group::bloodType)
            .containsExactly("A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-");
        assertThat(dashboard.groups()).extracting(DashboardStockResponse.Group::units)
            .containsExactly(14L, 15L, 39L, 40L, 0L, 0L, 0L, 0L);
        assertThat(dashboard.groups()).extracting(DashboardStockResponse.Group::status)
            .containsExactly("CRITICAL", "LOW", "LOW", "HEALTHY", "CRITICAL", "CRITICAL", "CRITICAL", "CRITICAL");
    }

    @Test
    void dashboardStockAlertsRespectExpiryWindowRemaindersAndSharedCriticalClassification() throws Exception {
        BloodBank firstBank = bank("Dashboard Alert Bank One " + mark);
        BloodBank secondBank = bank("Dashboard Alert Bank Two " + mark);
        stock(firstBank, BloodType.A_POSITIVE, 8, STOCK_TODAY.plusDays(10));
        stock(secondBank, BloodType.A_NEGATIVE, 9,
            STOCK_TODAY.plusDays(StockPolicy.EXPIRING_SOON_WINDOW_DAYS));
        stock(firstBank, BloodType.B_POSITIVE, 12, STOCK_TODAY.plusDays(40));
        stock(firstBank, BloodType.B_NEGATIVE, 7, STOCK_TODAY.minusDays(1));
        stock(secondBank, BloodType.B_NEGATIVE, 5, STOCK_TODAY.minusDays(2));
        BloodInventoryBatch writtenOffSoon = stock(firstBank, BloodType.O_POSITIVE, 4, STOCK_TODAY.plusDays(5));
        writtenOffSoon.deductUnits(4);
        BloodInventoryBatch emptyExpired = stock(secondBank, BloodType.O_NEGATIVE, 3, STOCK_TODAY.minusDays(3));
        emptyExpired.deductUnits(3);
        flush();

        DashboardStockAlertsResponse alerts = page("/api/admin/dashboard/stock-alerts", DashboardStockAlertsResponse.class);

        assertThat(alerts.expiringSoon().units()).isEqualTo(17);
        assertThat(alerts.expiringSoon().batches()).isEqualTo(2);
        assertThat(alerts.expiringSoon().bloodBanks()).isEqualTo(2);
        assertThat(alerts.expiringSoon().windowDays()).isEqualTo(StockPolicy.EXPIRING_SOON_WINDOW_DAYS);
        assertThat(alerts.expired().units()).isEqualTo(12);
        assertThat(alerts.expired().batches()).isEqualTo(2);
        assertThat(alerts.expired().bloodBanks()).isEqualTo(2);
        assertThat(alerts.criticalGroups().criticalBelow()).isEqualTo(StockStatus.CRITICAL_BELOW);

        DashboardStockResponse stock = dashboardStock();
        List<String> expectedCritical = stock.groups().stream()
            .filter(group -> "CRITICAL".equals(group.status()))
            .map(DashboardStockResponse.Group::bloodType)
            .toList();
        long expectedCriticalUnits = stock.groups().stream()
            .filter(group -> "CRITICAL".equals(group.status()))
            .mapToLong(DashboardStockResponse.Group::units)
            .sum();
        assertThat(alerts.criticalGroups().count()).isEqualTo(expectedCritical.size());
        assertThat(alerts.criticalGroups().bloodGroups()).containsExactlyElementsOf(expectedCritical);
        assertThat(alerts.criticalGroups().totalUnits()).isEqualTo(expectedCriticalUnits);
    }

    /**
     * The Written Off alert counts the units written off this UTC month citywide, with last month's beside it; a
     * write-off two months back counts in neither. Measured as differences, as other write-offs may exist.
     */
    @Test
    void dashboardWrittenOffCountsThisMonthAndLastMonthCitywide() throws Exception {
        DashboardStockAlertsResponse.WrittenOff before =
            page("/api/admin/dashboard/stock-alerts", DashboardStockAlertsResponse.class).writtenOff();
        BloodBank first = bank("Written Off Bank One " + mark);
        BloodBank second = bank("Written Off Bank Two " + mark);
        User staff = user("Written Off Staff " + mark, Role.BLOOD_BANK_STAFF);
        staff.setBloodBank(first);
        userRepository.save(staff);
        BloodInventoryBatch a = stock(first, BloodType.O_POSITIVE, 10, STOCK_TODAY.plusDays(30));
        BloodInventoryBatch b = stock(second, BloodType.A_POSITIVE, 10, STOCK_TODAY.plusDays(30));
        LocalDate monthStart = STOCK_TODAY.withDayOfMonth(1);
        writeOff(a, 3, WriteOffReason.EXPIRED, staff, monthStart.atStartOfDay(ZoneOffset.UTC).toInstant().toString());
        writeOff(b, 2, WriteOffReason.DAMAGED, staff, monthStart.atTime(9, 0).toInstant(ZoneOffset.UTC).toString());
        writeOff(a, 4, WriteOffReason.EXPIRED, staff, monthStart.minusDays(1).atTime(23, 59).toInstant(ZoneOffset.UTC).toString());
        writeOff(b, 1, WriteOffReason.EXPIRED, staff, monthStart.minusMonths(2).atTime(9, 0).toInstant(ZoneOffset.UTC).toString());
        flush();

        DashboardStockAlertsResponse.WrittenOff after =
            page("/api/admin/dashboard/stock-alerts", DashboardStockAlertsResponse.class).writtenOff();
        assertThat(after.units() - before.units()).isEqualTo(5);
        assertThat(after.entries() - before.entries()).isEqualTo(2);
        assertThat(after.bloodBanks()).isGreaterThanOrEqualTo(2);
        assertThat(after.lastMonthUnits() - before.lastMonthUnits()).isEqualTo(4);
    }

    /**
     * An expired batch is not stock (Business Rule 24): its units appear only in pastExpiryUnits,
     * never in totals or "expiring soon".
     */
    @Test
    void stockTotalsMoveByExactlyWhatWasAddedAndAnExpiredBatchIsExcludedAndReportedSeparately() throws Exception {
        StockReport before = stockReport();
        BloodBank bank = bank("Report Expiry Bank " + mark);
        stock(bank, BloodType.O_POSITIVE, 5, STOCK_TODAY.minusDays(1));        // already expired
        stock(bank, BloodType.A_POSITIVE, 14, STOCK_TODAY.plusDays(10));       // expiring soon
        stock(bank, BloodType.AB_NEGATIVE, 40, STOCK_TODAY.plusDays(100));     // fine
        flush();

        StockReport after = stockReport();

        // 14 + 40 usable; the 5 expired units are not stock.
        assertThat(after.totalUnits() - before.totalUnits()).isEqualTo(54);
        // Only the 14 usable units within 28 days; the expired 5 are not "expiring soon".
        assertThat(after.expiringSoonUnits() - before.expiringSoonUnits()).isEqualTo(14);
        assertThat(after.pastExpiryUnits() - before.pastExpiryUnits()).isEqualTo(5);
        assertThat(after.expiringSoonWindowDays()).isEqualTo(28);
        assertThat(units(after, "O+") - units(before, "O+")).isZero();
        assertThat(units(after, "A+") - units(before, "A+")).isEqualTo(14);
        assertThat(units(after, "AB-") - units(before, "AB-")).isEqualTo(40);
        assertThat(after.groups()).hasSize(8);
        // And the bank's own row counts the expired group as the zero it is: Critical.
        assertThat(bankSummary(after, bank)).isEqualTo(bank.getName() + " 54 7 0");
    }

    /** A batch expiring today is still stock (usable through its expiry date). */
    @Test
    void aBatchExpiringTodayIsStillCountedAsUsableStock() throws Exception {
        StockReport before = stockReport();
        BloodBank bank = bank("Report Today Bank " + mark);
        stock(bank, BloodType.O_NEGATIVE, 6, STOCK_TODAY);
        flush();

        StockReport after = stockReport();

        assertThat(after.totalUnits() - before.totalUnits()).isEqualTo(6);
        assertThat(after.expiringSoonUnits() - before.expiringSoonUnits()).isEqualTo(6);
        assertThat(after.pastExpiryUnits() - before.pastExpiryUnits()).isZero();
    }

    @Test
    void donorRegistrationsAreGroupedByUtcMonthAndLimitedToDonorsIn2026() throws Exception {
        List<MonthlyDonorRegistrationTotal> before = donorRegistrationTrend();
        user("January Trend Donor " + mark, Role.DONOR, Instant.parse("2026-01-31T23:59:59Z"));
        user("February Trend Donor " + mark, Role.DONOR, Instant.parse("2026-02-01T00:00:00Z"));
        user("December Trend Donor " + mark, Role.DONOR, Instant.parse("2026-12-01T00:00:00Z"));
        user("Next Year Trend Donor " + mark, Role.DONOR, Instant.parse("2027-01-01T00:00:00Z"));
        user("January Trend Administrator " + mark, Role.ADMIN, Instant.parse("2026-01-15T12:00:00Z"));
        flush();

        List<MonthlyDonorRegistrationTotal> after = donorRegistrationTrend();

        assertThat(after).extracting(MonthlyDonorRegistrationTotal::month)
            .containsExactly("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec");
        assertThat(monthTotal(after, "Jan") - monthTotal(before, "Jan")).isEqualTo(1);
        assertThat(monthTotal(after, "Feb") - monthTotal(before, "Feb")).isEqualTo(1);
        assertThat(monthTotal(after, "Dec") - monthTotal(before, "Dec")).isEqualTo(1);
    }

    // ---------- 2. requests ----------

    @Test
    void requestTotalsInARangeAreExactIncludingOneFilledByTwoBanks() throws Exception {
        BloodBank first = bank("Report Bank One " + mark);
        BloodBank second = bank("Report Bank Two " + mark);

        BloodRequest twoBanks = request(BloodType.O_POSITIVE, UrgencyLevel.EMERGENCY, RequestStatus.FULFILLED, "2001-03-10T09:00:00Z");
        contribution(twoBanks, first, 2);
        contribution(twoBanks, second, 2);
        BloodRequest oneBank = request(BloodType.A_POSITIVE, UrgencyLevel.URGENT, RequestStatus.FULFILLED, "2001-03-15T09:00:00Z");
        contribution(oneBank, first, 3);
        contribution(oneBank, first, 1);   // the same bank twice is still one bank
        request(BloodType.B_POSITIVE, UrgencyLevel.ROUTINE, RequestStatus.REJECTED, "2001-06-01T09:00:00Z");
        request(BloodType.O_POSITIVE, UrgencyLevel.ROUTINE, RequestStatus.PENDING, "2001-07-01T09:00:00Z");
        BloodRequest partial = request(BloodType.AB_NEGATIVE, UrgencyLevel.URGENT, RequestStatus.PARTIALLY_FULFILLED,
            "2001-12-31T23:30:00Z");                                       // last minutes of the last day: in
        contribution(partial, second, 1);
        contribution(partial, second, 2, Instant.parse("2002-01-01T00:00:00Z")); // contribution date: out
        request(BloodType.O_NEGATIVE, UrgencyLevel.EMERGENCY, RequestStatus.PENDING, "2002-01-01T00:00:00Z"); // out
        flush();

        RequestReport report = page("/api/admin/reports/summary/requests?from=2001-01-01&to=2001-12-31", RequestReport.class);

        assertThat(report.total()).isEqualTo(5);
        assertThat(report.byStatus()).containsExactly(
            new CountRow("PENDING", 1), new CountRow("PARTIALLY_FULFILLED", 1),
            new CountRow("FULFILLED", 2), new CountRow("REJECTED", 1), new CountRow("CANCELLED", 0));
        assertThat(report.decided()).isEqualTo(3);
        assertThat(report.fulfilmentRate()).isCloseTo(2.0 / 3.0, within(1e-9));
        assertThat(report.filledByMoreThanOneBank()).isEqualTo(1);
        assertThat(count(report.byBloodType(), "O+")).isEqualTo(4);
        assertThat(count(report.byBloodType(), "A+")).isEqualTo(4);
        assertThat(count(report.byBloodType(), "AB-")).isEqualTo(1);
        assertThat(count(report.byBloodType(), "B+")).isZero();
        assertThat(count(report.byBloodType(), "O-")).isZero();               // the 2002 request is outside
        assertThat(report.byBloodType()).hasSize(8);
        assertThat(report.byUrgency()).containsExactly(
            new CountRow("ROUTINE", 2), new CountRow("URGENT", 2), new CountRow("EMERGENCY", 1));
    }

    @Test
    void bankRequestReportGroupsOnlyItsOwnContributionUnitsByContributionDate() throws Exception {
        BloodBank first = bank("Report Contributing Bank One " + mark);
        BloodBank second = bank("Report Contributing Bank Two " + mark);
        BloodRequest inRange = request(BloodType.O_POSITIVE, UrgencyLevel.ROUTINE, RequestStatus.FULFILLED,
            "2001-03-10T09:00:00Z");
        contribution(inRange, first, 3, Instant.parse("2001-03-10T10:00:00Z"));
        contribution(inRange, second, 4, Instant.parse("2001-03-10T11:00:00Z"));
        BloodRequest outsideContributionDate = request(BloodType.O_POSITIVE, UrgencyLevel.ROUTINE,
            RequestStatus.PARTIALLY_FULFILLED, "2001-03-15T09:00:00Z");
        contribution(outsideContributionDate, first, 2, Instant.parse("2002-01-01T00:00:00Z"));

        User staff = user("Report Bank Staff " + mark, Role.BLOOD_BANK_STAFF);
        staff.setBloodBank(first);
        userRepository.save(staff);
        flush();

        MvcResult result = mockMvc.perform(get("/api/blood-banks/" + first.getId() + "/reports/summary/requests")
                .param("from", "2001-01-01").param("to", "2001-12-31")
                .header("Authorization", bearer(signIn(staff))))
            .andExpect(status().isOk())
            .andReturn();
        RequestReport report = objectMapper.readValue(result.getResponse().getContentAsString(), RequestReport.class);

        assertThat(report.total()).isEqualTo(2);
        assertThat(count(report.byBloodType(), "O+")).isEqualTo(3); // excludes other bank and out-of-range contribution
        assertThat(report.byBloodType()).hasSize(8);
    }

    @Test
    void aRangeWithNoRequestsHasNoFulfilmentRateRatherThanZeroOrNaN() throws Exception {
        mockMvc.perform(get("/api/admin/reports/summary/requests").param("from", "1990-01-01").param("to", "1990-12-31")
                .header("Authorization", bearer(adminToken)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.total").value(0))
            .andExpect(jsonPath("$.fulfilmentRate").doesNotExist());
    }

    // ---------- 3. donations ----------

    @Test
    void donationsPerMonthBankAndGroupAreExactAndEmptyMonthsAreZero() throws Exception {
        BloodBank first = bank("Report Donation Bank One " + mark);
        BloodBank second = bank("Report Donation Bank Two " + mark);
        Donor donor = donor("Report Donor " + mark, BloodType.O_POSITIVE, LocalDate.of(2001, 3, 5));
        donation(donor, first, LocalDate.of(2001, 1, 1), BloodType.O_POSITIVE);    // first day: in
        donation(donor, second, LocalDate.of(2001, 1, 20), BloodType.O_POSITIVE);
        donation(donor, first, LocalDate.of(2001, 3, 31), BloodType.A_POSITIVE);   // last day: in
        donation(donor, first, LocalDate.of(2001, 4, 1), BloodType.B_POSITIVE);    // the day after: out
        flush();

        DonationReport report = page("/api/admin/reports/summary/donations?from=2001-01-01&to=2001-03-31", DonationReport.class);

        assertThat(report.total()).isEqualTo(3);
        assertThat(report.byMonth()).extracting(m -> m.label() + "=" + m.count())
            .containsExactly("Jan 2001=2", "Feb 2001=0", "Mar 2001=1");
        assertThat(count(report.byBank(), first.getName())).isEqualTo(2);
        assertThat(count(report.byBank(), second.getName())).isEqualTo(1);
        assertThat(count(report.byBloodType(), "O+")).isEqualTo(2);
        assertThat(count(report.byBloodType(), "A+")).isEqualTo(1);
        assertThat(count(report.byBloodType(), "B+")).isZero();
    }

    // ---------- 4. donors ----------

    @Test
    void donorCountsMoveExactlyAtTheNinetyDayEdgeAndUnknownGroupIsCounted() throws Exception {
        DonorReport before = page("/api/admin/reports/summary/donors", DonorReport.class);
        donor("Never Donated " + mark, BloodType.A_POSITIVE, null);                 // eligible
        donor("Ninety One Days " + mark, BloodType.A_POSITIVE, TODAY.minusDays(91)); // eligible
        donor("Ninety Days " + mark, BloodType.B_NEGATIVE, TODAY.minusDays(90));     // recovery: day 90 is still in
        donor("Not Yet Typed " + mark, null, TODAY.minusDays(10));                   // recovery, group unknown
        flush();

        DonorReport after = page("/api/admin/reports/summary/donors", DonorReport.class);

        assertThat(after.total() - before.total()).isEqualTo(4);
        assertThat(after.eligible() - before.eligible()).isEqualTo(2);
        assertThat(after.inRecovery() - before.inRecovery()).isEqualTo(2);
        assertThat(count(after.byBloodType(), "A+") - count(before.byBloodType(), "A+")).isEqualTo(2);
        assertThat(count(after.byBloodType(), "Unknown") - count(before.byBloodType(), "Unknown")).isEqualTo(1);
        assertThat(after.eligible() + after.inRecovery()).isEqualTo(after.total());
    }

    @Test
    void theEligibleCountIsExactlyWhatIsEligibleToDonateSaysForEveryDonor() throws Exception {
        donor("Edge A " + mark, BloodType.O_POSITIVE, TODAY.minusDays(90));
        donor("Edge B " + mark, BloodType.O_POSITIVE, TODAY.minusDays(91));
        donor("Edge C " + mark, BloodType.O_POSITIVE, null);
        flush();

        DonorReport report = page("/api/admin/reports/summary/donors", DonorReport.class);

        // Loading every donor is fine in a test: it is the reference answer the
        // database count must match.
        long javaCount = donorRepository.findAll().stream().filter(Donor::isEligibleToDonate).count();
        assertThat(report.eligible()).isEqualTo(javaCount);
        assertThat(report.total()).isEqualTo(donorRepository.count());
    }

    // ---------- no personal data, anywhere ----------

    @Test
    void noSectionAndNoCsvCarriesADonorsNamePhoneOrEmail() throws Exception {
        Donor donor = donor("Private Person " + mark, BloodType.O_POSITIVE, LocalDate.of(2001, 2, 2));
        donation(donor, bank("Report Privacy Bank " + mark), LocalDate.of(2001, 2, 2), BloodType.O_POSITIVE);
        flush();
        List<String> secrets = List.of(donor.getUser().getFullName(), donor.getUser().getPhone(),
            donor.getUser().getEmail(), donor.getAddress());

        for (String path : List.of("stock", "requests?from=2001-01-01&to=2001-12-31",
                "donations?from=2001-01-01&to=2001-12-31", "donors")) {
            String json = raw("/api/admin/reports/summary/" + path);
            String csv = raw("/api/admin/reports/summary/" + path.replaceFirst("(\\?|$)", "/export$1"));
            for (String secret : secrets) {
                assertThat(json).as(path + " json").doesNotContain(secret);
                assertThat(csv).as(path + " csv").doesNotContain(secret);
            }
        }
    }

    // ---------- CSV ----------

    @Test
    void theCsvIsUtf8WithABomNamedForItsSectionAndRangeAndDefusesFormulas() throws Exception {
        bank("=HYPERLINK(\"http://evil\") " + mark);   // a bank name an administrator could type
        flush();

        MvcResult result = mockMvc.perform(get("/api/admin/reports/summary/stock/export").header("Authorization", bearer(adminToken)))
            .andExpect(status().isOk())
            .andExpect(header().string("Content-Type", "text/csv;charset=UTF-8"))
            .andExpect(header().string("Content-Disposition",
                "attachment; filename=\"bloodlink-report-stock-" + STOCK_TODAY + ".csv\""))
            .andReturn();
        byte[] body = result.getResponse().getContentAsByteArray();
        String text = new String(body, StandardCharsets.UTF_8);

        assertThat(body[0]).isEqualTo((byte) 0xEF);
        assertThat(body[1]).isEqualTo((byte) 0xBB);
        assertThat(body[2]).isEqualTo((byte) 0xBF);
        // Apostrophe-prefixed so a spreadsheet shows it as text, and quotes doubled.
        assertThat(text).contains("\"'=HYPERLINK(\"\"http://evil\"\") " + mark + "\"");
        assertThat(text).doesNotContain("\"=HYPERLINK");
        // The stock section says plainly that it counts usable stock, and that expired
        // units are reported apart from it (Business Rules 23 and 24).
        assertThat(text)
            .contains("\"Total usable units\"")
            .contains("\"Usable units expiring within 28 days\"")
            .contains("\"Expired units awaiting discard (not counted as stock)\"")
            .doesNotContain("including already expired");

        // Called from the frontend's own origin, the file name header must be readable
        // by the page (CORS-exposed), or every download gets a generic name.
        mockMvc.perform(get("/api/admin/reports/summary/requests/export").param("from", "2001-01-01").param("to", "2001-12-31")
                .header("Authorization", bearer(adminToken))
                .header("Origin", "http://localhost:5173"))
            .andExpect(status().isOk())
            .andExpect(header().string("Content-Disposition",
                "attachment; filename=\"bloodlink-report-requests-2001-01-01-to-2001-12-31.csv\""))
            .andExpect(header().string("Access-Control-Expose-Headers", containsString("Content-Disposition")));
    }

    // ---------- date range validation ----------

    @Test
    void aBackwardsRangeABadDateAndARangeOverFiveYearsAreEach400NamingTheField() throws Exception {
        expect400("/api/admin/reports/summary/requests?from=2026-06-01&to=2026-05-01", "from");
        expect400("/api/admin/reports/summary/donations?from=2026-13-01&to=2026-05-01", "from");
        expect400("/api/admin/reports/summary/donations?from=2026-01-01&to=not-a-date", "to");
        expect400("/api/admin/reports/summary/requests?from=2020-01-01&to=2025-01-02", "to");
        expect400("/api/admin/reports/summary/requests/export?from=2026-06-01&to=2026-05-01", "from");

        // Exactly five years is allowed; no dates at all means the last six months.
        mockMvc.perform(get("/api/admin/reports/summary/requests?from=2020-01-01&to=2025-01-01")
                .header("Authorization", bearer(adminToken)))
            .andExpect(status().isOk());
        RequestReport defaults = page("/api/admin/reports/summary/requests", RequestReport.class);
        assertThat(defaults.to()).isEqualTo(LocalDate.now(java.time.ZoneOffset.UTC));
        assertThat(defaults.from()).isEqualTo(java.time.YearMonth.from(defaults.to()).minusMonths(5).atDay(1));
    }

    // ---------- who may see it ----------

    @Test
    void donorHospitalAndBankStaffAreRefusedAndNoTokenIsUnauthenticated() throws Exception {
        List<String> paths = List.of("/api/admin/reports/summary/stock", "/api/admin/reports/summary/requests",
            "/api/admin/reports/summary/donations", "/api/admin/reports/summary/donors",
            "/api/admin/reports/summary/donors/export", "/api/admin/dashboard/stock",
            "/api/admin/dashboard/stock-alerts");
        for (Role role : List.of(Role.DONOR, Role.HOSPITAL_STAFF, Role.BLOOD_BANK_STAFF)) {
            String token = signIn(user("Not Admin", role));
            for (String path : paths) {
                mockMvc.perform(get(path).header("Authorization", bearer(token))).andExpect(status().isForbidden());
            }
        }
        for (String path : paths) {
            mockMvc.perform(get(path)).andExpect(status().isUnauthorized());
        }
    }

    @Test
    void hospitalReportSummarisesOnlyRequestsRaisedInRangeAndIncludesTheirLaterContributions() throws Exception {
        User staff = user("Hospital Report Staff", Role.HOSPITAL_STAFF);
        String token = signIn(staff);
        BloodBank contributingBank = bank("Hospital Report Bank " + mark);

        BloodRequest partlyFilled = reportRequest(BloodType.A_POSITIVE, UrgencyLevel.EMERGENCY,
            RequestStatus.PARTIALLY_FULFILLED, 5, "2001-04-02T12:00:00Z", staff.getHospital());
        BloodRequest fulfilled = reportRequest(BloodType.O_NEGATIVE, UrgencyLevel.ROUTINE,
            RequestStatus.FULFILLED, 3, "2001-04-12T12:00:00Z", staff.getHospital());
        reportRequest(BloodType.AB_POSITIVE, UrgencyLevel.URGENT,
            RequestStatus.REJECTED, 7, "2001-04-22T12:00:00Z", staff.getHospital());
        BloodRequest outsideRange = reportRequest(BloodType.A_POSITIVE, UrgencyLevel.EMERGENCY,
            RequestStatus.FULFILLED, 9, "2001-01-31T23:59:59Z", staff.getHospital());
        com.bloodlink.domain.Hospital anotherHospital = new com.bloodlink.domain.Hospital();
        anotherHospital.setName("Other Report Hospital " + mark);
        anotherHospital.setLocation("Makeni");
        anotherHospital.setContactPhone("076 000 000");
        anotherHospital = hospitalRepository.save(anotherHospital);
        reportRequest(BloodType.B_POSITIVE, UrgencyLevel.ROUTINE, RequestStatus.FULFILLED,
            11, "2001-04-25T12:00:00Z", anotherHospital);

        // The first request belongs to the selected cohort even though these units arrived after the selected dates.
        contribution(partlyFilled, contributingBank, 2, Instant.parse("2001-05-01T00:00:00Z"));
        contribution(fulfilled, contributingBank, 3, Instant.parse("2001-04-13T12:00:00Z"));
        contribution(outsideRange, contributingBank, 9, Instant.parse("2001-04-15T12:00:00Z"));
        // Filled a day after it was raised: the cohort's only fill time.
        fulfilled.close(RequestStatus.FULFILLED, Instant.parse("2001-04-13T12:00:00Z"));
        flush();

        mockMvc.perform(get("/api/hospital/reports/requests?from=2001-02-01&to=2001-04-30")
                .header("Authorization", bearer(token)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.from").value("2001-02-01"))
            .andExpect(jsonPath("$.to").value("2001-04-30"))
            .andExpect(jsonPath("$.totalRequests").value(3))
            .andExpect(jsonPath("$.unitsRequested").value(15))
            .andExpect(jsonPath("$.unitsReceived").value(5))
            .andExpect(jsonPath("$.openRequests").value(1))
            .andExpect(jsonPath("$.openEmergencies").value(1))
            .andExpect(jsonPath("$.byMonth.length()").value(3))
            .andExpect(jsonPath("$.byMonth[0].month").value("2001-02"))
            .andExpect(jsonPath("$.byMonth[0].requestCount").value(0))
            .andExpect(jsonPath("$.byMonth[2].requestCount").value(3))
            .andExpect(jsonPath("$.byMonth[2].unitsRequested").value(15))
            .andExpect(jsonPath("$.byBloodType.length()").value(8))
            .andExpect(jsonPath("$.byBloodType[0].bloodType").value("A+"))
            .andExpect(jsonPath("$.byBloodType[0].requestedUnits").value(5))
            .andExpect(jsonPath("$.byBloodType[0].receivedUnits").value(2))
            .andExpect(jsonPath("$.byBloodType[5].bloodType").value("O-"))
            .andExpect(jsonPath("$.byBloodType[5].receivedUnits").value(3))
            .andExpect(jsonPath("$.byStatus.length()").value(5))
            .andExpect(jsonPath("$.byStatus[1].label").value("PARTIALLY_FULFILLED"))
            .andExpect(jsonPath("$.byStatus[1].count").value(1))
            // The redesigned page's figures (December 2026): one fulfilled and one rejected, filled in 24 hours; the
            // April cohort received 5 units and one of its requests is fulfilled; by urgency, one each.
            .andExpect(jsonPath("$.fulfilmentRate").value(0.5))
            .andExpect(jsonPath("$.medianHoursToFill").value(24.0))
            .andExpect(jsonPath("$.byMonth[2].unitsReceived").value(5))
            .andExpect(jsonPath("$.byMonth[2].fulfilledCount").value(1))
            .andExpect(jsonPath("$.byMonth[0].unitsReceived").value(0))
            .andExpect(jsonPath("$.byUrgency.length()").value(3))
            .andExpect(jsonPath("$.byUrgency[0].urgency").value("ROUTINE"))
            .andExpect(jsonPath("$.byUrgency[0].fulfilled").value(1))
            .andExpect(jsonPath("$.byUrgency[0].medianHoursToFill").value(24.0))
            .andExpect(jsonPath("$.byUrgency[1].urgency").value("URGENT"))
            .andExpect(jsonPath("$.byUrgency[1].rejected").value(1))
            .andExpect(jsonPath("$.byUrgency[1].fulfilmentRate").value(0.0))
            .andExpect(jsonPath("$.byUrgency[2].urgency").value("EMERGENCY"))
            .andExpect(jsonPath("$.byUrgency[2].raised").value(1))
            .andExpect(jsonPath("$.byUrgency[2].fulfilmentRate").doesNotExist())
            // Only the cohort's units count for the bank: the 9 units to the request outside the range do not.
            .andExpect(jsonPath("$.unitsByBank[?(@.label == 'Hospital Report Bank " + mark + "')].count").value(5))
            .andExpect(jsonPath("$.patientReference").doesNotExist());

        mockMvc.perform(get("/api/hospital/reports/requests?from=2001-05-01&to=2001-04-30")
                .header("Authorization", bearer(token)))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors.from").exists());
    }

    @Test
    void onlyHospitalStaffCanReadTheHospitalReport() throws Exception {
        String path = "/api/hospital/reports/requests";
        for (Role role : List.of(Role.ADMIN, Role.DONOR, Role.BLOOD_BANK_STAFF)) {
            mockMvc.perform(get(path).header("Authorization", bearer(signIn(user("Not Hospital Staff", role)))))
                .andExpect(status().isForbidden());
        }
        mockMvc.perform(get(path)).andExpect(status().isUnauthorized());
    }

    // ---------- seed helpers ----------

    // ---------- 5. the deeper figures (step 2 of the Reports redesign) ----------

    /** Seven requests with known answers, in 2001 (nothing else in the test database is dated then). */
    private record InsightData(BloodBank first, BloodBank second, com.bloodlink.domain.Hospital hospitalOne,
                               com.bloodlink.domain.Hospital hospitalTwo) {}

    private InsightData insightRequests() {
        BloodBank first = bank("Insight Bank One " + mark);
        BloodBank second = bank("Insight Bank Two " + mark);
        List<com.bloodlink.domain.Hospital> hospitals = hospitalRepository.findAllByOrderByNameAsc();
        com.bloodlink.domain.Hospital one = hospitals.get(0);
        com.bloodlink.domain.Hospital two = hospitals.get(1);

        // Filled in 2 hours, by two banks.
        BloodRequest a = reportRequest(BloodType.O_POSITIVE, UrgencyLevel.EMERGENCY, RequestStatus.PENDING, 4, "2001-03-10T09:00:00Z", one);
        contribution(a, first, 3, Instant.parse("2001-03-10T10:00:00Z"));
        contribution(a, second, 1, Instant.parse("2001-03-10T11:00:00Z"));
        a.close(RequestStatus.FULFILLED, Instant.parse("2001-03-10T11:00:00Z"));
        // Filled in 6 hours.
        BloodRequest b = reportRequest(BloodType.O_POSITIVE, UrgencyLevel.EMERGENCY, RequestStatus.PENDING, 4, "2001-03-12T00:00:00Z", one);
        contribution(b, first, 4, Instant.parse("2001-03-12T06:00:00Z"));
        b.close(RequestStatus.FULFILLED, Instant.parse("2001-03-12T06:00:00Z"));
        // Filled in 744 hours (31 days), in May.
        BloodRequest c = reportRequest(BloodType.A_POSITIVE, UrgencyLevel.ROUTINE, RequestStatus.PENDING, 4, "2001-04-01T00:00:00Z", one);
        contribution(c, second, 4, Instant.parse("2001-05-02T00:00:00Z"));
        c.close(RequestStatus.FULFILLED, Instant.parse("2001-05-02T00:00:00Z"));
        // Rejected.
        BloodRequest d = reportRequest(BloodType.B_POSITIVE, UrgencyLevel.URGENT, RequestStatus.PENDING, 2, "2001-04-10T00:00:00Z", two);
        d.close(RequestStatus.REJECTED, Instant.parse("2001-04-11T00:00:00Z"));
        // Cancelled after 2 units: its units are left out of demand.
        BloodRequest e = reportRequest(BloodType.O_POSITIVE, UrgencyLevel.ROUTINE, RequestStatus.PARTIALLY_FULFILLED, 5, "2001-06-01T00:00:00Z", two);
        contribution(e, first, 2, Instant.parse("2001-06-01T01:00:00Z"));
        e.cancel(com.bloodlink.domain.enums.RequestCancellationReason.NO_LONGER_NEEDED, null,
            user("Insight Ward Staff " + mark, Role.HOSPITAL_STAFF), Instant.parse("2001-06-02T00:00:00Z"));
        // Still open.
        reportRequest(BloodType.O_POSITIVE, UrgencyLevel.URGENT, RequestStatus.PENDING, 3, "2001-07-01T00:00:00Z", two);
        // Outside the range.
        BloodRequest g = reportRequest(BloodType.O_POSITIVE, UrgencyLevel.EMERGENCY, RequestStatus.PENDING, 1, "2002-01-01T00:00:00Z", one);
        contribution(g, first, 1, Instant.parse("2002-01-01T01:00:00Z"));
        g.close(RequestStatus.FULFILLED, Instant.parse("2002-01-01T01:00:00Z"));
        flush();
        return new InsightData(first, second, one, two);
    }

    @Test
    void requestInsightsGiveFillTimesUrgencyMonthsDemandHospitalsAndBankShares() throws Exception {
        InsightData data = insightRequests();

        RequestReport report = page("/api/admin/reports/summary/requests?from=2001-01-01&to=2001-12-31", RequestReport.class);

        // Filled in 2, 6 and 744 hours: the median is 6.
        assertThat(report.medianHoursToFill()).isEqualTo(6.0);
        assertThat(report.urgency()).containsExactly(
            new UrgencyRow("ROUTINE", 2, 1, 0, 1.0, 744.0),
            new UrgencyRow("URGENT", 2, 0, 1, 0.0, null),
            new UrgencyRow("EMERGENCY", 2, 2, 0, 1.0, 4.0));
        assertThat(report.byMonth()).hasSize(12);
        assertThat(report.byMonth()).filteredOn(m -> m.raised() > 0 || m.fulfilled() > 0).containsExactly(
            new RequestMonthRow("2001-03", "Mar 2001", 2, 2),
            new RequestMonthRow("2001-04", "Apr 2001", 2, 0),
            new RequestMonthRow("2001-05", "May 2001", 0, 1),
            new RequestMonthRow("2001-06", "Jun 2001", 1, 0),
            new RequestMonthRow("2001-07", "Jul 2001", 1, 0));
        // O+: 4 + 4 + 3 asked for (the cancelled 5 left out), 3 + 1 + 4 received.
        assertThat(report.demandByBloodType()).hasSize(8).contains(
            new DemandRow("O+", 11, 8), new DemandRow("A+", 4, 4), new DemandRow("B+", 2, 0), new DemandRow("O-", 0, 0));
        assertThat(report.byHospital()).contains(
            new HospitalRow(data.hospitalOne().getName(), 3, 3, 0, 12, 12),
            new HospitalRow(data.hospitalTwo().getName(), 3, 0, 1, 5, 0));
        // Units given in 2001: the first bank 3 + 4 + 2, the second 1 + 4; every bank listed.
        assertThat(count(report.unitsByBank(), data.first().getName())).isEqualTo(9);
        assertThat(count(report.unitsByBank(), data.second().getName())).isEqualTo(5);
        assertThat(report.unitsByBank()).hasSize(bloodBankRepository.findAllByOrderByNameAsc().size());
    }

    @Test
    void aBanksRequestInsightsCoverOnlyTheRequestsItContributedTo() throws Exception {
        InsightData data = insightRequests();
        User staff = user("Insight Bank Staff " + mark, Role.BLOOD_BANK_STAFF);
        staff.setBloodBank(data.first());
        userRepository.save(staff);
        flush();

        MvcResult result = mockMvc.perform(get("/api/blood-banks/" + data.first().getId() + "/reports/summary/requests")
                .param("from", "2001-01-01").param("to", "2001-12-31")
                .header("Authorization", bearer(signIn(staff))))
            .andExpect(status().isOk())
            .andReturn();
        RequestReport report = objectMapper.readValue(result.getResponse().getContentAsString(), RequestReport.class);

        // The first bank gave to a, b and the cancelled e: filled in 2 and 6 hours.
        assertThat(report.medianHoursToFill()).isEqualTo(4.0);
        assertThat(report.urgency()).extracting(UrgencyRow::raised).containsExactly(1L, 0L, 2L);
        assertThat(report.demandByBloodType()).contains(new DemandRow("O+", 8, 8), new DemandRow("A+", 0, 0));
        assertThat(report.unitsByBank()).isNull();
    }

    @Test
    void donationInsightsCountFirstTimeDonorsAndAppealsCitywideAndForOneBank() throws Exception {
        BloodBank first = bank("Insight Donation Bank One " + mark);
        BloodBank second = bank("Insight Donation Bank Two " + mark);
        Donor x = donor("Insight Donor X " + mark, BloodType.O_POSITIVE, null);
        Donor y = donor("Insight Donor Y " + mark, BloodType.O_POSITIVE, null);
        Donor z = donor("Insight Donor Z " + mark, BloodType.A_NEGATIVE, null);
        donation(x, first, LocalDate.of(2000, 12, 1), BloodType.O_POSITIVE);    // before the range
        donation(x, first, LocalDate.of(2001, 2, 1), BloodType.O_POSITIVE);     // repeat
        donation(y, second, LocalDate.of(2001, 2, 10), BloodType.O_POSITIVE);   // first time
        donation(y, first, LocalDate.of(2001, 5, 10), BloodType.O_POSITIVE);    // repeat, at another bank
        donation(z, first, LocalDate.of(2001, 3, 5), BloodType.A_NEGATIVE);     // first time

        // Three appeals: two from the first bank for O+ (rows milliseconds apart, then six hours later), one from the
        // second bank for A-. Two donors said they could donate.
        appeal(first, BloodType.O_POSITIVE, "2001-03-01T10:00:00.000Z", x.getUser(), true);
        appeal(first, BloodType.O_POSITIVE, "2001-03-01T10:00:00.010Z", y.getUser(), false);
        appeal(first, BloodType.O_POSITIVE, "2001-03-01T10:00:00.020Z", z.getUser(), false);
        appeal(first, BloodType.O_POSITIVE, "2001-03-01T16:00:00.000Z", x.getUser(), false);
        appeal(first, BloodType.O_POSITIVE, "2001-03-01T16:00:00.005Z", y.getUser(), false);
        appeal(second, BloodType.A_NEGATIVE, "2001-04-01T09:00:00.000Z", z.getUser(), true);
        appeal(second, BloodType.A_NEGATIVE, "2002-01-01T09:00:00.000Z", z.getUser(), true);   // outside
        flush();

        DonationReport city = page("/api/admin/reports/summary/donations?from=2001-01-01&to=2001-12-31", DonationReport.class);
        assertThat(city.total()).isEqualTo(4);
        assertThat(city.firstTimeDonations()).isEqualTo(2);
        assertThat(city.uniqueDonors()).isEqualTo(3);
        assertThat(city.firstTimeByMonth()).hasSize(12).filteredOn(m -> m.count() > 0)
            .extracting(m -> m.label() + " " + m.count()).containsExactly("Feb 2001 1", "Mar 2001 1");
        assertThat(city.appeals().appealsSent()).isEqualTo(3);
        assertThat(city.appeals().donorsReached()).isEqualTo(6);
        assertThat(city.appeals().donorsAccepted()).isEqualTo(2);
        assertThat(city.appeals().byBloodType()).hasSize(8).contains(
            new AppealGroupRow("O+", 2, 5, 1), new AppealGroupRow("A-", 1, 1, 1), new AppealGroupRow("B+", 0, 0, 0));

        User staff = user("Insight Donation Staff " + mark, Role.BLOOD_BANK_STAFF);
        staff.setBloodBank(first);
        userRepository.save(staff);
        flush();
        MvcResult result = mockMvc.perform(get("/api/blood-banks/" + first.getId() + "/reports/summary/donations")
                .param("from", "2001-01-01").param("to", "2001-12-31")
                .header("Authorization", bearer(signIn(staff))))
            .andExpect(status().isOk())
            .andReturn();
        DonationReport bank = objectMapper.readValue(result.getResponse().getContentAsString(), DonationReport.class);
        // At the first bank: X's repeat, Y's repeat (her first was elsewhere) and Z's first.
        assertThat(bank.total()).isEqualTo(3);
        assertThat(bank.firstTimeDonations()).isEqualTo(1);
        assertThat(bank.uniqueDonors()).isEqualTo(3);
        assertThat(bank.appeals().appealsSent()).isEqualTo(2);
        assertThat(bank.appeals().donorsReached()).isEqualTo(5);
        assertThat(bank.appeals().donorsAccepted()).isEqualTo(1);
    }

    @Test
    void writeOffsAreCountedByReasonGroupBankAndMonthAndABankSeesOnlyItsOwn() throws Exception {
        BloodBank first = bank("Insight Waste Bank One " + mark);
        BloodBank second = bank("Insight Waste Bank Two " + mark);
        User staff = user("Insight Waste Staff " + mark, Role.BLOOD_BANK_STAFF);
        staff.setBloodBank(first);
        userRepository.save(staff);
        BloodInventoryBatch oPositive = stock(first, BloodType.O_POSITIVE, 10, STOCK_TODAY.plusDays(30));
        BloodInventoryBatch aPositive = stock(second, BloodType.A_POSITIVE, 10, STOCK_TODAY.plusDays(30));
        writeOff(oPositive, 3, WriteOffReason.EXPIRED, staff, "2001-02-01T09:00:00Z");
        writeOff(oPositive, 2, WriteOffReason.DAMAGED, staff, "2001-02-15T09:00:00Z");
        writeOff(aPositive, 4, WriteOffReason.FAILED_TESTING, staff, "2001-03-01T09:00:00Z");
        writeOff(oPositive, 1, WriteOffReason.EXPIRED, staff, "2002-01-01T00:00:00Z");   // outside
        flush();

        WriteOffReport city = page("/api/admin/reports/summary/write-offs?from=2001-01-01&to=2001-12-31", WriteOffReport.class);
        assertThat(city.totalUnits()).isEqualTo(9);
        assertThat(city.entries()).isEqualTo(3);
        assertThat(city.byReason()).containsExactly(
            new WriteOffReasonRow("EXPIRED", "Expired", 3, 1),
            new WriteOffReasonRow("DAMAGED", "Damaged", 2, 1),
            new WriteOffReasonRow("FAILED_TESTING", "Failed testing", 4, 1),
            new WriteOffReasonRow("DATA_ENTRY_ERROR", "Data entry error", 0, 0),
            new WriteOffReasonRow("OTHER", "Other", 0, 0));
        assertThat(city.byBloodType()).hasSize(8).contains(new CountRow("O+", 5), new CountRow("A+", 4), new CountRow("B+", 0));
        assertThat(count(city.byBank(), first.getName())).isEqualTo(5);
        assertThat(count(city.byBank(), second.getName())).isEqualTo(4);
        assertThat(city.byMonth()).hasSize(12).filteredOn(m -> m.count() > 0)
            .extracting(m -> m.label() + " " + m.count()).containsExactly("Feb 2001 5", "Mar 2001 4");
        assertThat(raw("/api/admin/reports/summary/write-offs/export?from=2001-01-01&to=2001-12-31"))
            .contains("\"Units written off\",9\r\n").contains("\"Failed testing\",4,1\r\n");

        String staffToken = signIn(staff);
        MvcResult result = mockMvc.perform(get("/api/blood-banks/" + first.getId() + "/reports/summary/write-offs")
                .param("from", "2001-01-01").param("to", "2001-12-31")
                .header("Authorization", bearer(staffToken)))
            .andExpect(status().isOk())
            .andReturn();
        WriteOffReport own = objectMapper.readValue(result.getResponse().getContentAsString(), WriteOffReport.class);
        assertThat(own.totalUnits()).isEqualTo(5);
        assertThat(own.byBank()).containsExactly(new CountRow(first.getName(), 5));

        // Another bank's figures, and the citywide ones, are refused.
        mockMvc.perform(get("/api/blood-banks/" + second.getId() + "/reports/summary/write-offs")
                .header("Authorization", bearer(staffToken)))
            .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/admin/reports/summary/write-offs").header("Authorization", bearer(staffToken)))
            .andExpect(status().isForbidden());
    }

    @Test
    void eligibleDonorsPerGroupAddUpToTheEligibleTotal() throws Exception {
        donor("Insight Eligible " + mark, BloodType.B_NEGATIVE, null);
        donor("Insight Recovering " + mark, BloodType.B_NEGATIVE, TODAY.minusDays(10));
        flush();

        DonorReport report = page("/api/admin/reports/summary/donors", DonorReport.class);

        assertThat(report.eligibleByBloodType()).hasSize(9);
        assertThat(report.eligibleByBloodType().stream().mapToLong(CountRow::count).sum()).isEqualTo(report.eligible());
        for (int i = 0; i < 9; i++) {
            assertThat(report.eligibleByBloodType().get(i).label()).isEqualTo(report.byBloodType().get(i).label());
            assertThat(report.eligibleByBloodType().get(i).count()).isLessThanOrEqualTo(report.byBloodType().get(i).count());
        }
    }

    private void appeal(BloodBank bank, BloodType type, String createdAt, User recipient, boolean accepted) {
        Notification notification = new Notification();
        notification.setRecipient(recipient);
        notification.setSourceBloodBank(bank);
        notification.setBloodType(type);
        notification.setType(NotificationType.DONATION_APPEAL);
        notification.setMessage(bank.getName() + " needs " + type.getLabel() + " donors.");
        notification.setAccepted(accepted);
        notification.setCreatedAt(Instant.parse(createdAt));
        notificationRepository.save(notification);
    }

    private void writeOff(BloodInventoryBatch batch, int units, WriteOffReason reason, User by, String at) {
        batch.deductUnits(units);
        batchWriteOffRepository.save(BatchWriteOff.record(batch, units, reason, null, by, Instant.parse(at)));
    }

    private BloodBank bank(String name) {
        BloodBank bank = new BloodBank();
        bank.setName(name);
        bank.setLocation("Makeni");
        bank.setContactPhone("076 000 000");
        return bloodBankRepository.save(bank);
    }

    /** One batch of stock: since Business Rule 24 a bank's stock is its batches. */
    private BloodInventoryBatch stock(BloodBank bank, BloodType type, int units, LocalDate expiry) {
        return batchRepository.save(BloodInventoryBatch.manual(bank, type, units, expiry));
    }

    private BloodRequest request(BloodType type, UrgencyLevel urgency, RequestStatus status, String createdAt) {
        BloodRequest request = new BloodRequest();
        request.setHospital(hospitalRepository.findAllByOrderByNameAsc().get(0));
        request.setBloodType(type);
        request.setUnitsRequested(4);
        request.setUrgencyLevel(urgency);
        request.setStatus(status);
        request.setCreatedAt(Instant.parse(createdAt));
        return requestRepository.save(request);
    }

    private BloodRequest reportRequest(BloodType type, UrgencyLevel urgency, RequestStatus status,
                                       int units, String createdAt, com.bloodlink.domain.Hospital hospital) {
        BloodRequest request = new BloodRequest();
        request.setHospital(hospital);
        request.setBloodType(type);
        request.setUnitsRequested(units);
        request.setUrgencyLevel(urgency);
        request.setStatus(status);
        request.setCreatedAt(Instant.parse(createdAt));
        return requestRepository.save(request);
    }

    private void contribution(BloodRequest request, BloodBank bank, int units) {
        contribution(request, bank, units, request.getCreatedAt());
    }

    private void contribution(BloodRequest request, BloodBank bank, int units, Instant contributedAt) {
        BloodRequestContribution contribution = new BloodRequestContribution();
        contribution.setBloodRequest(request);
        contribution.setBloodBank(bank);
        contribution.setUnitsContributed(units);
        contribution.setContributedAt(contributedAt);
        contributionRepository.save(contribution);
    }

    private Donor donor(String name, BloodType type, LocalDate lastDonation) {
        User user = user(name, Role.DONOR);
        Donor donor = new Donor();
        donor.setUser(user);
        donor.setBloodType(type);
        donor.setDateOfBirth(LocalDate.of(1990, 1, 1));
        donor.setGender(Gender.FEMALE);
        donor.setLastDonationDate(lastDonation);
        donor.setAddress("Private Street " + mark);
        return donorRepository.save(donor);
    }

    private void donation(Donor donor, BloodBank bank, LocalDate date, BloodType type) {
        Donation donation = new Donation();
        donation.setDonor(donor);
        donation.setBloodBank(bank);
        donation.setDonationDate(date);
        donation.setUnitsDonated(1);
        donation.setBloodType(type);
        donationRepository.save(donation);
    }

    private User user(String name, Role role) {
        return user(name, role, Instant.now());
    }

    private User user(String name, Role role, Instant createdAt) {
        User user = new User();
        user.setFullName(name);
        user.setEmail("reports.it." + UUID.randomUUID() + "@example.com");
        user.setPhone(PhoneNumber.normalize(uniqueLocalPhone()));
        user.setPasswordHash(passwordEncoder.encode(PASSWORD));
        user.setRole(role);
        user.setCreatedAt(createdAt);
        if (role == Role.BLOOD_BANK_STAFF) user.setBloodBank(bloodBankRepository.findAllByOrderByNameAsc().get(0));
        if (role == Role.HOSPITAL_STAFF) user.setHospital(hospitalRepository.findAllByOrderByNameAsc().get(0));
        return userRepository.save(user);
    }

    private void flush() {
        entityManager.flush();
    }

    // ---------- reading helpers ----------

    private StockReport stockReport() throws Exception {
        return page("/api/admin/reports/summary/stock", StockReport.class);
    }

    private DashboardStockResponse dashboardStock() throws Exception {
        return page("/api/admin/dashboard/stock", DashboardStockResponse.class);
    }

    private List<MonthlyDonorRegistrationTotal> donorRegistrationTrend() throws Exception {
        return Arrays.asList(objectMapper.readValue(raw("/api/admin/reports/donor-registrations"),
            MonthlyDonorRegistrationTotal[].class));
    }

    private <T> T page(String path, Class<T> type) throws Exception {
        return objectMapper.readValue(raw(path), type);
    }

    private String raw(String path) throws Exception {
        MvcResult result = mockMvc.perform(get(path).header("Authorization", bearer(adminToken)))
            .andExpect(status().isOk())
            .andReturn();
        return new String(result.getResponse().getContentAsByteArray(), StandardCharsets.UTF_8);
    }

    private void expect400(String path, String field) throws Exception {
        mockMvc.perform(get(path).header("Authorization", bearer(adminToken)))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors." + field).exists());
    }

    /** A bank row's name and three figures, "Name total critical low", leaving its eight groups to other checks. */
    private static String bankSummary(StockReport report, BloodBank bank) {
        StockBankRow row = bankRow(report, bank);
        return row.bankName() + " " + row.totalUnits() + " " + row.criticalGroups() + " " + row.lowGroups();
    }

    private static StockBankRow bankRow(StockReport report, BloodBank bank) {
        return report.banks().stream().filter(row -> row.bankName().equals(bank.getName())).findFirst().orElseThrow();
    }

    private static long units(StockReport report, String group) {
        return report.groups().stream().filter(row -> row.bloodType().equals(group)).findFirst().orElseThrow().units();
    }

    private static long count(List<CountRow> rows, String label) {
        return rows.stream().filter(row -> row.label().equals(label)).findFirst().orElseThrow().count();
    }

    private static long monthTotal(List<MonthlyDonorRegistrationTotal> trend, String month) {
        return trend.stream().filter(row -> row.month().equals(month)).findFirst().orElseThrow().totalDonors();
    }

    private String signIn(User user) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(new LoginRequest(user.getPhone(), PASSWORD))))
            .andExpect(status().isOk())
            .andReturn();
        return objectMapper.readValue(result.getResponse().getContentAsString(), AuthResponse.class).token();
    }

    private static String bearer(String token) {
        return "Bearer " + token;
    }

    /** Distinct local-format numbers within a run — see AdminAccountCreationIT. */
    private String uniqueLocalPhone() {
        long value = (PHONE_RUN_BASE + PHONE_SEQUENCE.incrementAndGet()) % 1_000_000L;
        return "077" + String.format("%06d", value);
    }

    private static final long PHONE_RUN_BASE = System.nanoTime() % 1_000_000L;
    private static final AtomicInteger PHONE_SEQUENCE = new AtomicInteger();
}
