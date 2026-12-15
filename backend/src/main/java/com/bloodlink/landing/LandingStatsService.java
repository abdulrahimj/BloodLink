package com.bloodlink.landing;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

import org.springframework.stereotype.Service;

import com.bloodlink.admin.report.ReportSummaryService;
import com.bloodlink.domain.enums.RequestStatus;
import com.bloodlink.repository.BloodRequestRepository;
import com.bloodlink.repository.DonorRepository;

/**
 * Counts the landing page's figures (Business Rule 48) from the database and keeps them for five minutes, so a public
 * page anyone can open, or reload in a loop, costs at most three small counting queries every five minutes.
 * Usable units come from the Admin Dashboard's own stock query (ReportSummaryService.dashboardStock), so the two agree.
 */
@Service
public class LandingStatsService {

    /** How long one set of figures is served before it is counted again. */
    static final Duration CACHE_FOR = Duration.ofMinutes(5);

    private final DonorRepository donorRepository;
    private final BloodRequestRepository requestRepository;
    private final ReportSummaryService reportSummaryService;
    private final Clock clock;

    private LandingStatsResponse cached;
    private Instant countedAt;

    LandingStatsService(DonorRepository donorRepository, BloodRequestRepository requestRepository,
                        ReportSummaryService reportSummaryService, Clock clock) {
        this.donorRepository = donorRepository;
        this.requestRepository = requestRepository;
        this.reportSummaryService = reportSummaryService;
        this.clock = clock;
    }

    /** The figures, counted afresh when none are held or the held ones are five minutes old or more. */
    public synchronized LandingStatsResponse stats() {
        Instant now = clock.instant();
        if (cached == null || !now.isBefore(countedAt.plus(CACHE_FOR))) {
            cached = count();
            countedAt = now;
        }
        return cached;
    }

    /** Counts all three figures now, without the cache. */
    LandingStatsResponse count() {
        return new LandingStatsResponse(
            donorRepository.count(),
            requestRepository.countByStatus(RequestStatus.FULFILLED),
            reportSummaryService.dashboardStock(reportSummaryService.stockDate()).totalUsableUnits()
        );
    }
}
