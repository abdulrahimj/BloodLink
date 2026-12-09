/* BloodLink — the Reports page's chart arithmetic and colours (Business Rules 23, 37), kept out of the components
   so it can be tested by npm test. Every figure drawn is one the server counted; this only places and words it. */

import { describeStockStatus, requestStatusLabel } from "./reports.js";

/**
 * The palette the report charts draw with: the app's own colours, checked for colour-blind separation (adjacent
 * outcome colours differ by ΔE 17 or more under every simulated deficiency). "Partly filled" is a brighter blue
 * than the navy, which read as grey beside the others. Every chart also has labels and a table view, because
 * amber and the cancelled grey are pale on white.
 */
export const REPORT_COLOURS = {
  navy: "#1C3A5E",
  blue: "#2F6DB5",
  red: "#C8102E",
  green: "#1E7F45",
  amber: "#D98A1F",
  grey: "#98A2B3",
  previous: "#A9B4C4",
};

/** Request outcomes in the order the bar stacks them: finished well, under way, waiting, refused, withdrawn. */
const OUTCOMES = [
  { status: "FULFILLED", colour: REPORT_COLOURS.green },
  { status: "PARTIALLY_FULFILLED", colour: REPORT_COLOURS.blue },
  { status: "PENDING", colour: REPORT_COLOURS.amber },
  { status: "REJECTED", colour: REPORT_COLOURS.red },
  { status: "CANCELLED", colour: REPORT_COLOURS.grey },
];

/** The requests report's byStatus as stacked-bar parts: fixed order and colour per outcome, whatever the server's order. */
export function requestOutcomeSegments(byStatus) {
  const counts = Object.fromEntries(byStatus.map((row) => [row.label, row.count]));
  return OUTCOMES.map(({ status, colour }) => ({
    key: status, label: requestStatusLabel(status), value: counts[status] ?? 0, colour,
  }));
}

/**
 * Parts of a whole with their shares: zero parts dropped (they draw nothing), each given `share` (0–1) and
 * `percent` ("46%"). The percentages are rounded so they add up to exactly 100 (largest remainder), so a reader
 * adding them up never finds 99% or 101%.
 */
export function withShares(parts) {
  const shown = parts.filter((part) => part.value > 0);
  const total = shown.reduce((sum, part) => sum + part.value, 0);
  if (total === 0) return [];
  const exact = shown.map((part) => (part.value / total) * 100);
  const floors = exact.map(Math.floor);
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  const order = exact.map((value, i) => [value - floors[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    floors[i] += 1;
    left -= 1;
  }
  return shown.map((part, i) => ({ ...part, share: part.value / total, percent: `${floors[i]}%` }));
}

/**
 * Clean axis ticks from 0 up to at least `max`: steps of 1, 2, 5 or 10 times a power of ten, never a fraction
 * (blood is counted in whole units), about `target` steps. An empty chart still gets 0 and 1.
 */
export function niceTicks(max, target = 4) {
  if (!(max > 0)) return [0, 1];
  const raw = max / target;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw));
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let value = 0; value <= top; value += step) ticks.push(value);
  return ticks;
}

/** An axis label: in full under 10,000 ("2,500"), compact from there ("12K", "1.5M"). */
export function formatTick(value) {
  if (value < 10000) return value.toLocaleString("en-GB");
  if (value < 1000000) return `${Number((value / 1000).toFixed(value % 1000 === 0 ? 0 : 1))}K`;
  return `${Number((value / 1000000).toFixed(1))}M`;
}

/** WCAG relative luminance of "#RRGGBB". */
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** White or near-black, whichever a label printed inside a fill of this colour can be read in (4.5:1 for white). */
export function inkOn(hex) {
  const contrastWithWhite = 1.05 / (luminance(hex) + 0.05);
  return contrastWithWhite >= 4.5 ? "#FFFFFF" : "#101828";
}

/** Which x-axis labels fit: every one when each has `minGap` pixels, otherwise every second, third… */
export function labelStep(count, width, minGap = 56) {
  if (count <= 1 || width <= 0) return 1;
  const slot = width / Math.max(1, count - 1);
  return Math.max(1, Math.ceil(minGap / slot));
}

/** "Oct 2026" → "Oct": the month alone, for an axis too narrow to repeat the year under every column. */
export function monthOnly(label) {
  return String(label).split(" ")[0];
}

/**
 * The stock grid's rows: one per bank (each with its eight groups), then, citywide, an "All blood banks" row from
 * the report's own per-group totals. A bank's own report has its single row only.
 */
export function stockGridRows(stock, bankScoped) {
  const rows = stock.banks.map((bank) => ({
    key: bank.bankName, name: bank.bankName, total: bank.totalUnits, cells: bank.groups ?? [], isTotal: false,
  }));
  if (!bankScoped && rows.length > 1) {
    rows.push({ key: "__all", name: "All blood banks", total: stock.totalUnits, cells: stock.groups, isTotal: true });
  }
  return rows;
}

/** A stock cell's words, for its tooltip and screen readers: "Makeni Regional Blood Bank, O+: 12 units, Critical". */
export function describeStockCell(bankName, cell) {
  const units = `${cell.units.toLocaleString("en-GB")} unit${cell.units === 1 ? "" : "s"}`;
  return `${bankName}, ${cell.bloodType}: ${units}, ${describeStockStatus(cell.status).label}`;
}

// ---------- step 2: the deeper figures ----------

/**
 * A median time to fill, in hours from the server, in words: "45 min", "1 hour", "5.5 hours", "2.5 days", or
 * "No data" when nothing was filled. Under two days reads in hours, since a ward thinks in hours.
 */
export function formatHours(hours) {
  if (hours == null || Number.isNaN(hours)) return "No data";
  if (hours < 1) return hours <= 0 ? "Under 1 min" : `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) {
    const rounded = Math.round(hours * 10) / 10;
    return `${rounded.toLocaleString("en-GB")} hour${rounded === 1 ? "" : "s"}`;
  }
  return `${(Math.round((hours / 24) * 10) / 10).toLocaleString("en-GB")} days`;
}

/** Colours that follow the bank, never its rank: banks are coloured in alphabetical order, so a period in which
 *  another bank gave more does not repaint either. */
const SERIES_ORDER = [REPORT_COLOURS.navy, REPORT_COLOURS.blue, REPORT_COLOURS.amber, REPORT_COLOURS.green, REPORT_COLOURS.red];

/** Each bank's share of the units given, as SegmentBar parts: largest first, colour by name. */
export function bankShareParts(unitsByBank) {
  if (!unitsByBank) return [];
  const byName = [...unitsByBank].map((r) => r.label).sort((a, b) => a.localeCompare(b));
  return [...unitsByBank]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .map((row) => ({
      key: row.label, label: row.label, value: row.count,
      colour: SERIES_ORDER[byName.indexOf(row.label) % SERIES_ORDER.length],
    }));
}

/** Why units were written off, each with a fixed colour (labels always beside them). */
const WRITE_OFF_COLOURS = {
  EXPIRED: REPORT_COLOURS.amber, DAMAGED: REPORT_COLOURS.red, FAILED_TESTING: REPORT_COLOURS.blue,
  DATA_ENTRY_ERROR: REPORT_COLOURS.grey, OTHER: REPORT_COLOURS.navy,
};
export function writeOffReasonColour(reason) {
  return WRITE_OFF_COLOURS[reason] ?? REPORT_COLOURS.grey;
}

/** The reason that cost the most units, or null when nothing was written off. Ties go to the earlier reason. */
export function topWriteOffReason(report) {
  return (report?.byReason ?? []).reduce((best, r) => (r.units > (best?.units ?? 0) ? r : best), null);
}

/**
 * Eligible donors today against units asked for in the period, per blood group (the eight groups; "Unknown" donors
 * have no group to match). `cover` is donors per unit requested, null when nothing was asked for.
 */
export function donorsAgainstDemand(donorReport, requestReport) {
  const eligible = new Map((donorReport?.eligibleByBloodType ?? []).map((r) => [r.label, r.count]));
  return (requestReport?.demandByBloodType ?? []).map((d) => {
    const donors = eligible.get(d.bloodType) ?? 0;
    return {
      label: d.bloodType, eligible: donors, requested: d.unitsRequested,
      cover: d.unitsRequested ? Math.round((donors / d.unitsRequested) * 10) / 10 : null,
    };
  });
}

/** The blood group with the fewest eligible donors per unit asked for, or null when nothing was asked for. */
export function thinnestCover(rows) {
  return rows.filter((r) => r.cover != null).reduce((worst, r) => (worst == null || r.cover < worst.cover ? r : worst), null);
}
