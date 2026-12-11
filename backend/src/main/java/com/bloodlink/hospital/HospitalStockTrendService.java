package com.bloodlink.hospital;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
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
import com.bloodlink.stock.StockHistoryQuery;
import com.bloodlink.web.error.InvalidFieldException;

/**
 * Usable stock over the last 7, 30 or 90 days, per blood bank and citywide, for the Hospital Portal's Blood
 * Availability chart (Business Rule 43). Each day is rebuilt from the batch records by {@link StockHistoryQuery}, the
 * calculation the Blood Inventory page's trend shares (Business Rule 24). Read-only; per-bank totals only, never a
 * batch (hospitals see no batch detail).
 */
@Service
public class HospitalStockTrendService {

    /** The periods the chart offers; anything else is refused rather than guessed at. */
    static final Set<Integer> ALLOWED_DAYS = Set.of(7, 30, 90);
    static final int DEFAULT_DAYS = 30;

    private final HospitalStaffAccess access;
    private final BloodBankRepository bloodBankRepository;
    private final StockHistoryQuery history;
    private final Clock clock;

    HospitalStockTrendService(HospitalStaffAccess access, BloodBankRepository bloodBankRepository,
                              StockHistoryQuery history, Clock clock) {
        this.access = access;
        this.bloodBankRepository = bloodBankRepository;
        this.history = history;
        this.clock = clock;
    }

    /**
     * The trend for active hospital staff (403 otherwise). {@code days} 7, 30 or 90 (default 30) and {@code bloodType}
     * one of the eight labels or blank for all groups; anything else is a 400 naming the field.
     */
    @Transactional(readOnly = true)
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
        Map<UUID, Map<LocalDate, Long>> byBank = history.usableUnitsByBankAndDay(from, to, group, null);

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
