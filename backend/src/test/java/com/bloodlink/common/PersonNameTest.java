package com.bloodlink.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.junit.jupiter.api.Test;

import com.bloodlink.web.error.InvalidFieldException;

/**
 * Business Rule 45's name rule. frontend/src/lib/personName.test.js runs the same cases against the browser's twin,
 * so a case added here belongs there too.
 */
class PersonNameTest {

    @ParameterizedTest
    @ValueSource(strings = {
        "Aminata Kamara",
        "Mary-Jane Koroma",
        "Mohamed S. Kamara",
        "O'Neil Bangura",
        "Bénédicte Sesay",
        "Isatu K. Bangura",
        "Abu Bakarr Kamara Jr.",
        "M.S. Kamara Conteh",
        "aminata kamara",
        "FATMATA CONTEH",
    })
    void acceptsRealNames(String name) {
        assertThat(PersonName.problemWith(name)).isNull();
        assertThat(PersonName.normalize(name)).isEqualTo(name);
    }

    @Test
    void tidiesSpacingCurlyApostrophesAndAccentsWithoutChangingCapitals() {
        assertThat(PersonName.normalize("  Aminata   Kamara  ")).isEqualTo("Aminata Kamara");
        assertThat(PersonName.normalize("Aminata\tKamara")).isEqualTo("Aminata Kamara");
        assertThat(PersonName.normalize("Aminata Kamara")).isEqualTo("Aminata Kamara");
        assertThat(PersonName.normalize("O’Neil Bangura")).isEqualTo("O'Neil Bangura");
        // "é" typed as e plus a separate accent becomes the one letter é.
        assertThat(PersonName.normalize("Bénédicte Sesay")).isEqualTo("Bénédicte Sesay");
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   ", "\t"})
    void refusesAnEmptyName(String name) {
        assertThat(PersonName.problemWith(name)).isEqualTo(PersonName.BLANK);
    }

    @Test
    void refusesANameOverOneHundredCharacters() {
        String hundredAndOne = "A".repeat(50) + " " + "B".repeat(50);
        assertThat(PersonName.problemWith(hundredAndOne)).isEqualTo(PersonName.TOO_LONG);
        assertThat(PersonName.problemWith("A".repeat(50) + " " + "B".repeat(49))).isNull();
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "John123 Kamara|A name can't contain numbers.",
        "Aminata Kamara 2|A name can't contain numbers.",
        "Амината Kamara|Use English letters for the name. Accents such as é are fine.",
        "محمد Kamara|Use English letters for the name. Accents such as é are fine.",
        "F@tmata Conteh|A name can only contain letters, spaces, hyphens (-), apostrophes (') and full stops (.).",
        "Aminata_Kamara Sesay|A name can only contain letters, spaces, hyphens (-), apostrophes (') and full stops (.).",
        "<script> Kamara|A name can only contain letters, spaces, hyphens (-), apostrophes (') and full stops (.).",
        "Aminata Kamara!|A name can only contain letters, spaces, hyphens (-), apostrophes (') and full stops (.).",
    })
    void refusesNumbersOtherAlphabetsAndSymbols(String name, String message) {
        assertThat(PersonName.problemWith(name)).isEqualTo(message);
    }

    @Test
    void refusesEmojiAndInvisibleCharacters() {
        assertThat(PersonName.problemWith("Aminata Kamara 😀")).isEqualTo(PersonName.HAS_SYMBOL);
        // A zero-width space and a right-to-left override: invisible, and able to make one name look like another.
        assertThat(PersonName.problemWith("Aminata​ Kamara")).isEqualTo(PersonName.HAS_SYMBOL);
        assertThat(PersonName.problemWith("Aminata ‮Kamara")).isEqualTo(PersonName.HAS_SYMBOL);
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "-Aminata Kamara", "Aminata Kamara-", "Mary--Jane Koroma", "Mary- Jane Koroma", "O' Neil Bangura",
        "'Aminata Kamara", "Mohamed S.. Kamara", ". Kamara Aminata", "Mohamed .S Kamara", "Mary-.Jane Koroma",
    })
    void refusesMisplacedPunctuation(String name) {
        assertThat(PersonName.problemWith(name)).isEqualTo(PersonName.BAD_PUNCTUATION);
    }

    @ParameterizedTest
    @ValueSource(strings = {"Aminata", "A. Kamara", "M.S. Kamara", "Aminata K.", "A B"})
    void refusesFewerThanTwoRealNames(String name) {
        assertThat(PersonName.problemWith(name)).isEqualTo(PersonName.NEEDS_TWO_NAMES);
    }

    @Test
    void normalizeRefusesWithAFieldErrorOnFullName() {
        assertThatThrownBy(() -> PersonName.normalize("John123 Kamara"))
            .isInstanceOf(InvalidFieldException.class)
            .hasMessage(PersonName.HAS_NUMBER)
            .extracting("field").isEqualTo("fullName");
    }
}
