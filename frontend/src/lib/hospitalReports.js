/* BloodLink — the Hospital Portal's Reports page (Business Rule 38), redesigned in December 2026 in the Admin Reports
   style. The report covers the requests the hospital raised in the period and every unit they received, whenever it
   arrived. This file arranges and words the server's figures for the page; nothing here is counted again.
   Tested in hospitalReports.test.js. */

import { countNoun, shareOf } from "./reports.js";

/** Whether the period holds no request at all, so the page shows its empty state instead of empty charts. */
export function isHospitalReportEmpty(report) {
  return !report || report.totalRequests === 0;
}

/** Requests raised per month, as the trend chart's points ({ month, label, count }). */
export function requestTrendPoints(report) {
  return (report?.byMonth ?? []).map((m) => ({ month: m.month, label: m.label, count: m.requestCount }));
}

/** Units asked for and since received, per month of raising, as grouped columns. */
export function monthlyUnitRows(report) {
  return (report?.byMonth ?? []).map((m) => ({
    key: m.month, label: m.label, values: [m.unitsRequested, m.unitsReceived ?? 0],
  }));
}

/** Per blood group: units asked for, received, still short (never below 0) and the share received ("40%", or "—"). */
export function bloodGroupRows(report) {
  return (report?.byBloodType ?? []).map((g) => ({
    bloodType: g.bloodType,
    requested: g.requestedUnits,
    received: g.receivedUnits,
    short: Math.max(0, g.requestedUnits - g.receivedUnits),
    cover: shareOf(g.receivedUnits, g.requestedUnits),
  }));
}

/** Units asked for but not (yet) received, over the whole period; never below 0. */
export function unitsNotReceived(report) {
  return Math.max(0, (report?.unitsRequested ?? 0) - (report?.unitsReceived ?? 0));
}

/** "5 of 15 units received (33%)", or "No units requested" when nothing was asked for. */
export function receivedSummary(report) {
  if (!report?.unitsRequested) return "No units requested";
  return `${report.unitsReceived.toLocaleString("en-GB")} of ${countNoun(report.unitsRequested, "unit")} received (${shareOf(report.unitsReceived, report.unitsRequested)})`;
}

/** How many requests were fulfilled or rejected: the base of the fulfilment rate (Business Rule 23's formula). */
export function decidedCount(report) {
  const counts = Object.fromEntries((report?.byStatus ?? []).map((s) => [s.label, s.count]));
  return (counts.FULFILLED ?? 0) + (counts.REJECTED ?? 0);
}

/** The note under the fulfilment rate: what it is out of, or why there is none yet. */
export function fulfilmentNote(report) {
  const decided = decidedCount(report);
  return decided === 0 ? "None fulfilled or rejected yet" : `Fulfilled out of ${countNoun(decided, "decided request")}`;
}

/** "1 emergency", "2 emergencies": the one noun on the page whose plural is not just an added "s". */
export function emergencyCount(n) {
  return `${n.toLocaleString("en-GB")} ${n === 1 ? "emergency" : "emergencies"}`;
}

/** The note under "Still open": the open emergencies, or that there are none. */
export function openNote(report) {
  const emergencies = report?.openEmergencies ?? 0;
  if (!report?.openRequests) return "Every request has finished";
  return emergencies ? `${emergencyCount(emergencies)} among them` : "No emergencies among them";
}

/** The busiest month of raising, as "Busiest month: Nov 2026, 12 requests", or a plain note when none was raised. */
export function busiestMonthText(report) {
  const busiest = (report?.byMonth ?? []).reduce((best, m) => (m.requestCount > (best?.requestCount ?? 0) ? m : best), null);
  return busiest ? `Busiest month: ${busiest.label}, ${countNoun(busiest.requestCount, "request")}` : "Calendar months, UTC";
}

/** The total units the period's requests received from every bank (the "Who supplied you" figures added up). */
export function suppliedTotal(report) {
  return (report?.unitsByBank ?? []).reduce((sum, row) => sum + row.count, 0);
}
