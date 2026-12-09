package com.bloodlink.donor;

import java.util.Map;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.domain.Donor;
import com.bloodlink.domain.enums.StockStatus;
import com.bloodlink.donor.dto.DonorGroupNeedResponse;
import com.bloodlink.repository.DonorRepository;
import com.bloodlink.stock.BatchStockService;
import com.bloodlink.web.error.NotFoundException;

/**
 * The Donor Dashboard's "your blood group across Makeni" panel (Business Rule 42): the citywide usable units of the
 * donor's own profile group. Counted by the same grouped query the new-request alert uses
 * (BatchStockService.usableUnitsByBank, Business Rule 20), so expired units never count, and judged by StockStatus, so
 * the level shown is the one every staff screen shows for the same units. Read-only, and scoped to the caller's own
 * donor row: no id is taken from the request.
 */
@Service
public class DonorGroupNeedService {

    private final DonorRepository donorRepository;
    private final BatchStockService batchStockService;

    DonorGroupNeedService(DonorRepository donorRepository, BatchStockService batchStockService) {
        this.donorRepository = donorRepository;
        this.batchStockService = batchStockService;
    }

    /**
     * Sums every bank's usable units of the donor's group into one citywide figure and judges its level. Nothing per bank
     * is kept: the donor sees the city's total only. An account with no donor profile (an ADMIN, whom the URL rule also
     * admits) is a 404, as on the donor's other endpoints.
     */
    @Transactional(readOnly = true)
    public DonorGroupNeedResponse forDonor(UUID userId) {
        Donor donor = donorRepository.findByUserId(userId)
            .orElseThrow(() -> new NotFoundException("No donor profile is associated with this account."));
        if (donor.getBloodType() == null) {
            return new DonorGroupNeedResponse(null, null, null, StockStatus.CRITICAL_BELOW, StockStatus.LOW_BELOW);
        }

        Map<UUID, Integer> byBank = batchStockService.usableUnitsByBank(donor.getBloodType());
        int total = byBank.values().stream().mapToInt(Integer::intValue).sum();

        return new DonorGroupNeedResponse(donor.getBloodType().getLabel(), total, StockStatus.fromUnits(total),
            StockStatus.CRITICAL_BELOW, StockStatus.LOW_BELOW);
    }
}
