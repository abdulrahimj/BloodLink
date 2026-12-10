package com.bloodlink.hospital;

import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.time.format.TextStyle;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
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
import com.bloodlink.hospital.dto.HospitalRequestReportResponse.UrgencyRow;
import com.bloodlink.repository.BloodRequestContributionRepository;
import com.bloodlink.repository.BloodRequestRepository;
import com.bloodlink.repository.BloodTypeCount;
import com.bloodlink.security.AuthenticatedUser;

import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;

/**
 * Aggregate-only request metrics for one hospital (Business Rule 38), over the cohort of requests it raised in the
 * selected UTC date range; units received count every contribution to those requests, even one after the range.
 * Every figure is counted by the database; Java only zero-fills and labels. The hospital comes from the account.
 */
@Service
public class HospitalReportSummaryService {

    private static final List<RequestStatus> OPEN_STATUSES =
        List.of(RequestStatus.PENDING, RequestStatus.PARTIALLY_FULFILLED);

    /** The cohort: this hospital's requests raised in the range. */
    private static final String COHORT = "r.hospital_id = :hospital and r.created_at >= :from and r.created_at < :to";

    /** Units received by request r, every bank's contributions (Business Rule 20's source of truth). */
    private static final String RECEIVED = """
         left join lateral (select coalesce(sum(c.units_contributed), 0) as units
                              from blood_request_contributions c where c.blood_request_id = r.id) rc on true
        """;

    private final HospitalStaffAccess access;
    private final BloodRequestRepository requests;
    private final BloodRequestContributionRepository contributions;
    private final EntityManager entityManager;
    private final Clock clock;

    HospitalReportSummaryService(HospitalStaffAccess access, BloodRequestRepository requests,
                                 BloodRequestContributionRepository contributions, EntityManager entityManager,
                                 Clock clock) {
        this.access = access;
        this.requests = requests;
        this.contributions = contributions;
        this.entityManager = entityManager;
        this.clock = clock;
    }

    /** The report for the caller's own hospital; refused (403) unless active hospital staff, a bad range a 400. */
    @Transactional(readOnly = true)
    public HospitalRequestReportResponse requests(AuthenticatedUser principal, LocalDate from, LocalDate to) {
        UUID hospitalId = access.hospitalIdFor(principal);
        ReportRange range = ReportRange.resolve(from, to, LocalDate.now(clock.withZone(ZoneOffset.UTC)));
        Map<String, Object> params = Map.of(
            "hospital", hospitalId,
            "from", OffsetDateTime.ofInstant(range.startInstant(), ZoneOffset.UTC),
            "to", OffsetDateTime.ofInstant(range.endInstantExclusive(), ZoneOffset.UTC));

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

        // Every month of the range, by the month each request was raised: requests and units asked for, the units
        // those requests have received since, and how many of them have been fully supplied.
        Map<String, Object[]> monthRows = new HashMap<>();
        for (Object[] row : rows(params, """
            select to_char(r.created_at at time zone 'UTC', 'YYYY-MM'), count(*), sum(r.units_requested), sum(rc.units),
                   count(*) filter (where r.status = 'FULFILLED')
              from blood_requests r""" + RECEIVED + """
             where""" + " " + COHORT + """
             group by 1
            """)) {
            monthRows.put((String) row[0], row);
        }
        List<MonthRow> months = range.months().stream().map(month -> {
            Object[] row = monthRows.get(month.toString());
            return new MonthRow(month.toString(), monthLabel(month), row == null ? 0 : number(row[1]),
                row == null ? 0 : number(row[2]), row == null ? 0 : number(row[3]), row == null ? 0 : number(row[4]));
        }).toList();

        // Per urgency, and the whole cohort as the grouping set's total row: raised, fulfilled, rejected, and the
        // median time from raised to fully supplied over the fulfilled ones (a median, so one slow request does
        // not swamp the rest), as Business Rule 23 counts it citywide.
        Map<UrgencyLevel, Object[]> urgencyRows = new HashMap<>();
        Double overallMedian = null;
        for (Object[] row : rows(params, """
            select grouping(r.urgency_level), r.urgency_level, count(*),
                   count(*) filter (where r.status = 'FULFILLED'), count(*) filter (where r.status = 'REJECTED'),
                   percentile_cont(0.5) within group (order by cast(extract(epoch from (r.closed_at - r.created_at)) as float8))
                       filter (where r.status = 'FULFILLED' and r.closed_at is not null)
              from blood_requests r
             where""" + " " + COHORT + """
             group by grouping sets ((r.urgency_level), ())
            """)) {
            if (number(row[0]) == 1) overallMedian = hours(row[5]);
            else urgencyRows.put(UrgencyLevel.valueOf((String) row[1]), row);
        }
        List<UrgencyRow> byUrgency = Arrays.stream(UrgencyLevel.values()).map(level -> {
            Object[] row = urgencyRows.get(level);
            long fulfilled = row == null ? 0 : number(row[3]);
            long rejected = row == null ? 0 : number(row[4]);
            return new UrgencyRow(level.name(), row == null ? 0 : number(row[2]), fulfilled, rejected,
                rate(fulfilled, rejected), row == null ? null : hours(row[5]));
        }).toList();

        // Units the cohort received from each bank, every bank listed (a bank that gave nothing shows 0), most first.
        List<CountRow> unitsByBank = rows(params, """
            select b.name, coalesce(sum(c.units_contributed), 0)
              from blood_banks b
              left join (blood_request_contributions c join blood_requests r on r.id = c.blood_request_id and""" + " " + COHORT + """
                        ) on c.blood_bank_id = b.id
             group by b.id, b.name
             order by 2 desc, b.name
            """).stream().map(row -> new CountRow((String) row[0], number(row[1]))).toList();

        long totalRequests = statusCounts.values().stream().mapToLong(Long::longValue).sum();
        long openRequests = OPEN_STATUSES.stream().mapToLong(status -> statusCounts.getOrDefault(status, 0L)).sum();
        long totalRequestedUnits = byBloodType.stream().mapToLong(BloodGroupRow::requestedUnits).sum();
        long totalReceivedUnits = byBloodType.stream().mapToLong(BloodGroupRow::receivedUnits).sum();
        long openEmergencies = requests.countHospitalReportOpenEmergencies(hospitalId,
            range.startInstant(), range.endInstantExclusive(), UrgencyLevel.EMERGENCY, OPEN_STATUSES);
        long fulfilled = statusCounts.getOrDefault(RequestStatus.FULFILLED, 0L);
        long rejected = statusCounts.getOrDefault(RequestStatus.REJECTED, 0L);

        return new HospitalRequestReportResponse(range.from(), range.to(), totalRequests, totalRequestedUnits,
            totalReceivedUnits, openRequests, openEmergencies, months, byBloodType, byStatus,
            rate(fulfilled, rejected), overallMedian, byUrgency, unitsByBank);
    }

    /** Business Rule 23's fulfilment rate: FULFILLED ÷ (FULFILLED + REJECTED), null when nothing is decided. */
    private static Double rate(long fulfilled, long rejected) {
        long decided = fulfilled + rejected;
        return decided == 0 ? null : (double) fulfilled / decided;
    }

    /** "Oct 2026", as every month row on the report pages reads. */
    private static String monthLabel(YearMonth month) {
        return month.getMonth().getDisplayName(TextStyle.SHORT, Locale.ENGLISH) + " " + month.getYear();
    }

    @SuppressWarnings("unchecked")
    private List<Object[]> rows(Map<String, Object> params, String sql) {
        Query query = entityManager.createNativeQuery(sql);
        params.forEach(query::setParameter);
        return (List<Object[]>) query.getResultList();
    }

    private static long number(Object value) {
        return value == null ? 0 : ((Number) value).longValue();
    }

    /** A median in seconds as hours, to one decimal place; null when nothing was filled. */
    private static Double hours(Object seconds) {
        return seconds == null ? null : Math.round(((Number) seconds).doubleValue() / 360.0) / 10.0;
    }

    private static Map<BloodType, Long> byBloodType(List<BloodTypeCount> rows) {
        return rows.stream().filter(row -> row.getBloodType() != null)
            .collect(Collectors.toMap(BloodTypeCount::getBloodType, BloodTypeCount::getTotal));
    }
}
