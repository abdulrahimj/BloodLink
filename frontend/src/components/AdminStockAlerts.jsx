import { useEffect, useRef, useState } from 'react';

import { getAdminDashboardStockAlerts } from '../api/admin.js';
import { getAdminStockAlertCards, getAlertCardSummaryColour, getVisibleCriticalGroups } from '../lib/adminStockAlerts.js';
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
    <aside className="ad-stock-alerts" aria-label="Current blood stock alerts">
      {view.cards.map((card) => {
        const groupDisplay = card.key === 'criticalGroups' ? getVisibleCriticalGroups(card.groupNames) : null;
        const canViewReports = Boolean(onViewReports) && card.state !== 'loading' && card.state !== 'error';

        return (
          <article
            className={`ad-stock-alert-card ad-stock-alert-card--${card.tone} bl-summary bl-summary--${getAlertCardSummaryColour(card)} ${card.state === 'clear' ? 'is-clear' : ''} ${canViewReports ? 'ad-stock-alert-card--clickable' : ''}`}
            key={card.key}
            title={card.tooltip ?? undefined}
            aria-labelledby={`ad-stock-alert-${card.key}`}
          >
            <AlertIcon kind={card.displayIcon ?? card.icon} tone={card.tone} state={card.state} />
            <div className="ad-stock-alert-copy">
              {/* The number and the title sit on one line, number first ("1 CRITICAL GROUPS"). */}
              <div className="ad-stock-alert-top">
                {card.state === 'loading' ? (
                  <span className="ad-stock-skeleton ad-stock-alert-number-skeleton" />
                ) : card.state !== 'error' && (
                  <span className="ad-stock-alert-value">{Number(card.value).toLocaleString()}</span>
                )}
                <h2 id={`ad-stock-alert-${card.key}`}>{card.title}</h2>
              </div>
              {card.state === 'loading' ? (
                <div className="ad-stock-alert-loading" aria-label={`Loading ${card.title}`}>
                  <span className="ad-stock-skeleton ad-stock-alert-line-skeleton" />
                  <span className="ad-stock-skeleton ad-stock-alert-line-skeleton short" />
                </div>
              ) : card.state === 'error' ? (
                <div className="ad-stock-alert-error" role="alert">
                  <span>{card.message}</span>
                  <button type="button" className="ad-stock-retry" onClick={onRetry}>{card.retryLabel}</button>
                </div>
              ) : card.state === 'clear' ? (
                <div className="ad-stock-alert-subtitle">{card.emptyMessage}</div>
              ) : card.key === 'criticalGroups' ? (
                <>
                  <div className="ad-stock-alert-groups" aria-label={`Critical blood groups: ${card.groupNames.join(', ')}`}>
                    {groupDisplay.visible.map((group) => <span key={group}>{group}</span>)}
                    {groupDisplay.remaining > 0 && (
                      <span className="ad-stock-alert-more">+{groupDisplay.remaining} more</span>
                    )}
                  </div>
                  <div className="ad-stock-alert-note">{card.subtitle}</div>
                </>
              ) : (
                <>
                  <div className="ad-stock-alert-subtitle">{card.subtitle}</div>
                  {card.note && <div className="ad-stock-alert-note">{card.note}</div>}
                </>
              )}
            </div>
            {canViewReports && (
              <>
                <button
                  type="button"
                  className="ad-stock-alert-link"
                  aria-label={`View ${card.title} in Reports`}
                  title={card.tooltip ?? undefined}
                  onClick={onViewReports}
                />
                <span className="ad-stock-alert-chevron" aria-hidden="true">›</span>
              </>
            )}
          </article>
        );
      })}
    </aside>
  );
}

function AlertIcon({ kind, tone, state }) {
  const paths = {
    check: <path d="m5 12 4 4L19 6" />,
    warning: <><path d="M12 9v4" /><path d="M12 17h.01" /><path d="m10.3 3.9-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3l-8-14a2 2 0 0 0-3.4 0Z" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    expired: <><path d="M8 2v4M16 2v4M3 9h18" /><rect x="3" y="4" width="18" height="17" rx="2" /><path d="m9 13 6 6m0-6-6 6" /></>,
    bin: <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6M14 10v6" />,
  };

  return (
    <span className={`ad-stock-alert-icon ad-stock-alert-icon--${state === 'clear' ? 'clear' : tone}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {paths[kind]}
      </svg>
    </span>
  );
}