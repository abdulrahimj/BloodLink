package com.bloodlink.donor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;

import org.junit.jupiter.api.Test;

import com.bloodlink.web.error.InvalidFieldException;

/**
 * Business Rule 45's age rule: 18 to 65 on the day of registration. frontend/src/lib/donorAge.test.js runs the same
 * cases against the browser's twin.
 */
class DonorAgeTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 12, 12);

    @Test
    void acceptsEighteenToSixtyFiveInclusive() {
        assertThat(DonorAge.problemWith(LocalDate.of(2008, 12, 12), TODAY)).isNull();   // 18 today
        assertThat(DonorAge.problemWith(LocalDate.of(1960, 12, 13), TODAY)).isNull();   // 65, 66 tomorrow
        assertThat(DonorAge.problemWith(LocalDate.of(1990, 6, 1), TODAY)).isNull();
    }

    @Test
    void refusesUnderEighteen() {
        assertThat(DonorAge.problemWith(LocalDate.of(2008, 12, 13), TODAY)).isEqualTo(DonorAge.TOO_YOUNG); // 18 tomorrow
        assertThat(DonorAge.problemWith(TODAY, TODAY)).isEqualTo(DonorAge.TOO_YOUNG);
    }

    @Test
    void refusesOverSixtyFive() {
        assertThat(DonorAge.problemWith(LocalDate.of(1960, 12, 12), TODAY)).isEqualTo(DonorAge.TOO_OLD); // 66 today
        assertThat(DonorAge.problemWith(LocalDate.of(1850, 1, 1), TODAY)).isEqualTo(DonorAge.TOO_OLD);
    }

    @Test
    void refusesAFutureDateAndAMissingOne() {
        assertThat(DonorAge.problemWith(LocalDate.of(2026, 12, 13), TODAY)).isEqualTo(DonorAge.IN_FUTURE);
        assertThat(DonorAge.problemWith(null, TODAY)).isEqualTo(DonorAge.MISSING);
    }

    @Test
    void someoneBornOnTwentyNinthFebruaryTurnsEighteenOnFirstMarchInAnOrdinaryYear() {
        LocalDate born = LocalDate.of(2008, 2, 29);
        assertThat(DonorAge.problemWith(born, LocalDate.of(2026, 2, 28))).isEqualTo(DonorAge.TOO_YOUNG);
        assertThat(DonorAge.problemWith(born, LocalDate.of(2026, 3, 1))).isNull();
        assertThat(DonorAge.ageOn(born, LocalDate.of(2026, 3, 1))).isEqualTo(18);
    }

    @Test
    void checkRefusesWithAFieldErrorOnDateOfBirth() {
        assertThatThrownBy(() -> DonorAge.check(LocalDate.of(2010, 1, 1), TODAY))
            .isInstanceOf(InvalidFieldException.class)
            .hasMessage(DonorAge.TOO_YOUNG)
            .extracting("field").isEqualTo("dateOfBirth");
    }
}
