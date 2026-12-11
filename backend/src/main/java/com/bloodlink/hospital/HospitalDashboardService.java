package com.bloodlink.hospital;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.admin.report.ReportInsightQueries;
import com.bloodlink.admin.report.ReportRange;
import com.bloodlink.admin.report.ReportSummaryService;
import com.bloodlink.domain.enums.BloodType;
import com.bloodlink.domain.enums.RequestStatus;
import com.bloodlink.hospital.dto.HospitalDashboardResponse;
import com.bloodlink.hospital.dto.HospitalDashboardResponse.Attention;
import com.bloodlink.hospital.dto.HospitalDashboardResponse.BloodGroupRow;
import com.bloodlink.hospital.dto.HospitalDashboardResponse.Cards;
import com.bloodlink.hospital.dto.HospitalDashboardResponse.MonthRow;
import com.bloodlink.hospital.dto.HospitalDashboardResponse.OpenRequest;
import com.bloodlink.hospital.dto.HospitalDashboardResponse.StatusRow;
import com.bloodlink.hospital.dto.HospitalDashboardResponse.SupplierRow;
import com.bloodlink.security.AuthenticatedUser;

import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;

/**
 * The Hospital Dashboard (Business Rule 43): summary cards, "needs attention", citywide stock and four charts for the
 * caller's own hospital. Every figure is counted by the database in native SQL (one query per part); Java only
 * zero-fills and labels. The hospital id is a bound parameter from the account, never from the request.
 */
@Service
public class HospitalDashboardService {

    /** The charts' period: this month and the eleven before it. */
    static final int TREND_MONTHS = 12;

    /** Open means units are still awaited: PENDING or PARTIALLY_FULFILLED (Business Rule 20). */
    private static final String OPEN = "r.status in ('PENDING', 'PARTIALLY_FULFILLED')";

    /** Units already received by request r, from its contributions (Business Rule 20's source of truth). */
    private static final String RECEIVED = """
         left join lateral (select coalesce(sum(c.units_contributed), 0) as units
                              from blood_request_contributions c where c.blood_request_id = r.id) rc on true
        """;

    private final HospitalStaffAccess access;
    private final ReportSummaryService reportSummaryService;
    private final EntityManager entityManager;
    private final Clock clock;

    HospitalDashboardService(HospitalStaffAccess access, ReportSummaryService reportSummaryService,
                             EntityManager entityManager, Clock clock) {
        this.access = access;
        this.reportSummaryService = reportSummaryService;
        this.entityManager = entityManager;
        this.clock = clock;
    }

    /** Everything the dashboard shows, for the caller's own hospital; refused (403) unless active hospital staff. */
    @Transactional(readOnly = true)
    public HospitalDashboardResponse dashboard(AuthenticatedUser principal) {
        UUID hospitalId = access.hospitalIdFor(principal);
        LocalDate today = LocalDate.now(clock.withZone(ZoneOffset.UTC));
        ReportRange period = new ReportRange(YearMonth.from(today).minusMonths(TREND_MONTHS - 1).atDay(1), today);
        YearMonth thisMonth = YearMonth.from(today);

        Map<String, Object> params = new LinkedHashMap<>();
        params.put("hospital", hospitalId);
        params.put("from", utc(period.startInstant()));
        params.put("to", utc(period.endInstantExclusive()));
        params.put("monthStart", utc(thisMonth.atDay(1).atStartOfDay(ZoneOffset.UTC).toInstant()));
        params.put("nextMonth", utc(thisMonth.plusMonths(1).atDay(1).atStartOfDay(ZoneOffset.UTC).toInstant()));

        return new HospitalDashboardResponse(period.from(), period.to(), cards(params), attention(params),
            reportSummaryService.dashboardStock(today), byMonth(params, period), byBloodType(params),
            byStatus(params), suppliers(params));
    }

    /** The cards in one pass over the hospital's requests, plus the units received this month and in all. */
    private Cards cards(Map<String, Object> params) {
        Object[] row = single(params, """
            select count(*) filter (where r.created_at >= :monthStart and r.created_at < :nextMonth),
                   count(*) filter (where %1$s),
                   coalesce(sum(r.units_requested - rc.units) filter (where %1$s), 0),
                   count(*) filter (where %1$s and r.urgency_level = 'EMERGENCY'),
                   count(*) filter (where r.status = 'FULFILLED' and r.created_at >= :from and r.created_at < :to),
                   count(*) filter (where r.status = 'REJECTED' and r.created_at >= :from and r.created_at < :to),
                   count(*)
              from blood_requests r %2$s
             where r.hospital_id = :hospital
            """.formatted(OPEN, RECEIVED));
        Object[] units = single(params, """
            select coalesce(sum(c.units_contributed) filter (where c.contributed_at >= :monthStart and c.contributed_at < :nextMonth), 0),
                   coalesce(sum(c.units_contributed), 0)
              from blood_request_contributions c join blood_requests r on r.id = c.blood_request_id
             where r.hospital_id = :hospital
            """);
        long received = number(units[0]);
        long fulfilled = number(row[4]);
        long rejected = number(row[5]);
        Double rate = fulfilled + rejected == 0 ? null : (double) fulfilled / (fulfilled + rejected);
        return new Cards(number(row[0]), number(row[1]), number(row[2]), received, number(row[3]), rate,
            fulfilled, rejected, number(row[6]), number(units[1]));
    }

    /** The oldest open request (oldest first, id breaking ties), and when the oldest open emergency was raised. */
    private Attention attention(Map<String, Object> params) {
        List<Object[]> oldest = rows(params, """
            select cast(r.id as varchar), r.blood_type, r.urgency_level, r.units_requested - rc.units, r.created_at
              from blood_requests r %s
             where r.hospital_id = :hospital and %s
             order by r.created_at, r.id
             limit 1
            """.formatted(RECEIVED, OPEN));
        OpenRequest oldestOpen = oldest.isEmpty() ? null : new OpenRequest(
            ((String) oldest.get(0)[0]).substring(0, 8).toUpperCase(Locale.ROOT), (String) oldest.get(0)[1],
            (String) oldest.get(0)[2], number(oldest.get(0)[3]), instant(oldest.get(0)[4]));
        Instant emergencySince = instant(scalar(params, """
            select min(r.created_at) from blood_requests r
             where r.hospital_id = :hospital and %s and r.urgency_level = 'EMERGENCY'
            """.formatted(OPEN)));
        return new Attention(oldestOpen, emergencySince);
    }

    /** Raised per month (by created_at) and filled per month (FULFILLED, by closed_at); every month listed. */
    private List<MonthRow> byMonth(Map<String, Object> params, ReportRange period) {
        Map<String, Long> raised = counts(rows(params, """
            select to_char(r.created_at at time zone 'UTC', 'YYYY-MM'), count(*) from blood_requests r
             where r.hospital_id = :hospital and r.created_at >= :from and r.created_at < :to
             group by 1
            """));
        Map<String, Long> filled = counts(rows(params, """
            select to_char(r.closed_at at time zone 'UTC', 'YYYY-MM'), count(*) from blood_requests r
             where r.hospital_id = :hospital and r.status = 'FULFILLED' and r.closed_at >= :from and r.closed_at < :to
             group by 1
            """));
        return period.months().stream()
            .map(month -> new MonthRow(month.toString(), ReportInsightQueries.monthLabel(month),
                raised.getOrDefault(month.toString(), 0L), filled.getOrDefault(month.toString(), 0L)))
            .toList();
    }

    /** Units asked for against received, per group, over requests raised in the period that were not cancelled. */
    private List<BloodGroupRow> byBloodType(Map<String, Object> params) {
        Map<String, Object[]> found = new HashMap<>();
        rows(params, """
            select r.blood_type, sum(r.units_requested), sum(rc.units)
              from blood_requests r %s
             where r.hospital_id = :hospital and r.created_at >= :from and r.created_at < :to
               and r.status <> 'CANCELLED'
             group by r.blood_type
            """.formatted(RECEIVED)).forEach(row -> found.put((String) row[0], row));
        return Arrays.stream(BloodType.values()).map(type -> {
            Object[] row = found.get(type.getLabel());
            return new BloodGroupRow(type.getLabel(), row == null ? 0 : number(row[1]), row == null ? 0 : number(row[2]));
        }).toList();
    }

    /** Requests raised in the period, by status now; every status listed, zeros included. */
    private List<StatusRow> byStatus(Map<String, Object> params) {
        Map<String, Long> found = counts(rows(params, """
            select r.status, count(*) from blood_requests r
             where r.hospital_id = :hospital and r.created_at >= :from and r.created_at < :to
             group by r.status
            """));
        return Arrays.stream(RequestStatus.values())
            .map(status -> new StatusRow(status.name(), found.getOrDefault(status.name(), 0L)))
            .toList();
    }

    /** Units each bank sent this hospital in the period, by when they arrived; every bank, most first, then by name. */
    private List<SupplierRow> suppliers(Map<String, Object> params) {
        return rows(params, """
            select b.name, coalesce(sum(c.units_contributed), 0)
              from blood_banks b
              left join blood_request_contributions c
                on c.blood_bank_id = b.id and c.contributed_at >= :from and c.contributed_at < :to
               and exists (select 1 from blood_requests r where r.id = c.blood_request_id and r.hospital_id = :hospital)
             group by b.id, b.name
             order by 2 desc, b.name
            """).stream().map(row -> new SupplierRow((String) row[0], number(row[1]))).toList();
    }

    // ---------- helpers ----------

    /** Runs one native query with only the parameters its text names (Hibernate refuses unknown ones). */
    @SuppressWarnings("unchecked")
    private List<Object[]> rows(Map<String, Object> params, String sql) {
        Query query = entityManager.createNativeQuery(sql);
        params.forEach((name, value) -> {
            if (sql.contains(":" + name)) query.setParameter(name, value);
        });
        return (List<Object[]>) query.getResultList();
    }

    private Object[] single(Map<String, Object> params, String sql) {
        return rows(params, sql).get(0);
    }

    private Object scalar(Map<String, Object> params, String sql) {
        Query query = entityManager.createNativeQuery(sql);
        params.forEach((name, value) -> {
            if (sql.contains(":" + name)) query.setParameter(name, value);
        });
        return query.getSingleResult();
    }

    private static Map<String, Long> counts(List<Object[]> rows) {
        Map<String, Long> counts = new HashMap<>();
        rows.forEach(row -> counts.put((String) row[0], number(row[1])));
        return counts;
    }

    private static OffsetDateTime utc(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }

    /** Any numeric column as a long; null (an empty sum) as 0. */
    private static long number(Object value) {
        return value == null ? 0 : ((Number) value).longValue();
    }

    /** A timestamp column as an Instant, whichever Java type the driver hands back; null stays null. */
    private static Instant instant(Object value) {
        if (value == null) return null;
        if (value instanceof Instant i) return i;
        if (value instanceof OffsetDateTime o) return o.toInstant();
        if (value instanceof Timestamp t) return t.toInstant();
        if (value instanceof LocalDateTime l) return l.toInstant(ZoneOffset.UTC);
        throw new IllegalStateException("Unexpected timestamp type " + value.getClass().getName());
    }
}
