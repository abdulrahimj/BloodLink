import React, { useEffect, useState } from "react";
import { getHospitalRequestReport } from "../api/hospitalReports.js";
import { barPercent, defaultReportRange, maxCount, requestStatusLabel, validateReportRange } from "../lib/reports.js";

const number = (value) => Number(value ?? 0).toLocaleString("en-GB");
const STATUS_TONE = {
  PENDING: "pending",
  PARTIALLY_FULFILLED: "partial",
  FULFILLED: "fulfilled",
  REJECTED: "rejected",
  CANCELLED: "cancelled",
};

function Metric({ label, value, note, tone }) {
  return (
    <article className={`hr-metric hr-metric--${tone}`}>
      <div className="hr-metric-value">{number(value)}</div>
      <div className="hr-metric-label">{label}</div>
      <div className="hr-metric-note">{note}</div>
    </article>
  );
}

function MonthlyTrend({ rows }) {
  const maxRequests = maxCount(rows, "requestCount");
  const maxUnits = maxCount(rows, "unitsRequested");
  return (
    <div className="hr-month-list" aria-label="Monthly request and demand totals">
      {rows.map((row) => (
        <div className="hr-month" key={row.month}>
          <strong className="hr-month-label">{row.label}</strong>
          <div className="hr-month-measure">
            <span>Requests</span>
            <div className="hr-track"><i className="hr-fill hr-fill--requests" style={{ width: `${barPercent(row.requestCount, maxRequests)}%` }} /></div>
            <b>{number(row.requestCount)}</b>
          </div>
          <div className="hr-month-measure">
            <span>Units</span>
            <div className="hr-track"><i className="hr-fill hr-fill--units" style={{ width: `${barPercent(row.unitsRequested, maxUnits)}%` }} /></div>
            <b>{number(row.unitsRequested)}</b>
          </div>
        </div>
      ))}
    </div>
  );
}

function BloodGroupComparison({ rows }) {
  const maxUnits = maxCount(rows, "requestedUnits");
  return (
    <div className="hr-group-list" aria-label="Requested and received units by blood group">
      {rows.map((row) => (
        <div className="hr-group-row" key={row.bloodType}>
          <strong>{row.bloodType}</strong>
          <div className="hr-group-bars">
            <div className="hr-group-measure">
              <span>Requested <b>{number(row.requestedUnits)}</b></span>
              <div className="hr-track"><i className="hr-fill hr-fill--units" style={{ width: `${barPercent(row.requestedUnits, maxUnits)}%` }} /></div>
            </div>
            <div className="hr-group-measure">
              <span>Received <b>{number(row.receivedUnits)}</b></span>
              <div className="hr-track"><i className="hr-fill hr-fill--received" style={{ width: `${barPercent(row.receivedUnits, maxUnits)}%` }} /></div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function RequestOutcomes({ rows }) {
  const max = maxCount(rows, "count");
  return (
    <div className="hr-outcome-list" aria-label="Request outcome counts">
      {rows.map((row) => (
        <div className="hr-outcome" key={row.label}>
          <span>{requestStatusLabel(row.label)}</span>
          <div className="hr-track"><i className={`hr-fill hr-fill--${STATUS_TONE[row.label] ?? "other"}`} style={{ width: `${barPercent(row.count, max)}%` }} /></div>
          <b>{number(row.count)}</b>
        </div>
      ))}
    </div>
  );
}

export default function HospitalReports() {
  const [range, setRange] = useState(() => defaultReportRange());
  const [draft, setDraft] = useState(() => defaultReportRange());
  const [rangeError, setRangeError] = useState(null);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getHospitalRequestReport(range)
      .then((result) => { if (!cancelled) setReport(result); })
      .catch((err) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [range, reloadKey]);

  function applyRange(event) {
    event.preventDefault();
    const invalid = validateReportRange(draft);
    setRangeError(invalid);
    if (!invalid) {
      setRange({ ...draft });
      setReloadKey((key) => key + 1);
    }
  }

  function resetRange() {
    const defaults = defaultReportRange();
    setDraft(defaults);
    setRange(defaults);
    setRangeError(null);
    setReloadKey((key) => key + 1);
  }

  return (
    <section className="hr-page" aria-label="Hospital request reports">
      <style>{`
        .hr-page { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; padding: 2px 2px 14px; color: var(--ink); }
        .hr-panel { background: var(--card-bg); border-radius: var(--radius); box-shadow: var(--shadow); padding: clamp(12px, 1.7vh, 18px) clamp(12px, 1.4vw, 20px); }
        .hr-range { display: flex; flex-wrap: wrap; align-items: end; gap: 9px 12px; }
        .hr-date { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: var(--ink-muted); }
        .hr-date input { min-height: 36px; border: 1px solid var(--line); border-radius: 7px; background: #FFF; color: var(--ink); padding: 6px 9px; font: inherit; }
        .hr-date input:focus { outline: 2px solid var(--navy); outline-offset: 1px; }
        .hr-button { min-height: 36px; border: 1px solid var(--line); border-radius: 7px; background: #FFF; color: var(--ink); padding: 6px 12px; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; }
        .hr-button:hover { border-color: var(--navy); }
        .hr-button--apply { border-color: var(--navy); background: var(--navy); color: #FFF; }
        .hr-range-note { flex: 1 1 250px; font-size: 12px; line-height: 1.45; color: var(--ink-muted); }
        .hr-range-error { flex-basis: 100%; color: var(--red); font-size: 12px; font-weight: 700; }
        .hr-state { padding: 22px 4px; text-align: center; color: var(--ink-muted); font-size: 14px; }
        .hr-state--error { color: var(--red); }
        .hr-state button { margin-left: 8px; color: var(--navy); border: 0; background: transparent; font: inherit; font-weight: 700; cursor: pointer; }
        .hr-metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
        .hr-metric { border: 1px solid var(--line); border-left: 4px solid var(--navy); border-radius: 8px; padding: 12px 14px; }
        .hr-metric--received { border-left-color: var(--green); }
        .hr-metric--open { border-left-color: var(--amber); }
        .hr-metric-value { font-size: clamp(23px, 2vw, 29px); line-height: 1.1; font-weight: 800; letter-spacing: -.02em; }
        .hr-metric-label { margin-top: 4px; font-size: 13px; font-weight: 700; }
        .hr-metric-note { margin-top: 3px; color: var(--ink-muted); font-size: 12px; line-height: 1.35; }
        .hr-charts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap: 12px; }
        .hr-panel-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: start; gap: 7px 14px; margin-bottom: 12px; }
        .hr-title { font-size: 15px; font-weight: 800; }
        .hr-note { margin-top: 3px; color: var(--ink-muted); font-size: 12px; line-height: 1.45; }
        .hr-legend { display: flex; flex-wrap: wrap; gap: 7px 14px; color: var(--ink-muted); font-size: 12px; }
        .hr-legend span { display: inline-flex; align-items: center; gap: 6px; }
        .hr-legend i { width: 9px; height: 9px; border-radius: 2px; background: var(--red); }
        .hr-legend .hr-key-units { background: var(--navy); }
        .hr-legend .hr-key-received { background: var(--green); }
        .hr-month-list, .hr-group-list, .hr-outcome-list { display: flex; flex-direction: column; gap: 9px; }
        .hr-month { display: grid; grid-template-columns: 58px minmax(0, 1fr); align-items: center; gap: 5px 10px; }
        .hr-month-label { grid-row: span 2; font-size: 12px; white-space: nowrap; }
        .hr-month-measure { display: grid; grid-template-columns: 53px minmax(45px, 1fr) 35px; align-items: center; gap: 7px; font-size: 11px; }
        .hr-month-measure > span { color: var(--ink-muted); }
        .hr-month-measure > b { text-align: right; font-size: 11px; }
        .hr-track { height: 9px; overflow: hidden; border-radius: 5px; background: #F0F1F3; }
        .hr-fill { display: block; min-width: 0; height: 100%; border-radius: inherit; background: var(--red); }
        .hr-fill--requests, .hr-fill--rejected { background: var(--red); }
        .hr-fill--units { background: var(--navy); }
        .hr-fill--received, .hr-fill--fulfilled { background: var(--green); }
        .hr-fill--pending { background: var(--amber); }
        .hr-fill--partial { background: #1E7F45; }
        .hr-fill--cancelled, .hr-fill--other { background: #737985; }
        .hr-group-row { display: grid; grid-template-columns: 36px minmax(0, 1fr); gap: 10px; align-items: center; }
        .hr-group-row > strong { color: var(--navy); font-size: 13px; }
        .hr-group-bars { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
        .hr-group-measure { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
        .hr-group-measure > span { display: flex; justify-content: space-between; gap: 5px; color: var(--ink-muted); font-size: 10px; white-space: nowrap; }
        .hr-group-measure b { color: var(--ink); }
        .hr-outcome { display: grid; grid-template-columns: minmax(88px, 35%) minmax(40px, 1fr) 28px; gap: 8px; align-items: center; font-size: 12px; }
        .hr-outcome > b { text-align: right; }
        @media (max-width: 600px) {
          .hr-range { align-items: stretch; }
          .hr-date { flex: 1 1 125px; }
          .hr-range-note { flex-basis: 100%; }
          .hr-group-bars { gap: 5px; }
          .hr-group-measure > span { font-size: 9px; }
        }
      `}</style>

      <form className="hr-panel hr-range" onSubmit={applyRange} noValidate>
        <label className="hr-date">
          <span>From</span>
          <input type="date" value={draft.from} max={draft.to || undefined}
            onChange={(event) => setDraft({ ...draft, from: event.target.value })}
            aria-invalid={rangeError?.field === "from"} />
        </label>
        <label className="hr-date">
          <span>To</span>
          <input type="date" value={draft.to} min={draft.from || undefined}
            onChange={(event) => setDraft({ ...draft, to: event.target.value })}
            aria-invalid={rangeError?.field === "to"} />
        </label>
        <button className="hr-button hr-button--apply" type="submit">Apply</button>
        <button className="hr-button" type="button" onClick={resetRange}>Last 6 months</button>
        <button className="hr-button" type="button" onClick={() => setReloadKey((key) => key + 1)} disabled={loading}>Refresh</button>
        <div className="hr-range-note">
          Dates filter requests by when they were raised (UTC). Units received include contributions to those requests, even if they arrived later.
        </div>
        {rangeError && <div className="hr-range-error" role="alert">{rangeError.message}</div>}
      </form>

      {loading && <div className="hr-panel hr-state" role="status">Loading hospital report…</div>}
      {!loading && error && (
        <div className="hr-panel hr-state hr-state--error" role="alert">
          {error}<button type="button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button>
        </div>
      )}
      {!loading && !error && report && (
        <>
          <div className="hr-metrics" aria-label="Request report summary">
            <Metric tone="requests" label="Requests raised" value={report.totalRequests} note="In the selected period" />
            <Metric tone="units" label="Units requested" value={report.unitsRequested} note="Across requests raised in this period" />
            <Metric tone="received" label="Units received" value={report.unitsReceived} note="For requests raised in this period" />
            <Metric tone="open" label="Open requests" value={report.openRequests}
              note={`${number(report.openEmergencies)} open emergency${report.openEmergencies === 1 ? "" : "ies"}`} />
          </div>

          <div className="hr-charts">
            <section className="hr-panel">
              <div className="hr-panel-head">
                <div><div className="hr-title">Request and demand trend</div><div className="hr-note">Monthly requests and requested units</div></div>
                <div className="hr-legend"><span><i /> Requests</span><span><i className="hr-key-units" /> Units</span></div>
              </div>
              <MonthlyTrend rows={report.byMonth} />
            </section>

            <section className="hr-panel">
              <div className="hr-panel-head">
                <div><div className="hr-title">Demand by blood group</div><div className="hr-note">Requested units compared with units received</div></div>
                <div className="hr-legend"><span><i className="hr-key-units" /> Requested</span><span><i className="hr-key-received" /> Received</span></div>
              </div>
              <BloodGroupComparison rows={report.byBloodType} />
            </section>

            <section className="hr-panel">
              <div className="hr-panel-head">
                <div><div className="hr-title">Request outcomes</div><div className="hr-note">Status of requests raised in the selected period</div></div>
              </div>
              <RequestOutcomes rows={report.byStatus} />
            </section>
          </div>
        </>
      )}
    </section>
  );
}