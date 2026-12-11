/*
 * BloodLink — figures and wording for the Blood Inventory page's two chart cards (Business Rule 24). Every
 * figure is the server's: usable, expiring-soon and expired units, the level (Business Rule 3) and the appeal state
 * (Business Rule 12) all arrive on the inventory rows. This file only arranges them and words them.
 */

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
