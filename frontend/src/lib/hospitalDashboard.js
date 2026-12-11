/* BloodLink — the Hospital Dashboard's cards, alerts and chart rows (Business Rule 43). Every figure is one the server
   counted (GET /api/hospital/dashboard); this file only words and arranges them, so it can be tested by npm test. */

import { bankShareParts, monthOnly, requestOutcomeSegments, withShares } from "./reportCharts.js";

const plural = (count, word, many = `${word}s`) => `${count.toLocaleString("en-GB")} ${count === 1 ? word : many}`;

/**
 * How long ago an instant was, in the largest whole unit: "Just now", "12 mins", "3 hrs", "2 days". Used for how long
 * a request has waited, so it never says "0 days" for something raised this morning.
 */
export function waitedFor(isoInstant, now = new Date()) {
  if (!isoInstant) return null;
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(isoInstant)) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return plural(minutes, "min");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return plural(hours, "hr");
  return plural(Math.floor(hours / 24), "day");
}

/** A share 0–1 as a whole percentage ("67%"), or null when there is none. */
export function percent(rate) {
  return rate === null || rate === undefined ? null : `${Math.round(rate * 100)}%`;
}

/**
 * The five summary cards, left to right, in the portals' summary colours (December 2026, the project owner's choices):
 * total requests with this month's under it, open requests, units awaited, total units received with this month's
 * under it, and the fulfilment rate. Open emergencies has no card of its own: Needs attention lists them.
 */
export function dashboardCards(dashboard) {
  const cards = dashboard?.cards ?? {};
  const open = cards.openRequests ?? 0;
  const emergencies = cards.openEmergencies ?? 0;
  const newThisMonth = cards.requestsThisMonth ?? 0;
  const receivedThisMonth = cards.unitsReceivedThisMonth ?? 0;
  const rate = percent(cards.fulfilmentRate ?? null);
  return [
    { key: "total", tone: "navy", figure: cards.totalRequests ?? 0, label: "Total Requests",
      note: newThisMonth > 0 ? `${newThisMonth.toLocaleString("en-GB")} new this month` : "None new this month" },
    { key: "open", tone: "amber", figure: open, label: "Open Requests",
      note: open === 0 ? "None open" : emergencies > 0 ? `${plural(emergencies, "emergency", "emergencies")} among them` : "Pending or partly filled" },
    { key: "awaiting", tone: "red", figure: cards.unitsAwaiting ?? 0, label: "Units Awaiting",
      note: open > 0 ? `Across ${plural(open, "open request")}` : "Nothing outstanding" },
    { key: "received", tone: "green", figure: cards.unitsReceivedTotal ?? 0, label: "Total Units Received",
      note: receivedThisMonth > 0 ? `${receivedThisMonth.toLocaleString("en-GB")} this month` : "None this month yet" },
    { key: "rate", tone: "wine", figure: rate ?? "—", label: "Fulfilment Rate",
      note: rate === null ? "Nothing decided yet" : `${cards.fulfilled} filled · ${cards.rejected} rejected` },
  ];
}

/**
 * "Needs attention", the Blood Bank Dashboard's white list of three: open emergencies, the oldest open request and the
 * blood group Makeni holds least of. Each is calm (green) when there is nothing to act on. The rows only inform, as on
 * the Blood Bank Dashboard; `target` names the page that deals with each (Blood Requests, or Blood Availability).
 */
export function attentionItems(dashboard, now = new Date()) {
  const cards = dashboard?.cards ?? {};
  const attention = dashboard?.attention ?? {};
  const open = cards.openRequests ?? 0;
  const emergencies = cards.openEmergencies ?? 0;
  const oldest = attention.oldestOpen ?? null;
  const groups = dashboard?.stock?.groups ?? [];
  const lowBelow = dashboard?.stock?.lowBelow ?? 40;
  const criticalBelow = dashboard?.stock?.criticalBelow ?? 15;
  const lowest = groups.reduce((least, group) => (least === null || group.units < least.units ? group : least), null);

  return [
    emergencies > 0
      ? { key: "emergency", calm: false, title: "Open emergencies", target: "requests",
          text: `${plural(emergencies, "emergency", "emergencies")} waiting for blood`,
          meta: `Oldest raised ${waitedFor(attention.oldestEmergencySince, now)} ago` }
      : { key: "emergency", calm: true, title: "Emergencies", target: "requests", text: "No emergency is waiting",
          meta: open > 0 ? `${plural(open, "open request")} in progress` : "No open requests" },
    oldest
      ? { key: "oldest", calm: false, title: "Oldest open request", target: "requests",
          text: `#${oldest.reference} · ${oldest.bloodType} · ${plural(oldest.unitsOutstanding, "unit")} needed`,
          meta: `Waiting ${waitedFor(oldest.createdAt, now)}` }
      : { key: "oldest", calm: true, title: "Open requests", target: "requests", text: "Every request has been answered",
          meta: "Nothing waiting on the blood banks" },
    !lowest
      ? { key: "stock", calm: true, title: "Stock in Makeni", target: "availability", text: "No stock figures yet",
          meta: "No blood bank has recorded stock" }
      : lowest.status === "HEALTHY"
        ? { key: "stock", calm: true, title: "Stock in Makeni", target: "availability",
            text: "Every blood group is healthy", meta: `Lowest: ${lowest.bloodType} · ${plural(lowest.units, "unit")}` }
        : { key: "stock", calm: false, title: "Lowest stock in Makeni", target: "availability",
            text: `${lowest.bloodType} · ${plural(lowest.units, "unit")} in every blood bank`,
            meta: lowest.status === "CRITICAL" ? `Critical: under ${criticalBelow} units` : `Low: under ${lowBelow} units` },
  ];
}

/**
 * The three stock alert cards under the last summary card, as on the Blood Bank Dashboard: citywide Critical groups
 * (red), Low groups (amber), each green when there are none, and the usable units held in every bank (navy).
 */
export function stockAlertCards(dashboard) {
  const stock = dashboard?.stock ?? {};
  const groups = stock.groups ?? [];
  const lowBelow = stock.lowBelow ?? 40;
  const criticalBelow = stock.criticalBelow ?? 15;
  const critical = groups.filter((group) => group.status === "CRITICAL").map((group) => group.bloodType);
  const low = groups.filter((group) => group.status === "LOW").map((group) => group.bloodType);
  return [
    critical.length > 0
      ? { key: "critical", tone: "red", title: "Critical Groups", value: critical.length.toLocaleString("en-GB"),
          detail: `${critical.join(", ")} under ${criticalBelow} units` }
      : { key: "critical", tone: "green", title: "Critical Groups", value: "0", detail: `Every group at ${criticalBelow}+ units` },
    low.length > 0
      ? { key: "low", tone: "amber", title: "Low Groups", value: low.length.toLocaleString("en-GB"),
          detail: `${low.join(", ")} under ${lowBelow} units` }
      : { key: "low", tone: "green", title: "Low Groups", value: "0", detail: "No group running low" },
    { key: "total", tone: "navy", title: "In Stock", value: (stock.totalUsableUnits ?? 0).toLocaleString("en-GB"),
      detail: "Usable units in every blood bank" },
  ];
}

/**
 * Where each blood group sits on the "Blood Across Makeni" line chart, in pixels for a box of `width` × `height`
 * inside `pad`: one point per group, evenly spaced (each in the middle of its share of the width), its height against
 * the chart's top (stockColumns' `top`, at least the Low line). Also gives where the Low and Critical lines fall.
 */
export function groupLinePoints(view, width, height, pad) {
  const columns = view?.columns ?? [];
  const plotWidth = Math.max(0, width - pad.left - pad.right);
  const baseY = Math.max(pad.top, height - pad.bottom);
  const plotHeight = baseY - pad.top;
  const step = columns.length > 0 ? plotWidth / columns.length : 0;
  return {
    step,
    baseY,
    lowY: baseY - (view?.lowAt ?? 0) * plotHeight,
    criticalY: baseY - (view?.criticalAt ?? 0) * plotHeight,
    points: columns.map((column, index) => ({
      ...column,
      index,
      x: pad.left + step * (index + 0.5),
      y: baseY - column.height * plotHeight,
    })),
  };
}

/** Citywide stock as columns: height against the tallest (at least the Low line, so the guides always show). */
export function stockColumns(stock) {
  const groups = stock?.groups ?? [];
  const lowBelow = stock?.lowBelow ?? 40;
  const criticalBelow = stock?.criticalBelow ?? 15;
  const top = Math.max(lowBelow * 1.25, ...groups.map((group) => group.units), 1);
  const label = { CRITICAL: "Critical", LOW: "Low", HEALTHY: "Healthy" };
  return {
    top,
    lowAt: lowBelow / top,
    criticalAt: criticalBelow / top,
    lowBelow,
    criticalBelow,
    total: stock?.totalUsableUnits ?? 0,
    counts: {
      critical: groups.filter((group) => group.status === "CRITICAL").length,
      low: groups.filter((group) => group.status === "LOW").length,
      healthy: groups.filter((group) => group.status === "HEALTHY").length,
    },
    columns: groups.map((group) => ({
      bloodType: group.bloodType,
      units: group.units,
      status: group.status,
      statusLabel: label[group.status] ?? group.status,
      height: group.units / top,
    })),
  };
}

/** Requests raised and filled per month, as paired columns scaled to the busiest month. */
export function trendColumns(byMonth) {
  const months = byMonth ?? [];
  const top = Math.max(1, ...months.flatMap((month) => [month.raised, month.fulfilled]));
  return {
    top,
    raisedTotal: months.reduce((sum, month) => sum + month.raised, 0),
    filledTotal: months.reduce((sum, month) => sum + month.fulfilled, 0),
    months: months.map((month) => ({
      key: month.month,
      label: monthOnly(month.label),
      fullLabel: month.label,
      raised: month.raised,
      fulfilled: month.fulfilled,
      raisedHeight: month.raised / top,
      filledHeight: month.fulfilled / top,
    })),
  };
}

/**
 * Units asked for against received, per blood group, only for the groups this hospital asked for, most asked first.
 * `received` is the share of the request bar that arrived; `short` the units that never came.
 */
export function groupSupplyRows(byBloodType) {
  const rows = (byBloodType ?? []).filter((row) => row.requestedUnits > 0);
  const top = Math.max(1, ...rows.map((row) => row.requestedUnits));
  return rows
    .map((row) => ({
      bloodType: row.bloodType,
      requested: row.requestedUnits,
      received: row.receivedUnits,
      short: Math.max(0, row.requestedUnits - row.receivedUnits),
      width: row.requestedUnits / top,
      receivedShare: Math.min(1, row.receivedUnits / row.requestedUnits),
    }))
    .sort((a, b) => b.requested - a.requested || a.bloodType.localeCompare(b.bloodType));
}

/** The two lines' colours: navy for what was asked or raised, green for what was filled or received. */
export const LINE_COLOURS = { asked: "#1C3A5E", got: "#1E7F45" };

/**
 * Request Trend as two lines (December 2026, the project owner's choice, replacing paired 3D columns): requests raised
 * and filled per month, each with its total for the legend. The shape DoubleLine draws: categories along the bottom,
 * one series per line.
 */
export function requestTrendLines(trend) {
  const months = trend?.months ?? [];
  return {
    categories: months.map((month) => ({ key: month.key, label: month.label, fullLabel: month.fullLabel })),
    series: [
      { key: "raised", label: "Raised", colour: LINE_COLOURS.asked, values: months.map((m) => m.raised), total: trend?.raisedTotal ?? 0 },
      { key: "filled", label: "Filled", colour: LINE_COLOURS.got, values: months.map((m) => m.fulfilled), total: trend?.filledTotal ?? 0 },
    ],
  };
}

/**
 * Requested vs Received as stacked 3D columns (December 2026, the project owner's choice, replacing two lines): one
 * column per blood group asked for, most requested first, as tall as the units requested; its lower part the units
 * received (green), its upper part the units never received (red). `top` is the tallest column, so it fills the plot;
 * each part's share is of its own column. Totals for the legend.
 */
export function supplyStack(rows) {
  const list = rows ?? [];
  const top = Math.max(1, ...list.map((row) => row.requested));
  const sum = (key) => list.reduce((total, row) => total + row[key], 0);
  return {
    top,
    requestedTotal: sum("requested"),
    receivedTotal: list.reduce((total, row) => total + Math.min(row.received, row.requested), 0),
    shortTotal: sum("short"),
    columns: list.map((row) => {
      const received = Math.min(row.received, row.requested);
      return {
        bloodType: row.bloodType,
        requested: row.requested,
        received,
        short: row.short,
        height: row.requested / top,
        receivedShare: row.requested > 0 ? received / row.requested : 0,
        shortShare: row.requested > 0 ? row.short / row.requested : 0,
      };
    }),
  };
}

/** The group with the most units never received, for the chart's one-line headline; null when nothing is short. */
export function mostShortGroup(rows) {
  const short = rows.filter((row) => row.short > 0).sort((a, b) => b.short - a.short);
  return short[0] ?? null;
}

/** The request outcomes as donut slices, in the Reports page's fixed order and colours, with whole-percent shares. */
export function outcomeSlices(byStatus) {
  const segments = requestOutcomeSegments((byStatus ?? []).map((row) => ({ label: row.status, count: row.count })));
  return { total: segments.reduce((sum, part) => sum + part.value, 0), slices: withShares(segments), legend: segments };
}

/**
 * Units from each blood bank, most first, with each one's share. A bank's colour comes from the Reports page's
 * bankShareParts (alphabetical order), so it is the same colour on both pages and never follows its rank.
 */
export function supplierRows(suppliers) {
  const parts = bankShareParts((suppliers ?? []).map((row) => ({ label: row.bloodBankName, count: row.units })));
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  const top = Math.max(1, ...parts.map((part) => part.value));
  return {
    total,
    rows: parts.map((part) => ({
      name: part.label,
      units: part.value,
      width: part.value / top,
      share: total > 0 ? `${Math.round((part.value / total) * 100)}%` : "0%",
      colour: part.colour,
    })),
  };
}

/** The chart period in words: "Jan 2026 – Dec 2026". */
export function periodLabel(byMonth) {
  const months = byMonth ?? [];
  if (months.length === 0) return "";
  return `${months[0].label} – ${months[months.length - 1].label}`;
}
