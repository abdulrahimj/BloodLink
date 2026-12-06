import { useEffect, useRef, useState } from 'react';

import { getAdminDashboardStock } from '../api/admin.js';
import { getAdminStockPanelView } from '../lib/adminStockPanel.js';
import { createRefresher } from '../lib/requestRefresh.js';

const CHART_WIDTH = 1040;
const CHART_HEIGHT = 250;
const PLOT_LEFT = 64;
const PLOT_RIGHT = 850;
const PLOT_TOP = 20;
const PLOT_BOTTOM = 190;

export default function AdminStockPanel({ refreshRef }) {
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

  return <AdminStockPanelView stock={stock} loading={loading} error={error} onRetry={retry} />;
}

export function AdminStockPanelView({ stock, loading = false, error = null, onRetry }) {
  const view = getAdminStockPanelView({ stock, loading, error });
  const maxUnits = view.groups?.reduce((max, group) => Math.max(max, group.units), 0) ?? 0;
  const chartMax = Math.max(50, Math.ceil(maxUnits / 10) * 10);
  const yFor = (units) => PLOT_BOTTOM - (units / chartMax) * (PLOT_BOTTOM - PLOT_TOP);
  const slot = (PLOT_RIGHT - PLOT_LEFT) / Math.max(view.groups?.length ?? 0, 1);

  return (
    <section className="ad-panel ad-stock-panel" aria-labelledby="ad-stock-title">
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

      {view.state === 'loading' ? (
        <div className="ad-stock-pills" aria-label="Loading stock statuses">
          {[0, 1, 2].map((item) => <span className="ad-stock-skeleton ad-stock-pill-skeleton" key={item} />)}
        </div>
      ) : view.state !== 'error' && (
        <div className="ad-stock-pills" aria-label="Stock group counts">
          <StatusPill tone="critical" count={view.criticalGroups} label="Critical" />
          <StatusPill tone="low" count={view.lowGroups} label="Low" />
          <StatusPill tone="healthy" count={view.healthyGroups} label="Healthy" />
        </div>
      )}

      {view.state === 'loading' && <div className="ad-stock-chart-scroll"><StockSkeleton /></div>}
      {view.state === 'error' && (
        <div className="ad-stock-message" role="alert">
          <span>{view.message}</span>
          <button type="button" className="ad-stock-retry" onClick={onRetry}>{view.retryLabel}</button>
        </div>
      )}
      {view.state === 'empty' && <div className="ad-stock-empty" role="status">{view.message}</div>}
      {view.state === 'chart' && (
        <>
          <div className="ad-stock-chart-scroll" role="region" aria-label="Scrollable blood stock chart">
            <svg className="ad-stock-chart" viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} role="img"
                 aria-label={`Usable units by blood group, with Critical below ${view.criticalBelow}, Low below ${view.lowBelow}, and Healthy at ${view.lowBelow} or more`}>
              <text x="18" y="110" transform="rotate(-90 18 110)" className="ad-stock-axis-title">Units</text>
              {[0, view.criticalBelow, view.lowBelow, chartMax].map((tick) => (
                <text key={tick} x={PLOT_LEFT - 10} y={yFor(tick) + 4} textAnchor="end" className="ad-stock-axis-label">
                  {tick.toLocaleString()}
                </text>
              ))}
              <line x1={PLOT_LEFT} y1={PLOT_BOTTOM} x2={PLOT_RIGHT} y2={PLOT_BOTTOM} className="ad-stock-baseline" />
              {[
                { units: view.criticalBelow, label: `Critical below ${view.criticalBelow}`, tone: 'critical' },
                { units: view.lowBelow, label: `Low below ${view.lowBelow}`, tone: 'low' },
              ].map((guide) => (
                <g key={guide.units}>
                  <line x1={PLOT_LEFT} y1={yFor(guide.units)} x2={PLOT_RIGHT} y2={yFor(guide.units)}
                        className={`ad-stock-guide ad-stock-guide--${guide.tone}`} />
                  <text x={PLOT_RIGHT + 14} y={yFor(guide.units) + 4} className={`ad-stock-guide-label ad-stock-guide-label--${guide.tone}`}>
                    {guide.label}
                  </text>
                </g>
              ))}
              {view.groups.map((group, index) => {
                const center = PLOT_LEFT + slot * (index + 0.5);
                const x = center - 21;
                const y = yFor(group.units);
                return (
                  <g key={group.label} role="img" tabIndex="0" aria-label={group.accessibleLabel}>
                    <title>{group.accessibleLabel}</title>
                    {group.units > 0 && <path d={barPath(x, y, PLOT_BOTTOM, 42)} fill={group.color} />}
                    <text x={center} y={Math.max(PLOT_TOP + 10, y - 8)} textAnchor="middle" className="ad-stock-value">
                      {group.units.toLocaleString()}
                    </text>
                    <text x={center} y="214" textAnchor="middle" className="ad-stock-group-label">{group.label}</text>
                    {group.axisStatus && (
                      <text x={center} y="230" textAnchor="middle" className={`ad-stock-axis-status ad-stock-axis-status--${group.status.toLowerCase()}`}>
                        {group.axisStatus}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
          <div className="ad-stock-legend" aria-label="Stock status legend">
            <LegendItem tone="critical" label="Critical" />
            <LegendItem tone="low" label="Low" />
            <LegendItem tone="healthy" label="Healthy" />
          </div>
        </>
      )}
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
      {Array.from({ length: 8 }, (_, index) => (
        <span className="ad-stock-skeleton" key={index} style={{ height: `${32 + ((index * 17) % 46)}%` }} />
      ))}
    </div>
  );
}

function barPath(x, y, baseY, width) {
  const radius = Math.min(6, baseY - y, width / 2);
  return `M ${x} ${baseY} L ${x} ${y + radius} Q ${x} ${y} ${x + radius} ${y} H ${x + width - radius} Q ${x + width} ${y} ${x + width} ${y + radius} L ${x + width} ${baseY} Z`;
}