import { useEffect, useRef, useState } from 'react';

import { getAdminDashboardStockAlerts } from '../api/admin.js';
import { getAdminStockAlertCards } from '../lib/adminStockAlerts.js';
import { createRefresher } from '../lib/requestRefresh.js';

export default function AdminStockAlerts({ refreshRef, onViewReports }) {
  const [alerts, setAlerts] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const refresherRef = useRef(null);
  const currentAlertsRef = useRef(null);
  const showRefreshErrorRef = useRef(false);

  useEffect(() => {
    let active = true;
    const refresher = createRefresher(async () => {
      try {
        return { data: await getAdminDashboardStockAlerts() };
      } catch {
        return { failed: true };
      }
    }, (result) => {
      if (!active) return;
      if (result.data) {
        currentAlertsRef.current = result.data;
        setAlerts(result.data);
        setError(null);
      } else if (showRefreshErrorRef.current || !currentAlertsRef.current) {
        setError('Could not load stock alerts.');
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

  return <AdminStockAlertsView alerts={alerts} loading={loading} error={error} onRetry={retry} onViewReports={onViewReports} />;
}

export function AdminStockAlertsView({ alerts, loading = false, error = null, onRetry, onViewReports }) {
  const view = getAdminStockAlertCards({ alerts, loading, error });

  return (
    <section className="ad-stock-alerts" aria-label="Current blood stock alerts">
      {view.cards.map((card) => (
        <article className={`ad-stock-alert-card ad-stock-alert-card--${card.tone} ${card.state === 'clear' ? 'is-clear' : ''}`}
                 key={card.key} aria-labelledby={`ad-stock-alert-${card.key}`}>
          <div className="ad-stock-alert-top">
            <h2 id={`ad-stock-alert-${card.key}`}>{card.title}</h2>
            <AlertIcon kind={card.displayIcon ?? card.icon} />
          </div>
          {card.state === 'loading' ? (
            <div className="ad-stock-alert-loading" aria-label={`Loading ${card.title}`}>
              <span className="ad-stock-skeleton ad-stock-alert-number-skeleton" />
              <span className="ad-stock-skeleton ad-stock-alert-line-skeleton" />
              <span className="ad-stock-skeleton ad-stock-alert-line-skeleton short" />
            </div>
          ) : card.state === 'error' ? (
            <div className="ad-stock-alert-error" role="alert">
              <span>{card.message}</span>
              <button type="button" className="ad-stock-retry" onClick={onRetry}>{card.retryLabel}</button>
            </div>
          ) : (
            <>
              <div className="ad-stock-alert-value">{Number(card.value).toLocaleString()}</div>
              <div className="ad-stock-alert-subtitle">
                {card.state === 'clear' ? card.emptyMessage : card.subtitle}
              </div>
              {card.key === 'criticalGroups' && card.state === 'active' && (
                <div className="ad-stock-alert-groups" aria-label="Critical blood groups">
                  {card.groupNames.map((group) => <span key={group}>{group}</span>)}
                </div>
              )}
              {card.note && <div className="ad-stock-alert-note">{card.note}</div>}
              {onViewReports && (
                <button type="button" className="ad-stock-alert-view" onClick={onViewReports}>
                  View <span aria-hidden="true">→</span>
                </button>
              )}
            </>
          )}
        </article>
      ))}
    </section>
  );
}

function AlertIcon({ kind }) {
  const paths = {
    check: <path d="m5 12 4 4L19 6" />,
    warning: <><path d="M12 9v4" /><path d="M12 17h.01" /><path d="m10.3 3.9-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3l-8-14a2 2 0 0 0-3.4 0Z" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    archive: <><path d="M3 4h18v4H3z" /><path d="M5 8v12h14V8" /><path d="M10 12h4" /></>,
  };

  return (
    <span className="ad-stock-alert-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {paths[kind]}
      </svg>
    </span>
  );
}