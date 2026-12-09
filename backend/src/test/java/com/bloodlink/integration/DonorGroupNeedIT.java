package com.bloodlink.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.common.PhoneNumber;
import com.bloodlink.domain.BloodBank;
import com.bloodlink.domain.BloodInventoryBatch;
import com.bloodlink.domain.Donor;
import com.bloodlink.domain.User;
import com.bloodlink.domain.enums.AccountStatus;
import com.bloodlink.domain.enums.BloodType;
import com.bloodlink.domain.enums.Gender;
import com.bloodlink.domain.enums.Role;
import com.bloodlink.domain.enums.StockStatus;
import com.bloodlink.repository.BloodBankRepository;
import com.bloodlink.repository.BloodInventoryBatchRepository;
import com.bloodlink.repository.DonorRepository;
import com.bloodlink.repository.UserRepository;
import com.bloodlink.security.JwtService;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Business Rule 42: GET /api/donors/me/group-need gives a donor the citywide usable units of their own blood group,
 * its level by Business Rule 3, and how many banks are short of it, naming none. Rolled back like every test here, and
 * judged by differences from what the shared test database already holds, so other rows never matter.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class DonorGroupNeedIT {

    private static final AtomicInteger PHONE_SEQUENCE = new AtomicInteger();
    private static final ObjectMapper JSON = new ObjectMapper();

    @Autowired private MockMvc mockMvc;
    @Autowired private BloodBankRepository bloodBankRepository;
    @Autowired private BloodInventoryBatchRepository batchRepository;
    @Autowired private DonorRepository donorRepository;
    @Autowired private UserRepository userRepository;
    @Autowired private JwtService jwtService;

    @Test
    void aDonorSeesTheirGroupsUsableUnitsCitywideAndHowManyBanksAreShort() throws Exception {
        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        BloodBank bank = bank();
        String token = jwtService.issueToken(donor(BloodType.B_NEGATIVE).getUser());

        JsonNode before = read(token);
        assertThat(before.get("bloodType").asText()).isEqualTo("B-");
        assertThat(before.get("bankCount").asInt()).isEqualTo(bloodBankRepository.count());
        int baseUnits = before.get("usableUnits").asInt();
        int baseShort = before.get("banksShort").asInt();

        // 20 usable units at the new bank, plus expired units and another group that must not count.
        batchRepository.save(BloodInventoryBatch.manual(bank, BloodType.B_NEGATIVE, 20, today.plusDays(10)));
        batchRepository.save(BloodInventoryBatch.manual(bank, BloodType.B_NEGATIVE, 7, today.minusDays(3)));
        batchRepository.save(BloodInventoryBatch.manual(bank, BloodType.AB_POSITIVE, 50, today.plusDays(10)));

        JsonNode some = read(token);
        assertThat(some.get("usableUnits").asInt()).isEqualTo(baseUnits + 20);
        assertThat(some.get("status").asText()).isEqualTo(StockStatus.fromUnits(baseUnits + 20).name());
        // Still under 40 at the new bank, so it is still short.
        assertThat(some.get("banksShort").asInt()).isEqualTo(baseShort);
        assertThat(some.get("criticalBelow").asInt()).isEqualTo(15);
        assertThat(some.get("lowBelow").asInt()).isEqualTo(40);

        // 40 or more at the new bank: one fewer bank short of the group.
        batchRepository.save(BloodInventoryBatch.manual(bank, BloodType.B_NEGATIVE, 25, today));
        JsonNode stocked = read(token);
        assertThat(stocked.get("usableUnits").asInt()).isEqualTo(baseUnits + 45);
        assertThat(stocked.get("banksShort").asInt()).isEqualTo(baseShort - 1);
        // No bank is named anywhere in the answer.
        assertThat(stocked.toString()).doesNotContain(bank.getName()).doesNotContain(bank.getId().toString());
    }

    @Test
    void aDonorWithNoRecordedGroupGetsNoFigure() throws Exception {
        JsonNode answer = read(jwtService.issueToken(donor(null).getUser()));
        assertThat(answer.get("bloodType").isNull()).isTrue();
        assertThat(answer.get("usableUnits").isNull()).isTrue();
        assertThat(answer.get("status").isNull()).isTrue();
        assertThat(answer.get("banksShort").isNull()).isTrue();
    }

    @Test
    void onlyADonorGetsAnAnswer() throws Exception {
        mockMvc.perform(get("/api/donors/me/group-need")
                .header("Authorization", "Bearer " + jwtService.issueToken(user("Group need staff", Role.BLOOD_BANK_STAFF))))
            .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/donors/me/group-need")
                .header("Authorization", "Bearer " + jwtService.issueToken(user("Group need hospital", Role.HOSPITAL_STAFF))))
            .andExpect(status().isForbidden());
        // The URL rule admits ADMIN to /api/donors/**; with no donor profile it is the donor endpoints' usual 404.
        mockMvc.perform(get("/api/donors/me/group-need")
                .header("Authorization", "Bearer " + jwtService.issueToken(user("Group need admin", Role.ADMIN))))
            .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/donors/me/group-need")).andExpect(status().isUnauthorized());
    }

    private JsonNode read(String token) throws Exception {
        String body = mockMvc.perform(get("/api/donors/me/group-need").header("Authorization", "Bearer " + token))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.bankCount").isNumber())
            .andReturn().getResponse().getContentAsString();
        return JSON.readTree(body);
    }

    private Donor donor(BloodType bloodType) {
        Donor donor = new Donor();
        donor.setUser(user("Group need donor", Role.DONOR));
        donor.setBloodType(bloodType);
        donor.setDateOfBirth(LocalDate.of(1995, 1, 1));
        donor.setGender(Gender.PREFER_NOT_TO_SAY);
        donor.setAddress("Makeni");
        return donorRepository.save(donor);
    }

    private User user(String name, Role role) {
        User user = new User();
        user.setFullName(name);
        user.setPhone(PhoneNumber.normalize("073" + String.format("%06d", PHONE_SEQUENCE.incrementAndGet())));
        user.setPasswordHash("not-used-no-sign-in-here");
        user.setRole(role);
        if (role != Role.DONOR) user.setEmail("group.need.it." + UUID.randomUUID() + "@example.com");
        user.setStatus(AccountStatus.ACTIVE);
        return userRepository.save(user);
    }

    private BloodBank bank() {
        BloodBank bank = new BloodBank();
        bank.setName("Group Need Bank " + UUID.randomUUID().toString().substring(0, 8));
        bank.setLocation("Makeni");
        bank.setContactPhone("076 000 000");
        return bloodBankRepository.save(bank);
    }
}
