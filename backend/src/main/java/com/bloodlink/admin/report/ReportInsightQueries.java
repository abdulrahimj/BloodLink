package com.bloodlink.admin.report;

import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.time.format.TextStyle;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import org.springframework.stereotype.Component;

import com.bloodlink.admin.report.dto.ReportDtos.AppealGroupRow;
import com.bloodlink.admin.report.dto.ReportDtos.AppealSummary;
import com.bloodlink.admin.report.dto.ReportDtos.CountRow;
import com.bloodlink.admin.report.dto.ReportDtos.DemandRow;
import com.bloodlink.admin.report.dto.ReportDtos.HospitalRow;
import com.bloodlink.admin.report.dto.ReportDtos.MonthRow;
import com.bloodlink.admin.report.dto.ReportDtos.RequestMonthRow;
import com.bloodlink.admin.report.dto.ReportDtos.UrgencyRow;
import com.bloodlink.admin.report.dto.ReportDtos.WriteOffReasonRow;
import com.bloodlink.admin.report.dto.ReportDtos.WriteOffReport;
import com.bloodlink.domain.enums.BloodType;
import com.bloodlink.domain.enums.UrgencyLevel;
import com.bloodlink.domain.enums.WriteOffReason;

import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;

/**
 * The Reports page's deeper figures (Business Rules 23 and 37): time to fill, demand against supply, requests by
 * hospital and by month, each bank's share, first-time donors, appeals and write-offs. One copy for both scopes:
 * every method takes the bank id, or null for citywide, so the admin and bank pages cannot count differently.
 *
 * <p>Native SQL, because these need what JPQL lacks (a median, grouping sets, a window function over the appeal
 * rows). Every figure is still counted by the database; Java only zero-fills and labels. The scope clauses are
 * fixed text chosen here, never built from a request, and every value is a bound parameter.
 */
@Component
public class ReportInsightQueries {

    /** "Contributed to or declined": the reach of a bank's request report and its Request history (Business Rule 36). */
    private static final String REQUEST_BANK_SCOPE = """
         and (exists (select 1 from blood_request_contributions bc where bc.blood_request_id = r.id and bc.blood_bank_id = :bank)
           or exists (select 1 from blood_request_declines bd where bd.blood_request_id = r.id and bd.blood_bank_id = :bank))
        """;

    /** Rows of one appeal are written in one transaction, each stamped as it is saved, so they sit milliseconds
     *  apart; a later appeal for the same bank and group is hours away (Business Rule 12's cooldown). A gap longer
     *  than this therefore starts a new appeal. */
    static final int APPEAL_GAP_SECONDS = 60;

    private final EntityManager entityManager;

    ReportInsightQueries(EntityManager entityManager) {
        this.entityManager = entityManager;
    }

    // ---------- requests ----------

    /** The request section's extra figures, for requests raised in the range (fill times, urgency, months, demand,
     *  hospitals) and units given in the range (each bank's share; citywide only, null for a bank). */
    public record RequestInsights(
        Double medianHoursToFill,
        List<UrgencyRow> urgency,
        List<RequestMonthRow> byMonth,
        List<DemandRow> demandByBloodType,
        List<HospitalRow> byHospital,
        List<CountRow> unitsByBank
    ) {}

    public RequestInsights requests(UUID bankId, ReportRange range) {
        String scope = bankId == null ? "" : REQUEST_BANK_SCOPE;

        // Per urgency, and the whole range as the grouping set's total row: raised, fulfilled, rejected, and the
        // median time from being raised to being filled, over the requests that were filled.
        Map<UrgencyLevel, Object[]> urgencyRows = new HashMap<>();
        Double overallMedian = null;
        for (Object[] row : rows(bankId, range, """
            select grouping(r.urgency_level), r.urgency_level, count(*),
                   count(*) filter (where r.status = 'FULFILLED'), count(*) filter (where r.status = 'REJECTED'),
                   percentile_cont(0.5) within group (order by cast(extract(epoch from (r.closed_at - r.created_at)) as float8))
                       filter (where r.status = 'FULFILLED' and r.closed_at is not null)
              from blood_requests r
             where r.created_at >= :from and r.created_at < :to""" + scope + """
             group by grouping sets ((r.urgency_level), ())
            """)) {
            if (number(row[0]) == 1) {
                overallMedian = hours(row[5]);
            } else {
                urgencyRows.put(UrgencyLevel.valueOf((String) row[1]), row);
            }
        }
        List<UrgencyRow> urgency = Arrays.stream(UrgencyLevel.values()).map(level -> {
            Object[] row = urgencyRows.get(level);
            long fulfilled = row == null ? 0 : number(row[3]);
            long rejected = row == null ? 0 : number(row[4]);
            return new UrgencyRow(level.name(), row == null ? 0 : number(row[2]), fulfilled, rejected,
                ReportSummaryService.fulfilmentRate(fulfilled, fulfilled + rejected), row == null ? null : hours(row[5]));
        }).toList();

        // Raised per month (by created_at) and fulfilled per month (by closed_at), every month of the range.
        Map<String, Long> raised = monthCounts(rows(bankId, range, """
            select to_char(r.created_at at time zone 'UTC', 'YYYY-MM'), count(*)
              from blood_requests r
             where r.created_at >= :from and r.created_at < :to""" + scope + """
             group by 1
            """));
        Map<String, Long> fulfilledByMonth = monthCounts(rows(bankId, range, """
            select to_char(r.closed_at at time zone 'UTC', 'YYYY-MM'), count(*)
              from blood_requests r
             where r.status = 'FULFILLED' and r.closed_at >= :from and r.closed_at < :to""" + scope + """
             group by 1
            """));
        List<RequestMonthRow> byMonth = range.months().stream()
            .map(month -> new RequestMonthRow(month.toString(), monthLabel(month),
                raised.getOrDefault(month.toString(), 0L), fulfilledByMonth.getOrDefault(month.toString(), 0L)))
            .toList();

        // Units asked for against units received, per blood group, over the requests raised in the range that were
        // not cancelled (a cancelled request's remainder was no longer needed). Received counts every bank's units.
        Map<String, Object[]> demand = new HashMap<>();
        for (Object[] row : rows(bankId, range, """
            select r.blood_type, sum(r.units_requested), sum(rc.units)
              from blood_requests r
              left join lateral (select coalesce(sum(c.units_contributed), 0) as units
                                   from blood_request_contributions c where c.blood_request_id = r.id) rc on true
             where r.created_at >= :from and r.created_at < :to and r.status <> 'CANCELLED'""" + scope + """
             group by r.blood_type
            """)) {
            demand.put((String) row[0], row);
        }
        List<DemandRow> demandByBloodType = Arrays.stream(BloodType.values()).map(type -> {
            Object[] row = demand.get(type.getLabel());
            return new DemandRow(type.getLabel(), row == null ? 0 : number(row[1]), row == null ? 0 : number(row[2]));
        }).toList();

        // Every hospital, busiest first: requests raised, how they ended, and units (cancelled requests left out).
        List<HospitalRow> byHospital = rows(bankId, range, """
            select h.name, count(r.id),
                   count(r.id) filter (where r.status = 'FULFILLED'), count(r.id) filter (where r.status = 'REJECTED'),
                   coalesce(sum(r.units_requested) filter (where r.status <> 'CANCELLED'), 0),
                   coalesce(sum(rc.units) filter (where r.status <> 'CANCELLED'), 0)
              from hospitals h
              left join blood_requests r
                on r.hospital_id = h.id and r.created_at >= :from and r.created_at < :to""" + scope + """
              left join lateral (select coalesce(sum(c.units_contributed), 0) as units
                                   from blood_request_contributions c where c.blood_request_id = r.id) rc on true
             group by h.id, h.name
             order by count(r.id) desc, h.name
            """).stream()
            .map(row -> new HospitalRow((String) row[0], number(row[1]), number(row[2]), number(row[3]),
                number(row[4]), number(row[5])))
            .toList();

        // Each bank's share of the units given in the range (by contributed_at), every bank listed. Citywide only:
        // a bank's own page has its own units already.
        List<CountRow> unitsByBank = bankId != null ? null : rows(null, range, """
            select b.name, coalesce(sum(c.units_contributed), 0)
              from blood_banks b
              left join blood_request_contributions c
                on c.blood_bank_id = b.id and c.contributed_at >= :from and c.contributed_at < :to
             group by b.id, b.name
             order by 2 desc, b.name
            """).stream().map(row -> new CountRow((String) row[0], number(row[1]))).toList();

        return new RequestInsights(overallMedian, urgency, byMonth, demandByBloodType, byHospital, unitsByBank);
    }

    // ---------- donations ----------

    /** First-time donations (a donor's first ever, at any bank) per month and in all, and how many different donors gave. */
    public record DonationInsights(long firstTimeDonations, long uniqueDonors, List<MonthRow> firstTimeByMonth) {}

    public DonationInsights donations(UUID bankId, ReportRange range) {
        long firstTotal = 0;
        long uniqueDonors = 0;
        Map<String, Long> firstByMonth = new HashMap<>();
        for (Object[] row : dateRows(bankId, range, """
            select grouping(x.month), x.month, count(*) filter (where x.first_time), count(distinct x.donor_id)
              from (select d.donor_id, to_char(d.donation_date, 'YYYY-MM') as month,
                           not exists (select 1 from donations e
                                        where e.donor_id = d.donor_id
                                          and (e.donation_date < d.donation_date
                                               or (e.donation_date = d.donation_date and e.id < d.id))) as first_time
                      from donations d
                     where d.donation_date >= :from and d.donation_date <= :to""" +
                (bankId == null ? "" : " and d.blood_bank_id = :bank") + """
                   ) x
             group by grouping sets ((x.month), ())
            """)) {
            if (number(row[0]) == 1) {
                firstTotal = number(row[2]);
                uniqueDonors = number(row[3]);
            } else {
                firstByMonth.put((String) row[1], number(row[2]));
            }
        }
        List<MonthRow> months = range.months().stream()
            .map(month -> new MonthRow(month.toString(), monthLabel(month), firstByMonth.getOrDefault(month.toString(), 0L)))
            .toList();
        return new DonationInsights(firstTotal, uniqueDonors, months);
    }

    /**
     * Donation appeals sent in the range (Business Rules 1, 12, 25): how many appeals, how many donors they reached
     * and how many of those said they would donate. One appeal is one notification row per donor, so an appeal is
     * counted where a bank's run of rows for a group starts ({@link #APPEAL_GAP_SECONDS}). Appeals no bank could be
     * attributed to (V21) count citywide, in the totals only.
     */
    public AppealSummary appeals(UUID bankId, ReportRange range) {
        long sent = 0;
        long reached = 0;
        long accepted = 0;
        Map<String, Object[]> byType = new HashMap<>();
        for (Object[] row : rows(bankId, range, """
            select grouping(x.blood_type), x.blood_type, sum(x.starts_appeal), count(*), count(*) filter (where x.accepted)
              from (select n.blood_type, n.accepted,
                           case when n.created_at - lag(n.created_at) over w <= (:gap * interval '1 second')
                                then 0 else 1 end as starts_appeal
                      from notifications n
                     where n.type = 'DONATION_APPEAL' and n.created_at >= :from and n.created_at < :to""" +
                (bankId == null ? "" : " and n.source_blood_bank_id = :bank") + """
                    window w as (partition by n.source_blood_bank_id, n.blood_type order by n.created_at)) x
             group by grouping sets ((x.blood_type), ())
            """, Map.of("gap", APPEAL_GAP_SECONDS))) {
            if (number(row[0]) == 1) {
                sent = number(row[2]);
                reached = number(row[3]);
                accepted = number(row[4]);
            } else if (row[1] != null) {
                byType.put((String) row[1], row);
            }
        }
        List<AppealGroupRow> groups = Arrays.stream(BloodType.values()).map(type -> {
            Object[] row = byType.get(type.getLabel());
            return row == null ? new AppealGroupRow(type.getLabel(), 0, 0, 0)
                : new AppealGroupRow(type.getLabel(), number(row[2]), number(row[3]), number(row[4]));
        }).toList();
        return new AppealSummary(sent, reached, accepted, groups);
    }

    // ---------- write-offs ----------

    /**
     * Units written off in the range (Business Rule 24's discard ledger, by {@code written_off_at}): in all, by reason
     * (every reason listed), by blood group, by bank (the names given, in that order, zero-filled) and by month.
     */
    public WriteOffReport writeOffs(UUID bankId, List<String> bankNames, ReportRange range) {
        long totalUnits = 0;
        long entries = 0;
        Map<String, Object[]> reasons = new HashMap<>();
        Map<String, Long> groups = new HashMap<>();
        Map<String, Long> banks = new HashMap<>();
        Map<String, Long> months = new HashMap<>();
        for (Object[] row : rows(bankId, range, """
            select grouping(w.reason), grouping(b.blood_type), grouping(bk.name),
                   grouping(to_char(w.written_off_at at time zone 'UTC', 'YYYY-MM')),
                   w.reason, b.blood_type, bk.name, to_char(w.written_off_at at time zone 'UTC', 'YYYY-MM'),
                   sum(w.units), count(*)
              from batch_write_offs w
              join blood_inventory_batches b on b.id = w.batch_id
              join blood_banks bk on bk.id = b.blood_bank_id
             where w.written_off_at >= :from and w.written_off_at < :to""" +
                (bankId == null ? "" : " and b.blood_bank_id = :bank") + """
             group by grouping sets ((w.reason), (b.blood_type), (bk.name),
                                     (to_char(w.written_off_at at time zone 'UTC', 'YYYY-MM')), ())
            """)) {
            boolean byReason = number(row[0]) == 0;
            boolean byGroup = number(row[1]) == 0;
            boolean byBank = number(row[2]) == 0;
            boolean byMonth = number(row[3]) == 0;
            if (byReason) {
                reasons.put((String) row[4], row);
            } else if (byGroup) {
                groups.put((String) row[5], number(row[8]));
            } else if (byBank) {
                banks.put((String) row[6], number(row[8]));
            } else if (byMonth) {
                months.put((String) row[7], number(row[8]));
            } else {
                totalUnits = number(row[8]);
                entries = number(row[9]);
            }
        }
        List<WriteOffReasonRow> byReason = Arrays.stream(WriteOffReason.values()).map(reason -> {
            Object[] row = reasons.get(reason.name());
            return new WriteOffReasonRow(reason.name(), reason.getLabel(),
                row == null ? 0 : number(row[8]), row == null ? 0 : number(row[9]));
        }).toList();
        return new WriteOffReport(
            range.from(), range.to(), totalUnits, entries, byReason,
            Arrays.stream(BloodType.values())
                .map(type -> new CountRow(type.getLabel(), groups.getOrDefault(type.getLabel(), 0L))).toList(),
            bankNames.stream().map(name -> new CountRow(name, banks.getOrDefault(name, 0L))).toList(),
            range.months().stream()
                .map(month -> new MonthRow(month.toString(), monthLabel(month), months.getOrDefault(month.toString(), 0L)))
                .toList()
        );
    }

    // ---------- helpers ----------

    /** "Oct 2026", the label every month row on the page uses. */
    public static String monthLabel(YearMonth month) {
        return month.getMonth().getDisplayName(TextStyle.SHORT, Locale.ENGLISH) + " " + month.getYear();
    }

    /** A query over timestamps: :from and :to are the range's first instant and the instant after its last day. */
    private List<Object[]> rows(UUID bankId, ReportRange range, String sql) {
        return rows(bankId, range, sql, Map.of());
    }

    private List<Object[]> rows(UUID bankId, ReportRange range, String sql, Map<String, Object> extra) {
        Map<String, Object> parameters = new LinkedHashMap<>(extra);
        parameters.put("from", OffsetDateTime.ofInstant(range.startInstant(), ZoneOffset.UTC));
        parameters.put("to", OffsetDateTime.ofInstant(range.endInstantExclusive(), ZoneOffset.UTC));
        return run(bankId, sql, parameters);
    }

    /** A query over dates: :from and :to are the range's first and last day, both inclusive. */
    private List<Object[]> dateRows(UUID bankId, ReportRange range, String sql) {
        Map<String, Object> parameters = new LinkedHashMap<>();
        parameters.put("from", range.from());
        parameters.put("to", range.to());
        return run(bankId, sql, parameters);
    }

    @SuppressWarnings("unchecked")
    private List<Object[]> run(UUID bankId, String sql, Map<String, Object> parameters) {
        Query query = entityManager.createNativeQuery(sql);
        parameters.forEach(query::setParameter);
        if (bankId != null) {
            query.setParameter("bank", bankId);
        }
        return (List<Object[]>) query.getResultList();
    }

    private static Map<String, Long> monthCounts(List<Object[]> rows) {
        Map<String, Long> counts = new HashMap<>();
        rows.forEach(row -> counts.put((String) row[0], number(row[1])));
        return counts;
    }

    /** Any numeric column as a long; null (an empty sum) as 0. */
    private static long number(Object value) {
        return value == null ? 0 : ((Number) value).longValue();
    }

    /** A median in seconds as hours, to one decimal place; null when nothing was filled. */
    private static Double hours(Object seconds) {
        return seconds == null ? null : Math.round(((Number) seconds).doubleValue() / 360.0) / 10.0;
    }
}
