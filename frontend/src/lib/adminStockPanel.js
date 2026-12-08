const STATUS_META = {
  CRITICAL: { label: 'Critical', color: '#C8102E' },
  LOW: { label: 'Low', color: '#D98A1F' },
  HEALTHY: { label: 'Healthy', color: '#1E7F45' },
};

const STOCK_NOTICES = new Set(['LOW_STOCK_ALERT', 'BATCH_EXPIRED', 'BATCH_EXPIRY_REMINDER']);

/** Phones: the stock chart switches to its compact drawing. Matches the 560px phone rule in AdminConsole's styles. */
export const ADMIN_STOCK_COMPACT_QUERY = '(max-width: 560px)';

/** The narrowest drawing, in SVG units, that still gives each of the eight groups room for its labels. */
export const ADMIN_STOCK_CHART_MIN_WIDTH = { wide: 600, compact: 300 };

/**
 * The stock chart's drawing area, in SVG units. The wide one (1040 across) suits desktops and tablets. The compact
 * one (330 across) is close to a phone's real width, so all eight groups fit with no sideways scrolling and the text
 * is drawn at about its real size; it has no room for the rotated "Units" title or the status words under the axis.
 *
 * Given `box`, the size in pixels of the space the chart is drawn in, the drawing takes that space's proportions: the
 * height stays, the width becomes height × box width ÷ box height, and the plot spreads across it. Scaled to the box
 * evenly, the chart then fills it exactly, never wider than the screen and never squashed sideways. A box narrower
 * than those proportions allow gets ADMIN_STOCK_CHART_MIN_WIDTH, and the chart is drawn smaller, centred, to fit.
 */
export function getAdminStockChartGeometry(compact = false, box = null) {
  const base = compact
    ? { compact: true, width: 330, height: 230, plotLeft: 34, plotRight: 322, plotTop: 20, plotBottom: 190 }
    : { compact: false, width: 1040, height: 250, plotLeft: 64, plotRight: 1004, plotTop: 20, plotBottom: 190 };
  if (!(box?.width > 0 && box?.height > 0)) return base;

  const minimum = compact ? ADMIN_STOCK_CHART_MIN_WIDTH.compact : ADMIN_STOCK_CHART_MIN_WIDTH.wide;
  const width = Math.max(minimum, Math.round((base.height * box.width) / box.height));
  return { ...base, width, plotRight: width - (base.width - base.plotRight) };
}

export function getAdminStockChartMaximum(highestUnits) {
  return Math.max(50, Math.ceil((Math.max(0, highestUnits) * 1.15) / 10) * 10);
}

/** Builds the accessible chart rows and state copy from the dashboard response. */
export function getAdminStockPanelView({ loading = false, error = null, stock = null } = {}) {
  if (loading) return { state: 'loading' };
  if (error) return { state: 'error', message: 'Could not load current blood stock.', retryLabel: 'Retry' };

  const groups = (Array.isArray(stock?.groups) ? stock.groups : []).map((group) => {
    const meta = STATUS_META[group.status] ?? STATUS_META.HEALTHY;
    return {
      label: group.bloodType,
      units: group.units,
      status: group.status,
      statusLabel: meta.label,
      color: meta.color,
      axisStatus: group.status === 'HEALTHY' ? null : meta.label,
      accessibleLabel: `${group.bloodType}, ${group.units} units, ${meta.label}`,
    };
  });
  const summary = {
    totalUsableUnits: stock?.totalUsableUnits ?? 0,
    criticalGroups: stock?.criticalGroups ?? 0,
    lowGroups: stock?.lowGroups ?? 0,
    healthyGroups: stock?.healthyGroups ?? 0,
    criticalBelow: stock?.criticalBelow,
    lowBelow: stock?.lowBelow,
    groups,
  };

  return summary.totalUsableUnits === 0
    ? { ...summary, state: 'empty', message: 'No usable stock recorded yet' }
    : { ...summary, state: 'chart' };
}

/** Stock or expiry notifications can make the administrator's citywide panel stale. */
export function refreshesAdminStock(type) {
  return STOCK_NOTICES.has(type);
}