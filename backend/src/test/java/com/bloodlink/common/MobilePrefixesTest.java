package com.bloodlink.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import com.bloodlink.web.error.InvalidPhoneNumberException;

/**
 * The Sierra Leone mobile prefixes a new number must start with (Business Rule 13, the project owner's list). The same
 * cases as frontend/src/lib/mobilePrefixes.test.js, so the browser and the server agree.
 */
class MobilePrefixesTest {

    @Test
    void theListIsTheProjectOwnersSixteenPrefixesInTheFilesOrder() {
        assertThat(MobilePrefixes.all()).containsExactly(
            java.util.Map.entry("072", "Orange"), java.util.Map.entry("073", "Orange"),
            java.util.Map.entry("074", "Orange"), java.util.Map.entry("075", "Orange"),
            java.util.Map.entry("076", "Orange"), java.util.Map.entry("078", "Orange"),
            java.util.Map.entry("079", "Orange"),
            java.util.Map.entry("030", "Africell"), java.util.Map.entry("033", "Africell"),
            java.util.Map.entry("077", "Africell"), java.util.Map.entry("088", "Africell"),
            java.util.Map.entry("090", "Africell"), java.util.Map.entry("099", "Africell"),
            java.util.Map.entry("031", "Qcell"), java.util.Map.entry("032", "Qcell"), java.util.Map.entry("034", "Qcell"));
    }

    @ParameterizedTest
    @CsvSource({
        "+23276900005, Orange", "+23272000001, Orange", "+23279123456, Orange",
        "+23230123456, Africell", "+23277123456, Africell", "+23288123456, Africell", "+23290123456, Africell", "+23299123456, Africell",
        "+23231123456, Qcell", "+23234123456, Qcell",
    })
    void aListedPrefixNamesItsNetwork(String phone, String network) {
        assertThat(MobilePrefixes.networkOf(phone)).isEqualTo(network);
        assertThat(MobilePrefixes.problemWith(phone)).isNull();
    }

    @ParameterizedTest
    @CsvSource({"+23271123456, 071", "+23222123456, 022", "+23280123456, 080", "+23200123456, 000", "+23235123456, 035"})
    void anUnlistedPrefixIsRefusedWithASentenceNamingIt(String phone, String prefix) {
        assertThat(MobilePrefixes.networkOf(phone)).isNull();
        assertThat(MobilePrefixes.problemWith(phone)).isEqualTo(
            "Check the number: no Sierra Leone mobile network (Orange, Africell or Qcell) uses numbers starting "
                + prefix + ".");
    }

    // ---------- PhoneNumber's two entry points ----------

    @ParameterizedTest
    @ValueSource(strings = {"071 123 456", "+232 71 123 456", "022123456"})
    void aNewNumberMustStartWithAListedPrefixButSignInStillAcceptsIt(String typed) {
        assertThatThrownBy(() -> PhoneNumber.normalizeNewNumber(typed))
            .isInstanceOf(InvalidPhoneNumberException.class)
            .hasMessageStartingWith("Check the number: no Sierra Leone mobile network");
        // normalize (sign-in, "Forgot password?", the donor lookup) judges the format only.
        assertThat(PhoneNumber.normalize(typed)).startsWith("+232");
    }

    @ParameterizedTest
    @CsvSource({
        "030 123 456, +23230123456", "+232 30 123 456, +23230123456",
        "090 123 456, +23290123456", "+232 90 123 456, +23290123456",
        "031 123 456, +23231123456", "+232 31 123 456, +23231123456",
    })
    void aNewNumberWithAListedPrefixIsAcceptedTypedLocalOrInternational(String typed, String stored) {
        // Internationally the prefix is the two digits after +232 without the 0: +232 31 is Qcell's 031.
        assertThat(PhoneNumber.normalizeNewNumber(typed)).isEqualTo(stored);
    }

    @Test
    void aMalformedNewNumberIsStillTheFormatMessageNotThePrefixOne() {
        assertThatThrownBy(() -> PhoneNumber.normalizeNewNumber("07112345"))
            .isInstanceOf(InvalidPhoneNumberException.class)
            .hasMessage(PhoneNumber.MESSAGE);
    }
}
