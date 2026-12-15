package com.bloodlink.admin.dto;

/**
 * Payload for editing a blood bank or hospital (Business Rule 19): the full desired state, all three fields, as the
 * Manage box sends them. Deliberately carries no validation annotations, unlike CreateFacilityPayload: a field sent
 * back unchanged is not judged again (Business Rule 45 never re-judges a stored value), so a name, location or phone
 * entered before those rules can be kept while another field changes. AdminFacilityService judges each field that
 * really changes by its shared rule (FacilityName, AreaName's location wording, FacilityPhone).
 */
public record EditFacilityPayload(String name, String location, String contactPhone) {}
