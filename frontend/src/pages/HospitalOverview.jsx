import React, { useEffect, useRef, useState } from "react";
import { getHospitalDashboard } from "../api/hospitalReports.js";
import {
  attentionItems, dashboardCards, groupSupplyRows, mostShortGroup, outcomeSlices, periodLabel, requestTrendLines,
  stockAlertCards, stockColumns, supplierRows, supplyStack, trendColumns,
} from "../lib/hospitalDashboard.js";
import { createRefresher } from "../lib/requestRefresh.js";
import {
  ChartEmpty, ChartPanel, DoubleLine, GroupLine, OutcomeDonut, StackedSupply, SupplierBars,
} from "../components/HospitalDashboardCharts.jsx";
import "../bankDashboard.css";

/* BloodLink — the Hospital Dashboard (Business Rule 43): a summary of the hospital's requests and of the blood in
   Makeni, laid out as the Blood Bank Dashboard is (December 2026, the project owner's choice; its layout rules in
   bankDashboard.css apply under .hp-root too). Five summary cards; then, on the same five columns so every edge lines
   up, "Blood Across Makeni" (a line chart over the eight blood groups) under cards 1-2, Needs attention under cards 3-4
   and the stock alert cards under card 5; then four charts over the last twelve months. Read-only: requests are raised and followed on Blood Requests. One server call (GET /api/hospital/dashboard),
   re-read quietly through `refreshRef` on request notices and the 30-second poll. */

export default function HospitalOverview({ refreshRef, onNavigate }) {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [now, setNow] = useState(() => new Date());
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

  const cards = dashboardCards(dashboard);
  const todo = attentionItems(dashboard, now);
  const alerts = stockAlertCards(dashboard);
  const stock = stockColumns(dashboard.stock);
  const trend = trendColumns(dashboard.byMonth);
  const supply = groupSupplyRows(dashboard.byBloodType);
  const short = mostShortGroup(supply);
  const supplyView = supplyStack(supply);
  const outcomes = outcomeSlices(dashboard.byStatus);
  const suppliers = supplierRows(dashboard.suppliers);
  const period = periodLabel(dashboard.byMonth);

  return (
    <div className="hd-view bk-view">
      {/* ---- five summary cards: requests, open requests, units awaited and received, the fulfilment rate ---- */}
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

      {/* ---- Makeni's stock, what needs doing, and the stock alerts, on the summary cards' six columns ---- */}
      <div className="hd-middle bk-middle">
        <ChartPanel
          id="hd-stock" tone="navy" icon={<DropIcon />} className="hd-panel--stock"
          title="Blood Across Makeni"
          subtitle={`${stock.total.toLocaleString("en-GB")} usable units in every blood bank · ${stock.counts.critical} critical, ${stock.counts.low} low, ${stock.counts.healthy} healthy`}
          aside={<span className="hd-chip hd-chip--live"><i className="hd-live-dot" aria-hidden="true" />Live</span>}
        >
          {stock.columns.length === 0
            ? <ChartEmpty title="No stock figures" text="No blood bank has recorded stock yet." />
            : <GroupLine view={stock} />}
        </ChartPanel>

        {/* The Blood Bank Dashboard's white list, its title inside the card so its top meets the chart's. Its rows only
            inform, as on the Blood Bank Dashboard (the project owner's choice): the sidebar opens the pages that act. */}
        <section className="bk-todo" aria-labelledby="hd-todo-title">
          <div className="hd-attention-head bk-todo-head"><span className="hd-attention-title" id="hd-todo-title">Needs attention</span></div>
          <ul className="bk-todo-list">
            {todo.map((item) => (
              <li key={item.key}>
                <div className={`bk-todo-item${item.calm ? " is-calm" : ` is-${item.key}`}`}>
                  <span className="bk-todo-icon" aria-hidden="true">{item.calm ? CLEAR_ICON : TODO_ICONS[item.key]}</span>
                  <span className="bk-todo-copy">
                    <span className="bk-todo-title">{item.title}</span>
                    <span className="bk-todo-text">{item.text}</span>
                    <span className="bk-todo-meta">{item.meta}</span>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>

        {/* No visible heading, as on the Blood Bank Dashboard: the cards name themselves. */}
        <aside className="hd-attention bk-alerts" aria-label="Stock alerts">
          {alerts.map((alert) => (
            <div key={alert.key} className={`hd-alert bk-alert bl-summary bl-summary--${alert.tone}`}>
              <span className="hd-alert-icon" aria-hidden="true">{alert.tone === "green" ? CLEAR_ICON : ALERT_ICONS[alert.key]}</span>
              <span className="hd-alert-copy bk-alert-copy">
                <span className="bk-alert-top">
                  <span className="hd-alert-title">{alert.title}</span>
                  <span className="hd-alert-value">{alert.value}</span>
                </span>
                <span className="hd-alert-detail">{alert.detail}</span>
              </span>
            </div>
          ))}
        </aside>
      </div>

      {/* ---- four charts over the last twelve months ---- */}
      <div className="hd-charts bk-charts">
        <ChartPanel id="hd-trend" tone="navy" icon={<TrendIcon />} title="Request Trend"
                    subtitle={period}>
          {trend.raisedTotal + trend.filledTotal === 0
            ? <ChartEmpty title="No requests yet" text="Requests raised in the last 12 months appear here." />
            : <DoubleLine id="hd-trend-lines" view={requestTrendLines(trend)} unit="requests" area />}
        </ChartPanel>

        <ChartPanel id="hd-supply" tone="red" icon={<ScaleIcon />} title="Requested vs Received"
                    subtitle={supply.length === 0 ? "Units per blood group, last 12 months"
                      : `${supplyView.requestedTotal.toLocaleString("en-GB")} units requested in the last 12 months`}>
          {supply.length === 0
            ? <ChartEmpty title="Nothing requested" text="Units you ask for, and what arrives, appear here." />
            : <StackedSupply view={supplyView}
                          foot={short ? <>Most short: <b>{short.bloodType}</b> ({short.short} unit{short.short === 1 ? "" : "s"})</> : "Every unit requested has arrived"} />}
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

const STAT_ICONS = {
  total: <svg viewBox="0 0 24 24" {...W}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M9 14h6M9 18h4" /></svg>,
  open: <svg viewBox="0 0 24 24" {...W}><path d="M9 4h6l1 2h3v15H5V6h3z" /><path d="M9 12h6M9 16h4" /></svg>,
  awaiting: <svg viewBox="0 0 24 24" {...W}><path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9" /></svg>,
  received: <svg viewBox="0 0 24 24" {...W} strokeWidth="2.6"><path d="M4 12.5 9.5 18 20 7" /></svg>,
  rate: <svg viewBox="0 0 24 24" {...W}><circle cx="12" cy="12" r="9" /><path d="M8 12.5l2.5 2.5L16 9.5" /></svg>,
};

const ALERT_ICONS = {
  critical: <svg viewBox="0 0 24 24" {...W} strokeWidth="2.2"><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4M12 17.5v.01" /></svg>,
  low: <svg viewBox="0 0 24 24" {...W}><path d="M12 3s6.5 7.2 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 10.2 12 3 12 3z" /><path d="M12 10v3.5M12 16.5v.01" /></svg>,
  total: <svg viewBox="0 0 24 24" fill="#FFF"><path d="M12 2S5 10 5 14.5a7 7 0 0 0 14 0C19 10 12 2 12 2z" /></svg>,
};

const TODO_ICONS = {
  emergency: <svg viewBox="0 0 24 24" {...S} strokeWidth="2.2"><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4M12 17.5v.01" /></svg>,
  oldest: <svg viewBox="0 0 24 24" {...S}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></svg>,
  stock: <svg viewBox="0 0 24 24" {...S}><path d="M12 3s6.5 7.2 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 10.2 12 3 12 3z" /></svg>,
};

const CLEAR_ICON = <svg viewBox="0 0 24 24" {...S} strokeWidth="2.6"><path d="M4 12.5 9.5 18 20 7" /></svg>;
