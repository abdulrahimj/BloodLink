package com.bloodlink.hospital;

import java.time.Clock;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.time.format.TextStyle;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.admin.report.ReportRange;
import com.bloodlink.domain.enums.BloodType;
import com.bloodlink.domain.enums.RequestStatus;
import com.bloodlink.domain.enums.UrgencyLevel;
import com.bloodlink.hospital.dto.HospitalRequestReportResponse;
import com.bloodlink.hospital.dto.HospitalRequestReportResponse.BloodGroupRow;
import com.bloodlink.hospital.dto.HospitalRequestReportResponse.CountRow;
import com.bloodlink.hospital.dto.HospitalRequestReportResponse.MonthRow;
import com.bloodlink.repository.BloodRequestContributionRepository;
import com.bloodlink.repository.BloodRequestRepository;
import com.bloodlink.repository.BloodTypeCount;
import com.bloodlink.security.AuthenticatedUser;

/** Aggregate-only request metrics for one hospital, scoped to requests created in the selected UTC date range. */
@Service
public class HospitalReportSummaryService {

    private static final List<RequestStatus> OPEN_STATUSES =
        List.of(RequestStatus.PENDING, RequestStatus.PARTIALLY_FULFILLED);

    private final HospitalStaffAccess access;
    private final BloodRequestRepository requests;
    private final BloodRequestContributionRepository contributions;
    private final Clock clock;

    HospitalReportSummaryService(HospitalStaffAccess access, BloodRequestRepository requests,
                                 BloodRequestContributionRepository contributions, Clock clock) {
        this.access = access;
        this.requests = requests;
        this.contributions = contributions;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public HospitalRequestReportResponse requests(AuthenticatedUser principal, LocalDate from, LocalDate to) {
        UUID hospitalId = access.hospitalIdFor(principal);
        ReportRange range = ReportRange.resolve(from, to, LocalDate.now(clock.withZone(ZoneOffset.UTC)));

        Map<RequestStatus, Long> statusCounts = requests.countHospitalReportByStatus(
                hospitalId, range.startInstant(), range.endInstantExclusive()).stream()
            .collect(Collectors.toMap(BloodRequestRepository.StatusCount::getStatus,
                BloodRequestRepository.StatusCount::getTotal));
        Map<BloodType, Long> requestedUnits = byBloodType(requests.sumHospitalReportRequestedUnitsByBloodType(
            hospitalId, range.startInstant(), range.endInstantExclusive()));
        Map<BloodType, Long> receivedUnits = byBloodType(contributions.sumHospitalReportReceivedUnitsByBloodType(
            hospitalId, range.startInstant(), range.endInstantExclusive()));

        List<BloodGroupRow> byBloodType = Arrays.stream(BloodType.values())
            .map(type -> new BloodGroupRow(type.getLabel(), requestedUnits.getOrDefault(type, 0L),
                receivedUnits.getOrDefault(type, 0L)))
            .toList();
        List<CountRow> byStatus = Arrays.stream(RequestStatus.values())
            .map(status -> new CountRow(status.name(), statusCounts.getOrDefault(status, 0L)))
            .toList();
        Map<YearMonth, BloodRequestRepository.HospitalMonthlyRequestCount> byMonth = requests.countHospitalReportByMonth(
                hospitalId, range.startInstant(), range.endInstantExclusive()).stream()
            .collect(Collectors.toMap(row -> YearMonth.from(row.getMonth()), Function.identity()));
        List<MonthRow> months = range.months().stream().map(month -> {
            var row = byMonth.get(month);
            return new MonthRow(month.toString(), month.getMonth().getDisplayName(TextStyle.SHORT, Locale.ENGLISH)
                + " " + month.getYear(), row == null ? 0 : row.getRequestCount(),
                row == null ? 0 : row.getUnitsRequested());
        }).toList();

        long totalRequests = statusCounts.values().stream().mapToLong(Long::longValue).sum();
        long openRequests = OPEN_STATUSES.stream().mapToLong(status -> statusCounts.getOrDefault(status, 0L)).sum();
        long totalRequestedUnits = byBloodType.stream().mapToLong(BloodGroupRow::requestedUnits).sum();
        long totalReceivedUnits = byBloodType.stream().mapToLong(BloodGroupRow::receivedUnits).sum();
        long openEmergencies = requests.countHospitalReportOpenEmergencies(hospitalId,
            range.startInstant(), range.endInstantExclusive(), UrgencyLevel.EMERGENCY, OPEN_STATUSES);

        return new HospitalRequestReportResponse(range.from(), range.to(), totalRequests, totalRequestedUnits,
            totalReceivedUnits, openRequests, openEmergencies, months, byBloodType, byStatus);
    }

    private static Map<BloodType, Long> byBloodType(List<BloodTypeCount> rows) {
        return rows.stream().filter(row -> row.getBloodType() != null)
            .collect(Collectors.toMap(BloodTypeCount::getBloodType, BloodTypeCount::getTotal));
    }
}