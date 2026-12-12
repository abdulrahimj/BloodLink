package com.bloodlink.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

import com.bloodlink.web.error.InvalidFieldException;

/**
 * Business Rule 45's area rule. frontend/src/lib/areaName.test.js runs the same cases against the browser's twin.
 */
class AreaNameTest {

    @ParameterizedTest
    @ValueSource(strings = {
        "Wusum, Makeni", "12 Lunsar Road", "Off Lunsar Rd.", "Mabanta / Makeni", "Teko Barracks", "Kamakwie-Road",
        "St. Mary's", "Rogbaneh", "Mena Hill", "Makeni", "Old Town, Makeni City",
    })
    void acceptsRealAreas(String area) {
        assertThat(AreaName.problemWith(area)).isNull();
        assertThat(AreaName.normalize(area)).isEqualTo(area);
    }

    @Test
    void tidiesSpacing() {
        assertThat(AreaName.normalize("  Wusum,   Makeni ")).isEqualTo("Wusum, Makeni");
        assertThat(AreaName.normalize("St’ Mary")).isEqualTo("St' Mary");
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   "})
    void refusesAnEmptyArea(String area) {
        assertThat(AreaName.problemWith(area)).isEqualTo(AreaName.BLANK);
    }

    @Test
    void refusesAnAreaOverOneHundredCharacters() {
        assertThat(AreaName.problemWith("W".repeat(101))).isEqualTo(AreaName.TOO_LONG);
        assertThat(AreaName.problemWith("W".repeat(100))).isNull();
    }

    @Test
    void refusesOtherAlphabets() {
        assertThat(AreaName.problemWith("Вусум, Makeni")).isEqualTo(AreaName.OTHER_SCRIPT);
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "Wusum @ Makeni", "Wusum #4", "Wusum; Makeni", "Wusum, Makeni 😀", "Wusum​ Makeni", "١٢ Wusum",
        "<b>Wusum</b>",
    })
    void refusesSymbolsEmojiInvisibleCharactersAndOtherDigits(String area) {
        assertThat(AreaName.problemWith(area)).isEqualTo(AreaName.HAS_SYMBOL);
    }

    @ParameterizedTest
    @ValueSource(strings = {", Wusum", "Wusum,,Makeni", "Wusum -- Makeni", "Wusum,", "-Wusum", "Wusum ,. Makeni", "Wusum/"})
    void refusesMisplacedPunctuation(String area) {
        assertThat(AreaName.problemWith(area)).isEqualTo(AreaName.BAD_PUNCTUATION);
    }

    @ParameterizedTest
    @ValueSource(strings = {"12345", "A1", "4 / 5", "B"})
    void refusesAnAreaWithFewerThanTwoLetters(String area) {
        assertThat(AreaName.problemWith(area)).isEqualTo(AreaName.TOO_FEW_LETTERS);
    }

    @Test
    void normalizeRefusesWithAFieldErrorOnAddress() {
        assertThatThrownBy(() -> AreaName.normalize("12345"))
            .isInstanceOf(InvalidFieldException.class)
            .extracting("field").isEqualTo("address");
    }

    @Test
    void aFacilityLocationFollowsTheSameRuleWordedForALocation() {
        assertThat(AreaName.locationProblem("Kabala Road, Makeni")).isNull();
        assertThat(AreaName.locationProblem("Off Azzolini Hwy.")).isNull();
        assertThat(AreaName.locationProblem("")).isEqualTo("Enter the location.");
        assertThat(AreaName.locationProblem("L".repeat(101))).isEqualTo("A location can be at most 100 characters.");
        assertThat(AreaName.locationProblem("Макени"))
            .isEqualTo("Use English letters for the location. Accents such as é are fine.");
        assertThat(AreaName.locationProblem("Makeni!"))
            .isEqualTo("A location can only contain letters, numbers, spaces and the marks , . - ' /");
        assertThat(AreaName.locationProblem("Makeni,,Road")).isEqualTo(AreaName.BAD_PUNCTUATION);
        assertThat(AreaName.locationProblem("12345")).isEqualTo("Enter the location in words, e.g. Kabala Road, Makeni.");
        assertThat(AreaName.normalizeLocation("  Kabala   Road ")).isEqualTo("Kabala Road");
        assertThatThrownBy(() -> AreaName.normalizeLocation("12345"))
            .isInstanceOf(InvalidFieldException.class)
            .extracting("field").isEqualTo("location");
    }
}
