package com.bloodlink.booking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.time.LocalTime;

import org.junit.jupiter.api.Test;

import com.bloodlink.web.error.InvalidFieldException;

/** Business Rule 29's visit times: half-hour slots from 8:00 am to 4:00 pm, later than now for today, and their words. */
class VisitTimesTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 12, 11);
    private static final LocalTime NOW = LocalTime.of(10, 5);

    @Test
    void halfHourSlotsFromEightToFourAreBookableAndOthersAreRefusedOnVisitTime() {
        for (String time : new String[] {"08:00", "08:30", "12:00", "15:30", "16:00"}) {
            assertThatCode(() -> VisitTimes.requireBookable(LocalTime.parse(time), TODAY.plusDays(1), TODAY, NOW))
                .doesNotThrowAnyException();
        }
        assertThatThrownBy(() -> VisitTimes.requireBookable(LocalTime.of(7, 30), TODAY.plusDays(1), TODAY, NOW))
            .isInstanceOf(InvalidFieldException.class).hasMessage("Choose a time between 8:00 am and 4:00 pm");
        assertThatThrownBy(() -> VisitTimes.requireBookable(LocalTime.of(16, 30), TODAY.plusDays(1), TODAY, NOW))
            .isInstanceOf(InvalidFieldException.class).hasMessage("Choose a time between 8:00 am and 4:00 pm");
        assertThatThrownBy(() -> VisitTimes.requireBookable(LocalTime.of(9, 15), TODAY.plusDays(1), TODAY, NOW))
            .isInstanceOf(InvalidFieldException.class).hasMessage("Choose a time on the hour or at half past");
    }

    @Test
    void aVisitTodayMustBeLaterThanNow() {
        assertThatThrownBy(() -> VisitTimes.requireBookable(LocalTime.of(10, 0), TODAY, TODAY, NOW))
            .isInstanceOf(InvalidFieldException.class).hasMessageStartingWith("That time has already passed today");
        assertThatCode(() -> VisitTimes.requireBookable(LocalTime.of(10, 30), TODAY, TODAY, NOW)).doesNotThrowAnyException();
        assertThatCode(() -> VisitTimes.requireBookable(LocalTime.of(8, 0), TODAY.plusDays(1), TODAY, NOW)).doesNotThrowAnyException();
    }

    @Test
    void timesAreWordedOnATwelveHourClock() {
        assertThat(VisitTimes.inWords(LocalTime.of(8, 0))).isEqualTo("8:00 am");
        assertThat(VisitTimes.inWords(LocalTime.of(9, 30))).isEqualTo("9:30 am");
        assertThat(VisitTimes.inWords(LocalTime.of(12, 0))).isEqualTo("12:00 pm");
        assertThat(VisitTimes.inWords(LocalTime.of(16, 0))).isEqualTo("4:00 pm");
    }
}
