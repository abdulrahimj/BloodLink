package com.bloodlink.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

import com.bloodlink.web.error.InvalidFieldException;

/**
 * Business Rule 45's facility name rule. frontend/src/lib/facilityForm.test.js runs the same cases against the twin.
 */
class FacilityNameTest {

    @ParameterizedTest
    @ValueSource(strings = {
        "Holy Spirit Blood Bank", "Makeni Regional Hospital", "34 Military Hospital", "St. John's Hospital",
        "Princess Christian Maternity Hospital (PCMH)", "Kabala Road Blood Bank", "Mercy & Hope Clinic",
        "Hôpital Sainte-Anne", "Government Hospital, Magburaka", "Arab Hospital Ltd.", "Teko Barracks Hospital 2",
    })
    void acceptsRealFacilityNames(String name) {
        assertThat(FacilityName.problemWith(name)).isNull();
        assertThat(FacilityName.normalize(name)).isEqualTo(name);
    }

    @Test
    void tidiesSpacingAndApostrophes() {
        assertThat(FacilityName.normalize("  Holy   Spirit\tBlood Bank  ")).isEqualTo("Holy Spirit Blood Bank");
        assertThat(FacilityName.normalize("St’ John Hospital")).isEqualTo("St' John Hospital");
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   "})
    void refusesAnEmptyName(String name) {
        assertThat(FacilityName.problemWith(name)).isEqualTo(FacilityName.BLANK);
    }

    @Test
    void refusesANameOverOneHundredCharacters() {
        assertThat(FacilityName.problemWith("H".repeat(101))).isEqualTo(FacilityName.TOO_LONG);
        assertThat(FacilityName.problemWith("H".repeat(100))).isNull();
    }

    @Test
    void refusesAnotherAlphabet() {
        assertThat(FacilityName.problemWith("Больница Makeni")).isEqualTo(FacilityName.OTHER_SCRIPT);
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "Holy Spirit Hospital!", "Hospital #2", "Makeni @ Hospital", "Holy Spirit 🏥", "Holy​Spirit Hospital",
        "<script>Hospital</script>", "Holy Spirit; Hospital", "Makeni_Hospital", "١٢ Hospital",
    })
    void refusesSymbolsEmojiInvisibleCharactersAndOtherDigits(String name) {
        assertThat(FacilityName.problemWith(name)).isEqualTo(FacilityName.HAS_SYMBOL);
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "-Holy Spirit", "Holy Spirit &", "Holy Spirit -", "Holy -- Spirit", "Holy ,. Spirit", "Makeni (Hospital",
        "Makeni Hospital)", "Makeni ( PCMH)", "Makeni (PCMH )", "Makeni ((PCMH))", "(PCMH Makeni", ")Makeni",
        "'Makeni Hospital", ".Makeni Hospital",
    })
    void refusesMarksOutOfPlaceAndUnpairedBrackets(String name) {
        assertThat(FacilityName.problemWith(name)).isEqualTo(FacilityName.BAD_PUNCTUATION);
    }

    @ParameterizedTest
    @ValueSource(strings = {"12345", "A & B", "AB 12"})
    void needsAtLeastThreeLetters(String name) {
        assertThat(FacilityName.problemWith(name)).isEqualTo(FacilityName.TOO_FEW_LETTERS);
        assertThat(FacilityName.problemWith("ABC 12")).isNull();
    }

    @Test
    void normalizeRefusesOnTheNameField() {
        assertThatThrownBy(() -> FacilityName.normalize("H0spital!"))
            .isInstanceOfSatisfying(InvalidFieldException.class, e -> {
                assertThat(e.getField()).isEqualTo("name");
                assertThat(e.getMessage()).isEqualTo(FacilityName.HAS_SYMBOL);
            });
    }
}
