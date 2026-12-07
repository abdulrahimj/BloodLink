import { useEffect, useRef, useState } from 'react';

import { getAdminDashboardStock } from '../api/admin.js';
import { getAdminStockChartMaximum, getAdminStockPanelView } from '../lib/adminStockPanel.js';
import { createRefresher } from '../lib/requestRefresh.js';

const CHART_WIDTH = 1040;
const CHART_HEIGHT = 250;
const PLOT_LEFT = 64;
const PLOT_RIGHT = 1004;
const PLOT_TOP = 20;
const PLOT_BOTTOM = 190;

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

export function AdminStockPanelView({ stock, loading = false, error = null, onRetry, children }) {
  const view = getAdminStockPanelView({ stock, loading, error });
  const maxUnits = view.groups?.reduce((max, group) => Math.max(max, group.units), 0) ?? 0;
  const chartMax = getAdminStockChartMaximum(maxUnits);
  const yFor = (units) => PLOT_BOTTOM - (units / chartMax) * (PLOT_BOTTOM - PLOT_TOP);
  const slot = (PLOT_RIGHT - PLOT_LEFT) / Math.max(view.groups?.length ?? 0, 1);
  const chartPoints = view.groups?.map((group, index) => ({
    group,
    x: PLOT_LEFT + slot * (index + 0.5),
    y: yFor(group.units),
  })) ?? [];
  const linePath = createSmoothLinePath(chartPoints);
  const areaPath = chartPoints.length > 1
    ? `${linePath} L ${chartPoints[chartPoints.length - 1].x} ${PLOT_BOTTOM} L ${chartPoints[0].x} ${PLOT_BOTTOM} Z`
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
            {view.state === 'loading' && <div className="ad-stock-chart-scroll"><StockSkeleton /></div>}
            {view.state === 'error' && (
              <div className="ad-stock-message" role="alert">
                <span>{view.message}</span>
                <button type="button" className="ad-stock-retry" onClick={onRetry}>{view.retryLabel}</button>
              </div>
            )}
            {view.state === 'empty' && <div className="ad-stock-empty" role="status">{view.message}</div>}
            {view.state === 'chart' && (
              <div className="ad-stock-chart-scroll" role="region" aria-label="Scrollable blood stock chart">
                <svg className="ad-stock-chart" viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} preserveAspectRatio="none" role="img"
                     aria-label={`Usable units by blood group, with Critical below ${view.criticalBelow}, Low below ${view.lowBelow}, and Healthy at ${view.lowBelow} or more`}>
                  <defs>
                    <linearGradient id="ad-stock-area-gradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#1C3A5E" stopOpacity="0.2" />
                      <stop offset="100%" stopColor="#1C3A5E" stopOpacity="0.015" />
                    </linearGradient>
                  </defs>
                  <text x="18" y="110" transform="rotate(-90 18 110)" className="ad-stock-axis-title">Units</text>
                  {axisTicks.map((tick) => (
                    <g key={tick}>
                      <line x1={PLOT_LEFT} y1={yFor(tick)} x2={PLOT_RIGHT} y2={yFor(tick)}
                            className={tick === 0 ? 'ad-stock-baseline' : 'ad-stock-grid'} />
                      <text x={PLOT_LEFT - 10} y={yFor(tick) + 4} textAnchor="end" className="ad-stock-axis-label">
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
                    const position = guideLabelPosition(guide, view.groups, slot, yFor);
                    return (
                      <g key={guide.units}>
                        <line x1={PLOT_LEFT} y1={yFor(guide.units)} x2={PLOT_RIGHT} y2={yFor(guide.units)}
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
                        <text x={x} y={Math.max(PLOT_TOP + 10, y - 17)} textAnchor="middle" className="ad-stock-value">
                          {group.units.toLocaleString()}
                        </text>
                        <text x={x} y="214" textAnchor="middle" className="ad-stock-group-label">{group.label}</text>
                        {group.axisStatus && (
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

function guideLabelPosition(guide, groups, slot, yFor) {
  const options = [
    { x: PLOT_RIGHT - 26, anchor: 'end' },
    { x: PLOT_LEFT + 8, anchor: 'start' },
  ];
  const width = guide.label.length * 5.4;
  const offsets = [8, 20, 32, 44, 56];

  for (const offset of offsets) {
    const y = Math.max(PLOT_TOP + 11, yFor(guide.units) - offset);
    for (const option of options) {
      const labelLeft = option.anchor === 'end' ? option.x - width : option.x;
      const labelRight = option.anchor === 'end' ? option.x : option.x + width;
      const overlapsValue = groups.some((group, index) => {
        const center = PLOT_LEFT + slot * (index + 0.5);
        const valueY = Math.max(PLOT_TOP + 10, yFor(group.units) - 17);
        return center + 15 > labelLeft && center - 15 < labelRight && Math.abs(valueY - y) < 12;
      });
      if (!overlapsValue) return { ...option, y };
    }
  }

  return { ...options[0], y: Math.max(PLOT_TOP + 11, yFor(guide.units) - 20) };
}