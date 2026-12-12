package com.bloodlink.admin.dto;

import com.bloodlink.common.ValidFacilityField;
import com.bloodlink.common.ValidFacilityField.Field;

/**
 * Payload for creating a blood bank or hospital (Business Rule 19). Each field meets its shared rule (Business Rule
 * 45): the name FacilityName, the location AreaName's location wording, the contact phone FacilityPhone. The phone is
 * kept as entered (display only, a landline or an extension allowed), never converted as a person's phone is.
 */
public record CreateFacilityPayload(

    @ValidFacilityField(Field.NAME)
    String name,

    @ValidFacilityField(Field.LOCATION)
    String location,

    @ValidFacilityField(Field.CONTACT_PHONE)
    String contactPhone
) {}
