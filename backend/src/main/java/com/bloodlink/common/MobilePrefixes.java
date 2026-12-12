package com.bloodlink.common;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Which Sierra Leone mobile network a number belongs to, from its prefix (Business Rule 13, the project owner's list,
 * December 2026). The list lives in one file, {@code sierra-leone-mobile-prefixes.txt} on the classpath, so a new
 * prefix is a one-line change; its browser twin is {@code frontend/src/lib/mobilePrefixes.js}, held to the same list by
 * a test. Only NEW numbers are judged by it ({@link PhoneNumber#normalizeNewNumber}); a number already stored keeps
 * working, which is why sign-in and the donor lookup never consult it.
 */
public final class MobilePrefixes {

    /** The classpath file holding the list. */
    static final String RESOURCE = "/sierra-leone-mobile-prefixes.txt";

    /** A prefix in local form: the trunk 0 and two digits, e.g. 076. */
    private static final Pattern PREFIX = Pattern.compile("0[0-9]{2}");

    /** Prefix → network, in the file's order. Read once: a missing or malformed file stops the application starting. */
    private static final Map<String, String> NETWORK_BY_PREFIX = load();

    /** The networks' names in the file's order, for the message ("Orange, Africell or Qcell"). */
    private static final List<String> NETWORKS = List.copyOf(new LinkedHashSet<>(NETWORK_BY_PREFIX.values()));

    private MobilePrefixes() {
        // Utility class: the list is fixed at startup.
    }

    /**
     * The network of a stored-format number (+232 and 8 digits), or null when its prefix is not on the list. The prefix
     * is the number in local form's first three digits: +23276900005 is 076.
     */
    public static String networkOf(String normalized) {
        return NETWORK_BY_PREFIX.get(prefixOf(normalized));
    }

    /** The local-form prefix of a stored-format number: "0" and the two digits after +232. */
    public static String prefixOf(String normalized) {
        return "0" + normalized.substring(PhoneNumber.COUNTRY_CODE.length(), PhoneNumber.COUNTRY_CODE.length() + 2);
    }

    /**
     * Null when the number's prefix is on the list, otherwise the sentence to show, naming the prefix typed and the
     * networks, e.g. "Check the number: no Sierra Leone mobile network (Orange, Africell or Qcell) uses numbers starting
     * 071." Word for word the browser's {@code mobilePrefixMessage}.
     */
    public static String problemWith(String normalized) {
        String prefix = prefixOf(normalized);
        return NETWORK_BY_PREFIX.containsKey(prefix) ? null : message(prefix);
    }

    /** The refusal for one prefix. */
    static String message(String prefix) {
        return "Check the number: no Sierra Leone mobile network (" + networksInWords()
            + ") uses numbers starting " + prefix + ".";
    }

    /** Every listed prefix with its network, in the file's order (for tests and documentation). */
    public static Map<String, String> all() {
        return Collections.unmodifiableMap(NETWORK_BY_PREFIX);
    }

    /** "Orange, Africell or Qcell". */
    private static String networksInWords() {
        if (NETWORKS.size() == 1) return NETWORKS.get(0);
        return String.join(", ", NETWORKS.subList(0, NETWORKS.size() - 1)) + " or " + NETWORKS.get(NETWORKS.size() - 1);
    }

    /**
     * Reads the file: blank lines and lines starting with # are skipped; every other line is "Network: 0xx 0xx …".
     * Anything else, a prefix not of the form 0xx, or one listed twice, fails loudly, so a typo in the list can never
     * quietly let through or lock out a whole network.
     */
    private static Map<String, String> load() {
        try (InputStream in = MobilePrefixes.class.getResourceAsStream(RESOURCE)) {
            if (in == null) {
                throw new IllegalStateException("The mobile prefix list " + RESOURCE + " is missing from the classpath.");
            }
            Map<String, String> byPrefix = new LinkedHashMap<>();
            List<String> lines = new ArrayList<>();
            new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8)).lines().forEach(lines::add);
            for (String rawLine : lines) {
                String line = rawLine.strip();
                if (line.isEmpty() || line.startsWith("#")) continue;
                int colon = line.indexOf(':');
                if (colon <= 0) {
                    throw new IllegalStateException("Mobile prefix list: expected \"Network: 0xx 0xx\", found \"" + line + "\".");
                }
                String network = line.substring(0, colon).strip();
                for (String prefix : line.substring(colon + 1).strip().split("\\s+")) {
                    if (!PREFIX.matcher(prefix).matches()) {
                        throw new IllegalStateException("Mobile prefix list: \"" + prefix + "\" (" + network
                            + ") is not a 0 followed by two digits.");
                    }
                    String earlier = byPrefix.putIfAbsent(prefix, network);
                    if (earlier != null) {
                        throw new IllegalStateException("Mobile prefix list: " + prefix + " is listed twice ("
                            + earlier + " and " + network + ").");
                    }
                }
            }
            if (byPrefix.isEmpty()) {
                throw new IllegalStateException("The mobile prefix list " + RESOURCE + " lists no prefix.");
            }
            return byPrefix;
        } catch (IOException ex) {
            throw new UncheckedIOException("The mobile prefix list " + RESOURCE + " could not be read.", ex);
        }
    }
}
