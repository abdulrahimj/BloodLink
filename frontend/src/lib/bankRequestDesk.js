/*
 * The Blood Bank's Requests & Visits page (Business Rules 20, 29 and 44): what this bank can give to each open request,
 * the figures above the list, its filters, and the booked visits grouped by day. Plain functions so `npm test` covers
 * them; pages/BloodBankRequestsVisits.jsx only draws. The server still decides every contribution: it refuses more units
 * than the bank holds and caps them at what is still outstanding (Business Rule 20).
 */

import { shortDate } from "./bankDashboard.js";
import { addDays, utcToday, visitTimeLabel } from "./donationBooking.js";
import { requestProgress } from "./bloodRequestDesk.js";

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * What this bank can do for one request, from its usable stock of the group (the Inventory screen's own rows):
 * the units it holds, the most it can give now (the smaller of that and what is still outstanding), and whether that
 * covers all of the request, part of it, or none, worded for the row.
 */
export function bankCover(request, stock) {
  const group = request.bloodType;
  const inStock = (stock ?? []).find((row) => row.bloodType === group)?.unitsAvailable ?? 0;
  const outstanding = request.unitsOutstanding ?? 0;
  const mostWeCanGive = Math.max(0, Math.min(outstanding, inStock));
  if (inStock === 0) {
    return { inStock, mostWeCanGive, level: "none", label: `No usable ${group} here` };
  }
  if (inStock >= outstanding) {
    return { inStock, mostWeCanGive, level: "all", label: `You hold ${inStock} ${group} · can cover all ${outstanding}` };
  }
  return { inStock, mostWeCanGive, level: "part", label: `You hold ${inStock} ${group} · can give ${inStock} of ${outstanding}` };
}

/** The strip above the list: open requests, emergencies, units still needed, and how many this bank can help with. */
export function bankRequestTotals(requests, stock) {
  return (requests ?? []).reduce(
    (totals, request) => ({
      open: totals.open + 1,
      emergencies: totals.emergencies + (request.urgencyLevel === "EMERGENCY" ? 1 : 0),
      outstanding: totals.outstanding + (request.unitsOutstanding ?? 0),
      canHelp: totals.canHelp + (bankCover(request, stock).mostWeCanGive > 0 ? 1 : 0),
    }),
    { open: 0, emergencies: 0, outstanding: 0, canHelp: 0 },
  );
}

/** The list's three views. "You can help" means this bank holds at least one usable unit of the group. */
export const REQUEST_FILTERS = [
  { value: "ALL", label: "All" },
  { value: "EMERGENCY", label: "Emergencies" },
  { value: "CAN_HELP", label: "You can help" },
];

/** The requests one view shows, in the server's order (newest first, Business Rule 20). */
export function filterRequests(requests, stock, filter) {
  const list = requests ?? [];
  if (filter === "EMERGENCY") return list.filter((request) => request.urgencyLevel === "EMERGENCY");
  if (filter === "CAN_HELP") return list.filter((request) => bankCover(request, stock).mostWeCanGive > 0);
  return list;
}

/** How many requests each view holds, for the counts on its button. */
export function filterCounts(requests, stock) {
  return Object.fromEntries(REQUEST_FILTERS.map((f) => [f.value, filterRequests(requests, stock, f.value).length]));
}

/** What an empty view says. */
export function emptyFilterText(filter) {
  if (filter === "EMERGENCY") return { title: "No emergencies waiting", text: "Emergency requests from any hospital show here first." };
  if (filter === "CAN_HELP") return { title: "Nothing you can give to right now", text: "Requests for groups you hold usable stock of show here." };
  return { title: "No open requests", text: "New hospital requests appear here. Finished ones move to Request history." };
}

/**
 * How far a request has got, for the progress bar: the hospital page's figures (lib/bloodRequestDesk.js), with each
 * giving bank as its own line and this bank's own units called "you".
 */
export function bankProgress(request, bloodBankId) {
  const progress = requestProgress(request);
  const byBank = new Map();
  for (const contribution of request.contributions ?? []) {
    const ours = contribution.bloodBankId === bloodBankId;
    const key = ours ? "__ours" : contribution.bloodBankName;
    const entry = byBank.get(key) ?? { name: contribution.bloodBankName, units: 0, ours };
    entry.units += contribution.unitsContributed;
    byBank.set(key, entry);
  }
  const sources = [...byBank.values()].map((entry) => ({
    ours: entry.ours,
    label: entry.ours ? `${entry.units} from you` : `${entry.units} from ${entry.name}`,
  }));
  return { ...progress, sources };
}

/**
 * Whether this bank has already given units to the request. A bank that has given may not then decline it
 * (Business Rule 20: the server answers 409), so the page offers no Decline.
 */
export function hasGiven(request, bloodBankId) {
  return (request.contributions ?? []).some((contribution) => contribution.bloodBankId === bloodBankId);
}

/** The units box's next value after − or +: kept between 1 and the most this bank can give; unreadable starts at 1. */
export function stepGiveUnits(value, delta, max) {
  if (max < 1) return 0;
  const units = Number(String(value ?? "").trim());
  const start = Number.isInteger(units) && units >= 1 ? units : 1;
  return Math.min(max, Math.max(1, start + (Number.isInteger(units) && units >= 1 ? delta : 0)));
}

/** Whether the units typed can be sent: a whole number from 1 to the most this bank can give. */
export function canGiveUnits(value, max) {
  const units = Number(String(value ?? "").trim());
  return max >= 1 && Number.isInteger(units) && units >= 1 && units <= max;
}

/* ---------- donation visits ---------- */

/** The visits card's figures: booked today, within the next seven days (today included), and in all. */
export function visitTotals(visits, now = new Date()) {
  const today = utcToday(now);
  const weekEnd = addDays(today, 6);
  const rows = visits ?? [];
  return {
    today: rows.filter((visit) => visit.bookingDate === today).length,
    week: rows.filter((visit) => visit.bookingDate >= today && visit.bookingDate <= weekEnd).length,
    all: rows.length,
  };
}

/**
 * The visits grouped by day, in the server's order (date, then time, Business Rule 29), each day headed
 * "Today", "Tomorrow" or "Fri 12 Dec", with how many are booked that day.
 */
export function visitsByDay(visits, now = new Date()) {
  const today = utcToday(now);
  const tomorrow = addDays(today, 1);
  const days = [];
  for (const visit of visits ?? []) {
    let day = days[days.length - 1];
    if (!day || day.date !== visit.bookingDate) {
      const label = visit.bookingDate === today ? "Today" : visit.bookingDate === tomorrow ? "Tomorrow" : shortDate(visit.bookingDate);
      day = { date: visit.bookingDate, label, isToday: visit.bookingDate === today, visits: [] };
      days.push(day);
    }
    day.visits.push(visit);
  }
  return days.map((day) => ({ ...day, count: plural(day.visits.length, "visit") }));
}

/**
 * A visit's time and blood group, worded for its card: the time ("9:30 am") and whether it falls in the morning or the
 * afternoon, which only picks the chip's colour and icon.
 */
export function visitDetails(visit) {
  return {
    time: visitTimeLabel(visit.visitTime),
    period: visit.visitTime && visit.visitTime >= "12:00" ? "afternoon" : "morning",
    group: visit.bloodType ?? "?",
    groupLabel: visit.bloodType ? `Blood group ${visit.bloodType}` : "Blood group not recorded yet",
  };
}
