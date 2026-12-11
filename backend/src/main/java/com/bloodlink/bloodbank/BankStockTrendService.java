package com.bloodlink.bloodbank;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.bloodbank.dto.BankStockTrendResponse;
import com.bloodlink.domain.BloodBank;
import com.bloodlink.domain.enums.BloodType;
import com.bloodlink.security.AuthenticatedUser;
import com.bloodlink.stock.StockHistoryQuery;
import com.bloodlink.web.error.InvalidFieldException;

/**
 * The Blood Inventory page's stock trend (Business Rule 44): this bank's usable units at the end of each of the last
 * 30 days, for one blood group or all eight. Rebuilt from the batch records by {@link StockHistoryQuery}, the same
 * calculation as the Hospital Portal's Blood Availability chart, limited to the caller's own bank. Read-only.
 */
@Service
public class BankStockTrendService {

    /** The period shown: the last 30 days, today included. The page offers no other. */
    static final int DAYS = 30;

    private final ActingBankResolver bankResolver;
    private final StockHistoryQuery history;
    private final Clock clock;

    BankStockTrendService(ActingBankResolver bankResolver, StockHistoryQuery history, Clock clock) {
        this.bankResolver = bankResolver;
        this.history = history;
        this.clock = clock;
    }

    /**
     * Active BLOOD_BANK_STAFF of the bank in the path only, checked before anything is read (an administrator,
     * hospital staff and donors a 403, as is another bank's id). {@code bloodType} one of the eight labels, or blank for
     * all groups; anything else is a 400 on {@code bloodType}. Every day is listed, a day with nothing usable as 0.
     */
    @Transactional(readOnly = true)
    public BankStockTrendResponse trend(UUID requestedBankId, AuthenticatedUser principal, String bloodType) {
        BloodBank bank = bankResolver.resolveOwnBank(principal, "view this bank's stock trend");
        if (!bank.getId().equals(requestedBankId)) {
            throw new AccessDeniedException("You can only view your own blood bank's stock trend.");
        }
        String group = bloodType == null || bloodType.isBlank() ? null : bloodType.trim();
        if (group != null && !group.matches(BloodType.LABEL_PATTERN)) {
            throw new InvalidFieldException("bloodType", "Choose one of the eight blood groups.");
        }

        LocalDate to = LocalDate.now(clock.withZone(ZoneOffset.UTC));
        LocalDate from = to.minusDays(DAYS - 1L);
        Map<LocalDate, Long> units = history.usableUnitsByBankAndDay(from, to, group, bank.getId())
            .getOrDefault(bank.getId(), Map.of());
        List<LocalDate> dates = from.datesUntil(to.plusDays(1)).toList();
        List<Long> total = new ArrayList<>(dates.size());
        for (LocalDate day : dates) total.add(units.getOrDefault(day, 0L));
        return new BankStockTrendResponse(bank.getId(), bank.getName(), from, to, DAYS, group, dates, total);
    }
}
