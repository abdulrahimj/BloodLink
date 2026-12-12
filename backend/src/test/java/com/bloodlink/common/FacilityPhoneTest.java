package com.bloodlink.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

import com.bloodlink.web.error.InvalidFieldException;

/**
 * Business Rule 45's facility contact phone rule: Business Rule 13's phone rule, on its own field.
 * frontend/src/lib/facilityForm.test.js runs the same cases against the twin.
 */
class FacilityPhoneTest {

    @ParameterizedTest
    @ValueSource(strings = {"076900005", "076 900 005", "+23276900005", "+232 76 900 005", " 030 123 456 ", "088123456"})
    void acceptsSierraLeoneNumbersTypedEitherWayAndStoresTheOneFormat(String phone) {
        assertThat(FacilityPhone.problemWith(phone)).isNull();
        assertThat(FacilityPhone.normalize(phone)).matches("\\+232[0-9]{8}");
    }

    @Test
    void storesPlus232AndEightDigits() {
        assertThat(FacilityPhone.normalize("076 900 005")).isEqualTo("+23276900005");
        assertThat(FacilityPhone.normalize("+232 76 900 005")).isEqualTo("+23276900005");
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   "})
    void refusesAnEmptyPhone(String phone) {
        assertThat(FacilityPhone.problemWith(phone)).isEqualTo(FacilityPhone.BLANK);
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "076", "07690000", "0769000051", "+2327690000", "+232769000051", "23276900005", "+44 20 7946 0958",
        "076a900005", "076-900-005", "(076) 900 005", "076 900 005 ext. 12", "++23276900005", "٠٧٦٩٠٠٠٠٥",
    })
    void refusesAnythingButEightDigitsAfterTheCountryCode(String phone) {
        assertThat(FacilityPhone.problemWith(phone)).isEqualTo(FacilityPhone.INVALID);
    }

    @Test
    void theMessageIsBusinessRuleThirteensOwn() {
        assertThat(FacilityPhone.INVALID).isEqualTo(
            "Enter a valid Sierra Leone phone number — 8 digits after the country code, e.g. 076900005 or +232 76 900 005.");
    }

    @Test
    void normalizeRefusesOnTheContactPhoneField() {
        assertThatThrownBy(() -> FacilityPhone.normalize("076"))
            .isInstanceOfSatisfying(InvalidFieldException.class, e -> {
                assertThat(e.getField()).isEqualTo("contactPhone");
                assertThat(e.getMessage()).isEqualTo(FacilityPhone.INVALID);
            });
    }
}
