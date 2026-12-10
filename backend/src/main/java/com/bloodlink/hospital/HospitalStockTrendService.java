package com.bloodlink.hospital;

import java.sql.Date;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.domain.BloodBank;
import com.bloodlink.domain.enums.BloodType;
import com.bloodlink.hospital.dto.StockTrendResponse;
import com.bloodlink.hospital.dto.StockTrendResponse.BankSeries;
import com.bloodlink.repository.BloodBankRepository;
import com.bloodlink.security.AuthenticatedUser;
import com.bloodlink.web.error.InvalidFieldException;

import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;

/**
 * Usable stock over the last 7, 30 or 90 days, per blood bank and citywide, for the Hospital Portal's Blood
 * Availability chart (Business Rule 43). Nothing stores stock history, so each day is rebuilt from the batch records,
 * which never lose information (Business Rule 24): a batch counts on day d when it had arrived by the end of d and had
 * not expired on d (expiry date on or after d), holding its units received less what was issued (contribution
 * allocations) and written off before the end of d. By the stock identity, today's figure is today's usable stock.
 * Read-only; per-bank totals only, never a batch (hospitals see no batch detail).
 */
@Service
public class HospitalStockTrendService {

    /** The periods the chart offers; anything else is refused rather than guessed at. */
    static final Set<Integer> ALLOWED_DAYS = Set.of(7, 30, 90);
    static final int DEFAULT_DAYS = 30;

    /**
     * Each bank's usable units at the end of each day. "End of d" is 00:00 UTC of the next day, as a timestamp with
     * time zone, so a unit issued at 23:59 counts as gone that day. The blood group condition is added only when one
     * is asked for.
     */
    private static final String SQL = """
        with days as (
            select cast(g as date) as d
              from generate_series(cast(:from as date), cast(:to as date), interval '1 day') g
        ),
        removed as (
            select ca.batch_id, c.contributed_at as at, ca.units_allocated as units
              from contribution_allocations ca
              join blood_request_contributions c on c.id = ca.contribution_id
            union all
            select w.batch_id, w.written_off_at, w.units from batch_write_offs w
        )
        select days.d, b.blood_bank_id,
               sum(greatest(0, b.units_received - coalesce((
                   select sum(r.units) from removed r
                    where r.batch_id = b.id
                      and r.at < cast(days.d + 1 as timestamp) at time zone 'UTC'), 0)))
          from days
          join blood_inventory_batches b
            on b.received_at < cast(days.d + 1 as timestamp) at time zone 'UTC'
           and b.expiry_date >= days.d
         where true %s
         group by days.d, b.blood_bank_id
        """;

    private final HospitalStaffAccess access;
    private final BloodBankRepository bloodBankRepository;
    private final EntityManager entityManager;
    private final Clock clock;

    HospitalStockTrendService(HospitalStaffAccess access, BloodBankRepository bloodBankRepository,
                              EntityManager entityManager, Clock clock) {
        this.access = access;
        this.bloodBankRepository = bloodBankRepository;
        this.entityManager = entityManager;
        this.clock = clock;
    }

    /**
     * The trend for active hospital staff (403 otherwise). {@code days} 7, 30 or 90 (default 30) and {@code bloodType}
     * one of the eight labels or blank for all groups; anything else is a 400 naming the field.
     */
    @Transactional(readOnly = true)
    @SuppressWarnings("unchecked")
    public StockTrendResponse trend(AuthenticatedUser principal, String bloodType, Integer days) {
        access.hospitalIdFor(principal);
        int span = days == null ? DEFAULT_DAYS : days;
        if (!ALLOWED_DAYS.contains(span)) throw new InvalidFieldException("days", "Choose 7, 30 or 90 days.");
        String group = bloodType == null || bloodType.isBlank() ? null : bloodType.trim();
        if (group != null && !group.matches(BloodType.LABEL_PATTERN)) {
            throw new InvalidFieldException("bloodType", "Choose one of the eight blood groups.");
        }

        LocalDate to = LocalDate.now(clock.withZone(ZoneOffset.UTC));
        LocalDate from = to.minusDays(span - 1L);
        Query query = entityManager.createNativeQuery(SQL.formatted(group == null ? "" : "and b.blood_type = :bloodType"));
        query.setParameter("from", from);
        query.setParameter("to", to);
        if (group != null) query.setParameter("bloodType", group);

        Map<UUID, Map<LocalDate, Long>> byBank = new HashMap<>();
        for (Object[] row : (List<Object[]>) query.getResultList()) {
            LocalDate day = row[0] instanceof Date sqlDate ? sqlDate.toLocalDate() : (LocalDate) row[0];
            byBank.computeIfAbsent((UUID) row[1], id -> new HashMap<>()).put(day, ((Number) row[2]).longValue());
        }

        // Every date and every bank, zero-filled: a bank with nothing usable that day draws at 0, not a gap.
        List<LocalDate> dates = from.datesUntil(to.plusDays(1)).toList();
        List<BankSeries> banks = new ArrayList<>();
        long[] totals = new long[dates.size()];
        for (BloodBank bank : bloodBankRepository.findAllByOrderByNameAsc()) {
            Map<LocalDate, Long> units = byBank.getOrDefault(bank.getId(), Map.of());
            List<Long> series = new ArrayList<>(dates.size());
            for (int i = 0; i < dates.size(); i++) {
                long value = units.getOrDefault(dates.get(i), 0L);
                series.add(value);
                totals[i] += value;
            }
            banks.add(new BankSeries(bank.getId(), bank.getName(), series));
        }
        List<Long> total = new ArrayList<>(dates.size());
        for (long value : totals) total.add(value);
        return new StockTrendResponse(from, to, span, group, dates, banks, total);
    }
}
