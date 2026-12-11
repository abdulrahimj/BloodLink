import React, { useEffect, useRef, useState } from "react";
import { getBankOverview } from "../api/bloodBanks.js";
import {
  attentionItems, bankDashboardCards, bankOutcomeSlices, bankStockView, DONATION_SERIES, flowFoot, FLOW_SERIES,
  monthColumns, stockAlertCards, SUPPLY_SERIES,
} from "../lib/bankDashboard.js";
import { createRefresher } from "../lib/requestRefresh.js";
import { ChartEmpty, ChartPanel, OutcomeDonut, StockColumns } from "../components/HospitalDashboardCharts.jsx";
import { MonthBars, TrendLine } from "../components/BankDashboardCharts.jsx";
import "../hospitalDashboard.css";
import "../bankDashboard.css";

/* BloodLink — the Blood Bank Dashboard (Business Rule 44): a summary of this bank's stock, requests, donations and
   visits, laid out as the Admin Dashboard is. Five summary cards; this bank's stock beside "Needs attention" and its
   four stock alert cards (the last, units written off this month); then four charts over the last twelve months. Read-only, with no links or buttons: requests are
   answered and visits seen on Requests & Visits, stock changed on Blood Inventory, both opened from the sidebar. One
   server call (GET /api/blood-banks/{id}/overview), re-read quietly through `refreshRef` on request, stock and booking
   notices and the 30-second poll. */

export default function BloodBankOverview({ bloodBankId, refreshRef }) {
  const [overview, setOverview] = useState(null);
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
        try { return { data: await getBankOverview(bloodBankId) }; } catch (err) { return { error: err.message }; }
      },
      (result) => {
        if (!active) return;
        setNow(new Date());
        if (result.data) {
          hasDataRef.current = true;
          setOverview(result.data);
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
  }, [bloodBankId, refreshRef]);

  function retry() {
    setLoading(true);
    setError(null);
    refresherRef.current?.now().finally(() => setLoading(false));
  }

  if (loading && !overview) {
    return <div className="hd-view hd-view--state"><div className="hd-state">Loading the dashboard…</div></div>;
  }
  if (!overview) {
    return (
      <div className="hd-view hd-view--state">
        <div className="hd-state" role="alert">
          <span>{error ?? "Could not load the dashboard."}</span>
          <button type="button" className="hd-retry" onClick={retry}>Try again</button>
        </div>
      </div>
    );
  }

  const cards = bankDashboardCards(overview);
  const stock = bankStockView(overview);
  const alerts = stockAlertCards(overview);
  const todo = attentionItems(overview, now);
  const donations = monthColumns(overview.byMonth, DONATION_SERIES);
  const supplied = monthColumns(overview.byMonth, SUPPLY_SERIES);
  const flow = monthColumns(overview.byMonth, FLOW_SERIES);
  const outcomes = bankOutcomeSlices(overview.outcomes);
  const flowTotal = flow.totals.reduce((sum, total) => sum + total.total, 0);

  return (
    <div className="hd-view bk-view">
      {/* ---- six summary cards: blood and hospitals, then donors ---- */}
      <div className="hd-stats">
        {cards.map((card) => (
          <div key={card.key} className={`bb-stat hd-stat bl-summary bl-summary--${card.tone}`}>
            <div className="hd-stat-copy">
              <div className="bb-stat-figure">{card.figure}</div>
              <div className="bb-stat-label">{card.label}</div>
              <div className="bb-stat-note">{card.note}</div>
            </div>
            <div className="bb-stat-icon hd-stat-icon">{STAT_ICONS[card.key]}</div>
          </div>
        ))}
      </div>

      {/* ---- this bank's stock, its alerts, and what needs doing ---- */}
      <div className="hd-middle bk-middle">
        <ChartPanel
          id="bk-stock" tone="navy" icon={<DropIcon />} className="hd-panel--stock"
          title="Current Blood Stock"
          subtitle={`${stock.total.toLocaleString("en-GB")} usable units · ${stock.counts.critical} critical, ${stock.counts.low} low, ${stock.counts.healthy} healthy`}
        >
          <StockColumns view={stock} />
        </ChartPanel>

        {/* The middle row shares the summary cards' six columns, as the Admin Dashboard lines its alerts up with the card
            above: the stock chart under the first three cards, Needs attention under the next two, the stock alerts under
            the last. Each starts at the row's top edge, so Needs attention carries its title inside its card. */}
        <section className="bk-todo" aria-labelledby="bk-todo-title">
          <div className="hd-attention-head bk-todo-head"><span className="hd-attention-title" id="bk-todo-title">Needs attention</span></div>
          <ul className="bk-todo-list">
            {todo.map((item) => (
              <li key={item.key}>
                <div className={`bk-todo-item${item.calm ? " is-calm" : ` is-${item.key}`}`}>
                  <span className="bk-todo-icon" aria-hidden="true">{item.calm ? ALERT_ICONS.clear : TODO_ICONS[item.key]}</span>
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

        {/* No visible heading, as on the Admin Dashboard: the cards name themselves; screen readers hear "Stock alerts". */}
        <aside className="hd-attention bk-alerts" aria-label="Stock alerts">
          {alerts.map((alert) => (
            <div key={alert.key} className={`hd-alert bk-alert bl-summary bl-summary--${alert.tone}`}>
              <span className="hd-alert-icon" aria-hidden="true">{ALERT_ICONS[alert.tone === "green" ? "clear" : alert.key]}</span>
              {/* The heading and its number share the top line. */}
              <span className="hd-alert-copy bk-alert-copy">
                <span className="bk-alert-top">
                  <span className="hd-alert-title">{alert.title}</span>
                  <span className="hd-alert-value">{alert.value}</span>
                </span>
                <span className="hd-alert-detail">{alert.detail}</span>
                {alert.note && <span className="bk-alert-note">{alert.note}</span>}
              </span>
            </div>
          ))}
        </aside>
      </div>

      {/* ---- four charts over the last twelve months ---- */}
      <div className="hd-charts bk-charts">
        <ChartPanel id="bk-donations" tone="navy" icon={<TrendIcon />} title="Donation Trend"
                    subtitle="Recorded here, last 12 months">
          {donations.totals[0].total === 0
            ? <ChartEmpty title="No donations yet" text="Donations recorded at this bank in the last 12 months appear here." />
            : <TrendLine id="bk-donations-line" view={donations} unit="donations" />}
        </ChartPanel>

        <ChartPanel id="bk-supplied" tone="navy" icon={<TruckIcon />} title="Units Supplied"
                    subtitle="Given to hospitals, per month">
          {supplied.totals[0].total === 0
            ? <ChartEmpty title="Nothing supplied yet" text="Units this bank gives to hospital requests appear here." />
            : <TrendLine id="bk-supplied-line" view={supplied} unit="units" />}
        </ChartPanel>

        <ChartPanel id="bk-flow" tone="navy" icon={<FlowIcon />} title="Stock In and Out"
                    subtitle="Units received against units out">
          {flowTotal === 0
            ? <ChartEmpty title="No stock movement yet" text="Units received, supplied and written off appear here." />
            : <MonthBars view={flow} unit="units" foot={flowFoot(overview.byMonth)} />}
        </ChartPanel>

        <ChartPanel id="bk-outcomes" tone="navy" icon={<PieIcon />} title="Request Outcomes"
                    subtitle="Your answers, last 12 months">
          {outcomes.total === 0
            ? <ChartEmpty title="No requests answered yet" text="Requests this bank supplies or declines appear here." />
            : <OutcomeDonut view={outcomes} />}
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
function TruckIcon() { return (<svg viewBox="0 0 24 24" {...S}><path d="M2 7h11v10H2zM13 10h4.5l3.5 3.5V17h-8" /><circle cx="6.5" cy="18.5" r="1.8" /><circle cx="17" cy="18.5" r="1.8" /></svg>); }
function FlowIcon() { return (<svg viewBox="0 0 24 24" {...S}><path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4" /></svg>); }
function PieIcon() { return (<svg viewBox="0 0 24 24" {...S}><path d="M21 12a9 9 0 1 1-9-9v9z" /><path d="M15 3.5A9 9 0 0 1 20.5 9H15z" /></svg>); }

const STAT_ICONS = {
  units: <svg viewBox="0 0 24 24" fill="#FFF"><path d="M12 2S5 10 5 14.5a7 7 0 0 0 14 0C19 10 12 2 12 2z" /></svg>,
  requests: <svg viewBox="0 0 24 24" {...W}><path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9" /></svg>,
  issued: <svg viewBox="0 0 24 24" {...W}><path d="M2 7h11v10H2zM13 10h4.5l3.5 3.5V17h-8" /><circle cx="6.5" cy="18.5" r="1.8" /><circle cx="17" cy="18.5" r="1.8" /></svg>,
  donations: <svg viewBox="0 0 24 24" {...W}><rect x="3" y="9" width="18" height="12" rx="2" /><path d="M3 13h18M12 9v12M12 9S9.5 3 7 5.5 12 9 12 9zM12 9s2.5-6 5-3.5S12 9 12 9z" /></svg>,
  visits: <svg viewBox="0 0 24 24" {...W}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4M8.5 15l2.5 2.5 4.5-4.5" /></svg>,
  donors: <svg viewBox="0 0 24 24" fill="#FFF"><circle cx="9" cy="8" r="3.4" /><circle cx="17" cy="9" r="2.7" /><path d="M2 20c0-3.6 3.1-5.8 7-5.8s7 2.2 7 5.8z" /><path d="M16.5 14.4c3 .3 5.5 2.3 5.5 5.6h-5.2c0-2-.4-3.9-.3-5.6z" /></svg>,
};

const ALERT_ICONS = {
  critical: <svg viewBox="0 0 24 24" {...W} strokeWidth="2.2"><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4M12 17.5v.01" /></svg>,
  expiring: <svg viewBox="0 0 24 24" {...W}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></svg>,
  writtenOff: <svg viewBox="0 0 24 24" {...W}><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6M14 10v6" /></svg>,
  clear: <svg viewBox="0 0 24 24" {...S} strokeWidth="2.6"><path d="M4 12.5 9.5 18 20 7" /></svg>,
};

const TODO_ICONS = {
  emergency: <svg viewBox="0 0 24 24" {...S} strokeWidth="2.2"><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4M12 17.5v.01" /></svg>,
  visits: <svg viewBox="0 0 24 24" {...S}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>,
  expired: <svg viewBox="0 0 24 24" {...S}><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>,
};
