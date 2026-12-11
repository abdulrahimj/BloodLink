package com.bloodlink.bloodbank;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.admin.report.ReportInsightQueries;
import com.bloodlink.admin.report.ReportRange;
import com.bloodlink.bloodbank.dto.BankDashboardResponse;
import com.bloodlink.bloodbank.dto.BankDashboardResponse.Alerts;
import com.bloodlink.bloodbank.dto.BankDashboardResponse.Attention;
import com.bloodlink.bloodbank.dto.BankDashboardResponse.Cards;
import com.bloodlink.bloodbank.dto.BankDashboardResponse.ExpiryAlert;
import com.bloodlink.bloodbank.dto.BankDashboardResponse.MonthRow;
import com.bloodlink.bloodbank.dto.BankDashboardResponse.OpenRequest;
import com.bloodlink.bloodbank.dto.BankDashboardResponse.Outcomes;
import com.bloodlink.bloodbank.dto.BankDashboardResponse.StockGroup;
import com.bloodlink.domain.BloodBank;
import com.bloodlink.domain.Donor;
import com.bloodlink.domain.enums.StockStatus;
import com.bloodlink.inventory.InventoryService;
import com.bloodlink.inventory.dto.InventoryItemResponse;
import com.bloodlink.security.AuthenticatedUser;
import com.bloodlink.stock.StockPolicy;

import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;

/**
 * The Blood Bank Dashboard (Business Rule 44): summary cards, stock per group with alerts, "needs attention" and four
 * charts for the caller's own bank. Stock per group is the Inventory screen's own figure ({@code listInventory}, so
 * the two never disagree); everything else is counted by the database in native SQL, with the bank id and the UTC
 * date as bound parameters. Java only zero-fills and labels.
 */
@Service
public class BankDashboardService {

    /** The charts' period: this month and the eleven before it. */
    static final int TREND_MONTHS = 12;

    /** Open requests this bank can still act on: units outstanding, not declined by it (Business Rules 11, 20). */
    private static final String ACTIONABLE = """
        r.status in ('PENDING', 'PARTIALLY_FULFILLED')
        and not exists (select 1 from blood_request_declines d where d.blood_request_id = r.id and d.blood_bank_id = :bank)
        """;

    /** Units already received by request r, from every bank's contributions. */
    private static final String RECEIVED = """
         left join lateral (select coalesce(sum(c.units_contributed), 0) as units
                              from blood_request_contributions c where c.blood_request_id = r.id) rc on true
        """;

    private final ActingBankResolver bankResolver;
    private final InventoryService inventoryService;
    private final EntityManager entityManager;
    private final Clock clock;

    BankDashboardService(ActingBankResolver bankResolver, InventoryService inventoryService,
                         EntityManager entityManager, Clock clock) {
        this.bankResolver = bankResolver;
        this.inventoryService = inventoryService;
        this.entityManager = entityManager;
        this.clock = clock;
    }

    /**
     * Everything the dashboard shows, for the caller's own bank. Refused (403) before anything else is read unless
     * the caller is active BLOOD_BANK_STAFF assigned to the bank in the path; an administrator has the citywide
     * Admin Dashboard instead (Business Rule 39).
     */
    @Transactional(readOnly = true)
    public BankDashboardResponse overview(UUID requestedBankId, AuthenticatedUser principal) {
        BloodBank bank = bankResolver.resolveOwnBank(principal, "view this bank's dashboard");
        if (!bank.getId().equals(requestedBankId)) {
            throw new AccessDeniedException("You can only view your own blood bank's dashboard.");
        }

        LocalDate today = LocalDate.now(clock.withZone(ZoneOffset.UTC));
        YearMonth thisMonth = YearMonth.from(today);
        ReportRange period = new ReportRange(thisMonth.minusMonths(TREND_MONTHS - 1).atDay(1), today);

        Map<String, Object> params = new LinkedHashMap<>();
        params.put("bank", bank.getId());
        params.put("today", today);
        params.put("soon", StockPolicy.expiringSoonCutoff(today));
        params.put("cutoff", Donor.eligibilityCutoff(today));
        params.put("monthStart", thisMonth.atDay(1));
        params.put("lastMonthStart", thisMonth.minusMonths(1).atDay(1));
        params.put("monthStartAt", utc(thisMonth.atDay(1).atStartOfDay(ZoneOffset.UTC).toInstant()));
        params.put("fromDate", period.from());
        params.put("from", utc(period.startInstant()));
        params.put("to", utc(period.endInstantExclusive()));

        List<InventoryItemResponse> inventory = inventoryService.listInventory(bank.getId());
        List<StockGroup> stock = inventory.stream()
            .map(item -> new StockGroup(item.bloodType(), item.unitsAvailable(), item.status().name()))
            .toList();

        return new BankDashboardResponse(bank.getId(), bank.getName(), today, period.from(), period.to(),
            cards(params, inventory), stock, StockStatus.CRITICAL_BELOW, StockStatus.LOW_BELOW, alerts(params),
            attention(params), byMonth(params, period), outcomes(params));
    }

    /** The five cards: stock from the inventory rows, the rest one query each over requests, donations, visits, donors. */
    private Cards cards(Map<String, Object> params, List<InventoryItemResponse> inventory) {
        long usable = inventory.stream().mapToLong(InventoryItemResponse::unitsAvailable).sum();
        long expiringSoon = inventory.stream().mapToLong(InventoryItemResponse::expiringSoonUnits).sum();

        Object[] requests = single(params, """
            select count(*), count(*) filter (where r.urgency_level = 'EMERGENCY'),
                   coalesce(sum(r.units_requested - rc.units), 0)
              from blood_requests r %s
             where %s
            """.formatted(RECEIVED, ACTIONABLE));
        // Donations recorded at this bank: this month, last month, and every one to today (the card's figure).
        Object[] donations = single(params, """
            select count(*) filter (where d.donation_date >= :monthStart),
                   count(*) filter (where d.donation_date >= :lastMonthStart and d.donation_date < :monthStart),
                   count(*)
              from donations d
             where d.blood_bank_id = :bank and d.donation_date <= :today
            """);
        // Units this bank has given to hospital requests: all time, and this UTC month (Total Units Issued card).
        Object[] issued = single(params, """
            select coalesce(sum(c.units_contributed), 0),
                   coalesce(sum(c.units_contributed) filter (where c.contributed_at >= :monthStartAt), 0)
              from blood_request_contributions c
             where c.blood_bank_id = :bank and c.contributed_at < :to
            """);
        Object[] visits = single(params, """
            select count(*), count(*) filter (where b.booking_date = :today)
              from donation_bookings b
             where b.blood_bank_id = :bank and b.status = 'BOOKED' and b.booking_date >= :today
            """);
        List<Object[]> next = rows(params, """
            select b.booking_date, b.time_of_day
              from donation_bookings b
             where b.blood_bank_id = :bank and b.status = 'BOOKED' and b.booking_date > :today
             order by b.booking_date, case when b.time_of_day = 'MORNING' then 0 else 1 end, b.id
             limit 1
            """);
        // The roster (Business Rule 21) and, of it, the donors Business Rule 2 lets give today.
        Object[] donors = single(params, """
            select count(*), count(*) filter (where o.last_donation_date is null or o.last_donation_date < :cutoff)
              from donors o
             where exists (select 1 from donations d where d.donor_id = o.id and d.blood_bank_id = :bank)
            """);

        return new Cards(usable, expiringSoon, number(requests[0]), number(requests[1]), number(requests[2]),
            number(donations[0]), number(donations[1]), number(visits[0]), number(visits[1]),
            next.isEmpty() ? null : date(next.get(0)[0]), next.isEmpty() ? null : (String) next.get(0)[1],
            number(donors[0]), number(donors[1]), number(donations[2]), number(issued[0]), number(issued[1]));
    }

    /** Batches with units left: expiring within the 28-day window (usable), and expired (Business Rule 24's words). */
    private Alerts alerts(Map<String, Object> params) {
        Object[] row = single(params, """
            select coalesce(sum(b.units_remaining) filter (where b.expiry_date >= :today and b.expiry_date <= :soon), 0),
                   count(*) filter (where b.expiry_date >= :today and b.expiry_date <= :soon),
                   count(distinct b.blood_type) filter (where b.expiry_date >= :today and b.expiry_date <= :soon),
                   min(b.expiry_date) filter (where b.expiry_date >= :today and b.expiry_date <= :soon),
                   coalesce(sum(b.units_remaining) filter (where b.expiry_date < :today), 0),
                   count(*) filter (where b.expiry_date < :today),
                   count(distinct b.blood_type) filter (where b.expiry_date < :today),
                   min(b.expiry_date) filter (where b.expiry_date < :today)
              from blood_inventory_batches b
             where b.blood_bank_id = :bank and b.units_remaining > 0
            """);
        return new Alerts(
            new ExpiryAlert(number(row[0]), number(row[1]), number(row[2]), date(row[3])),
            new ExpiryAlert(number(row[4]), number(row[5]), number(row[6]), date(row[7])),
            StockPolicy.EXPIRING_SOON_WINDOW_DAYS);
    }

    /** The oldest open emergency and the oldest open request this bank can act on, oldest first, id breaking ties. */
    private Attention attention(Map<String, Object> params) {
        return new Attention(oldest(params, "and r.urgency_level = 'EMERGENCY'"), oldest(params, ""));
    }

    private OpenRequest oldest(Map<String, Object> params, String extra) {
        List<Object[]> found = rows(params, """
            select cast(r.id as varchar), h.name, r.blood_type, r.urgency_level, r.units_requested - rc.units, r.created_at
              from blood_requests r join hospitals h on h.id = r.hospital_id %s
             where %s %s
             order by r.created_at, r.id
             limit 1
            """.formatted(RECEIVED, ACTIONABLE, extra));
        if (found.isEmpty()) return null;
        Object[] row = found.get(0);
        return new OpenRequest(((String) row[0]).substring(0, 8).toUpperCase(Locale.ROOT), (String) row[1],
            (String) row[2], (String) row[3], number(row[4]), instant(row[5]));
    }

    /** Every month of the period: donations, units in, units supplied and units written off; zeros filled in. */
    private List<MonthRow> byMonth(Map<String, Object> params, ReportRange period) {
        Map<String, Long> donations = counts(rows(params, """
            select to_char(d.donation_date, 'YYYY-MM'), count(*) from donations d
             where d.blood_bank_id = :bank and d.donation_date >= :fromDate and d.donation_date <= :today
             group by 1
            """));
        // New stock only: batches from a donation or Add New Batch. V19's MIGRATED batches were stock already held.
        Map<String, Long> unitsIn = counts(rows(params, """
            select to_char(b.received_at at time zone 'UTC', 'YYYY-MM'), sum(b.units_received)
              from blood_inventory_batches b
             where b.blood_bank_id = :bank and b.source in ('DONATION', 'MANUAL')
               and b.received_at >= :from and b.received_at < :to
             group by 1
            """));
        Map<String, Long> supplied = counts(rows(params, """
            select to_char(c.contributed_at at time zone 'UTC', 'YYYY-MM'), sum(c.units_contributed)
              from blood_request_contributions c
             where c.blood_bank_id = :bank and c.contributed_at >= :from and c.contributed_at < :to
             group by 1
            """));
        Map<String, Long> writtenOff = counts(rows(params, """
            select to_char(w.written_off_at at time zone 'UTC', 'YYYY-MM'), sum(w.units)
              from batch_write_offs w join blood_inventory_batches b on b.id = w.batch_id
             where b.blood_bank_id = :bank and w.written_off_at >= :from and w.written_off_at < :to
             group by 1
            """));
        return period.months().stream().map(month -> {
            String key = month.toString();
            return new MonthRow(key, ReportInsightQueries.monthLabel(month), donations.getOrDefault(key, 0L),
                unitsIn.getOrDefault(key, 0L), supplied.getOrDefault(key, 0L), writtenOff.getOrDefault(key, 0L));
        }).toList();
    }

    /**
     * Requests this bank answered in the period, by its answer. A bank that contributed cannot decline and one that
     * declined cannot contribute (Business Rule 20), so each request falls in exactly one of the three.
     */
    private Outcomes outcomes(Map<String, Object> params) {
        Object[] row = single(params, """
            with answered as (
                select r.units_requested,
                       coalesce(ours.units, 0) as ours,
                       dl.declined_at is not null as declined,
                       least(ours.first_at, dl.declined_at) as answered_at
                  from blood_requests r
                  left join lateral (select sum(c.units_contributed) as units, min(c.contributed_at) as first_at
                                       from blood_request_contributions c
                                      where c.blood_request_id = r.id and c.blood_bank_id = :bank) ours on true
                  left join blood_request_declines dl on dl.blood_request_id = r.id and dl.blood_bank_id = :bank
                 where ours.units is not null or dl.declined_at is not null
            )
            select count(*) filter (where not declined and ours >= units_requested),
                   count(*) filter (where not declined and ours > 0 and ours < units_requested),
                   count(*) filter (where declined)
              from answered
             where answered_at >= :from and answered_at < :to
            """);
        return new Outcomes(number(row[0]), number(row[1]), number(row[2]));
    }

    // ---------- helpers ----------

    /** Runs one native query with only the parameters its text names (Hibernate refuses unknown ones). */
    @SuppressWarnings("unchecked")
    private List<Object[]> rows(Map<String, Object> params, String sql) {
        Query query = entityManager.createNativeQuery(sql);
        params.forEach((name, value) -> {
            if (sql.matches("(?s).*:" + name + "\\b.*")) query.setParameter(name, value);
        });
        return (List<Object[]>) query.getResultList();
    }

    private Object[] single(Map<String, Object> params, String sql) {
        return rows(params, sql).get(0);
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

    /** A date column as a LocalDate, whichever Java type the driver hands back; null stays null. */
    private static LocalDate date(Object value) {
        if (value == null) return null;
        if (value instanceof LocalDate d) return d;
        if (value instanceof java.sql.Date d) return d.toLocalDate();
        throw new IllegalStateException("Unexpected date type " + value.getClass().getName());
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
