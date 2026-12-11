package com.bloodlink.stock;

import java.sql.Date;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.stereotype.Component;

import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;

/**
 * Usable stock at the end of each past day, rebuilt from the batch records (Business Rules 24, 43, 44). Nothing stores
 * stock history, but batches never lose information: a batch counts on day d when it had arrived by the end of d and
 * had not expired on d (expiry date on or after d), holding its units received less what was issued (contribution
 * allocations) and written off before the end of d. By the stock identity, today's figure is today's usable stock.
 * One copy, shared by the Hospital Portal's Blood Availability chart (every bank) and the Blood Inventory page's trend
 * (one bank), so the two can never disagree. Read-only; per-bank totals only, never a batch.
 */
@Component
public class StockHistoryQuery {

    /**
     * Each bank's usable units at the end of each day. "End of d" is 00:00 UTC of the next day, as a timestamp with
     * time zone, so a unit issued at 23:59 counts as gone that day. The blood group and bank conditions are added
     * only when asked for.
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
         where true %s %s
         group by days.d, b.blood_bank_id
        """;

    private final EntityManager entityManager;

    StockHistoryQuery(EntityManager entityManager) {
        this.entityManager = entityManager;
    }

    /**
     * Usable units per bank and day from {@code from} to {@code to}, both inclusive. {@code bloodType} null means all
     * eight groups added together; {@code bloodBankId} null means every bank. A day or bank with nothing usable is
     * simply absent: callers zero-fill.
     */
    @SuppressWarnings("unchecked")
    public Map<UUID, Map<LocalDate, Long>> usableUnitsByBankAndDay(LocalDate from, LocalDate to, String bloodType,
                                                                   UUID bloodBankId) {
        Query query = entityManager.createNativeQuery(SQL.formatted(
            bloodType == null ? "" : "and b.blood_type = :bloodType",
            bloodBankId == null ? "" : "and b.blood_bank_id = :bank"));
        query.setParameter("from", from);
        query.setParameter("to", to);
        if (bloodType != null) query.setParameter("bloodType", bloodType);
        if (bloodBankId != null) query.setParameter("bank", bloodBankId);

        Map<UUID, Map<LocalDate, Long>> byBank = new HashMap<>();
        for (Object[] row : (List<Object[]>) query.getResultList()) {
            LocalDate day = row[0] instanceof Date sqlDate ? sqlDate.toLocalDate() : (LocalDate) row[0];
            byBank.computeIfAbsent((UUID) row[1], id -> new HashMap<>()).put(day, ((Number) row[2]).longValue());
        }
        return byBank;
    }
}
