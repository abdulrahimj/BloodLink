package com.bloodlink.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

import com.bloodlink.web.error.InvalidFieldException;

/**
 * Business Rule 45's facility contact phone rule. frontend/src/lib/facilityForm.test.js runs the same cases.
 */
class FacilityPhoneTest {

    @ParameterizedTest
    @ValueSource(strings = {
        "076 900 005", "076900005", "+232 76 900 005", "+23276900005", "+232-76-900-005", "(022) 223 344",
        "022 223344 ext. 12", "076 900 005 x12", "076 900 005 Ext 4", "076 900 005 x. 7", "+44 20 7946 0958",
    })
    void acceptsRealNumbersLandlinesAndExtensionsKeptAsTyped(String phone) {
        assertThat(FacilityPhone.problemWith(phone)).isNull();
        assertThat(FacilityPhone.normalize(phone)).isEqualTo(phone);
    }

    @Test
    void onlyTheSpacingIsTidiedNeverTheFormat() {
        assertThat(FacilityPhone.normalize(" 076  900 005 ")).isEqualTo("076 900 005");
        assertThat(FacilityPhone.normalize("076900005")).isEqualTo("076900005");
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   "})
    void refusesAnEmptyPhone(String phone) {
        assertThat(FacilityPhone.problemWith(phone)).isEqualTo(FacilityPhone.BLANK);
    }

    @Test
    void refusesAPhoneOverThirtyTwoCharacters() {
        assertThat(FacilityPhone.problemWith("0".repeat(33))).isEqualTo(FacilityPhone.TOO_LONG);
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "076a900005", "076 900 005.", "076/900/005", "076 900 005 ext", "ext. 12", "0769x00005", "076 900 005 #12",
        "076_900_005", "٠٧٦٩٠٠٠٠٥",
    })
    void refusesLettersAndSymbols(String phone) {
        assertThat(FacilityPhone.problemWith(phone)).isEqualTo(FacilityPhone.HAS_SYMBOL);
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "++232 76 900 005", "076 +900 005", "+ 232 76 900 005", "-076 900 005", "076 900 005-", "076--900005",
        "076 - 900 005", "(022 223 344", "022) 223 344", "(022)) 223", "( 022) 223 344", "((022)) 223 344",
    })
    void refusesMarksOutOfPlace(String phone) {
        assertThat(FacilityPhone.problemWith(phone)).isEqualTo(FacilityPhone.BAD_PUNCTUATION);
    }

    @ParameterizedTest
    @ValueSource(strings = {"076", "076 900", "1234567", "1234567890123456", "+232 76 900 005 12345"})
    void needsEightToFifteenDigits(String phone) {
        assertThat(FacilityPhone.problemWith(phone)).isEqualTo(FacilityPhone.DIGIT_COUNT);
        assertThat(FacilityPhone.problemWith("12345678")).isNull();
        assertThat(FacilityPhone.problemWith("123456789012345")).isNull();
    }

    @Test
    void normalizeRefusesOnTheContactPhoneField() {
        assertThatThrownBy(() -> FacilityPhone.normalize("076"))
            .isInstanceOfSatisfying(InvalidFieldException.class, e -> {
                assertThat(e.getField()).isEqualTo("contactPhone");
                assertThat(e.getMessage()).isEqualTo(FacilityPhone.DIGIT_COUNT);
            });
    }
}
