package com.bloodlink.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;

import com.bloodlink.admin.dto.CreateFacilityPayload;
import com.bloodlink.admin.dto.EditFacilityPayload;
import com.bloodlink.audit.AuditLogService;
import com.bloodlink.bloodbank.dto.BloodBankResponse;
import com.bloodlink.domain.BloodBank;
import com.bloodlink.domain.Hospital;
import com.bloodlink.domain.enums.Role;
import com.bloodlink.hospital.dto.HospitalResponse;
import com.bloodlink.repository.BloodBankRepository;
import com.bloodlink.repository.HospitalRepository;
import com.bloodlink.security.AuthenticatedUser;
import com.bloodlink.web.error.ConflictException;
import com.bloodlink.web.error.InvalidFieldException;
import com.bloodlink.web.error.NotFoundException;

/**
 * Business Rule 19's service logic: names normalised, duplicates refused before any write, a lost index race
 * still a duplicate, and creations audit-logged. The database half is AdminFacilityCreationIT.
 */
@ExtendWith(MockitoExtension.class)
class AdminFacilityServiceTest {

    private static final UUID ADMIN_ID = UUID.randomUUID();

    @Mock private BloodBankRepository bloodBankRepository;
    @Mock private HospitalRepository hospitalRepository;
    @Mock private AuditLogService auditLogService;

    private AdminFacilityService service;

    @BeforeEach
    void setUp() {
        service = new AdminFacilityService(bloodBankRepository, hospitalRepository, auditLogService);
    }

    private static AuthenticatedUser admin() {
        return new AuthenticatedUser(ADMIN_ID, "+23276000099", "hash", Role.ADMIN);
    }

    @Test
    void namesAreTrimmedAndInnerSpacesCollapsed() {
        assertThat(AdminFacilityService.normaliseName("  Holy   Spirit\tBlood Bank  "))
            .isEqualTo("Holy Spirit Blood Bank");
    }

    @Test
    void aBloodBankIsStoredNormalisedAndLoggedAgainstTheAdministrator() {
        when(bloodBankRepository.existsByNameIgnoreCase("Kabala Road Blood Bank")).thenReturn(false);
        when(bloodBankRepository.saveAndFlush(any(BloodBank.class))).thenAnswer(call -> {
            BloodBank bank = call.getArgument(0);
            bank.setId(UUID.randomUUID());
            return bank;
        });

        BloodBankResponse created = service.createBloodBank(
            new CreateFacilityPayload(" Kabala  Road Blood Bank ", " Kabala Road ", " 076 111 222 "), admin());

        assertThat(created.name()).isEqualTo("Kabala Road Blood Bank");
        assertThat(created.location()).isEqualTo("Kabala Road");
        assertThat(created.contactPhone()).isEqualTo("+23276111222");
        verify(auditLogService).recordBloodBankCreated(eq(ADMIN_ID), any(BloodBank.class),
            contains("Created blood bank Kabala Road Blood Bank"));
    }

    @Test
    void aDuplicateBloodBankIsRefusedBeforeAnythingIsWrittenOrLogged() {
        when(bloodBankRepository.existsByNameIgnoreCase("Holy Spirit Blood Bank")).thenReturn(true);

        assertThatThrownBy(() -> service.createBloodBank(
                new CreateFacilityPayload("Holy Spirit Blood Bank", "Makeni", "076 900 111"), admin()))
            .isInstanceOf(ConflictException.class)
            .hasMessage("A blood bank named \"Holy Spirit Blood Bank\" already exists.");

        verify(bloodBankRepository, never()).saveAndFlush(any());
        verifyNoInteractions(auditLogService);
    }

    @Test
    void losingARaceOnTheUniqueIndexIsStillReportedAsADuplicateName() {
        when(hospitalRepository.existsByNameIgnoreCase("Teko Hospital")).thenReturn(false);
        when(hospitalRepository.saveAndFlush(any(Hospital.class)))
            .thenThrow(new DataIntegrityViolationException("uq_hospitals_name"));

        assertThatThrownBy(() -> service.createHospital(
                new CreateFacilityPayload("Teko Hospital", "Makeni", "076 900 111"), admin()))
            .isInstanceOf(ConflictException.class)
            .hasMessage("A hospital named \"Teko Hospital\" already exists.");

        verifyNoInteractions(auditLogService);
    }

    @Test
    void aHospitalIsLoggedAsAHospitalCreation() {
        when(hospitalRepository.existsByNameIgnoreCase("Teko Hospital")).thenReturn(false);
        when(hospitalRepository.saveAndFlush(any(Hospital.class))).thenAnswer(call -> call.getArgument(0));

        HospitalResponse created = service.createHospital(
            new CreateFacilityPayload("Teko Hospital", "Teko Barracks", "076 333 444"), admin());

        assertThat(created.name()).isEqualTo("Teko Hospital");
        verify(auditLogService).recordHospitalCreated(eq(ADMIN_ID), any(Hospital.class),
            eq("Created hospital Teko Hospital, location Teko Barracks, contact phone +23276333444."));
    }
    // ---------- editing (December 2026) ----------

    @Test
    void anEditJudgesOnlyTheFieldsThatChangeAndDescribesEachChange() {
        AdminFacilityService.EditPlan plan = AdminFacilityService.planEdit("Old Bank", "Old Town", "076-111 999",
            new EditFacilityPayload("  New   Bank ", "Old Town", "076-111 999"), name -> false, "blood bank");

        assertThat(plan.name()).isEqualTo("New Bank");
        // The phone, stored before Business Rule 45 and sent back unchanged, is kept without being judged.
        assertThat(plan.contactPhone()).isEqualTo("076-111 999");
        assertThat(plan.details()).isEqualTo("Name changed from Old Bank to New Bank.");
    }

    @Test
    void anEditThatChangesNothingHasNoDetailsEvenWithThePhoneTypedAnotherWay() {
        AdminFacilityService.EditPlan plan = AdminFacilityService.planEdit("Holy Spirit Blood Bank", "Makeni",
            "+23276111222", new EditFacilityPayload("Holy Spirit Blood Bank", " Makeni ", "076 111 222"),
            name -> { throw new AssertionError("an unchanged name is not checked for a clash"); }, "blood bank");

        assertThat(plan.details()).isNull();
        assertThat(plan.contactPhone()).isEqualTo("+23276111222");
    }

    @Test
    void aChangedFieldMustMeetItsRuleAndANewNameMustBeFree() {
        assertThatThrownBy(() -> AdminFacilityService.planEdit("Old Bank", "Old Town", "+23276111222",
                new EditFacilityPayload("Old Bank", "12345", "+23276111222"), name -> false, "blood bank"))
            .isInstanceOf(InvalidFieldException.class);
        assertThatThrownBy(() -> AdminFacilityService.planEdit("Old Bank", "Old Town", "+23276111222",
                new EditFacilityPayload("Taken Bank", "Old Town", "+23276111222"), name -> true, "blood bank"))
            .isInstanceOf(ConflictException.class)
            .hasMessage("A blood bank named \"Taken Bank\" already exists.");
    }

    @Test
    void editingAnUnknownFacilityIsA404AndAnUnchangedEditRecordsNothing() {
        UUID missing = UUID.randomUUID();
        when(bloodBankRepository.lockById(missing)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.editBloodBank(missing, new EditFacilityPayload("A Bank", "Makeni", "076111222"),
                admin()))
            .isInstanceOf(NotFoundException.class);

        Hospital hospital = new Hospital();
        hospital.setId(UUID.randomUUID());
        hospital.setName("Teko Hospital");
        hospital.setLocation("Teko Barracks");
        hospital.setContactPhone("+23276333444");
        when(hospitalRepository.lockById(hospital.getId())).thenReturn(Optional.of(hospital));

        HospitalResponse same = service.editHospital(hospital.getId(),
            new EditFacilityPayload("Teko Hospital", "Teko Barracks", "076 333 444"), admin());

        assertThat(same.name()).isEqualTo("Teko Hospital");
        verify(hospitalRepository, never()).saveAndFlush(any(Hospital.class));
        verifyNoInteractions(auditLogService);
    }
}
