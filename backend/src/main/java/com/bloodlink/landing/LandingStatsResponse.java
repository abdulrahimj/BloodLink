package com.bloodlink.landing;

/**
 * The three figures the public landing page shows (Business Rule 48): totals only, never anything about a person.
 *
 * @param registeredDonors  donor profiles registered with BloodLink
 * @param requestsFulfilled hospital requests every unit of which was supplied (status FULFILLED)
 * @param usableUnits       usable blood units across every blood bank today (Business Rule 24: expired units do not count)
 */
public record LandingStatsResponse(long registeredDonors, long requestsFulfilled, long usableUnits) {
}
