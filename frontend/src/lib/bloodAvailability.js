/* BloodLink — the Hospital Portal's Blood Availability page (Business Rule 43): the stock table's rows, the chart's
   lines by blood group, and the scale and wording (shared with the Blood Inventory page's stock trend). Every figure comes from the server (usable units only, Business Rule 24); this
   file only arranges and words them. Tested in bloodAvailability.test.js. */

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];

/** Business Rule 3's badge thresholds: Critical under 15 units, Low under 40. */
export const CRITICAL_BELOW = 15;
export const LOW_BELOW = 40;

/** Business Rule 24's "expiring soon": usable units whose batch expires within this many days, today included. */
export const EXPIRING_SOON_DAYS = 28;

/** The citywide line is navy and drawn heavier; each bank keeps one colour, chosen by its name, never its rank. */
export const TOTAL_COLOUR = "#1C3A5E";
const BANK_COLOURS = ["#2F6DB5", "#D98A1F", "#0E9384", "#7A5AF8", "#98A2B3"];

/** The status Business Rule 3 gives a number of units: CRITICAL, LOW or SUFFICIENT. */
export function stockStatus(units) {
  if (units < CRITICAL_BELOW) return "CRITICAL";
  if (units < LOW_BELOW) return "LOW";
  return "SUFFICIENT";
}

/** CRITICAL -> "Critical": the badge text. */
export function statusLabel(status) {
  return status.charAt(0) + status.slice(1).toLowerCase();
}

/**
 * One row per blood group: each bank's usable units, status (as that bank's inventory reports it; a group a bank
 * has never stocked is 0 and Critical) and units expiring soon; then the citywide total and its status by the same
 * thresholds, the citywide units expiring soon, and the earliest expiry date among the banks' usable batches.
 * Every figure is the server's (Business Rule 24); this only adds them up.
 */
export function availabilityRows(banks, inventoriesByBank) {
  return BLOOD_GROUPS.map((group) => {
    const bankCells = banks.map((bank, index) => {
      const stock = inventoriesByBank[index]?.find((row) => row.bloodType === group);
      const units = stock?.unitsAvailable ?? 0;
      return {
        bankId: bank.id, bankName: bank.name, units, status: stock?.status ?? stockStatus(units),
        expiringSoon: stock?.expiringSoonUnits ?? 0, earliestExpiry: stock?.expiryDate ?? null,
      };
    });
    const totalUnits = bankCells.reduce((sum, cell) => sum + cell.units, 0);
    // ISO dates compare correctly as text; only banks holding usable units have a date.
    const earliestExpiry = bankCells.map((cell) => cell.earliestExpiry).filter(Boolean).sort()[0] ?? null;
    return {
      group, totalUnits, totalStatus: stockStatus(totalUnits), banks: bankCells,
      expiringSoon: bankCells.reduce((sum, cell) => sum + cell.expiringSoon, 0), earliestExpiry,
    };
  });
}

/**
 * The expiring-soon cell's words: "None" when nothing expires within the window, otherwise the units and when the
 * first goes ("First on 14 Dec"; "Today" or "Tomorrow" when that close), and a tooltip splitting it by bank.
 */
export function expiringSoonCell(row, todayIso) {
  if (!row.expiringSoon) return { units: 0, text: "None", when: null, breakdown: null };
  const days = row.earliestExpiry ? daysBetween(todayIso, row.earliestExpiry) : null;
  const when = days == null ? null
    : days <= 0 ? "First today" : days === 1 ? "First tomorrow" : `First on ${trendDate(row.earliestExpiry)}`;
  const breakdown = row.banks.filter((b) => b.expiringSoon > 0).map((b) => `${b.bankName}: ${unitsText(b.expiringSoon)}`).join(", ");
  return { units: row.expiringSoon, text: unitsText(row.expiringSoon), when, breakdown, urgent: days != null && days <= 7 };
}

/** Whole days from one ISO date to another, read as UTC dates. */
function daysBetween(fromIso, toIso) {
  const utc = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((utc(toIso) - utc(fromIso)) / 86400000);
}

/** Today's UTC date as "2026-12-10", the date the server's expiry figures are judged on. */
export function todayUtcIso(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

/** The most recent stock change any bank reported, or null when none was recorded. */
export function latestStockUpdate(inventoriesByBank) {
  return inventoriesByBank
    .flat()
    .map((row) => row?.lastUpdated)
    .filter(Boolean)
    .reduce((latest, at) => (!latest || Date.parse(at) > Date.parse(latest) ? at : latest), null);
}

/** Citywide figures over every group: usable units, and how many groups are Critical or Low across Makeni. */
export function availabilityTotals(rows) {
  return {
    units: rows.reduce((sum, row) => sum + row.totalUnits, 0),
    critical: rows.filter((row) => row.totalStatus === "CRITICAL").length,
    low: rows.filter((row) => row.totalStatus === "LOW").length,
    expiringSoon: rows.reduce((sum, row) => sum + (row.expiringSoon ?? 0), 0),
  };
}

/** The widest total, for the table's share bars; at least 1 so an empty city draws no bar. */
export function largestTotal(rows) {
  return Math.max(1, ...rows.map((row) => row.totalUnits));
}

/** A bank's line colour, from its place among the bank names sorted A-Z, so a filter never repaints it. */
export function bankColour(name, allNames) {
  const index = [...allNames].sort((a, b) => a.localeCompare(b)).indexOf(name);
  return BANK_COLOURS[Math.max(0, index) % BANK_COLOURS.length];
}

/**
 * The Blood Availability chart (December 2026, the project owner's choice, in the Admin Dashboard's Current Blood
 * Stock style): the eight blood groups along the bottom, with one line for "All blood banks" (navy, each point in its
 * citywide level's colour) and one per bank (its colour by name), each point that bank's units and status. Read from
 * the table's own rows, so the chart and the table never disagree. Empty without rows.
 */
export function groupChartLines(rows) {
  const list = rows ?? [];
  if (!list.length) return [];
  const banks = list[0].banks;
  const names = banks.map((bank) => bank.bankName);
  return [
    { key: "total", label: "All blood banks", colour: TOTAL_COLOUR, total: true,
      values: list.map((row) => row.totalUnits), statuses: list.map((row) => row.totalStatus) },
    ...banks.map((bank, index) => ({
      key: bank.bankId, label: bank.bankName, colour: bankColour(bank.bankName, names), total: false,
      values: list.map((row) => row.banks[index]?.units ?? 0),
      statuses: list.map((row) => row.banks[index]?.status ?? "CRITICAL"),
    })),
  ];
}

/**
 * The shades that make a line look raised, as the Admin Dashboard's Donation Trend draws it: a lighter start for the
 * line's left-to-right shading, a pale highlight run along its top, and a dark shadow laid just below it. The navy is
 * the admin chart's own; the banks' colours have theirs; any other colour is mixed towards white or black.
 */
const LINE_SHADES = {
  "#1C3A5E": { light: "#385F8A", highlight: "#7190B2", shadow: "#142B46" },
  "#2F6DB5": { light: "#5B8FD0", highlight: "#A3C1E6", shadow: "#1F4F87" },
  "#D98A1F": { light: "#EDA94A", highlight: "#F6CD8E", shadow: "#9C5F0F" },
};
export function lineShades(colour) {
  const known = LINE_SHADES[String(colour ?? "").toUpperCase()];
  if (known) return { colour, ...known };
  return {
    colour,
    light: `color-mix(in srgb, ${colour} 75%, white)`,
    highlight: `color-mix(in srgb, ${colour} 45%, white)`,
    shadow: `color-mix(in srgb, ${colour} 70%, black)`,
  };
}

/** The group Makeni holds least of, across every bank (the first in the table's order on a tie); null without rows. */
export function lowestGroup(rows) {
  return (rows ?? []).reduce((lowest, row) => (!lowest || row.totalUnits < lowest.totalUnits ? row : lowest), null);
}

/**
 * A y-axis that ends on a round number above the highest value, with 4 or 5 steps of 1, 2, 2.5 or 5 times a power
 * of ten. When a blood group is chosen the Low line (40) is kept in view, since it is what the reader compares with.
 */
export function trendScale(maxValue, showThresholds = false) {
  const top = Math.max(maxValue, showThresholds ? LOW_BELOW + 5 : 0, 4);
  const rough = top / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough);
  const max = Math.ceil(top / step) * step;
  const ticks = [];
  for (let v = 0; v <= max + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
  return { max, ticks };
}

/** Which dates carry an axis label: about six, evenly spaced, always the first and today. */
export function dateTickIndexes(count, wanted = 6) {
  if (count <= 0) return [];
  if (count <= wanted) return [...Array(count).keys()];
  const step = Math.ceil((count - 1) / (wanted - 1));
  const picks = [];
  for (let i = 0; i < count - 1; i += step) picks.push(i);
  // Drop a label that would sit too close to today's, then always end on today.
  if (count - 1 - picks[picks.length - 1] < step / 2) picks.pop();
  return [...picks, count - 1];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "2026-12-10" -> "10 Dec", or "Thu 10 Dec 2026" with long. Read as a UTC date, as the server sends it. */
export function trendDate(iso, long = false) {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (!long) return `${d} ${MONTHS[m - 1]}`;
  return `${WEEKDAYS[date.getUTCDay()]} ${d} ${MONTHS[m - 1]} ${y}`;
}

/** "12 units" / "1 unit", grouped for reading. */
export function unitsText(n) {
  return `${Number(n).toLocaleString("en-GB")} unit${n === 1 ? "" : "s"}`;
}

const PERCENT_FROM_UNITS = 20;

/**
 * How the citywide line moved over the period: today's units, the change since the first day ("up", "down" or
 * "flat"), and its lowest point with the date. Null without data.
 */
export function trendSummary(trend) {
  const values = trend?.total ?? [];
  if (!values.length) return null;
  const first = values[0];
  const last = values[values.length - 1];
  const delta = last - first;
  let lowestIndex = 0;
  values.forEach((v, i) => { if (v < values[lowestIndex]) lowestIndex = i; });
  return {
    today: last,
    delta,
    direction: delta > 0 ? "up" : delta < 0 ? "down" : "flat",
    // A percentage of a small starting figure misleads ("+900%" from 2 units), so none is given under 20 units.
    percent: first >= PERCENT_FROM_UNITS ? Math.round((delta / first) * 100) : null,
    lowest: values[lowestIndex],
    lowestDate: trend.dates[lowestIndex],
  };
}

/** "▲ 12 units (+4%)", "▼ 3 units", "No change": how far the citywide line moved over the period. */
export function changeAmount(summary) {
  if (!summary) return "";
  if (summary.direction === "flat") return "No change";
  const arrow = summary.direction === "up" ? "▲" : "▼";
  const pct = summary.percent == null ? "" : ` (${summary.delta > 0 ? "+" : "−"}${Math.abs(summary.percent)}%)`;
  return `${arrow} ${unitsText(Math.abs(summary.delta))}${pct}`;
}

/** The same with its starting day: "▲ 12 units (+4%) since 11 Nov", "No change since 9 Dec". */
export function changeText(summary, fromIso) {
  return summary ? `${changeAmount(summary)} since ${trendDate(fromIso)}` : "";
}

/** The chart's title for the group chosen: "Usable O+ stock" or "Usable stock, all blood groups". */
export function trendTitle(bloodType) {
  return bloodType ? `Usable ${bloodType} stock` : "Usable stock, all blood groups";
}
