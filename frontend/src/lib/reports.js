/* BloodLink — Admin Reports page logic (Business Rule 23): wording and drawing of figures the database counted,
   tested by npm test. The range check only saves a request; the server is the authority. */

import { formatFullDate } from "./dates.js";

/** The longest range the server accepts — ReportRange.MAX_YEARS on the backend. */
export const MAX_RANGE_YEARS = 5;

/** A Date's calendar day in UTC as "YYYY-MM-DD" — the server's own day (UTC). */
export function toIsoDay(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * The opening range, matching the server's default: the 1st of the month five months back to today, in UTC.
 */
export function defaultReportRange(today = new Date()) {
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 5, 1));
  return { from: toIsoDay(start), to: toIsoDay(today) };
}

/**
 * Why a range can't be sent, as { field, message }, or null: the server's three refusals on the same fields.
 */
export function validateReportRange({ from, to }) {
  if (!from) return { field: "from", message: "Choose a start date." };
  if (!to) return { field: "to", message: "Choose an end date." };
  if (from > to) return { field: "from", message: "The start date must be on or before the end date." };

  const [year, month, day] = from.split("-").map(Number);
  const limit = toIsoDay(new Date(Date.UTC(year + MAX_RANGE_YEARS, month - 1, day)));
  if (to > limit) {
    return { field: "to", message: `The date range cannot be longer than ${MAX_RANGE_YEARS} years.` };
  }
  return null;
}

/** "1 May 2026 – 15 October 2026", for the section notes and headings. */
export function describeRange({ from, to }) {
  return `${formatFullDate(from)} – ${formatFullDate(to)}`;
}

/** "75.0%", or "No data" when nothing in the range was decided (the server sends
 *  null rather than dividing by zero) — never "0%" or "NaN%". */
export function formatRate(rate) {
  if (rate === null || rate === undefined || Number.isNaN(rate)) return "No data";
  return `${(rate * 100).toFixed(1)}%`;
}

/** A bar's width as a percentage of the largest value in its chart. Zero when the
 *  largest is zero, so an empty chart draws no bars instead of NaN-wide ones. */
export function barPercent(value, max) {
  if (!max || max <= 0 || !value || value <= 0) return 0;
  return Math.min(100, (value / max) * 100);
}

/** The largest count in a list of rows ({ count }), or 0 for none. */
export function maxCount(rows, key = "count") {
  return rows.reduce((max, row) => Math.max(max, row[key] ?? 0), 0);
}

/** Business Rule 3's status, as the inventory pages word and colour it. The
 *  server decides the status; this only names it. */
const STOCK_STATUS = {
  CRITICAL: { label: "Critical", tone: "critical" },
  LOW: { label: "Low", tone: "low" },
  SUFFICIENT: { label: "Sufficient", tone: "sufficient" },
};

export function describeStockStatus(status) {
  return STOCK_STATUS[status] ?? { label: status, tone: "" };
}

/** How each request status and urgency reads on the page. */
const REQUEST_STATUS_LABEL = {
  PENDING: "Pending",
  PARTIALLY_FULFILLED: "Partly filled",
  FULFILLED: "Fulfilled",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};

const URGENCY_LABEL = { ROUTINE: "Routine", URGENT: "Urgent", EMERGENCY: "Emergency" };

export function requestStatusLabel(status) {
  return REQUEST_STATUS_LABEL[status] ?? status;
}

export function urgencyLabel(urgency) {
  return URGENCY_LABEL[urgency] ?? urgency;
}

/**
 * Whether a section has nothing to show ("No data for this period"); Stock is never empty while a bank exists.
 */
export function isReportEmpty(section, report) {
  if (!report) return true;
  switch (section) {
    case "stock": return report.banks.length === 0 && report.totalUnits === 0;
    case "requests": return report.total === 0;
    case "donations": return report.total === 0;
    case "donors": return report.total === 0;
    case "write-offs": return report.totalUnits === 0;
    default: return false;
  }
}

/** "1 donor", "3 donors" — and the same for any noun with a plain "s" plural. */
export function countNoun(n, noun) {
  return `${n.toLocaleString("en-GB")} ${noun}${n === 1 ? "" : "s"}`;
}

/** A share of a total as a whole percentage ("62%"), or "—" when the total is 0. */
export function shareOf(part, total) {
  if (!total) return "—";
  return `${Math.round((part / total) * 100)}%`;
}

// ---------- reporting period shortcuts and comparison (the Reports toolbar) ----------

const DAY_MS = 24 * 60 * 60 * 1000;
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The period shortcuts in the toolbar, in the order shown. "custom" opens the From / To fields. */
export const REPORT_PRESETS = [
  { id: "30d", label: "Last 30 days" },
  { id: "3m", label: "Last 3 months" },
  { id: "6m", label: "Last 6 months" },
  { id: "12m", label: "Last 12 months" },
  { id: "ytd", label: "This year" },
  { id: "custom", label: "Custom" },
];

/**
 * The dates a shortcut stands for, in UTC, ending today. "Last N months" are calendar months, this one included
 * (as the server's own six-month default is), so their bars are whole months; "Last 30 days" is today and the 29
 * before. null for "custom", which has no dates of its own.
 */
export function rangeForPreset(id, today = new Date()) {
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth();
  const to = toIsoDay(today);
  switch (id) {
    case "30d": return { from: toIsoDay(new Date(Date.UTC(year, month, today.getUTCDate() - 29))), to };
    case "3m": return { from: toIsoDay(new Date(Date.UTC(year, month - 2, 1))), to };
    case "6m": return defaultReportRange(today);
    case "12m": return { from: toIsoDay(new Date(Date.UTC(year, month - 11, 1))), to };
    case "ytd": return { from: `${year}-01-01`, to };
    default: return null;
  }
}

/** Which shortcut a range is, or "custom" when it matches none — so the toolbar marks the right one. */
export function presetForRange(range, today = new Date()) {
  const match = REPORT_PRESETS.find(({ id }) => {
    const preset = rangeForPreset(id, today);
    return preset && preset.from === range.from && preset.to === range.to;
  });
  return match ? match.id : "custom";
}

/**
 * The period the figures are compared with: the same number of days, ending the day before this one starts.
 * Shown with its dates wherever it is used, so "previous period" is never a guess.
 */
export function previousRange({ from, to }) {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  const days = Math.round((end - start) / DAY_MS) + 1;
  return { from: toIsoDay(new Date(start - days * DAY_MS)), to: toIsoDay(new Date(start - DAY_MS)) };
}

/** "1 Jul – 9 Dec 2026", "1 – 9 Dec 2026", "12 Nov 2025 – 9 Dec 2026": a range in as few words as it reads clearly. */
export function formatRangeShort({ from, to }) {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  const end = `${td} ${SHORT_MONTHS[tm - 1]} ${ty}`;
  if (fy !== ty) return `${fd} ${SHORT_MONTHS[fm - 1]} ${fy} – ${end}`;
  if (fm !== tm) return `${fd} ${SHORT_MONTHS[fm - 1]} – ${end}`;
  if (fd !== td) return `${fd} – ${end}`;
  return end;
}

/**
 * How a count moved since the previous period: { direction: "up" | "down" | "flat", text }, or null when there is
 * nothing to compare with. Whole percentages; growth from nothing reads "Up from 0" rather than an infinite percent.
 */
export function describeChange(current, previous) {
  if (current == null || previous == null) return null;
  if (previous === 0) {
    return current === 0 ? { direction: "flat", text: "No change" } : { direction: "up", text: "Up from 0" };
  }
  const percent = Math.round((Math.abs(current - previous) / previous) * 100);
  if (percent === 0) return { direction: "flat", text: "No change" };
  return { direction: current > previous ? "up" : "down", text: `${percent.toLocaleString("en-GB")}%` };
}

/**
 * How a rate (a fraction, such as the fulfilment rate) moved, in percentage points ("4.2 pts"), or null when either
 * period has no rate — a period with nothing decided has none, and comparing with it would invent a change.
 */
export function describePointsChange(rate, previousRate) {
  if (rate == null || previousRate == null) return null;
  const points = Math.round(Math.abs(rate - previousRate) * 1000) / 10;
  if (points === 0) return { direction: "flat", text: "No change" };
  return { direction: rate > previousRate ? "up" : "down", text: `${points.toFixed(1)} pts` };
}

/** Units supplied to hospitals in the period: the requests report's units contributed, summed over blood groups. */
export function unitsSupplied(requestReport) {
  if (!requestReport) return null;
  return requestReport.byBloodType.reduce((sum, row) => sum + row.count, 0);
}
