import { useEffect, useRef, useState } from 'react';

import { getAdminDashboardStock } from '../api/admin.js';
import {
  ADMIN_STOCK_COMPACT_QUERY,
  getAdminStockChartGeometry,
  getAdminStockChartMaximum,
  getAdminStockPanelView,
} from '../lib/adminStockPanel.js';
import { createRefresher } from '../lib/requestRefresh.js';


export default function AdminStockPanel({ refreshRef, children }) {
  const [stock, setStock] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const refresherRef = useRef(null);
  const currentStockRef = useRef(null);
  const showRefreshErrorRef = useRef(false);

  useEffect(() => {
    let active = true;
    const refresher = createRefresher(async () => {
      try {
        return { data: await getAdminDashboardStock() };
      } catch {
        return { failed: true };
      }
    }, (result) => {
      if (!active) return;
      if (result.data) {
        currentStockRef.current = result.data;
        setStock(result.data);
        setError(null);
      } else if (showRefreshErrorRef.current || !currentStockRef.current) {
        setError('Could not load current blood stock.');
      }
    });
    const refresh = () => refresher.background();
    refresherRef.current = refresher;
    refreshRef.current = refresh;
    refresher.now().finally(() => { if (active) setLoading(false); });

    return () => {
      active = false;
      refresher.stop();
      if (refresherRef.current === refresher) refresherRef.current = null;
      if (refreshRef.current === refresh) refreshRef.current = null;
    };
  }, [refreshRef]);

  function retry() {
    if (!refresherRef.current) return;
    showRefreshErrorRef.current = true;
    setLoading(true);
    setError(null);
    refresherRef.current.now().finally(() => {
      showRefreshErrorRef.current = false;
      setLoading(false);
    });
  }

  return <AdminStockPanelView stock={stock} loading={loading} error={error} onRetry={retry}>{children}</AdminStockPanelView>;
}

/** Whether a CSS media query matches, following changes; false where there is no window (server rendering, tests). */
function useMatchesMedia(query) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && (window.matchMedia?.(query)?.matches ?? false));
  useEffect(() => {
    const list = window.matchMedia?.(query);
    if (!list) return undefined;
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener?.('change', update);
    return () => list.removeEventListener?.('change', update);
  }, [query]);
  return matches;
}

/**
 * The size in pixels of an element, following changes, and a ref callback to attach it with; null before the first
 * measurement and where there is no ResizeObserver (server rendering, tests).
 */
function useElementSize() {
  const [element, setElement] = useState(null);
  const [size, setSize] = useState(null);
  useEffect(() => {
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      // Whole pixels, so a sub-pixel wobble does not redraw the chart.
      setSize((previous) => (previous && previous.width === Math.round(width) && previous.height === Math.round(height)
        ? previous : { width: Math.round(width), height: Math.round(height) }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return [setElement, size];
}

/**
 * The panel itself. On a phone (ADMIN_STOCK_COMPACT_QUERY) the chart is drawn on the compact geometry, so all eight
 * groups fit the screen; `compact` overrides the screen check (tests). The chart's box is measured and the drawing
 * takes its proportions (getAdminStockChartGeometry), so the chart always fits its space: no sideways scrolling and
 * nothing squashed.
 */
export function AdminStockPanelView({ stock, loading = false, error = null, onRetry, children, compact }) {
  const onPhone = useMatchesMedia(ADMIN_STOCK_COMPACT_QUERY);
  const [chartBoxRef, chartBox] = useElementSize();
  const geometry = getAdminStockChartGeometry(compact ?? onPhone, chartBox);
  const { plotLeft, plotRight, plotTop, plotBottom } = geometry;
  const view = getAdminStockPanelView({ stock, loading, error });
  const maxUnits = view.groups?.reduce((max, group) => Math.max(max, group.units), 0) ?? 0;
  const chartMax = getAdminStockChartMaximum(maxUnits);
  const yFor = (units) => plotBottom - (units / chartMax) * (plotBottom - plotTop);
  const slot = (plotRight - plotLeft) / Math.max(view.groups?.length ?? 0, 1);
  const chartPoints = view.groups?.map((group, index) => ({
    group,
    x: plotLeft + slot * (index + 0.5),
    y: yFor(group.units),
  })) ?? [];
  const linePath = createSmoothLinePath(chartPoints);
  const areaPath = chartPoints.length > 1
    ? `${linePath} L ${chartPoints[chartPoints.length - 1].x} ${plotBottom} L ${chartPoints[0].x} ${plotBottom} Z`
    : '';
  const axisTicks = [...new Set([0, view.criticalBelow, view.lowBelow, chartMax])]
    .filter(Number.isFinite)
    .sort((left, right) => left - right);

  return (
    <section className="ad-panel ad-stock-panel" aria-labelledby="ad-stock-title">
      {/* The heading sits inside the layout, above the chart only, with the total centred in it, so the
          alert cards beside it (children) run the full height of the panel. */}
      <div className="ad-stock-layout">
        <div className="ad-stock-head">
          <div>
            <div className="ad-panel-title" id="ad-stock-title">Current Blood Stock</div>
            <div className="ad-stock-subtitle">Usable units across all blood banks</div>
          </div>
          <div className="ad-stock-total">
            {view.state === 'loading' ? <span className="ad-stock-skeleton ad-stock-total-skeleton" /> : (
              <strong>{view.state === 'error' ? '—' : Number(view.totalUsableUnits).toLocaleString()}</strong>
            )}
            <span>Total usable units</span>
          </div>
        </div>
        <div className="ad-stock-chart-area">
          {view.state === 'loading' ? (
            <div className="ad-stock-pills" aria-label="Loading stock statuses">
              {[0, 1, 2].map((item) => <span className="ad-stock-skeleton ad-stock-pill-skeleton" key={item} />)}
            </div>
          ) : view.state !== 'error' && (
            <div className="ad-stock-pills" aria-label="Stock group counts">
              <StatusPill tone="critical" count={view.criticalGroups} label="Critical" />
              <StatusPill tone="low" count={view.lowGroups} label="Low" />
              <StatusPill tone="healthy" count={view.healthyGroups} label="Sufficient" />
            </div>
          )}
          <div className={`ad-stock-chart-content${view.state === 'chart' ? '' : ' ad-stock-chart-content--full'}`}>
            {view.state === 'loading' && <div className="ad-stock-chart-box"><StockSkeleton /></div>}
            {view.state === 'error' && (
              <div className="ad-stock-message" role="alert">
                <span>{view.message}</span>
                <button type="button" className="ad-stock-retry" onClick={onRetry}>{view.retryLabel}</button>
              </div>
            )}
            {view.state === 'empty' && <div className="ad-stock-empty" role="status">{view.message}</div>}
            {view.state === 'chart' && (
              <div className="ad-stock-chart-box" ref={chartBoxRef}>
                {/* The drawing has the box's proportions, so scaling it evenly ("meet") fills the box exactly; only a
                    box narrower than the smallest readable drawing leaves space above and below. */}
                <svg className="ad-stock-chart" viewBox={`0 0 ${geometry.width} ${geometry.height}`} preserveAspectRatio="xMidYMid meet" role="img"
                     aria-label={`Usable units by blood group, with Critical below ${view.criticalBelow}, Low below ${view.lowBelow}, and Healthy at ${view.lowBelow} or more`}>
                  <defs>
                    <linearGradient id="ad-stock-area-gradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#1C3A5E" stopOpacity="0.2" />
                      <stop offset="100%" stopColor="#1C3A5E" stopOpacity="0.015" />
                    </linearGradient>
                  </defs>
                  {!geometry.compact && (
                    <text x="18" y="110" transform="rotate(-90 18 110)" className="ad-stock-axis-title">Units</text>
                  )}
                  {axisTicks.map((tick) => (
                    <g key={tick}>
                      <line x1={plotLeft} y1={yFor(tick)} x2={plotRight} y2={yFor(tick)}
                            className={tick === 0 ? 'ad-stock-baseline' : 'ad-stock-grid'} />
                      <text x={plotLeft - 10} y={yFor(tick) + 4} textAnchor="end" className="ad-stock-axis-label">
                        {tick.toLocaleString()}
                      </text>
                    </g>
                  ))}
                  {areaPath && <path d={areaPath} className="ad-stock-area" />}
                  <path d={linePath} className="ad-stock-line" />
                  {[
                    { units: view.criticalBelow, label: `Critical < ${view.criticalBelow}`, tone: 'critical' },
                    { units: view.lowBelow, label: `Low < ${view.lowBelow}`, tone: 'low' },
                  ].map((guide) => {
                    const position = guideLabelPosition(guide, view.groups, slot, yFor, geometry);
                    return (
                      <g key={guide.units}>
                        <line x1={plotLeft} y1={yFor(guide.units)} x2={plotRight} y2={yFor(guide.units)}
                              className={`ad-stock-guide ad-stock-guide--${guide.tone}`} />
                        <text x={position.x} y={position.y} textAnchor={position.anchor}
                              className={`ad-stock-guide-label ad-stock-guide-label--${guide.tone}`}>
                          {guide.label}
                        </text>
                      </g>
                    );
                  })}
                  {chartPoints.map(({ group, x, y }) => {
                    return (
                      <g key={group.label} role="img" tabIndex="0" aria-label={group.accessibleLabel}>
                        <title>{group.accessibleLabel}</title>
                        <circle cx={x} cy={y} r="6.5" className="ad-stock-point-halo" />
                        <circle cx={x} cy={y} r="4" className={`ad-stock-point ad-stock-point--${group.status.toLowerCase()}`} />
                        <text x={x} y={Math.max(plotTop + 10, y - 17)} textAnchor="middle" className="ad-stock-value">
                          {group.units.toLocaleString()}
                        </text>
                        {/* On a phone there is no room for the status word under each group, so the group's
                            name takes the status colour instead (the point, the pills and the label say it too). */}
                        <text x={x} y="214" textAnchor="middle"
                              className={`ad-stock-group-label${geometry.compact && group.axisStatus ? ` ad-stock-group-label--${group.status.toLowerCase()}` : ''}`}>
                          {group.label}
                        </text>
                        {!geometry.compact && group.axisStatus && (
                          <text x={x} y="230" textAnchor="middle" className={`ad-stock-axis-status ad-stock-axis-status--${group.status.toLowerCase()}`}>
                            {group.axisStatus}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}
          </div>
        </div>
        {children}
      </div>
    </section>
  );
}

function StatusPill({ tone, count, label }) {
  return (
    <span className={`ad-stock-pill ad-stock-pill--${tone}`}>
      <i aria-hidden="true" />
      {count} {label}
    </span>
  );
}

function LegendItem({ tone, label }) {
  return (
    <span className={`ad-stock-legend-item ad-stock-legend-item--${tone}`}>
      <i aria-hidden="true" />{label}
    </span>
  );
}

function StockSkeleton() {
  return (
    <div className="ad-stock-chart-skeleton" role="img" aria-label="Loading blood stock chart">
      <svg viewBox="0 0 1040 190" aria-hidden="true" focusable="false">
        {[48, 96, 144].map((y) => <line key={y} x1="64" y1={y} x2="1004" y2={y} className="ad-stock-skeleton-grid" />)}
        <path d="M 122 142 C 160 136 174 103 240 110 S 330 138 357 118 S 453 75 475 82 S 569 120 593 98 S 704 113 710 66 S 824 75 828 54 S 941 35 946 28" className="ad-stock-skeleton-line" />
        {[[122, 142], [240, 110], [357, 118], [475, 82], [593, 98], [710, 66], [828, 54], [946, 28]].map(([x, y]) => (
          <circle key={x} cx={x} cy={y} r="5" className="ad-stock-skeleton-point" />
        ))}
      </svg>
    </div>
  );
}

function createSmoothLinePath(points) {
  if (points.length === 0) return '';

  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const previous = points[Math.max(0, index - 1)];
    const current = points[index];
    const next = points[index + 1];
    const following = points[Math.min(points.length - 1, index + 2)];
    const controlOneX = current.x + (next.x - previous.x) / 6;
    const controlOneY = current.y + (next.y - previous.y) / 6;
    const controlTwoX = next.x - (following.x - current.x) / 6;
    const controlTwoY = next.y - (following.y - current.y) / 6;
    path += ` C ${controlOneX} ${controlOneY} ${controlTwoX} ${controlTwoY} ${next.x} ${next.y}`;
  }
  return path;
}

function guideLabelPosition(guide, groups, slot, yFor, { plotLeft, plotRight, plotTop }) {
  const options = [
    { x: plotRight - 26, anchor: 'end' },
    { x: plotLeft + 8, anchor: 'start' },
  ];
  const width = guide.label.length * 5.4;
  const offsets = [8, 20, 32, 44, 56];

  for (const offset of offsets) {
    const y = Math.max(plotTop + 11, yFor(guide.units) - offset);
    for (const option of options) {
      const labelLeft = option.anchor === 'end' ? option.x - width : option.x;
      const labelRight = option.anchor === 'end' ? option.x : option.x + width;
      const overlapsValue = groups.some((group, index) => {
        const center = plotLeft + slot * (index + 0.5);
        const valueY = Math.max(plotTop + 10, yFor(group.units) - 17);
        return center + 15 > labelLeft && center - 15 < labelRight && Math.abs(valueY - y) < 12;
      });
      if (!overlapsValue) return { ...option, y };
    }
  }

  return { ...options[0], y: Math.max(plotTop + 11, yFor(guide.units) - 20) };
}