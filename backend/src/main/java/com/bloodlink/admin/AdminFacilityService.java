package com.bloodlink.admin;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.function.Predicate;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.admin.dto.CreateFacilityPayload;
import com.bloodlink.admin.dto.EditFacilityPayload;
import com.bloodlink.audit.AuditLogService;
import com.bloodlink.bloodbank.dto.BloodBankResponse;
import com.bloodlink.common.AreaName;
import com.bloodlink.common.FacilityName;
import com.bloodlink.common.FacilityPhone;
import com.bloodlink.common.TypedText;
import com.bloodlink.domain.BloodBank;
import com.bloodlink.domain.Hospital;
import com.bloodlink.hospital.dto.HospitalResponse;
import com.bloodlink.repository.BloodBankRepository;
import com.bloodlink.repository.HospitalRepository;
import com.bloodlink.security.AuthenticatedUser;
import com.bloodlink.web.error.ConflictException;
import com.bloodlink.web.error.NotFoundException;

/**
 * Facilities from the Admin Console (Business Rule 19): creating blood banks and hospitals and, since December 2026,
 * editing an existing one's name, location and contact phone. Never deleting one: the Audit Log, append-only, points at
 * every facility it records, and the seeded ones carry stock, donations and requests.
 * A new bank needs no stock rows (missing groups read as 0), and each creation and each edit is audit-logged in the same
 * transaction.
 */
@Service
public class AdminFacilityService {

    private final BloodBankRepository bloodBankRepository;
    private final HospitalRepository hospitalRepository;
    private final AuditLogService auditLogService;

    AdminFacilityService(
        BloodBankRepository bloodBankRepository,
        HospitalRepository hospitalRepository,
        AuditLogService auditLogService
    ) {
        this.bloodBankRepository = bloodBankRepository;
        this.hospitalRepository = hospitalRepository;
        this.auditLogService = auditLogService;
    }

    /**
     * Creates a blood bank, refusing a name already used (409), compared case-insensitively like V14's index.
     * If two administrators race past the check, the index violation is translated into the same message.
     */
    @Transactional
    public BloodBankResponse createBloodBank(CreateFacilityPayload payload, AuthenticatedUser principal) {
        String name = normaliseName(payload.name());
        if (bloodBankRepository.existsByNameIgnoreCase(name)) {
            throw duplicate("blood bank", name);
        }

        BloodBank bank = new BloodBank();
        bank.setName(name);
        bank.setLocation(AreaName.normalizeLocation(payload.location()));
        bank.setContactPhone(FacilityPhone.normalize(payload.contactPhone()));

        BloodBank saved;
        try {
            // Flushed now, not at commit, so a lost race surfaces here as the
            // unique-index violation and can be reported as a duplicate name.
            saved = bloodBankRepository.saveAndFlush(bank);
        } catch (DataIntegrityViolationException raced) {
            throw duplicate("blood bank", name);
        }

        auditLogService.recordBloodBankCreated(principal.getId(), saved, describe("blood bank", saved.getName(),
            saved.getLocation(), saved.getContactPhone()));

        return new BloodBankResponse(saved.getId(), saved.getName(), saved.getLocation(), saved.getContactPhone());
    }

    /** Creates a hospital with the same rules as createBloodBank; a hospital may share a name with a blood bank,
     * since uniqueness is within a type only. */
    @Transactional
    public HospitalResponse createHospital(CreateFacilityPayload payload, AuthenticatedUser principal) {
        String name = normaliseName(payload.name());
        if (hospitalRepository.existsByNameIgnoreCase(name)) {
            throw duplicate("hospital", name);
        }

        Hospital hospital = new Hospital();
        hospital.setName(name);
        hospital.setLocation(AreaName.normalizeLocation(payload.location()));
        hospital.setContactPhone(FacilityPhone.normalize(payload.contactPhone()));

        Hospital saved;
        try {
            saved = hospitalRepository.saveAndFlush(hospital);
        } catch (DataIntegrityViolationException raced) {
            throw duplicate("hospital", name);
        }

        auditLogService.recordHospitalCreated(principal.getId(), saved, describe("hospital", saved.getName(),
            saved.getLocation(), saved.getContactPhone()));

        return new HospitalResponse(saved.getId(), saved.getName(), saved.getLocation(), saved.getContactPhone());
    }

    /**
     * Edits a blood bank's name, location and contact phone (Business Rule 19), the payload being the full desired state.
     * The row is locked first, so two administrators editing one bank take turns and the second judges the first's
     * result. Only fields that really change are judged and stored ({@link #planEdit}); a renamed bank's name must be
     * unused by any other bank, case-insensitively (409), a lost race against V14's index being the same 409. An edit
     * that changes nothing writes nothing and records nothing. Staff, stock, requests and donations follow by id, so
     * every screen shows the new values at its next read.
     */
    @Transactional
    public BloodBankResponse editBloodBank(UUID bloodBankId, EditFacilityPayload payload, AuthenticatedUser principal) {
        BloodBank bank = bloodBankRepository.lockById(bloodBankId)
            .orElseThrow(() -> new NotFoundException("No blood bank found for this id."));

        EditPlan plan = planEdit(bank.getName(), bank.getLocation(), bank.getContactPhone(), payload,
            name -> bloodBankRepository.existsByNameIgnoreCaseAndIdNot(name, bloodBankId), "blood bank");
        if (plan.details() != null) {
            bank.setName(plan.name());
            bank.setLocation(plan.location());
            bank.setContactPhone(plan.contactPhone());
            try {
                bloodBankRepository.saveAndFlush(bank);
            } catch (DataIntegrityViolationException raced) {
                throw duplicate("blood bank", plan.name());
            }
            auditLogService.recordBloodBankEdited(principal.getId(), bank, plan.details());
        }
        return new BloodBankResponse(bank.getId(), bank.getName(), bank.getLocation(), bank.getContactPhone());
    }

    /** Edits a hospital with the same rules as editBloodBank; its name need be unused among hospitals only. */
    @Transactional
    public HospitalResponse editHospital(UUID hospitalId, EditFacilityPayload payload, AuthenticatedUser principal) {
        Hospital hospital = hospitalRepository.lockById(hospitalId)
            .orElseThrow(() -> new NotFoundException("No hospital found for this id."));

        EditPlan plan = planEdit(hospital.getName(), hospital.getLocation(), hospital.getContactPhone(), payload,
            name -> hospitalRepository.existsByNameIgnoreCaseAndIdNot(name, hospitalId), "hospital");
        if (plan.details() != null) {
            hospital.setName(plan.name());
            hospital.setLocation(plan.location());
            hospital.setContactPhone(plan.contactPhone());
            try {
                hospitalRepository.saveAndFlush(hospital);
            } catch (DataIntegrityViolationException raced) {
                throw duplicate("hospital", plan.name());
            }
            auditLogService.recordHospitalEdited(principal.getId(), hospital, plan.details());
        }
        return new HospitalResponse(hospital.getId(), hospital.getName(), hospital.getLocation(),
            hospital.getContactPhone());
    }

    /** The values an edit would store, and the audit entry's details; details is null when nothing changes. */
    record EditPlan(String name, String location, String contactPhone, String details) {}

    /**
     * Works out an edit without writing anything. A field sent back as it is stored (after Business Rule 45's tidying)
     * is kept and never judged again, so a value entered before those rules survives an edit of another field; a field
     * that changes meets its shared rule (a 400 on that field, from FacilityName, AreaName's location wording or
     * FacilityPhone) and is stored as that rule tidies it. A phone typed another way but normalising to the stored
     * number is no change. A new name must not be taken by another facility of the same kind (nameTaken; a 409), while
     * changing only its capitals passes, since the facility itself is left out of that check.
     */
    static EditPlan planEdit(String currentName, String currentLocation, String currentPhone, EditFacilityPayload payload,
                             Predicate<String> nameTaken, String kind) {
        String name = TypedText.tidy(payload.name()).equals(currentName) ? currentName : normaliseName(payload.name());
        String location = TypedText.tidy(payload.location()).equals(currentLocation)
            ? currentLocation : AreaName.normalizeLocation(payload.location());
        String contactPhone = TypedText.tidy(payload.contactPhone()).equals(currentPhone)
            ? currentPhone : FacilityPhone.normalize(payload.contactPhone());

        List<String> changes = new ArrayList<>();
        if (!name.equals(currentName)) {
            if (nameTaken.test(name)) {
                throw duplicate(kind, name);
            }
            changes.add("Name changed from " + currentName + " to " + name + ".");
        }
        if (!location.equals(currentLocation)) {
            changes.add("Location changed from " + currentLocation + " to " + location + ".");
        }
        if (!contactPhone.equals(currentPhone)) {
            changes.add("Contact phone changed from " + currentPhone + " to " + contactPhone + ".");
        }
        return new EditPlan(name, location, contactPhone, changes.isEmpty() ? null : String.join(" ", changes));
    }

    /**
     * The name as stored: checked by FacilityName (Business Rule 45, a 400 on "name") and tidied, which trims and
     * collapses runs of whitespace, so an extra space cannot slip a duplicate name past the checks.
     */
    static String normaliseName(String raw) {
        return FacilityName.normalize(raw);
    }

    private static ConflictException duplicate(String kind, String name) {
        return new ConflictException("A " + kind + " named \"" + name + "\" already exists.");
    }

    /** The audit entry's details: what was created, as it was at that moment. */
    private static String describe(String kind, String name, String location, String contactPhone) {
        return "Created " + kind + " " + name + ", location " + location + ", contact phone " + contactPhone + ".";
    }
}
