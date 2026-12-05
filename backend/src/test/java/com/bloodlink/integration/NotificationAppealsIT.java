package com.bloodlink.integration;

import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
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
import com.bloodlink.domain.Donor;
import com.bloodlink.domain.Notification;
import com.bloodlink.domain.User;
import com.bloodlink.domain.enums.AccountStatus;
import com.bloodlink.domain.enums.BloodType;
import com.bloodlink.domain.enums.Gender;
import com.bloodlink.domain.enums.NotificationType;
import com.bloodlink.domain.enums.Role;
import com.bloodlink.repository.BloodBankRepository;
import com.bloodlink.repository.DonorRepository;
import com.bloodlink.repository.NotificationRepository;
import com.bloodlink.repository.UserRepository;
import com.bloodlink.security.JwtService;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class NotificationAppealsIT {

    private static final AtomicInteger PHONE_SEQUENCE = new AtomicInteger();

    @Autowired private MockMvc mockMvc;
    @Autowired private BloodBankRepository bloodBankRepository;
    @Autowired private DonorRepository donorRepository;
    @Autowired private NotificationRepository notificationRepository;
    @Autowired private UserRepository userRepository;
    @Autowired private JwtService jwtService;

    @Test
    void donorGetsTheirCompleteAppealListWithDetailsAndOtherRolesAreRefused() throws Exception {
        BloodBank bank = bank();
        User donor = donor("Appeal inbox owner").getUser();
        User otherDonor = donor("Different appeal inbox").getUser();
        User bankStaff = user("Appeal inbox staff", Role.BLOOD_BANK_STAFF);

        List<Notification> ownerAppeals = new ArrayList<>();
        Instant firstTime = Instant.parse("2026-01-01T00:00:00Z");
        for (int index = 0; index < 51; index++) {
            ownerAppeals.add(appeal(donor, bank, firstTime.plusSeconds(index), index == 50));
        }
        notificationRepository.saveAll(ownerAppeals);
        notificationRepository.save(appeal(otherDonor, bank, firstTime.plusSeconds(100), false));

        mockMvc.perform(get("/api/notifications/appeals")
                .header("Authorization", bearer(jwtService.issueToken(donor))))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$", hasSize(51)))
            .andExpect(jsonPath("$[0].bloodType").value("A+"))
            .andExpect(jsonPath("$[0].bloodBankName").value(bank.getName()))
            .andExpect(jsonPath("$[0].message").value("Please donate if able."))
            .andExpect(jsonPath("$[0].accepted").value(true))
            .andExpect(jsonPath("$[0].createdAt").value("2026-01-01T00:00:50Z"))
            .andExpect(jsonPath("$[50].bloodType").value("O-"));

        mockMvc.perform(get("/api/notifications/appeals")
                .header("Authorization", bearer(jwtService.issueToken(bankStaff))))
            .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/notifications/appeals"))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void unreadAppealCountIncludesOnlyUnreadAppealsForTheSignedInDonor() throws Exception {
        BloodBank bank = bank();
        User donor = donor("Unread appeal count owner").getUser();
        User otherDonor = donor("Different unread appeal count").getUser();
        User bankStaff = user("Unread appeal count staff", Role.BLOOD_BANK_STAFF);
        Instant createdAt = Instant.parse("2026-02-01T00:00:00Z");

        Notification unreadAppeal = appeal(donor, bank, createdAt, false);
        Notification anotherUnreadAppeal = appeal(donor, bank, createdAt.plusSeconds(1), true);
        Notification readAppeal = appeal(donor, bank, createdAt.plusSeconds(2), false);
        readAppeal.setRead(true);
        Notification unrelatedUnreadNotification = new Notification();
        unrelatedUnreadNotification.setRecipient(donor);
        unrelatedUnreadNotification.setMessage("A non-appeal notification.");
        unrelatedUnreadNotification.setType(NotificationType.LOW_STOCK_ALERT);
        unrelatedUnreadNotification.setCreatedAt(createdAt.plusSeconds(3));

        notificationRepository.saveAll(List.of(
            unreadAppeal,
            anotherUnreadAppeal,
            readAppeal,
            unrelatedUnreadNotification,
            appeal(otherDonor, bank, createdAt.plusSeconds(4), false)
        ));

        mockMvc.perform(get("/api/notifications/unread-appeal-count")
                .header("Authorization", bearer(jwtService.issueToken(donor))))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.unreadCount").value(2));

        mockMvc.perform(get("/api/notifications/unread-appeal-count")
                .header("Authorization", bearer(jwtService.issueToken(bankStaff))))
            .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/notifications/unread-appeal-count"))
            .andExpect(status().isUnauthorized());
    }

    private Notification appeal(User recipient, BloodBank bank, Instant createdAt, boolean accepted) {
        Notification notification = new Notification();
        notification.setRecipient(recipient);
        notification.setSourceBloodBank(bank);
        notification.setBloodType(accepted ? BloodType.A_POSITIVE : BloodType.O_NEGATIVE);
        notification.setMessage("Please donate if able.");
        notification.setType(NotificationType.DONATION_APPEAL);
        notification.setAccepted(accepted);
        notification.setCreatedAt(createdAt);
        return notification;
    }

    private Donor donor(String name) {
        Donor donor = new Donor();
        donor.setUser(user(name, Role.DONOR));
        donor.setBloodType(BloodType.O_NEGATIVE);
        donor.setDateOfBirth(java.time.LocalDate.of(1995, 1, 1));
        donor.setGender(Gender.PREFER_NOT_TO_SAY);
        donor.setAddress("Makeni");
        return donorRepository.save(donor);
    }

    private User user(String name, Role role) {
        User user = new User();
        user.setFullName(name);
        user.setPhone(PhoneNumber.normalize("074" + String.format("%06d", PHONE_SEQUENCE.incrementAndGet())));
        user.setPasswordHash("not-used-no-sign-in-here");
        user.setRole(role);
        if (role != Role.DONOR) user.setEmail("appeals.it." + UUID.randomUUID() + "@example.com");
        user.setStatus(AccountStatus.ACTIVE);
        return userRepository.save(user);
    }

    private BloodBank bank() {
        BloodBank bank = new BloodBank();
        bank.setName("Appeals Integration Bank " + UUID.randomUUID().toString().substring(0, 8));
        bank.setLocation("Makeni");
        bank.setContactPhone("076 000 000");
        return bloodBankRepository.save(bank);
    }

    private static String bearer(String token) {
        return "Bearer " + token;
    }
}