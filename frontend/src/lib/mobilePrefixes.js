/* BloodLink — the Sierra Leone mobile network prefixes a NEW phone number must start with (Business Rule 13, the
   project owner's list, December 2026). The twin of the server's MobilePrefixes, whose list is the file
   backend/src/main/resources/sierra-leone-mobile-prefixes.txt: mobilePrefixes.test.js fails while the two differ, so a
   new prefix is added in both places. Numbers already stored are never re-judged; the server still decides. */

/** Each network and its prefixes in local form (0 and two digits), in the server file's order. */
export const MOBILE_NETWORKS = [
  { network: "Orange", prefixes: ["072", "073", "074", "075", "076", "078", "079"] },
  { network: "Africell", prefixes: ["030", "033", "077", "088", "090", "099"] },
  { network: "Qcell", prefixes: ["031", "032", "034"] },
];

const NETWORK_BY_PREFIX = new Map(
  MOBILE_NETWORKS.flatMap(({ network, prefixes }) => prefixes.map((prefix) => [prefix, network])),
);

/** "Orange, Africell or Qcell". */
function networksInWords() {
  const names = MOBILE_NETWORKS.map(({ network }) => network);
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

/** The network using a local-form prefix ("076" → "Orange"), or null when none does. */
export function networkOfPrefix(prefix) {
  return NETWORK_BY_PREFIX.get(prefix) ?? null;
}

/** The local-form prefix of a stored-format number: +23276900005 → "076"; null for anything else. */
export function prefixOfStoredPhone(normalized) {
  return /^\+232[0-9]{8}$/.test(normalized ?? "") ? `0${normalized.slice(4, 6)}` : null;
}

/** The refusal for one prefix, word for word the server's MobilePrefixes.message. */
export function mobilePrefixMessage(prefix) {
  return `Check the number: no Sierra Leone mobile network (${networksInWords()}) uses numbers starting ${prefix}.`;
}

/** Null when a stored-format number's prefix is on the list, otherwise the sentence; the twin of problemWith. */
export function mobilePrefixProblem(normalized) {
  const prefix = prefixOfStoredPhone(normalized);
  return prefix && !networkOfPrefix(prefix) ? mobilePrefixMessage(prefix) : null;
}
