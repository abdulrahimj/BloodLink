/*
 * BloodLink — figures and wording for the Blood Inventory page's chart cards and stock table (Business Rule 24). Every
 * figure is the server's: usable, expiring-soon and expired units, the level (Business Rule 3) and the appeal state
 * (Business Rule 12) all arrive on the inventory rows. This file only arranges them and words them.
 */
import { formatDateTime } from "./dates.js";

/** Business Rule 3's lines, for drawing only: the server decides every row's level. */
export const STOCK_LINES = { criticalBelow: 15, lowBelow: 40 };

/** The three levels, most urgent first, with the app's colours and words. */
export const LEVELS = [
  { status: "CRITICAL", label: "Critical", colour: "#C8102E" },
  { status: "LOW", label: "Low", colour: "#D98A1F" },
  { status: "SUFFICIENT", label: "Sufficient", colour: "#1E7F45" },
];

/** A level's words and colour; an unknown level reads as itself in grey rather than failing. */
export function levelOf(status) {
  return LEVELS.find((level) => level.status === status) ?? { status, label: String(status ?? ""), colour: "#7B91A8" };
}

const units = (n) => `${n.toLocaleString("en-GB")} unit${n === 1 ? "" : "s"}`;

/**
 * The column chart's scale: the largest group, and never less than a quarter above the Low line so the two lines
 * always have room, rounded up to a tidy number (10s, then 20s past 100, 50s past 300).
 */
export function columnScaleTop(values) {
  const highest = Math.max(Math.ceil(STOCK_LINES.lowBelow * 1.25), ...values);
  const step = highest > 300 ? 50 : highest > 100 ? 20 : 10;
  return Math.ceil(highest / step) * step;
}

/** One 3D column per group, in the server's order, each as a share of the scale; the two lines as shares too. */
export function inventoryColumns(stock) {
  const rows = stock ?? [];
  const top = columnScaleTop(rows.map((row) => row.unitsAvailable));
  return {
    top,
    lowAt: STOCK_LINES.lowBelow / top,
    criticalAt: STOCK_LINES.criticalBelow / top,
    columns: rows.map((row) => ({
      bloodType: row.bloodType,
      units: row.unitsAvailable,
      status: row.status,
      statusLabel: levelOf(row.status).label,
      colour: levelOf(row.status).colour,
      height: row.unitsAvailable / top,
    })),
  };
}

/**
 * The stock-health card: for each level, most urgent first, its usable units (the server's composition), its share of
 * the bank's units and the groups at that level. Shares are whole percents; with no units every share is 0.
 */
export function stockHealth(stock, composition, total) {
  return LEVELS.map((level) => {
    const unitsAtLevel = (composition ?? []).find((slice) => slice.status === level.status)?.units ?? 0;
    const groups = (stock ?? []).filter((row) => row.status === level.status).map((row) => row.bloodType);
    return {
      ...level,
      units: unitsAtLevel,
      share: total > 0 ? Math.round((unitsAtLevel / total) * 100) : 0,
      groups,
      groupsText: groups.length ? groups.join(", ") : "No groups",
    };
  });
}

/** The card's one-line headline: how many groups are short, or that every group is at a safe level. */
export function healthHeadline(stock) {
  const critical = (stock ?? []).filter((row) => row.status === "CRITICAL").length;
  const low = (stock ?? []).filter((row) => row.status === "LOW").length;
  if (critical === 0 && low === 0) return "Every blood group is at a safe level";
  const parts = [];
  if (critical) parts.push(`${critical} critical`);
  if (low) parts.push(`${low} low`);
  return `${parts.join(" and ")} of ${(stock ?? []).length} groups`;
}

/** The usable-units gauge: filled to the units against a scale of 1.5 × the Low line, with the two lines marked on it. */
export const GAUGE_TOP = STOCK_LINES.lowBelow * 1.5;
export function gaugeFill(unitsAvailable) {
  return Math.max(0, Math.min(1, unitsAvailable / GAUGE_TOP));
}

/** "14 Dec" from an ISO date, read as a UTC date. */
function shortDay(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function daysFrom(todayIso, isoDate) {
  const utc = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((utc(isoDate) - utc(todayIso)) / 86400000);
}

/**
 * The Expiring soon cell: the units expiring within the window and, from the group's earliest usable expiry (which
 * is then one of them), when the first goes: "First today", "First tomorrow" or "First on 14 Dec". Urgent within 7 days.
 */
export function expiringCell(row, todayIso) {
  if (!row.expiringSoonUnits) return { units: 0, text: "None", when: null, urgent: false };
  const days = row.expiryDate ? daysFrom(todayIso, row.expiryDate) : null;
  const when = days == null ? null : days <= 0 ? "First today" : days === 1 ? "First tomorrow" : `First on ${shortDay(row.expiryDate)}`;
  return { units: row.expiringSoonUnits, text: units(row.expiringSoonUnits), when, urgent: days != null && days <= 7 };
}

/** The Expired cell: units still on the shelf past their expiry, waiting to be written off (never counted as stock). */
export function expiredCell(row) {
  if (!row.expiredUnits) return { units: 0, text: "None", note: null };
  return { units: row.expiredUnits, text: units(row.expiredUnits), note: "Write off" };
}

/**
 * The line under a group's name: when its stock last changed, short enough for a narrow column — "Updated 8 Dec,
 * 00:11", with the year only when it is not this one. The full date and time is the tooltip (updatedTitle).
 */
export function updatedText(lastUpdated, now = new Date()) {
  const parts = updatedParts(lastUpdated, now);
  return parts.time ? `${parts.day}, ${parts.time}` : parts.day;
}

/** The same line in two parts, so a narrow table can drop the time: { day: "Updated 8 Dec", time: "00:11" }. */
export function updatedParts(lastUpdated, now = new Date()) {
  if (!lastUpdated) return { day: "Never stocked", time: null };
  const at = new Date(lastUpdated);
  const day = at.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
  return { day: `Updated ${day}`, time };
}

/** The full date and time of the last change, for the tooltip. */
export function updatedTitle(lastUpdated) {
  return lastUpdated ? `Last changed ${formatDateTime(lastUpdated)}` : "No stock has been recorded for this group";
}

/**
 * The Action cell, from the server's appeal state (Business Rule 12): a Send appeal button only when one may be sent;
 * otherwise a plain status — "Donor responded", "Appeal sent", "Not short enough" (a Low group of 30–39 units) — and
 * nothing at all for a Sufficient group.
 */
export function appealCell(row) {
  if (row.appealAvailability === "AVAILABLE") return { kind: "button", text: "Send appeal" };
  if (row.appealAvailability === "COOLING_DOWN") {
    return row.appealAccepted ? { kind: "responded", text: "Donor responded" } : { kind: "sent", text: "Appeal sent" };
  }
  if (row.status === "LOW" || row.status === "CRITICAL") return { kind: "quiet", text: "Not short enough" };
  return { kind: "none", text: "" };
}

/** The table card's line under its title: groups, usable units, and expired units waiting to be written off. */
export function tableSummary(stock, total, expiredUnits) {
  const groups = (stock ?? []).length;
  const base = `${groups} blood group${groups === 1 ? "" : "s"} · ${units(total ?? 0)} usable`;
  return expiredUnits > 0 ? `${base} · ${units(expiredUnits)} expired to write off` : base;
}
