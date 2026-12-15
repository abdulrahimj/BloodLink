package com.bloodlink.admin;

import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.bloodlink.admin.dto.CreateFacilityPayload;
import com.bloodlink.admin.dto.EditFacilityPayload;
import com.bloodlink.bloodbank.dto.BloodBankResponse;
import com.bloodlink.hospital.dto.HospitalResponse;
import com.bloodlink.security.AuthenticatedUser;

import jakarta.validation.Valid;

/**
 * Adding blood banks and hospitals (POST) and editing an existing one's name, location and contact phone (PATCH,
 * December 2026), Business Rule 19; listing stays on the public GETs, and there is no delete.
 * No role check here: SecurityConfig restricts /api/admin/** to ADMIN.
 */
@RestController
@RequestMapping("/api/admin")
public class AdminFacilityController {

    private final AdminFacilityService adminFacilityService;

    AdminFacilityController(AdminFacilityService adminFacilityService) {
        this.adminFacilityService = adminFacilityService;
    }

    /** Creates a blood bank. 201 with the new row, in GET /api/blood-banks' shape. */
    @PostMapping("/blood-banks")
    public ResponseEntity<BloodBankResponse> createBloodBank(
        @Valid @RequestBody CreateFacilityPayload payload,
        @AuthenticationPrincipal AuthenticatedUser principal
    ) {
        return ResponseEntity.status(HttpStatus.CREATED).body(adminFacilityService.createBloodBank(payload, principal));
    }

    /** Creates a hospital. 201 with the new row, in GET /api/hospitals' shape. */
    @PostMapping("/hospitals")
    public ResponseEntity<HospitalResponse> createHospital(
        @Valid @RequestBody CreateFacilityPayload payload,
        @AuthenticationPrincipal AuthenticatedUser principal
    ) {
        return ResponseEntity.status(HttpStatus.CREATED).body(adminFacilityService.createHospital(payload, principal));
    }

    /** Edits a blood bank: the full desired { name, location, contactPhone }. 200 with the row as it now stands. */
    @PatchMapping("/blood-banks/{bloodBankId}")
    public BloodBankResponse editBloodBank(
        @PathVariable UUID bloodBankId,
        @RequestBody EditFacilityPayload payload,
        @AuthenticationPrincipal AuthenticatedUser principal
    ) {
        return adminFacilityService.editBloodBank(bloodBankId, payload, principal);
    }

    /** Edits a hospital, by the same rules. 200 with the row as it now stands. */
    @PatchMapping("/hospitals/{hospitalId}")
    public HospitalResponse editHospital(
        @PathVariable UUID hospitalId,
        @RequestBody EditFacilityPayload payload,
        @AuthenticationPrincipal AuthenticatedUser principal
    ) {
        return adminFacilityService.editHospital(hospitalId, payload, principal);
    }
}
