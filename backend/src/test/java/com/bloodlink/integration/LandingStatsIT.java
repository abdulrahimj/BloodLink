package com.bloodlink.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.admin.report.ReportSummaryService;
import com.bloodlink.domain.enums.RequestStatus;
import com.bloodlink.repository.BloodRequestRepository;
import com.bloodlink.repository.DonorRepository;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Business Rule 48: GET /api/public/stats answers anyone, signed in or not, with exactly three totals that match the
 * database. Writes nothing; @Transactional like every test on bloodlink_test.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class LandingStatsIT {

    private static final ObjectMapper JSON = new ObjectMapper();

    @Autowired private MockMvc mockMvc;
    @Autowired private DonorRepository donorRepository;
    @Autowired private BloodRequestRepository requestRepository;
    @Autowired private ReportSummaryService reportSummaryService;

    @Test
    void anyoneCanReadTheThreeTotalsAndTheyMatchTheDatabase() throws Exception {
        String body = mockMvc.perform(get("/api/public/stats"))
            .andExpect(status().isOk())
            .andReturn().getResponse().getContentAsString();
        JsonNode stats = JSON.readTree(body);

        // Totals only: nothing that could describe a person.
        assertThat(stats.propertyNames()).containsExactlyInAnyOrder("registeredDonors", "requestsFulfilled", "usableUnits");
        assertThat(stats.get("registeredDonors").asLong()).isEqualTo(donorRepository.count());
        assertThat(stats.get("requestsFulfilled").asLong()).isEqualTo(requestRepository.countByStatus(RequestStatus.FULFILLED));
        assertThat(stats.get("usableUnits").asLong()).isEqualTo(
            reportSummaryService.dashboardStock(reportSummaryService.stockDate()).totalUsableUnits());
    }
}
