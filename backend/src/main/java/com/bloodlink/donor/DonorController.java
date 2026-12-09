package com.bloodlink.donor;

import java.util.List;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.bloodlink.donor.dto.DonationHistoryItem;
import com.bloodlink.donor.dto.DonorGroupNeedResponse;
import com.bloodlink.donor.dto.DonorProfileResponse;
import com.bloodlink.security.AuthenticatedUser;

/**
 * The donor's own profile and history; every route is scoped to the caller's token, so none takes an id.
 */
@RestController
@RequestMapping("/api/donors")
public class DonorController {

    private final DonorService donorService;
    private final DonorGroupNeedService groupNeedService;

    DonorController(DonorService donorService, DonorGroupNeedService groupNeedService) {
        this.donorService = donorService;
        this.groupNeedService = groupNeedService;
    }

    /** Dashboard summary: profile, eligibility, and donation totals. */
    @GetMapping("/me")
    public DonorProfileResponse me(@AuthenticationPrincipal AuthenticatedUser principal) {
        return donorService.getMyProfile(principal.getId());
    }

    /** Full donation history, most recent first. */
    @GetMapping("/me/donations")
    public List<DonationHistoryItem> myDonations(@AuthenticationPrincipal AuthenticatedUser principal) {
        return donorService.getMyDonationHistory(principal.getId());
    }

    /** How much of the donor's own blood group Makeni holds now, as one citywide figure (Business Rule 42). */
    @GetMapping("/me/group-need")
    public DonorGroupNeedResponse myGroupNeed(@AuthenticationPrincipal AuthenticatedUser principal) {
        return groupNeedService.forDonor(principal.getId());
    }
}
