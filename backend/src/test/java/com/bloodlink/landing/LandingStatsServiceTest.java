package com.bloodlink.landing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import com.bloodlink.admin.dto.DashboardStockResponse;
import com.bloodlink.admin.report.ReportSummaryService;
import com.bloodlink.domain.enums.RequestStatus;
import com.bloodlink.repository.BloodRequestRepository;
import com.bloodlink.repository.DonorRepository;

/** Business Rule 48: the landing page's figures, and the five minutes they are kept for before being counted again. */
@ExtendWith(MockitoExtension.class)
class LandingStatsServiceTest {

    @Mock private DonorRepository donorRepository;
    @Mock private BloodRequestRepository requestRepository;
    @Mock private ReportSummaryService reportSummaryService;

    /** A clock the test moves by hand. */
    private static final class MovableClock extends Clock {
        private Instant now = Instant.parse("2026-12-15T10:00:00Z");
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
        void advance(Duration by) { now = now.plus(by); }
    }

    private void stubFigures(long donors, long fulfilled, long units) {
        when(donorRepository.count()).thenReturn(donors);
        when(requestRepository.countByStatus(RequestStatus.FULFILLED)).thenReturn(fulfilled);
        when(reportSummaryService.stockDate()).thenReturn(LocalDate.of(2026, 12, 15));
        when(reportSummaryService.dashboardStock(any())).thenReturn(
            new DashboardStockResponse(units, 0, 0, 8, 15, 40, List.of()));
    }

    @Test
    void countsDonorsFulfilledRequestsAndUsableUnits() {
        stubFigures(968, 412, 397);
        LandingStatsService service =
            new LandingStatsService(donorRepository, requestRepository, reportSummaryService, new MovableClock());

        assertThat(service.stats()).isEqualTo(new LandingStatsResponse(968, 412, 397));
    }

    @Test
    void keepsTheFiguresForFiveMinutesThenCountsAgain() {
        stubFigures(968, 412, 397);
        MovableClock clock = new MovableClock();
        LandingStatsService service = new LandingStatsService(donorRepository, requestRepository, reportSummaryService, clock);

        service.stats();
        clock.advance(Duration.ofMinutes(4).plusSeconds(59));
        service.stats();
        verify(donorRepository, times(1)).count();

        clock.advance(Duration.ofSeconds(1));
        service.stats();
        verify(donorRepository, times(2)).count();
    }
}
