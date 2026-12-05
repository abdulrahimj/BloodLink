package com.bloodlink.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import com.bloodlink.admin.dto.MonthlyDonationTotal;
import com.bloodlink.admin.dto.MonthlyDonorRegistrationTotal;
import com.bloodlink.admin.dto.RequestOutcomeResponse;
import com.bloodlink.admin.dto.UserCountsResponse;
import com.bloodlink.domain.enums.RequestStatus;
import com.bloodlink.domain.enums.Role;
import com.bloodlink.repository.BloodRequestRepository;
import com.bloodlink.repository.BloodRequestRepository.StatusCount;
import com.bloodlink.repository.DonationRepository;
import com.bloodlink.repository.DonationRepository.MonthlyDonationCount;
import com.bloodlink.repository.UserRepository;
import com.bloodlink.repository.UserRepository.MonthlyDonorRegistrationCount;

/**
 * Both reports must list every month or status, at zero when empty,
 * since missing and empty rows mean different things to a chart.
 */
@ExtendWith(MockitoExtension.class)
class AdminReportServiceTest {

    @Mock private DonationRepository donationRepository;
    @Mock private BloodRequestRepository bloodRequestRepository;
    @Mock private UserRepository userRepository;

    private AdminReportService service;

    @BeforeEach
    void setUp() {
        service = new AdminReportService(donationRepository, bloodRequestRepository, userRepository);
    }

    private record FakeRoleCount(Role role, long total) implements UserRepository.RoleCount {
        @Override public Role getRole() { return role; }
        @Override public long getTotal() { return total; }
    }

    @Test
    void userCountsAddUpPerRoleAndZeroFillARoleWithNoAccounts() {
        // No hospital staff at all: reported as 0, not missing.
        when(userRepository.countGroupedByRole()).thenReturn(List.of(
            new FakeRoleCount(Role.DONOR, 58), new FakeRoleCount(Role.BLOOD_BANK_STAFF, 4),
            new FakeRoleCount(Role.ADMIN, 1)));

        UserCountsResponse counts = service.userCounts();

        assertThat(counts.donors()).isEqualTo(58);
        assertThat(counts.bloodBankStaff()).isEqualTo(4);
        assertThat(counts.admins()).isEqualTo(1);
        assertThat(counts.hospitalStaff()).isZero();
        assertThat(counts.total()).isEqualTo(63);
    }

    /** A plain record rather than a Mockito mock, since the projection is pure data. */
    private record FakeMonthlyDonationCount(LocalDate bucket, long total) implements MonthlyDonationCount {
        @Override public LocalDate getBucket() { return bucket; }
        @Override public long getTotal() { return total; }
    }

    private record FakeMonthlyDonorRegistrationCount(LocalDate bucket, long total)
        implements MonthlyDonorRegistrationCount {
        @Override public LocalDate getBucket() { return bucket; }
        @Override public long getTotal() { return total; }
    }

    private record FakeStatusCount(RequestStatus status, long total) implements StatusCount {
        @Override public RequestStatus getStatus() { return status; }
        @Override public long getTotal() { return total; }
    }

    private static MonthlyDonationCount row(LocalDate bucket, long total) {
        return new FakeMonthlyDonationCount(bucket, total);
    }

    private static MonthlyDonorRegistrationCount registrationRow(LocalDate bucket, long total) {
        return new FakeMonthlyDonorRegistrationCount(bucket, total);
    }

    private static StatusCount statusRow(RequestStatus status, long total) {
        return new FakeStatusCount(status, total);
    }

    // ---------- donation trends ----------

    @Test
    void totalDonationCountIncludesAllRecordedDonations() {
        when(donationRepository.count()).thenReturn(1160L);

        assertThat(service.totalDonationCount()).isEqualTo(1160L);
        verify(donationRepository).count();
    }

    @Test
    void allMonthsOf2026AppearEvenWithNoDonationsAtAll() {
        when(donationRepository.countMonthlyBetween(any(), any())).thenReturn(List.of());

        List<MonthlyDonationTotal> trend = service.donationTrends();

        assertThat(trend).extracting(MonthlyDonationTotal::month)
            .containsExactly("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec");
        assertThat(trend).allSatisfy(month -> assertThat(month.totalDonations()).isZero());
        verify(donationRepository).countMonthlyBetween(LocalDate.of(2026, 1, 1), LocalDate.of(2026, 12, 31));
    }

    @Test
    void monthlyCountsLandAgainstTheirCalendarMonthsAndOtherMonthsStayZero() {
        when(donationRepository.countMonthlyBetween(any(), any())).thenReturn(List.of(
            row(LocalDate.of(2026, 1, 1), 17),
            row(LocalDate.of(2026, 6, 1), 9),
            row(LocalDate.of(2026, 12, 1), 24)));

        List<MonthlyDonationTotal> trend = service.donationTrends();

        assertThat(trend).hasSize(12);
        assertThat(trend).extracting(MonthlyDonationTotal::totalDonations)
            .containsExactly(17L, 0L, 0L, 0L, 0L, 9L, 0L, 0L, 0L, 0L, 0L, 24L);
        assertThat(trend.stream().mapToLong(MonthlyDonationTotal::totalDonations).sum()).isEqualTo(50);
    }

    // ---------- donor registration trends ----------

    @Test
    void allMonthsOf2026AppearEvenWithNoDonorRegistrations() {
        when(userRepository.countMonthlyDonorRegistrationsBetween(any(), any())).thenReturn(List.of());

        List<MonthlyDonorRegistrationTotal> trend = service.donorRegistrationTrends();

        assertThat(trend).extracting(MonthlyDonorRegistrationTotal::month)
            .containsExactly("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec");
        assertThat(trend).allSatisfy(month -> assertThat(month.totalDonors()).isZero());
        verify(userRepository).countMonthlyDonorRegistrationsBetween(
            Instant.parse("2026-01-01T00:00:00Z"), Instant.parse("2027-01-01T00:00:00Z"));
    }

    @Test
    void donorRegistrationCountsAreGroupedByMonthAndOtherMonthsStayZero() {
        when(userRepository.countMonthlyDonorRegistrationsBetween(any(), any())).thenReturn(List.of(
            registrationRow(LocalDate.of(2026, 1, 1), 93),
            registrationRow(LocalDate.of(2026, 11, 1), 72),
            registrationRow(LocalDate.of(2026, 12, 1), 210)));

        List<MonthlyDonorRegistrationTotal> trend = service.donorRegistrationTrends();

        assertThat(trend).hasSize(12);
        assertThat(trend).extracting(MonthlyDonorRegistrationTotal::totalDonors)
            .containsExactly(93L, 0L, 0L, 0L, 0L, 0L, 0L, 0L, 0L, 0L, 72L, 210L);
    }

    // ---------- request outcomes ----------

    @Test
    void everyStatusIsZeroWhenNoRequestHasEverBeenRaised() {
        when(bloodRequestRepository.countGroupedByStatus()).thenReturn(List.of());

        RequestOutcomeResponse outcomes = service.requestOutcomes();

        assertThat(outcomes).isEqualTo(new RequestOutcomeResponse(0, 0, 0, 0, 0, 0));
    }

    @Test
    void aStatusNoRequestHasReachedYetIsZeroNotAbsent() {
        // Nothing has ever been rejected on this deployment — REJECTED must still
        // read as zero, not disappear from the response.
        when(bloodRequestRepository.countGroupedByStatus()).thenReturn(List.of(
            statusRow(RequestStatus.PENDING, 3),
            statusRow(RequestStatus.PARTIALLY_FULFILLED, 2),
            statusRow(RequestStatus.FULFILLED, 9)
        ));

        RequestOutcomeResponse outcomes = service.requestOutcomes();

        assertThat(outcomes.pending()).isEqualTo(3);
        assertThat(outcomes.partiallyFulfilled()).isEqualTo(2);
        assertThat(outcomes.fulfilled()).isEqualTo(9);
        assertThat(outcomes.rejected()).isZero();
        assertThat(outcomes.total()).isEqualTo(14);
    }

    @Test
    void theTotalIsTheSumOfAllFourStatuses() {
        when(bloodRequestRepository.countGroupedByStatus()).thenReturn(List.of(
            statusRow(RequestStatus.PENDING, 1),
            statusRow(RequestStatus.PARTIALLY_FULFILLED, 2),
            statusRow(RequestStatus.FULFILLED, 3),
            statusRow(RequestStatus.REJECTED, 4)
        ));

        assertThat(service.requestOutcomes().total()).isEqualTo(10);
    }
}
