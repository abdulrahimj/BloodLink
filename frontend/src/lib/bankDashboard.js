/* BloodLink — the Blood Bank Dashboard's cards, alerts, "needs attention" and chart rows (Business Rule 44). Every
   figure is one the server counted (GET /api/blood-banks/{id}/overview); this file only words and arranges them, so
   it can be tested by npm test. The stock columns and the time a request has waited are the Hospital Dashboard's own
   (lib/hospitalDashboard.js), so the two dashboards draw and say them the same way. */

import { stockColumns, waitedFor } from "./hospitalDashboard.js";
import { monthOnly, withShares } from "./reportCharts.js";
import { visitTimeLabel } from "./donationBooking.js";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const count = (n) => Number(n ?? 0).toLocaleString("en-GB");
const plural = (n, word, many = `${word}s`) => `${count(n)} ${Number(n) === 1 ? word : many}`;

/** An ISO date ("2026-12-12") as "Fri 12 Dec", read in UTC so it is the same calendar day the server meant. */
export function shortDate(isoDate) {
  if (!isoDate) return "";
  const date = new Date(`${isoDate}T00:00:00Z`);
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

/** Whole days from one ISO date to another (UTC calendar days). */
function daysBetween(fromIso, toIso) {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86400000);
}

/**
 * When the next visit is, short enough for a summary card: "tomorrow at 9:30 am" when it is tomorrow, otherwise the day
 * and time ("Fri 12 Dec, 9:30 am"); Requests & Visits lists the time of every visit.
 */
export function nextVisitText(date, visitTime, today) {
  if (!date) return null;
  const time = visitTime ? visitTimeLabel(visitTime) : "";
  if (today && daysBetween(today, date) === 1) return time ? `tomorrow at ${time}` : "tomorrow";
  return time ? `${shortDate(date)}, ${time}` : shortDate(date);
}

/** The Total Donations card's note: the donations recorded this month ("12 this month"), or "None this month yet". */
export function donationsThisMonthNote(thisMonth) {
  return Number(thisMonth ?? 0) > 0 ? `${count(thisMonth)} this month` : "None this month yet";
}

/** The Total Units Issued card's note: units given to hospitals this month ("12 units this month"), or "None this month yet". */
export function unitsIssuedThisMonthNote(thisMonth) {
  return Number(thisMonth ?? 0) > 0 ? `${plural(thisMonth, "unit")} this month` : "None this month yet";
}

/**
 * The six summary cards, left to right: the blood and hospitals half (stock, requests, units given), then the donors
 * half (donations, visits, donors). Five colours for six cards, so red is used twice, at the two ends, where the repeat
 * never touches itself in any layout (six across, three across on tablets, two across on phones).
 */
export function bankDashboardCards(overview) {
  const cards = overview?.cards ?? {};
  const emergencies = cards.openEmergencies ?? 0;
  const open = cards.openRequests ?? 0;
  const next = nextVisitText(cards.nextVisitDate, cards.nextVisitTime, overview?.today);
  const today = cards.visitsToday ?? 0;

  // Today's count first; then the next day with a visit, without its time when today's already take the room.
  let visitsNote = "None booked";
  if (today > 0) {
    const nextDay = cards.nextVisitDate && overview?.today && daysBetween(overview.today, cards.nextVisitDate) === 1
      ? "tomorrow" : shortDate(cards.nextVisitDate);
    visitsNote = cards.nextVisitDate ? `${count(today)} today · next ${nextDay}` : `${count(today)} today`;
  } else if (next) visitsNote = `Next: ${next}`;

  return [
    { key: "units", tone: "red", figure: count(cards.usableUnits), label: "Usable Units",
      note: cards.expiringSoonUnits > 0 ? `${count(cards.expiringSoonUnits)} expiring soon` : "None expiring soon" },
    { key: "requests", tone: "amber", figure: count(open), label: "Hospital Requests",
      note: open === 0 ? "None waiting"
        : emergencies > 0 ? `${plural(emergencies, "emergency", "emergencies")} · ${plural(cards.unitsStillNeeded, "unit")}`
        : `${plural(cards.unitsStillNeeded, "unit")} still needed` },
    // Every unit this bank has ever given to hospital requests, with this month's under it.
    { key: "issued", tone: "navy", figure: count(cards.unitsIssuedTotal), label: "Total Units Issued",
      note: unitsIssuedThisMonthNote(cards.unitsIssuedThisMonth) },
    // Every donation ever recorded at this bank, with this month's count under it.
    { key: "donations", tone: "green", figure: count(cards.donationsTotal), label: "Total Donations",
      note: donationsThisMonthNote(cards.donationsThisMonth) },
    { key: "visits", tone: "wine", figure: count(cards.upcomingVisits), label: "Upcoming Visits", note: visitsNote },
    { key: "donors", tone: "red", figure: count(cards.registeredDonors), label: "Registered Donors",
      note: cards.registeredDonors > 0 ? `${count(cards.eligibleDonors)} can donate today` : "None have given here yet" },
  ];
}

/** This bank's stock in the shape the Hospital Dashboard's columns take (its "Sufficient" is their "Healthy"). */
export function bankStockView(overview) {
  const groups = (overview?.stock ?? []).map((group) => ({
    bloodType: group.bloodType,
    units: group.units,
    status: group.status === "SUFFICIENT" ? "HEALTHY" : group.status,
  }));
  return stockColumns({
    groups,
    criticalBelow: overview?.criticalBelow ?? 15,
    lowBelow: overview?.lowBelow ?? 40,
    totalUsableUnits: groups.reduce((sum, group) => sum + group.units, 0),
  });
}

/**
 * The three stock alert cards at the right of the stock chart: critical groups, units expiring soon, and units written
 * off this month. Each is green when there is nothing to report. They only inform; Blood Inventory is where staff act.
 * Expired units awaiting write-off are not repeated here: "Needs attention" lists them as a task (attentionItems).
 */
export function stockAlertCards(overview) {
  const stock = overview?.stock ?? [];
  const criticalBelow = overview?.criticalBelow ?? 15;
  const critical = stock.filter((group) => group.status === "CRITICAL");
  const soon = overview?.alerts?.expiringSoon ?? {};
  const windowDays = overview?.alerts?.windowDays ?? 28;

  return [
    critical.length > 0
      ? { key: "critical", tone: "red", title: "Critical Groups", value: count(critical.length),
          detail: `${critical.map((group) => group.bloodType).join(", ")} under ${criticalBelow} units`, note: "" }
      : { key: "critical", tone: "green", title: "Critical Groups", value: "0",
          detail: `Every group at ${criticalBelow}+ units`, note: "" },
    soon.units > 0
      ? { key: "expiring", tone: "amber", title: "Expiring Soon", value: count(soon.units),
          detail: `${plural(soon.batches, "batch", "batches")} within ${windowDays} days`,
          note: `First: ${shortDate(soon.earliestExpiry)}` }
      : { key: "expiring", tone: "green", title: "Expiring Soon", value: "0",
          detail: `Nothing expires within ${windowDays} days`, note: "" },
    writtenOffCard(overview),
  ];
}

/**
 * The Written Off card: units this bank discarded this UTC month, from the server's monthly figures (the same ones the
 * Stock In and Out chart draws), with last month beside it. Navy rather than a warning colour:
 * a write-off is a record of something already dealt with, not a problem waiting.
 */
export function writtenOffCard(overview) {
  const months = overview?.byMonth ?? [];
  const thisKey = String(overview?.today ?? "").slice(0, 7);
  const index = months.findIndex((row) => row.month === thisKey);
  const thisMonth = index >= 0 ? months[index].unitsWrittenOff : 0;
  const lastMonth = index > 0 ? months[index - 1].unitsWrittenOff : 0;
  return thisMonth > 0
    ? { key: "writtenOff", tone: "navy", title: "Written Off", value: count(thisMonth),
        detail: `This month · ${count(lastMonth)} last month`, note: "" }
    : { key: "writtenOff", tone: "green", title: "Written Off", value: "0",
        detail: lastMonth > 0 ? `None this month · ${count(lastMonth)} last month` : "Nothing written off this month", note: "" };
}

/**
 * The "Needs attention" list: the oldest open emergency, today's donation visits and expired stock to write off. Each
 * is marked `calm` when there is nothing to do. They only inform; staff act on Requests & Visits and Blood Inventory.
 */
export function attentionItems(overview, now = new Date()) {
  const cards = overview?.cards ?? {};
  const emergency = overview?.attention?.oldestEmergency ?? null;
  const expired = overview?.alerts?.expired ?? {};
  const visitsToday = cards.visitsToday ?? 0;

  return [
    emergency
      ? { key: "emergency", calm: false, title: "Oldest emergency",
          text: `#${emergency.reference} · ${emergency.bloodType} · ${plural(emergency.unitsOutstanding, "unit")} needed`,
          meta: `${emergency.hospitalName} · waiting ${waitedFor(emergency.createdAt, now)}` }
      : { key: "emergency", calm: true, title: "Emergencies",
          text: "No emergency is waiting", meta: cards.openRequests > 0
            ? `${plural(cards.openRequests, "open request")} to answer` : "No open requests" },
    visitsToday > 0
      ? { key: "visits", calm: false, title: "Visits today",
          text: `${plural(visitsToday, "donor")} booked to give today`,
          meta: "Record each donation as they arrive" }
      : { key: "visits", calm: true, title: "Visits today", text: "No visits booked today",
          meta: cards.upcomingVisits > 0 ? `${plural(cards.upcomingVisits, "visit")} coming up` : "None coming up" },
    expired.units > 0
      ? { key: "expired", calm: false, title: "Expired stock",
          text: `${plural(expired.units, "unit")} in ${plural(expired.batches, "batch", "batches")} to write off`,
          meta: `Expired since ${shortDate(expired.earliestExpiry)}` }
      : { key: "expired", calm: true, title: "Expired stock", text: "Nothing to write off",
          meta: "Every batch on the shelf is in date" },
  ];
}

/**
 * Monthly columns for one or more series on one scale: each series is { key, label, colour, of(row) }. Gives each
 * month's bars as shares of the tallest, and each series' total for the legend.
 */
export function monthColumns(byMonth, series) {
  const months = byMonth ?? [];
  const top = Math.max(1, ...months.flatMap((row) => series.map((s) => s.of(row))));
  return {
    top,
    totals: series.map((s) => ({ key: s.key, label: s.label, colour: s.colour,
      total: months.reduce((sum, row) => sum + s.of(row), 0) })),
    months: months.map((row) => ({
      key: row.month,
      label: monthOnly(row.label),
      fullLabel: row.label,
      bars: series.map((s) => ({ key: s.key, label: s.label, colour: s.colour, value: s.of(row), height: s.of(row) / top })),
    })),
  };
}

/** The four charts' monthly series: donations; units supplied; units in against units out (supplied + written off). */
// One chart colour, navy, for figures that are not a status: red, amber and green stay for critical, low and healthy
// (the stock columns and the request outcomes), so a glance at the page finds the problems. Stock out is the soft
// grey-blue beside navy, a second shade rather than a warning colour.
export const DONATION_SERIES = [{ key: "donations", label: "Donations", colour: "#1C3A5E", of: (row) => row.donations }];
export const SUPPLY_SERIES = [{ key: "supplied", label: "Units supplied", colour: "#1C3A5E", of: (row) => row.unitsSupplied }];
export const FLOW_SERIES = [
  { key: "in", label: "In", colour: "#1C3A5E", of: (row) => row.unitsIn },
  { key: "out", label: "Out", colour: "#7B91A8", of: (row) => row.unitsSupplied + row.unitsWrittenOff },
];

/** What the stock-flow chart's foot says: how the units out split between hospitals and write-offs. */
export function flowFoot(byMonth) {
  const supplied = (byMonth ?? []).reduce((sum, row) => sum + row.unitsSupplied, 0);
  const writtenOff = (byMonth ?? []).reduce((sum, row) => sum + row.unitsWrittenOff, 0);
  return `Out: ${count(supplied)} supplied · ${count(writtenOff)} written off`;
}

/** How this bank answered requests: gave all the units asked for, gave some, or declined, as donut slices with whole-percent shares. */
export function bankOutcomeSlices(outcomes) {
  const legend = [
    { key: "full", label: "Gave all", colour: "#1E7F45", value: outcomes?.suppliedInFull ?? 0 },
    { key: "part", label: "Gave some", colour: "#2F6DB5", value: outcomes?.suppliedInPart ?? 0 },
    { key: "declined", label: "Declined", colour: "#C8102E", value: outcomes?.declined ?? 0 },
  ];
  return { total: legend.reduce((sum, part) => sum + part.value, 0), slices: withShares(legend), legend };
}


/* ---- The trend line (Donation Trend and Units Supplied) ----
   One series over twelve months is a trend, so these two charts are a navy line with a light area under it, as the
   Admin Dashboard's Donation Trend is, on every screen size. The arithmetic lives here so it can be tested; the
   drawing is in components/BankDashboardCharts.jsx, at the box's real pixel size. */

/** The space around the plot, in pixels: room for the axis numbers on the left and the month names underneath. */
export const TREND_PAD = { top: 22, right: 12, bottom: 24, left: 34 };

/** Below this many pixels between two months the chart is compact: fewer numbers on the points, every other month named. */
export const TREND_COMPACT_STEP = 34;

/**
 * A y-axis ending on a round number, in four equal steps of 1, 2, 2.5 or 5 times a power of ten: 151 gives 0, 50, 100,
 * 150, 200. Never less than 4, so a quiet year still has a sensible scale.
 */
export function trendScale(highest) {
  const raw = Math.max(1, Number(highest) || 0) / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((candidate) => candidate >= raw);
  const max = Math.max(4, step * 4);
  const tick = max / 4;
  return { max, ticks: [0, tick, tick * 2, tick * 3, max] };
}

/** Where each month's point sits in a box of the given size: evenly spaced from the left edge of the plot to its right. */
export function trendPoints(values, width, height, max, pad = TREND_PAD) {
  const plotW = Math.max(10, width - pad.left - pad.right);
  const plotH = Math.max(10, height - pad.top - pad.bottom);
  const step = values.length > 1 ? plotW / (values.length - 1) : 0;
  return {
    step,
    baseY: pad.top + plotH,
    points: values.map((value, index) => ({
      index, value,
      x: pad.left + (values.length > 1 ? step * index : plotW / 2),
      y: pad.top + plotH - (max > 0 ? (value / max) * plotH : 0),
    })),
  };
}

/**
 * Which points carry their number. With room, every one; when compact, only the highest month (the first, if two tie)
 * and the latest, so the numbers never collide on a phone. Every figure is still in the tooltip and the text alternative.
 */
export function labelledTrendPoints(values, compact) {
  if (!compact) return values.map((_, index) => index);
  if (values.length === 0) return [];
  const highest = values.indexOf(Math.max(...values));
  const latest = values.length - 1;
  return highest === latest ? [latest] : [highest, latest];
}

/** Whether a month is named under the axis: every month with room, otherwise every other one, starting with January. */
export function namesTrendMonth(index, compact) {
  return !compact || index % 2 === 0;
}
