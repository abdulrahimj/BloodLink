import React, { useEffect, useRef, useState } from "react";
import { getHospitalDashboard, getHospitalStockTrend } from "../api/hospitalReports.js";
import {
  attentionCards, dashboardCards, groupSupplyRows, mostShortGroup, outcomeSlices, periodLabel, supplierRows,
  trendColumns,
} from "../lib/hospitalDashboard.js";
import { createRefresher } from "../lib/requestRefresh.js";
import {
  ChartEmpty, ChartPanel, GroupSupply, OutcomeDonut, RequestTrend, SupplierBars,
} from "../components/HospitalDashboardCharts.jsx";
import FilterMenu from "../components/FilterMenu.jsx";
import { TrendChart } from "../components/InventoryStock.jsx";
import { stockTrendHeadline } from "../lib/inventoryStock.js";
import { BLOOD_GROUPS } from "../lib/bloodAvailability.js";
import "../inventory.css";

/* BloodLink — the Hospital Dashboard (Business Rule 43): a summary of the hospital's requests and of the blood in
   Makeni, laid out as the Admin Dashboard is. Five summary cards; citywide stock over the last 30 days, a line chart, beside "Needs attention"; then four
   charts over the last twelve months. Read-only: requests are raised and followed on Blood Requests. One server call
   (GET /api/hospital/dashboard), re-read quietly through `refreshRef` on request notices and the 30-second poll. */

export default function HospitalOverview({ refreshRef, onNavigate }) {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [now, setNow] = useState(() => new Date());
  const [reads, setReads] = useState(0);
  const refresherRef = useRef(null);
  const hasDataRef = useRef(false);

  // Quiet re-reads keep the last figures on screen; only a first load that fails shows the error.
  useEffect(() => {
    let active = true;
    const refresher = createRefresher(
      async () => {
        try { return { data: await getHospitalDashboard() }; } catch (err) { return { error: err.message }; }
      },
      (result) => {
        if (!active) return;
        setNow(new Date());
        if (result.data) {
          hasDataRef.current = true;
          setDashboard(result.data);
          setReads((n) => n + 1);
          setError(null);
        } else if (!hasDataRef.current) {
          setError(result.error ?? "Could not load the dashboard.");
        }
      },
    );
    refresherRef.current = refresher;
    const refresh = () => refresher.background();
    if (refreshRef) refreshRef.current = refresh;
    refresher.now().finally(() => { if (active) setLoading(false); });
    return () => {
      active = false;
      refresher.stop();
      if (refreshRef && refreshRef.current === refresh) refreshRef.current = null;
    };
  }, [refreshRef]);

  function retry() {
    setLoading(true);
    setError(null);
    refresherRef.current?.now().finally(() => setLoading(false));
  }

  if (loading && !dashboard) {
    return <div className="hd-view hd-view--state"><div className="hd-state">Loading the dashboard…</div></div>;
  }
  if (!dashboard) {
    return (
      <div className="hd-view hd-view--state">
        <div className="hd-state" role="alert">
          <span>{error ?? "Could not load the dashboard."}</span>
          <button type="button" className="hd-retry" onClick={retry}>Try again</button>
        </div>
      </div>
    );
  }

  const cards = dashboardCards(dashboard, now);
  const alerts = attentionCards(dashboard, now);
  const trend = trendColumns(dashboard.byMonth);
  const supply = groupSupplyRows(dashboard.byBloodType);
  const short = mostShortGroup(supply);
  const outcomes = outcomeSlices(dashboard.byStatus);
  const suppliers = supplierRows(dashboard.suppliers);
  const period = periodLabel(dashboard.byMonth);

  return (
    <div className="hd-view">
      {/* ---- five summary cards ---- */}
      <div className="hd-stats">
        {cards.map((card) => (
          <div key={card.key} className={`hp-stat hd-stat bl-summary bl-summary--${card.tone}`}>
            <div className="hd-stat-copy">
              <div className="hp-stat-figure">{card.figure}</div>
              <div className="hp-stat-label">{card.label}</div>
              <div className="hp-stat-note">{card.note}</div>
            </div>
            <div className="hp-stat-icon hd-stat-icon">{STAT_ICONS[card.key]}</div>
          </div>
        ))}
      </div>

      {/* ---- citywide stock, beside what needs doing ---- */}
      <div className="hd-middle">
        <CityStockTrend refreshKey={reads} />

        <aside className="hd-attention" aria-label="Needs attention">
          <div className="hd-attention-head">
            <span className="hd-attention-title">Needs attention</span>
          </div>
          {alerts.map((alert) => (
            <button
              key={alert.key} type="button"
              className={`hd-alert bl-summary bl-summary--${alert.tone}`}
              onClick={() => onNavigate(alert.target)}
              aria-label={`${alert.title}: ${alert.value}. ${alert.detail}. ${alert.action}.`}
            >
              <span className="hd-alert-icon" aria-hidden="true">{ALERT_ICONS[alert.key]}</span>
              <span className="hd-alert-copy">
                <span className="hd-alert-title">{alert.title}</span>
                <span className="hd-alert-value">{alert.value}</span>
                <span className="hd-alert-detail">{alert.detail}</span>
              </span>
              <span className="hd-alert-go" aria-hidden="true">›</span>
            </button>
          ))}
        </aside>
      </div>

      {/* ---- four charts over the last twelve months ---- */}
      <div className="hd-charts">
        <ChartPanel id="hd-trend" tone="navy" icon={<TrendIcon />} title="Request Trend"
                    subtitle={period}>
          {trend.raisedTotal + trend.filledTotal === 0
            ? <ChartEmpty title="No requests yet" text="Requests raised in the last 12 months appear here." />
            : <RequestTrend view={trend} />}
        </ChartPanel>

        <ChartPanel id="hd-supply" tone="red" icon={<ScaleIcon />} title="Requested vs Received"
                    subtitle="Units per blood group, last 12 months">
          {supply.length === 0
            ? <ChartEmpty title="Nothing requested" text="Units you ask for, and what arrives, appear here." />
            : <GroupSupply rows={supply} short={short} />}
        </ChartPanel>

        <ChartPanel id="hd-outcomes" tone="green" icon={<PieIcon />} title="Request Outcomes"
                    subtitle="Raised in the last 12 months">
          {outcomes.total === 0
            ? <ChartEmpty title="No requests yet" text="How your requests end appears here." />
            : <OutcomeDonut view={outcomes} />}
        </ChartPanel>

        <ChartPanel id="hd-suppliers" tone="wine" icon={<BankIcon />} title="Who Supplied You"
                    subtitle={suppliers.total > 0 ? `${suppliers.total.toLocaleString("en-GB")} units in the last 12 months` : "Units received, by blood bank"}>
          {suppliers.total === 0
            ? <ChartEmpty title="No units received yet" text="Each blood bank's units to you appear here." />
            : <SupplierBars view={suppliers} />}
        </ChartPanel>
      </div>
    </div>
  );
}

/* ================= ICONS ================= */
const S = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };
const W = { ...S, stroke: "#FFF" };

function DropIcon() { return (<svg viewBox="0 0 24 24" {...S}><path d="M12 3s6.5 7.2 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 10.2 12 3 12 3z" /></svg>); }
function TrendIcon() { return (<svg viewBox="0 0 24 24" {...S}><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></svg>); }
function ScaleIcon() { return (<svg viewBox="0 0 24 24" {...S}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>); }
function PieIcon() { return (<svg viewBox="0 0 24 24" {...S}><path d="M21 12a9 9 0 1 1-9-9v9z" /><path d="M15 3.5A9 9 0 0 1 20.5 9H15z" /></svg>); }
function BankIcon() { return (<svg viewBox="0 0 24 24" {...S}><path d="M3 10l9-6 9 6M5 10v9M19 10v9M9 10v9M15 10v9M3 21h18" /></svg>); }

/**
 * "Blood Across Makeni": the usable units held by every blood bank together at the end of each of the last 30 days, a
 * navy line with a light area (the project owner's choice, December 2026, replacing a column per blood group; Blood
 * Availability still lists every group). All groups, or one from the menu, which adds the Low (40) and Critical (15)
 * lines. Read from GET /api/hospital/stock-trend (Business Rule 43, the Blood Availability chart's own figures) and
 * drawn by the Blood Inventory page's TrendChart. Read again whenever the dashboard is ({@code refreshKey}).
 */
function CityStockTrend({ refreshKey }) {
  const [group, setGroup] = useState("");
  const [trend, setTrend] = useState(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let live = true;
    setFailed(false);
    getHospitalStockTrend({ days: 30, bloodType: group })
      .then((data) => { if (live) setTrend(data); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [group, refreshKey, retry]);

  // Figures for another group than the one chosen stay on screen, dimmed, while the new ones load.
  const current = trend && (trend.bloodType ?? "") === group ? trend : null;
  const headline = current ? stockTrendHeadline(current) : "";
  return (
    <ChartPanel
      id="hd-stock" tone="navy" icon={<DropIcon />} className="hd-panel--stock"
      title={`${group || "Blood"} Across Makeni`}
      subtitle={headline ? `All blood banks · ${headline}` : "Usable units in every blood bank, last 30 days"}
      aside={(
        <>
          <FilterMenu className="iv-menu" ariaLabel="Blood group shown" allLabel="All blood groups"
                      groups={[{ options: BLOOD_GROUPS.map((g) => ({ value: g, label: g })) }]}
                      value={group} onChange={setGroup} />
          <span className="hd-chip hd-chip--live"><i className="hd-live-dot" aria-hidden="true" />Live</span>
        </>
      )}
    >
      {failed && !trend ? (
        <div className="iv-trend-state" role="alert">
          <span>The stock trend could not be loaded.</span>
          <button type="button" className="iv-retry" onClick={() => setRetry((n) => n + 1)}>Try again</button>
        </div>
      ) : !trend ? (
        <div className="iv-trend-state" aria-busy="true"><span className="iv-skeleton" /></div>
      ) : (
        <TrendChart trend={trend} dimmed={!current} />
      )}
    </ChartPanel>
  );
}

const STAT_ICONS = {
  month: <svg viewBox="0 0 24 24" {...W}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M9 14h6M9 18h4" /></svg>,
  awaiting: <svg viewBox="0 0 24 24" {...W}><path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9" /></svg>,
  received: <svg viewBox="0 0 24 24" {...W} strokeWidth="2.6"><path d="M4 12.5 9.5 18 20 7" /></svg>,
  emergencies: <svg viewBox="0 0 24 24" {...W} strokeWidth="2.2"><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4M12 17.5v.01" /></svg>,
  rate: <svg viewBox="0 0 24 24" {...W}><circle cx="12" cy="12" r="9" /><path d="M8 12.5l2.5 2.5L16 9.5" /></svg>,
};

const ALERT_ICONS = {
  emergencies: <svg viewBox="0 0 24 24" {...W} strokeWidth="2.2"><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4M12 17.5v.01" /></svg>,
  oldest: <svg viewBox="0 0 24 24" {...W}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></svg>,
  critical: <svg viewBox="0 0 24 24" {...W}><path d="M12 3s6.5 7.2 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 10.2 12 3 12 3z" /><path d="M12 10v3.5M12 16.5v.01" /></svg>,
};
