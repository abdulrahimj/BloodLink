import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  getStockReport, getRequestReport, getDonationReport, getDonorReport, getWriteOffReport, downloadReportCsv,
} from "../api/admin.js";
import {
  getBankStockReport, getBankRequestReport, getBankDonationReport, getBankDonorReport, getBankWriteOffReport,
  downloadBankReportCsv,
} from "../api/bankReports.js";
import {
  validateReportRange, formatRate, urgencyLabel, isReportEmpty, countNoun, shareOf, REPORT_PRESETS, rangeForPreset,
  presetForRange, previousRange, formatRangeShort, describeChange, describePointsChange, unitsSupplied,
} from "../lib/reports.js";
import {
  REPORT_COLOURS, requestOutcomeSegments, formatHours, bankShareParts, writeOffReasonColour, topWriteOffReason,
  donorsAgainstDemand, thinnestCover,
} from "../lib/reportCharts.js";
import {
  ChartBlock, LegendItem, TrendChart, ColumnChart, BarList, SegmentBar, StockGrid, Sparkline, GroupedColumns,
  MetricTable, ShareBar, DotLabel, REPORT_CHART_STYLES,
} from "../components/ReportCharts.jsx";
import { formatFullDate } from "../lib/dates.js";

/* BloodLink — Reports (Business Rules 23 and 37): the Admin Console's citywide page, and with `bankId` a blood bank's
   own copy. Read-only and aggregates only; every figure is counted by the database.

   Layout, top to bottom: a toolbar that stays at the top while the page scrolls (period shortcuts, a custom range,
   "Compare with previous period", Print); four headline figures for the period, each with its change against the
   previous period of the same length; then Donations (supply, first-time donors, appeals), Hospital requests
   (demand: time to fill, months, blood groups, urgency, hospitals, each bank's share), Stock, Write-offs and Donors
   (with eligible donors against demand), each a card with its own Download CSV, loading, error and empty states. Every chart has a table view
   (components/ReportCharts.jsx). Print / Save as PDF prints this page alone (the print styles below). */

const ICON = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };
const fmt = (n) => n.toLocaleString("en-GB");

/**
 * Loads one section with its own { status, data, error }; reload re-runs it, and responses from superseded
 * requests are dropped. A reload keeps the previous data, so the page can show it dimmed while the new arrives.
 */
export function useSection(load) {
  const [state, setState] = useState({ status: "loading", data: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState((previous) => ({ ...previous, status: "loading", error: null }));
    load()
      .then((data) => { if (!cancelled) setState({ status: "ready", data, error: null }); })
      .catch((err) => { if (!cancelled) setState((previous) => ({ status: "error", data: previous.data, error: err.message })); });
    return () => { cancelled = true; };
  }, [load, attempt]);

  return [state, () => setAttempt((n) => n + 1)];
}

/** Hands a downloaded Blob to the browser as a file. */
function saveFile({ blob, fileName }) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoked on the next tick: some browsers start the save asynchronously.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export default function AdminReports({ bankId = null }) {
  const bankScoped = bankId != null;
  const [range, setRange] = useState(() => rangeForPreset("6m"));
  const [compare, setCompare] = useState(true);
  // The custom From / To fields hold a draft until Apply, so typing a year digit by digit fetches nothing.
  const [customOpen, setCustomOpen] = useState(false);
  const [draft, setDraft] = useState(range);
  const [rangeError, setRangeError] = useState(null);

  const prevRange = useMemo(() => previousRange(range), [range]);
  const activePreset = customOpen ? "custom" : presetForRange(range);

  const loadStock = useCallback(() => bankScoped ? getBankStockReport(bankId) : getStockReport(), [bankScoped, bankId]);
  const loadDonors = useCallback(() => bankScoped ? getBankDonorReport(bankId) : getDonorReport(), [bankScoped, bankId]);
  const loadRequests = useCallback(() => bankScoped ? getBankRequestReport(bankId, range) : getRequestReport(range), [bankScoped, bankId, range]);
  const loadDonations = useCallback(() => bankScoped ? getBankDonationReport(bankId, range) : getDonationReport(range), [bankScoped, bankId, range]);
  const loadWriteOffs = useCallback(() => bankScoped ? getBankWriteOffReport(bankId, range) : getWriteOffReport(range), [bankScoped, bankId, range]);
  // The previous period's figures, only while comparing; the same two reports for the earlier dates.
  const loadPrevRequests = useCallback(() => !compare ? Promise.resolve(null)
    : bankScoped ? getBankRequestReport(bankId, prevRange) : getRequestReport(prevRange), [compare, bankScoped, bankId, prevRange]);
  const loadPrevDonations = useCallback(() => !compare ? Promise.resolve(null)
    : bankScoped ? getBankDonationReport(bankId, prevRange) : getDonationReport(prevRange), [compare, bankScoped, bankId, prevRange]);

  const [stock, reloadStock] = useSection(loadStock);
  const [requests, reloadRequests] = useSection(loadRequests);
  const [donations, reloadDonations] = useSection(loadDonations);
  const [donors, reloadDonors] = useSection(loadDonors);
  const [writeOffs, reloadWriteOffs] = useSection(loadWriteOffs);
  const [prevRequests] = useSection(loadPrevRequests);
  const [prevDonations] = useSection(loadPrevDonations);

  function choosePreset(id) {
    if (id === "custom") {
      setDraft(range);
      setRangeError(null);
      setCustomOpen(true);
      return;
    }
    setCustomOpen(false);
    setRangeError(null);
    setRange(rangeForPreset(id));
  }

  function applyCustom(event) {
    event.preventDefault();
    const problem = validateReportRange(draft);
    setRangeError(problem);
    if (problem) return;
    if (draft.from !== range.from || draft.to !== range.to) setRange(draft);
    setCustomOpen(false);
  }

  // The comparison figures, only once they belong to the current period (a stale previous period would
  // compare two unrelated ranges for a moment).
  const prevReq = compare && prevRequests.status === "ready" ? prevRequests.data : null;
  const prevDon = compare && prevDonations.status === "ready" ? prevDonations.data : null;
  const scopeName = bankScoped ? (stock.data?.banks?.[0]?.bankName ?? "This blood bank") : "All blood banks";

  return (
    <div className="ar-root">
      <style>{STYLES}{REPORT_CHART_STYLES}</style>

      {/* ---------- printed header (paper only) ---------- */}
      <div className="ar-print-head">
        <div className="ar-print-brand">BloodLink · Reports</div>
        <div className="ar-print-title">{scopeName}</div>
        <div className="ar-print-meta">
          {formatRangeShort(range)}{compare ? ` · compared with ${formatRangeShort(prevRange)}` : ""} · Stock and donors as of {formatFullDate(range.to)} · Printed {formatFullDate(new Date().toISOString().slice(0, 10))} · Dates in UTC
        </div>
      </div>

      {/* ---------- toolbar ---------- */}
      <div className="ar-toolbar">
        <div className="ar-toolbar-row">
          <div className="ar-presets" role="group" aria-label="Reporting period">
            {REPORT_PRESETS.map((preset) => (
              <button
                key={preset.id} type="button" className="ar-preset" aria-pressed={activePreset === preset.id}
                onClick={() => choosePreset(preset.id)}
              >
                {preset.id === "custom" && <CalendarIcon />}
                {preset.label}
              </button>
            ))}
          </div>
          <div className="ar-toolbar-actions">
            <button type="button" role="switch" aria-checked={compare} className="ar-switch" onClick={() => setCompare((c) => !c)}>
              <span className="ar-switch-track" aria-hidden="true"><span className="ar-switch-thumb" /></span>
              Compare with previous period
            </button>
            <button type="button" className="ar-btn" onClick={() => window.print()}>
              <PrinterIcon /> Print
            </button>
          </div>
        </div>

        {customOpen && (
          <form className="ar-custom" onSubmit={applyCustom} noValidate>
            <label className="ar-field">
              <span>From</span>
              <input
                type="date" value={draft.from} max={draft.to || undefined} autoFocus
                className={rangeError?.field === "from" ? "is-invalid" : ""} aria-invalid={rangeError?.field === "from"}
                onChange={(e) => setDraft({ ...draft, from: e.target.value })}
              />
            </label>
            <label className="ar-field">
              <span>To</span>
              <input
                type="date" value={draft.to} min={draft.from || undefined}
                className={rangeError?.field === "to" ? "is-invalid" : ""} aria-invalid={rangeError?.field === "to"}
                onChange={(e) => setDraft({ ...draft, to: e.target.value })}
              />
            </label>
            <button type="submit" className="ar-btn ar-btn--primary">Apply</button>
            <button type="button" className="ar-btn ar-btn--ghost" onClick={() => { setCustomOpen(false); setRangeError(null); }}>Cancel</button>
            {rangeError && <div className="ar-range-error" role="alert">{rangeError.message}</div>}
          </form>
        )}

        <div className="ar-period">
          <CalendarIcon />
          <span>
            <b>{formatRangeShort(range)}</b>
            {compare && <> <span className="ar-period-vs">compared with</span> {formatRangeShort(prevRange)}</>}
          </span>
          <span className="ar-period-note">Stock and donors show today · Dates in UTC (Sierra Leone time)</span>
        </div>
      </div>

      {/* ---------- headline figures ---------- */}
      <section className="ar-kpis" aria-label="Headline figures for the period">
        <Kpi
          tone="red" icon={<HeartIcon />} label="Donations collected" state={donations}
          value={donations.data && fmt(donations.data.total)}
          change={donations.data && prevDon && describeChange(donations.data.total, prevDon.total)}
          compare={compare} prevRange={prevRange}
          spark={donations.data?.byMonth.map((m) => m.count)}
        />
        <Kpi
          tone="navy" icon={<TruckIcon />} label={bankScoped ? "Units supplied by this bank" : "Units supplied to hospitals"} state={requests}
          value={requests.data && fmt(unitsSupplied(requests.data))}
          change={requests.data && prevReq && describeChange(unitsSupplied(requests.data), unitsSupplied(prevReq))}
          compare={compare} prevRange={prevRange}
        />
        <Kpi
          tone="wine" icon={<ClipboardIcon />} label={bankScoped ? "Requests handled" : "Requests raised"} state={requests}
          value={requests.data && fmt(requests.data.total)}
          change={requests.data && prevReq && describeChange(requests.data.total, prevReq.total)}
          compare={compare} prevRange={prevRange}
        />
        <Kpi
          tone="green" icon={<CheckCircleIcon />} label="Fulfilment rate" state={requests}
          value={requests.data && formatRate(requests.data.fulfilmentRate)}
          noData={requests.data?.fulfilmentRate == null}
          change={requests.data && prevReq && describePointsChange(requests.data.fulfilmentRate, prevReq.fulfilmentRate)}
          compare={compare} prevRange={prevRange}
          emptyChange={requests.data && prevReq && "Nothing to compare"}
        />
      </section>

      {/* ---------- supply: donations ---------- */}
      <Section
        section="donations" title="Donations" icon={<HeartIcon />} range={range} bankId={bankId}
        sub={`${bankScoped ? "Recorded at this blood bank" : "Recorded at every blood bank"}, ${formatRangeShort(range)}`}
        state={donations} onRetry={reloadDonations} emptyText="No donations recorded in this period."
      >
        {(data) => <DonationsBody data={data} previous={prevDon} bankScoped={bankScoped} />}
      </Section>

      {/* ---------- demand: hospital requests ---------- */}
      <Section
        section="requests" title="Hospital requests" icon={<ClipboardIcon />} range={range} bankId={bankId}
        sub={`${bankScoped ? "Requests this blood bank supplied or declined" : "Requests raised by every hospital"}, ${formatRangeShort(range)}`}
        state={requests} onRetry={reloadRequests} emptyText="No requests in this period."
      >
        {(data) => <RequestsBody data={data} bankScoped={bankScoped} />}
      </Section>

      {/* ---------- stock ---------- */}
      <Section
        section="stock" title="Stock" icon={<DropIcon />} bankId={bankId}
        sub={bankScoped ? "Usable units at this blood bank, as of today" : "Usable units at every blood bank, as of today"}
        state={stock} onRetry={reloadStock} emptyText="No blood banks yet."
      >
        {(data) => <StockBody data={data} bankScoped={bankScoped} />}
      </Section>

      {/* ---------- write-offs ---------- */}
      <Section
        section="write-offs" title="Write-offs" icon={<BinIcon />} range={range} bankId={bankId}
        sub={`Units discarded ${bankScoped ? "at this blood bank" : "at every blood bank"}, ${formatRangeShort(range)}`}
        state={writeOffs} onRetry={reloadWriteOffs} emptyText="No units were written off in this period."
      >
        {(data) => <WriteOffsBody data={data} bankScoped={bankScoped} />}
      </Section>

      {/* ---------- donors ---------- */}
      <Section
        section="donors" title="Donors" icon={<PeopleIcon />} bankId={bankId}
        sub={bankScoped ? "Donors who have given here, as of today · counts only" : "Every registered donor, as of today · counts only, no personal details"}
        state={donors} onRetry={reloadDonors} emptyText="No donors registered yet."
      >
        {(data) => <DonorsBody data={data} requests={requests.data} range={range} />}
      </Section>
    </div>
  );
}

/**
 * A headline figure in the portals' summary-card style (summaryCards.css): label and icon, the value, then how it
 * moved against the previous period, or the period itself when not comparing.
 */
export function Kpi({ tone, icon, label, value, state, change, compare, prevRange, spark, noData = false, emptyChange }) {
  const loadingFirst = state.status === "loading" && !state.data;
  const failed = state.status === "error" && !state.data;
  return (
    <div className={`ar-kpi bl-summary bl-summary--${tone}${state.status === "loading" && state.data ? " is-updating" : ""}`}>
      <div className="ar-kpi-top">
        <span className="ar-kpi-stat-label">{label}</span>
        <span className="ar-kpi-stat-icon" aria-hidden="true">{icon}</span>
      </div>
      <div className="ar-kpi-mid">
        {loadingFirst ? <span className="ar-kpi-skeleton" aria-label="Loading" />
          : <div className={`ar-kpi-stat-figure${noData ? " is-nodata" : ""}`}>{failed ? "—" : value}</div>}
        {spark && !loadingFirst && !failed && <span className="ar-kpi-spark"><Sparkline values={spark} /></span>}
      </div>
      <div className="ar-kpi-foot">
        {failed && <span className="ar-kpi-stat-note">Could not load</span>}
        {!failed && !loadingFirst && compare && change && (
          <span className="ar-delta" title={`Compared with ${formatRangeShort(prevRange)}`}>
            {change.direction !== "flat" && <span aria-hidden="true">{change.direction === "up" ? "▲" : "▼"}</span>}
            {/* A screen reader hears "Up 18%" or "Down 7%", never the arrow; "Up from 0" already says it. */}
            {change.direction !== "flat" && !change.text.startsWith("Up") && (
              <span className="ar-sr-only">{change.direction === "up" ? "Up " : "Down "}</span>
            )}
            {change.text}
          </span>
        )}
        {!failed && !loadingFirst && compare && !change && emptyChange && <span className="ar-delta is-muted">{emptyChange}</span>}
        {!failed && !loadingFirst && (
          <span className="ar-kpi-stat-note">{compare ? (change ? "vs previous period" : "") : "in this period"}</span>
        )}
      </div>
    </div>
  );
}

/**
 * One report section: a header (icon, title, what it covers, Download CSV for the same range), then its loading,
 * error, empty or content state. A reload keeps the last figures on screen, dimmed, so the page does not jump.
 */
function Section({ section, title, sub, icon, range, bankId, state, onRetry, emptyText, children }) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(null);

  async function download() {
    setDownloading(true);
    setDownloadError(null);
    try {
      saveFile(await (bankId == null ? downloadReportCsv(section, range) : downloadBankReportCsv(bankId, section, range)));
    } catch (err) {
      setDownloadError(err.message);
    } finally {
      setDownloading(false);
    }
  }

  const loading = state.status === "loading";
  const shown = state.data;

  return (
    <section className="ar-card ar-section" aria-labelledby={`ar-${section}`} aria-busy={loading}>
      <div className="ar-card-head">
        <div className="ar-card-heading">
          <span className="ar-icon" aria-hidden="true">{icon}</span>
          <div>
            <h2 className="ar-card-title" id={`ar-${section}`}>{title}</h2>
            <div className="ar-sub">{sub}</div>
          </div>
        </div>
        <div className="ar-card-actions ar-noprint">
          {loading && shown && <span className="ar-updating" role="status"><span className="ar-spinner" aria-hidden="true" />Updating…</span>}
          {downloadError && <span className="ar-csv-error" role="alert">{downloadError}</span>}
          <button type="button" className="ar-btn ar-btn--small" onClick={download} disabled={downloading || loading}>
            <DownloadIcon />
            {downloading ? "Preparing…" : "Download CSV"}
          </button>
        </div>
      </div>

      <div className={`ar-card-body${loading && shown ? " is-updating" : ""}`}>
        {loading && !shown && <Skeleton />}
        {state.status === "error" && (
          <div className="ar-callout ar-callout--error" role="alert">
            <AlertIcon />
            <span>Could not load this section: {state.error}</span>
            <button type="button" className="ar-btn ar-btn--small" onClick={onRetry}>Try again</button>
          </div>
        )}
        {shown && isReportEmpty(section, shown) && (
          <div className="ar-empty">
            <span className="ar-empty-icon" aria-hidden="true">{icon}</span>
            <span className="ar-empty-title">{emptyText}</span>
            {range && <span className="ar-empty-sub">Choose a longer period above.</span>}
          </div>
        )}
        {shown && !isReportEmpty(section, shown) && children(shown)}
      </div>
    </section>
  );
}

/** Grey placeholders in the shape of a section, shown on its first load. */
export function Skeleton() {
  return (
    <div className="ar-skeleton">
      <span className="ar-sr-only" role="status">Loading…</span>
      <div className="ar-sk" style={{ height: 230 }} aria-hidden="true" />
      <div className="ar-row-2" aria-hidden="true">
        <div className="ar-sk" style={{ height: 180 }} /><div className="ar-sk" style={{ height: 180 }} />
      </div>
    </div>
  );
}

/** A small figure inside a section, with a coloured dot for its meaning and an optional note under it. */
export function MiniStat({ value, label, note, tone = "navy", muted = false }) {
  return (
    <div className={`ar-mini is-${tone}`}>
      <div className="ar-mini-label">{label}</div>
      <div className={`ar-mini-value${muted ? " is-muted" : ""}`}>{value}</div>
      {note && <div className="ar-mini-note">{note}</div>}
    </div>
  );
}

const countColumns = (first, noun = "Count") => [{ key: "label", label: first }, { key: "count", label: noun, numeric: true }];

// ---------- section bodies ----------

/**
 * Donations: the monthly trend (against the previous period when comparing); by blood group and by bank; then who
 * gave (first-time donors, month by month) and the donation appeals that asked them to.
 */
function DonationsBody({ data, previous, bankScoped }) {
  const byBank = [...data.byBank].sort((a, b) => b.count - a.count);
  const comparing = previous != null && previous.byMonth.length > 1 && data.byMonth.length > 1;
  const busiest = data.byMonth.reduce((best, m) => (m.count > (best?.count ?? -1) ? m : best), null);
  const repeat = Math.max(0, data.total - data.firstTimeDonations);
  const trendTable = {
    columns: [
      { key: "label", label: "Month" }, { key: "count", label: "Donations", numeric: true },
      ...(comparing ? [{ key: "prevLabel", label: "Previous period" }, { key: "prevCount", label: "Donations", numeric: true }] : []),
    ],
    rows: data.byMonth.map((m, i) => ({
      label: m.label, count: m.count,
      ...(comparing ? { prevLabel: previous.byMonth[i]?.label ?? "—", prevCount: previous.byMonth[i]?.count ?? "—" } : {}),
    })),
  };
  const firstTimeRows = data.byMonth.map((m, i) => {
    const first = data.firstTimeByMonth[i]?.count ?? 0;
    return { key: m.month, label: m.label, values: [first, Math.max(0, m.count - first)] };
  });
  return (
    <>
      <ChartBlock
        title="Donations per month"
        sub={busiest && busiest.count > 0 ? `Busiest month: ${busiest.label}, ${countNoun(busiest.count, "donation")}` : "Calendar months, UTC"}
        legend={comparing ? (
          <>
            <LegendItem line colour={REPORT_COLOURS.red} label="This period" />
            <LegendItem line colour={REPORT_COLOURS.previous} label="Previous period, month for month" />
          </>
        ) : null}
        table={trendTable}
      >
        <TrendChart points={data.byMonth} previous={comparing ? previous.byMonth : null} noun="donation" label="Donations per month" />
      </ChartBlock>
      <div className={bankScoped ? "ar-row-1" : "ar-row-2"}>
        <ChartBlock
          title="By blood group" sub="The group recorded at each donation's test"
          table={{ columns: countColumns("Blood group", "Donations"), rows: data.byBloodType }}
        >
          <ColumnChart rows={data.byBloodType} colour={REPORT_COLOURS.red} noun="donation" />
        </ChartBlock>
        {!bankScoped && (
          <ChartBlock
            title="By blood bank" sub="Where the donations were recorded"
            table={{ columns: countColumns("Blood bank", "Donations"), rows: byBank }}
          >
            <BarList rows={byBank} colour={REPORT_COLOURS.navy} noun="donation" wideLabels />
          </ChartBlock>
        )}
      </div>

      <h3 className="ar-subhead">Who gave</h3>
      <div className="ar-minis ar-minis--3">
        <MiniStat
          value={fmt(data.firstTimeDonations)} label="First-time donors" tone="green"
          note={`${shareOf(data.firstTimeDonations, data.total)} of donations were someone's first`}
        />
        <MiniStat value={fmt(repeat)} label="Repeat donations" tone="navy" note={`${shareOf(repeat, data.total)} from returning donors`} />
        <MiniStat
          value={fmt(data.uniqueDonors)} label="Different donors" tone="red"
          note={data.uniqueDonors ? `${(data.total / data.uniqueDonors).toFixed(1)} donations each, on average` : "Nobody gave in this period"}
        />
      </div>
      <ChartBlock
        title="First-time and repeat donations per month"
        sub={bankScoped
          ? "First-time means the donor's first donation anywhere, recorded at this bank"
          : "First-time means the donor's first donation at any blood bank"}
        legend={<>
          <LegendItem colour={REPORT_COLOURS.green} label="First-time donors" />
          <LegendItem colour={REPORT_COLOURS.navy} label="Repeat donations" />
        </>}
        table={{
          columns: [{ key: "label", label: "Month" }, { key: "first", label: "First-time", numeric: true }, { key: "repeat", label: "Repeat", numeric: true }],
          rows: firstTimeRows.map((r) => ({ label: r.label, first: r.values[0], repeat: r.values[1] })),
        }}
      >
        <GroupedColumns
          rows={firstTimeRows} monthly label="First-time and repeat donations per month"
          series={[
            { key: "first", label: "First-time donors", colour: REPORT_COLOURS.green },
            { key: "repeat", label: "Repeat donations", colour: REPORT_COLOURS.navy },
          ]}
        />
      </ChartBlock>

      {data.appeals && <AppealsBlock appeals={data.appeals} bankScoped={bankScoped} />}
    </>
  );
}

/** Donation appeals sent in the period: how many, how many donors they reached, and how many said they could give. */
function AppealsBlock({ appeals, bankScoped }) {
  const rows = appeals.byBloodType.map((g) => ({ key: g.bloodType, label: g.bloodType, values: [g.donorsReached, g.donorsAccepted] }));
  const rate = appeals.donorsReached ? appeals.donorsAccepted / appeals.donorsReached : null;
  // Appeals the system could not attribute to a group (some old ones) count in the totals only.
  const grouped = appeals.byBloodType.some((g) => g.donorsReached > 0);
  return (
    <ChartBlock
      title="Donation appeals"
      sub={appeals.appealsSent === 0
        ? `No appeals were sent ${bankScoped ? "by this bank " : ""}in this period.`
        : `${countNoun(appeals.appealsSent, "appeal")} reached ${countNoun(appeals.donorsReached, "donor")}; ${fmt(appeals.donorsAccepted)} said they could donate (${shareOf(appeals.donorsAccepted, appeals.donorsReached)})`}
      legend={grouped ? <>
        <LegendItem colour={REPORT_COLOURS.navy} label="Donors reached" />
        <LegendItem colour={REPORT_COLOURS.green} label="Said they could donate" />
      </> : null}
      table={grouped ? {
        columns: [
          { key: "label", label: "Blood group" }, { key: "sent", label: "Appeals", numeric: true },
          { key: "reached", label: "Donors reached", numeric: true }, { key: "accepted", label: "Said they could donate", numeric: true },
        ],
        rows: appeals.byBloodType.map((g) => ({ label: g.bloodType, sent: g.appealsSent, reached: g.donorsReached, accepted: g.donorsAccepted })),
      } : null}
    >
      {appeals.appealsSent > 0 && (
        <>
          <div className="ar-inline-stats">
            <span><b>{fmt(appeals.appealsSent)}</b> appeals sent</span>
            <span><b>{fmt(appeals.donorsReached)}</b> donors reached</span>
            <span><b>{formatRate(rate)}</b> said they could donate</span>
          </div>
          {grouped ? <GroupedColumns
            rows={rows} height={180} label="Donors reached and donors who said they could donate, by blood group"
            series={[
              { key: "reached", label: "Donors reached", colour: REPORT_COLOURS.navy },
              { key: "accepted", label: "Said they could donate", colour: REPORT_COLOURS.green },
            ]}
          /> : <p className="ar-muted ar-note">These appeals have no blood group recorded, so they are counted in the totals only.</p>}
        </>
      )}
    </ChartBlock>
  );
}

export const URGENCY_COLOUR = { ROUTINE: REPORT_COLOURS.navy, URGENT: REPORT_COLOURS.amber, EMERGENCY: REPORT_COLOURS.red };

/**
 * Requests: four figures (the typical time to fill among them); raised against filled, month by month; how they
 * ended; units asked for against units received by blood group; urgency with its rate and time; then every hospital,
 * and citywide each bank's share of the units given.
 */
function RequestsBody({ data, bankScoped }) {
  const outcomes = requestOutcomeSegments(data.byStatus);
  const emergency = data.urgency?.find((u) => u.urgency === "EMERGENCY");
  const shares = bankShareParts(data.unitsByBank);
  const sharesTotal = shares.reduce((sum, p) => sum + p.value, 0);
  const monthRows = (data.byMonth ?? []).map((m) => ({ key: m.month, label: m.label, values: [m.raised, m.fulfilled] }));
  const demandRows = (data.demandByBloodType ?? []).map((d) => ({ key: d.bloodType, label: d.bloodType, values: [d.unitsRequested, d.unitsReceived] }));
  const demandTotals = (data.demandByBloodType ?? []).reduce((t, d) => ({ asked: t.asked + d.unitsRequested, got: t.got + d.unitsReceived }), { asked: 0, got: 0 });
  return (
    <>
      <div className="ar-minis">
        <MiniStat value={fmt(data.total)} label={bankScoped ? "Requests handled" : "Requests raised"} tone="navy" />
        <MiniStat
          value={formatRate(data.fulfilmentRate)} muted={data.fulfilmentRate == null} label="Fulfilment rate" tone="green"
          note={data.decided === 0 ? "None fulfilled or rejected yet" : `Fulfilled out of ${countNoun(data.decided, "decided request")}`}
        />
        <MiniStat
          value={formatHours(data.medianHoursToFill)} muted={data.medianHoursToFill == null} label="Typical time to fill" tone="red"
          note={emergency?.medianHoursToFill != null ? `Emergencies: ${formatHours(emergency.medianHoursToFill)}` : "Half were filled faster than this"}
        />
        <MiniStat value={fmt(data.filledByMoreThanOneBank)} label="Filled by more than one bank" tone="blue" note="Units from two or more banks" />
      </div>

      {monthRows.length > 0 && (
        <ChartBlock
          title="Requests raised and filled, per month"
          sub="Raised counts the day a request was made; filled, the day its last unit arrived"
          legend={<>
            <LegendItem colour={REPORT_COLOURS.navy} label="Raised" />
            <LegendItem colour={REPORT_COLOURS.green} label="Filled" />
          </>}
          table={{
            columns: [{ key: "label", label: "Month" }, { key: "raised", label: "Raised", numeric: true }, { key: "filled", label: "Filled", numeric: true }],
            rows: monthRows.map((r) => ({ label: r.label, raised: r.values[0], filled: r.values[1] })),
          }}
        >
          <GroupedColumns
            rows={monthRows} monthly label="Requests raised and filled per month"
            series={[
              { key: "raised", label: "Raised", colour: REPORT_COLOURS.navy },
              { key: "filled", label: "Filled", colour: REPORT_COLOURS.green },
            ]}
          />
        </ChartBlock>
      )}

      <ChartBlock
        title="How the requests ended"
        sub="Still open requests are pending or partly filled; cancelled ones were withdrawn by the hospital"
        table={{ columns: countColumns("Outcome", "Requests"), rows: outcomes.map((o) => ({ label: o.label, count: o.value })) }}
      >
        <SegmentBar parts={outcomes} noun="request" label="How the requests ended" />
      </ChartBlock>

      <div className="ar-row-2">
        <ChartBlock
          title="Units requested and received, by blood group"
          sub={demandTotals.asked
            ? `${fmt(demandTotals.got)} of ${fmt(demandTotals.asked)} units received (${shareOf(demandTotals.got, demandTotals.asked)}) · cancelled requests left out`
            : "Cancelled requests left out"}
          legend={<>
            <LegendItem colour={REPORT_COLOURS.navy} label="Requested" />
            <LegendItem colour={REPORT_COLOURS.green} label="Received, from every bank" />
          </>}
          table={{
            columns: [
              { key: "label", label: "Blood group" }, { key: "asked", label: "Requested", numeric: true },
              { key: "got", label: "Received", numeric: true }, { key: "short", label: "Still short", numeric: true },
            ],
            rows: (data.demandByBloodType ?? []).map((d) => ({
              label: d.bloodType, asked: d.unitsRequested, got: d.unitsReceived, short: Math.max(0, d.unitsRequested - d.unitsReceived),
            })),
          }}
        >
          <GroupedColumns
            rows={demandRows} label="Units requested and received by blood group"
            series={[
              { key: "asked", label: "Requested", colour: REPORT_COLOURS.navy },
              { key: "got", label: "Received", colour: REPORT_COLOURS.green },
            ]}
          />
        </ChartBlock>
        <ChartBlock title="By urgency" sub="How urgent the hospitals said each request was, and how each was answered">
          <MetricTable
            label="Requests by urgency"
            rows={(data.urgency ?? []).map((u) => ({ ...u, key: u.urgency }))}
            columns={[
              { key: "urgency", label: "Urgency", render: (u) => <DotLabel colour={URGENCY_COLOUR[u.urgency]}>{urgencyLabel(u.urgency)}</DotLabel> },
              { key: "raised", label: "Requests", numeric: true },
              {
                key: "rate", label: "Fulfilled", numeric: true,
                render: (u) => <ShareBar fraction={u.fulfilmentRate} text={u.fulfilmentRate == null ? "—" : `${Math.round(u.fulfilmentRate * 100)}%`} />,
              },
              { key: "time", label: "Typical time to fill", numeric: true, render: (u) => <span className={u.medianHoursToFill == null ? "ar-muted" : ""}>{formatHours(u.medianHoursToFill)}</span> },
            ]}
          />
        </ChartBlock>
      </div>

      <div className={shares.length ? "ar-row-2 ar-row-2--wide-first" : "ar-row-1"}>
        <ChartBlock
          title="By hospital"
          sub={bankScoped ? "Requests this bank supplied or declined, by the hospital that raised them" : "Every hospital, busiest first · units leave out cancelled requests"}
        >
          <MetricTable
            label="Requests by hospital"
            rows={(data.byHospital ?? []).map((h) => ({ ...h, key: h.hospitalName }))}
            columns={[
              { key: "hospitalName", label: "Hospital" },
              { key: "requests", label: "Requests", numeric: true },
              { key: "fulfilled", label: "Fulfilled", numeric: true },
              { key: "rejected", label: "Rejected", numeric: true },
              { key: "unitsRequested", label: "Units asked", numeric: true },
              {
                key: "received", label: "Units received", numeric: true,
                render: (h) => (
                  <ShareBar
                    fraction={h.unitsRequested ? h.unitsReceived / h.unitsRequested : null}
                    text={h.unitsRequested ? `${fmt(h.unitsReceived)} · ${shareOf(h.unitsReceived, h.unitsRequested)}` : fmt(h.unitsReceived)}
                  />
                ),
              },
            ]}
          />
        </ChartBlock>
        {shares.length > 0 && (
          <ChartBlock
            title="Each bank's share" sub={`Of the ${countNoun(sharesTotal, "unit")} given to hospitals in this period`}
            table={{ columns: countColumns("Blood bank", "Units"), rows: shares.map((p) => ({ label: p.label, count: p.value })) }}
          >
            {sharesTotal > 0
              ? <SegmentBar parts={shares} noun="unit" label="Each bank's share of the units given" />
              : <p className="ar-muted ar-note">No units were given in this period.</p>}
          </ChartBlock>
        )}
      </div>
    </>
  );
}

/** Stock: four figures, then the bank-by-group grid of usable units coloured by status. */
function StockBody({ data, bankScoped }) {
  const critical = data.groups.filter((g) => g.status === "CRITICAL");
  const low = data.groups.filter((g) => g.status === "LOW");
  return (
    <>
      <div className="ar-minis">
        <MiniStat value={fmt(data.totalUnits)} label="Usable units" tone="navy" note={bankScoped ? "Every group at this bank" : "Every bank, every group"} />
        <MiniStat
          value={critical.length} label="Critical groups" tone={critical.length ? "red" : "green"}
          note={critical.length ? critical.map((g) => g.bloodType).join(", ") : "None under 15 units"}
        />
        <MiniStat
          value={low.length} label="Low groups" tone={low.length ? "amber" : "green"}
          note={low.length ? low.map((g) => g.bloodType).join(", ") : "None between 15 and 39 units"}
        />
        <MiniStat
          value={fmt(data.expiringSoonUnits)} label={`Expiring within ${data.expiringSoonWindowDays} days`} tone="amber"
          note={data.pastExpiryUnits > 0
            ? `Not counted: ${countNoun(data.pastExpiryUnits, "expired unit")} awaiting write-off`
            : "No expired units awaiting write-off"}
        />
      </div>
      <ChartBlock
        title={bankScoped ? "Usable units by blood group" : "Usable units by blood bank and blood group"}
        sub={bankScoped ? "Coloured by status: Critical under 15 units, Low under 40" : "Each bank's groups judged on their own; the last row is every bank together"}
      >
        <StockGrid stock={data} bankScoped={bankScoped} />
      </ChartBlock>
    </>
  );
}

/**
 * Write-offs: units discarded in the period (Business Rule 24): four figures, why (by reason), which groups, which
 * months, and citywide which banks. Expired units are the avoidable kind, so their share is called out.
 */
function WriteOffsBody({ data, bankScoped }) {
  const expired = data.byReason.find((r) => r.reason === "EXPIRED")?.units ?? 0;
  const top = topWriteOffReason(data);
  const reasons = data.byReason.map((r) => ({ key: r.reason, label: r.label, count: r.units }));
  const banks = [...data.byBank].sort((a, b) => b.count - a.count);
  return (
    <>
      <div className="ar-minis">
        <MiniStat value={fmt(data.totalUnits)} label="Units written off" tone="red" note={`In ${countNoun(data.entries, "write-off")}`} />
        <MiniStat value={shareOf(expired, data.totalUnits)} label="Had expired" tone="amber" note={`${countNoun(expired, "unit")} not used in time`} />
        <MiniStat value={top ? top.label : "—"} label="Main reason" tone="navy" note={top ? `${countNoun(top.units, "unit")}, ${shareOf(top.units, data.totalUnits)}` : ""} />
        <MiniStat
          value={fmt(data.byBloodType.filter((g) => g.count > 0).length)} label="Blood groups affected" tone="blue"
          note={data.byBloodType.filter((g) => g.count > 0).map((g) => g.label).join(", ")}
        />
      </div>
      <div className="ar-row-2">
        <ChartBlock
          title="Why units were written off" sub="The reason staff recorded with each write-off"
          table={{ columns: [...countColumns("Reason", "Units"), { key: "entries", label: "Write-offs", numeric: true }],
            rows: data.byReason.map((r) => ({ label: r.label, count: r.units, entries: r.entries })) }}
        >
          <BarList rows={reasons} colourOf={(row) => writeOffReasonColour(row.key)} noun="unit" />
        </ChartBlock>
        <ChartBlock
          title="By blood group" sub="The group of each batch written off"
          table={{ columns: countColumns("Blood group", "Units"), rows: data.byBloodType }}
        >
          <ColumnChart rows={data.byBloodType} colour={REPORT_COLOURS.red} noun="unit" />
        </ChartBlock>
      </div>
      <div className={bankScoped ? "ar-row-1" : "ar-row-2 ar-row-2--wide-first"}>
        <ChartBlock
          title="Units written off per month" sub="By the day the units were written off"
          table={{ columns: countColumns("Month", "Units"), rows: data.byMonth }}
        >
          <TrendChart points={data.byMonth} colour={REPORT_COLOURS.amber} noun="unit" label="Units written off per month" height={200} />
        </ChartBlock>
        {!bankScoped && (
          <ChartBlock
            title="By blood bank" sub="Where the units were discarded"
            table={{ columns: countColumns("Blood bank", "Units"), rows: banks }}
          >
            <BarList rows={banks} colour={REPORT_COLOURS.navy} noun="unit" wideLabels />
          </ChartBlock>
        )}
      </div>
    </>
  );
}

/**
 * Donors: three figures, who can donate now, the donor base by blood group (with who can give today), and the
 * eligible donors set against the units hospitals asked for in the period.
 */
function DonorsBody({ data, requests, range }) {
  const groups = data.byBloodType.filter((r) => r.label !== "Unknown" || r.count > 0);
  const unknown = data.byBloodType.find((r) => r.label === "Unknown")?.count ?? 0;
  const eligibleOf = new Map((data.eligibleByBloodType ?? []).map((r) => [r.label, r.count]));
  const groupRows = groups.map((g) => ({ key: g.label, label: g.label, values: [g.count, eligibleOf.get(g.label) ?? 0] }));
  const demand = donorsAgainstDemand(data, requests);
  const thinnest = thinnestCover(demand);
  const maxCover = Math.max(1, ...demand.map((d) => d.cover ?? 0));
  return (
    <>
      <div className="ar-minis ar-minis--3">
        <MiniStat value={fmt(data.total)} label="Registered donors" tone="navy" note={unknown ? `${countNoun(unknown, "donor")} not yet typed` : "All blood groups known"} />
        <MiniStat value={fmt(data.eligible)} label="Eligible to donate now" tone="green" note={`${shareOf(data.eligible, data.total)} of donors`} />
        <MiniStat value={fmt(data.inRecovery)} label="In 90-day recovery" tone="amber" note={`${shareOf(data.inRecovery, data.total)} of donors`} />
      </div>
      <ChartBlock
        title="Who can donate today" sub="A donor recovers for 90 days after each donation"
        table={{ columns: countColumns("Donors", "Count"), rows: [{ label: "Eligible now", count: data.eligible }, { label: "In recovery", count: data.inRecovery }] }}
      >
        <SegmentBar
          noun="donor" label="Who can donate today"
          parts={[
            { key: "eligible", label: "Eligible now", value: data.eligible, colour: REPORT_COLOURS.green },
            { key: "recovery", label: "In recovery", value: data.inRecovery, colour: REPORT_COLOURS.amber },
          ]}
        />
      </ChartBlock>
      <div className="ar-row-2">
        <ChartBlock
          title="Donors by blood group" sub="The group on each donor's profile, set by a blood bank's test"
          legend={<>
            <LegendItem colour={REPORT_COLOURS.navy} label="Registered" />
            <LegendItem colour={REPORT_COLOURS.green} label="Eligible today" />
          </>}
          table={{
            columns: [{ key: "label", label: "Blood group" }, { key: "all", label: "Donors", numeric: true }, { key: "eligible", label: "Eligible today", numeric: true }],
            rows: groupRows.map((r) => ({ label: r.label, all: r.values[0], eligible: r.values[1] })),
          }}
        >
          <GroupedColumns
            rows={groupRows} label="Donors by blood group, and how many are eligible today"
            series={[
              { key: "all", label: "Registered", colour: REPORT_COLOURS.navy },
              { key: "eligible", label: "Eligible today", colour: REPORT_COLOURS.green },
            ]}
          />
        </ChartBlock>
        <ChartBlock
          title="Donors against demand"
          sub={requests == null
            ? "Shown once the requests for this period have loaded"
            : thinnest
              ? `Eligible donors today for each unit hospitals asked for in ${formatRangeShort(range)}; thinnest first`
              : `No units were requested in ${formatRangeShort(range)}`}
        >
          {requests && (
            <MetricTable
              label="Eligible donors against units requested, by blood group"
              rows={[...demand].sort((a, b) => (a.cover ?? Infinity) - (b.cover ?? Infinity) || a.label.localeCompare(b.label))
                .map((d) => ({ ...d, key: d.label }))}
              columns={[
                { key: "label", label: "Blood group" },
                { key: "eligible", label: "Eligible today", numeric: true },
                { key: "requested", label: "Units asked", numeric: true },
                {
                  key: "cover", label: "Donors per unit", numeric: true,
                  render: (d) => (
                    <ShareBar
                      fraction={d.cover == null ? null : d.cover / maxCover}
                      colour={d.label === thinnest?.label ? REPORT_COLOURS.red : REPORT_COLOURS.green}
                      text={d.cover == null ? "—" : d.cover.toLocaleString("en-GB")}
                    />
                  ),
                },
              ]}
            />
          )}
        </ChartBlock>
      </div>
    </>
  );
}

// ---------- icons ----------

export function CalendarIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>); }
export function AlertIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v6M12 16.5v.01" /></svg>); }
function DownloadIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>); }
export function PrinterIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" /><rect x="7" y="14" width="10" height="7" rx="1" /></svg>); }
export function DropIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M12 3s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11z" /></svg>); }
export function ClipboardIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3" /></svg>); }
function HeartIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg>); }
function PeopleIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8" /></svg>); }
function BinIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg>); }
export function TruckIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M3 6h11v10H3zM14 10h4l3 3v3h-7" /><circle cx="7" cy="18" r="2" /><circle cx="17.5" cy="18" r="2" /></svg>); }
export function CheckCircleIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><circle cx="12" cy="12" r="9" /><path d="m8 12.5 3 3 5-6" /></svg>); }

// ---------- styles ----------

/* Self-contained (ar-*): the same page sits inside the Admin Console and the blood bank portal, which share the
   colour variables but not each other's styles. Charts bring their own (rc-*). */
const STYLES = `
  .ar-root {
    flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column;
    gap: clamp(12px, 1.8vh, 20px); padding: 0 4px 16px 2px;
  }
  .ar-root > * { flex: 0 0 auto; }
  .ar-sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .ar-print-head { display: none; }

  /* buttons */
  .ar-btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 7px; white-space: nowrap;
    background: #FFF; color: #344054; border: 1px solid #D0D5DD; border-radius: 9px; cursor: pointer;
    font-family: inherit; font-size: 13.5px; font-weight: 650; padding: 8px 14px;
    box-shadow: 0 1px 2px rgba(16,24,40,.05); transition: background .15s ease, border-color .15s ease;
  }
  .ar-btn svg { width: 16px; height: 16px; }
  .ar-btn--small { padding: 7px 12px; font-size: 13px; }
  .ar-btn:hover:not(:disabled) { background: #F9FAFB; border-color: #98A2B3; }
  .ar-btn:disabled { opacity: .5; cursor: not-allowed; box-shadow: none; }
  .ar-btn:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }
  .ar-btn--primary { background: var(--navy); border-color: var(--navy); color: #FFF; }
  .ar-btn--primary:hover:not(:disabled) { background: var(--navy-soft, #2A4E77); border-color: var(--navy-soft, #2A4E77); }
  .ar-btn--ghost { border-color: transparent; box-shadow: none; background: transparent; }

  /* toolbar: stays at the top of the page while it scrolls */
  .ar-toolbar {
    position: sticky; top: 0; z-index: 6; background: #FFF;
    border: 1px solid #E4E7EC; border-radius: 14px;
    /* The first shadow is a band of the page's own colour above the toolbar, so the cards scrolling under it never
       show at its rounded top corners. */
    box-shadow: 0 -10px 0 4px var(--page-bg, #F1F2F4), 0 4px 14px -8px rgba(16,24,40,.18);
    padding: 10px clamp(12px, 1.2vw, 16px); display: flex; flex-direction: column; gap: 10px;
  }
  .ar-toolbar-row { display: flex; align-items: center; justify-content: space-between; gap: 10px 16px; flex-wrap: wrap; }
  .ar-presets {
    display: flex; gap: 2px; padding: 3px; border-radius: 11px; background: #F2F4F7; overflow-x: auto;
    scrollbar-width: none; max-width: 100%;
  }
  .ar-presets::-webkit-scrollbar { display: none; }
  .ar-preset {
    display: inline-flex; align-items: center; gap: 6px; flex: 0 0 auto; white-space: nowrap;
    font: inherit; font-size: 13px; font-weight: 650; color: #475467; background: transparent; border: 0;
    padding: 7px 12px; border-radius: 8px; cursor: pointer; transition: background .15s ease, color .15s ease;
  }
  .ar-preset svg { width: 14px; height: 14px; }
  .ar-preset:hover { color: #101828; background: rgba(255,255,255,.6); }
  .ar-preset[aria-pressed="true"] { background: #FFF; color: var(--navy); box-shadow: 0 1px 3px rgba(16,24,40,.12); }
  .ar-preset:focus-visible { outline: 2px solid var(--navy); outline-offset: 1px; }
  .ar-toolbar-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }

  .ar-switch {
    display: inline-flex; align-items: center; gap: 9px; font: inherit; font-size: 13px; font-weight: 650; color: #344054;
    background: transparent; border: 0; cursor: pointer; padding: 6px 4px; border-radius: 8px; white-space: nowrap;
  }
  .ar-switch:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }
  .ar-switch-track { position: relative; width: 34px; height: 20px; border-radius: 999px; background: #D0D5DD; transition: background .15s ease; flex: 0 0 auto; }
  .ar-switch-thumb { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #FFF; box-shadow: 0 1px 2px rgba(16,24,40,.25); transition: transform .15s ease; }
  .ar-switch[aria-checked="true"] .ar-switch-track { background: var(--navy); }
  .ar-switch[aria-checked="true"] .ar-switch-thumb { transform: translateX(14px); }

  .ar-custom { display: flex; align-items: flex-end; gap: 10px; flex-wrap: wrap; padding: 10px 0 2px; border-top: 1px solid #EAECF0; }
  .ar-field { display: flex; flex-direction: column; gap: 5px; }
  .ar-field span { font-size: 12.5px; font-weight: 650; color: #344054; }
  .ar-field input {
    font-family: inherit; font-size: 14.5px; font-weight: 500; color: var(--ink, #111); font-variant-numeric: tabular-nums;
    border: 1px solid #D0D5DD; border-radius: 9px; padding: 7px 10px; background: #FFF;
    box-shadow: 0 1px 2px rgba(16,24,40,.05); transition: border-color .15s ease, box-shadow .15s ease;
  }
  .ar-field input:focus { outline: none; border-color: var(--navy); box-shadow: 0 0 0 3px rgba(28,58,94,.12); }
  .ar-field input.is-invalid { border-color: var(--red); box-shadow: 0 0 0 3px rgba(200,16,46,.1); }
  .ar-range-error { flex: 1 1 100%; font-size: 13px; color: #A50E26; font-weight: 600; }

  .ar-period { display: flex; align-items: center; gap: 8px 10px; flex-wrap: wrap; font-size: 13px; color: #344054; }
  .ar-period > svg { width: 15px; height: 15px; color: #667085; flex: 0 0 auto; }
  .ar-period b { color: #101828; font-weight: 700; }
  .ar-period-vs { color: #667085; }
  .ar-period-note { margin-left: auto; color: #667085; font-size: 12.5px; }

  /* headline figures (summary-card gradients, summaryCards.css) */
  .ar-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: clamp(10px, 1vw, 16px); }
  .ar-kpi {
    border-radius: 14px; padding: clamp(13px, 1.8vh, 18px) clamp(14px, 1.2vw, 18px); min-height: 132px;
    display: flex; flex-direction: column; gap: 6px; transition: opacity .15s ease;
  }
  .ar-kpi.is-updating { opacity: .7; }
  .ar-kpi-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
  .ar-kpi-stat-label { font-size: 13.5px; font-weight: 650; line-height: 1.3; }
  .ar-kpi-stat-icon { flex: 0 0 auto; width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; color: #FFF; }
  .ar-kpi-stat-icon svg { width: 18px; height: 18px; }
  .ar-kpi-stat-figure { font-size: clamp(28px, 2.3vw, 34px); font-weight: 800; letter-spacing: -.025em; line-height: 1.05; }
  .ar-kpi-stat-figure.is-nodata { font-size: 22px; opacity: .85; }
  .ar-kpi-skeleton { display: block; width: 60%; height: 34px; border-radius: 8px; background: rgba(255,255,255,.22); }
  .ar-kpi-foot { margin-top: auto; display: flex; align-items: center; gap: 7px; flex-wrap: wrap; min-height: 26px; position: relative; }
  .ar-kpi-stat-note { font-size: 12.5px; }
  .ar-delta {
    display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px;
    background: rgba(255,255,255,.2); box-shadow: inset 0 0 0 1px rgba(255,255,255,.3);
    font-size: 12.5px; font-weight: 750; color: #FFF; font-variant-numeric: tabular-nums; white-space: nowrap;
  }
  .ar-delta span[aria-hidden] { font-size: 9px; }
  .ar-delta.is-muted { font-weight: 600; }
  .ar-kpi-mid { display: flex; align-items: flex-end; justify-content: space-between; gap: 10px; }
  .ar-kpi-spark { flex: 0 1 auto; min-width: 0; opacity: .95; }

  /* section cards */
  .ar-card {
    background: var(--card-bg, #FFF); border: 1px solid #E4E7EC; border-radius: 14px;
    box-shadow: 0 1px 3px rgba(16,24,40,.06), 0 1px 2px rgba(16,24,40,.04);
  }
  .ar-card-head {
    display: flex; align-items: center; justify-content: space-between; gap: 10px 16px; flex-wrap: wrap;
    padding: clamp(12px, 1.7vh, 16px) clamp(14px, 1.4vw, 22px); border-bottom: 1px solid #EAECF0;
  }
  .ar-card-heading { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .ar-icon {
    flex: 0 0 auto; width: 40px; height: 40px; border-radius: 11px; display: grid; place-items: center;
    background: linear-gradient(135deg, #E8EDF3, #DCE4EE); color: var(--navy);
  }
  .ar-icon svg { width: 19px; height: 19px; }
  .ar-card-title { margin: 0; font-size: 17px; font-weight: 800; letter-spacing: -.015em; color: #101828; }
  .ar-sub { font-size: 13px; color: #667085; margin-top: 2px; line-height: 1.4; }
  .ar-card-actions { display: flex; align-items: center; gap: 10px; margin-left: auto; }
  .ar-card-body {
    display: flex; flex-direction: column; gap: clamp(12px, 1.6vh, 16px);
    padding: clamp(14px, 1.9vh, 20px) clamp(14px, 1.4vw, 22px); transition: opacity .15s ease;
  }
  .ar-card-body.is-updating { opacity: .55; }
  .ar-updating { display: inline-flex; align-items: center; gap: 7px; font-size: 12.5px; color: #667085; font-weight: 600; }
  .ar-spinner { width: 12px; height: 12px; border-radius: 50%; border: 2px solid #D0D5DD; border-top-color: var(--navy); animation: ar-spin .8s linear infinite; }
  @keyframes ar-spin { to { transform: rotate(360deg); } }
  .ar-csv-error { font-size: 12.5px; color: #A50E26; font-weight: 600; }

  .ar-row-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: clamp(12px, 1.2vw, 16px); }
  .ar-row-1 { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
  /* a wide table beside a narrower chart */
  .ar-row-2--wide-first { grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); }
  .ar-subhead {
    margin: 6px 0 -2px; font-size: 12px; font-weight: 750; letter-spacing: .06em; text-transform: uppercase; color: #667085;
    display: flex; align-items: center; gap: 10px;
  }
  .ar-subhead::after { content: ""; flex: 1 1 auto; height: 1px; background: #EAECF0; }
  .ar-inline-stats { display: flex; flex-wrap: wrap; gap: 6px 22px; font-size: 13px; color: #475467; }
  .ar-inline-stats b { font-size: 18px; font-weight: 800; color: #101828; margin-right: 4px; font-variant-numeric: tabular-nums; }
  .ar-muted { color: #98A2B3; }
  .ar-note { margin: 0; font-size: 13px; }

  /* small figures inside a section */
  .ar-minis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: clamp(10px, 1vw, 14px); }
  .ar-minis--3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .ar-mini {
    position: relative; border: 1px solid #EAECF0; border-radius: 12px; background: #FCFCFD;
    padding: 11px 14px 12px 16px; overflow: hidden;
  }
  .ar-mini::before { content: ""; position: absolute; left: 0; top: 12px; bottom: 12px; width: 3px; border-radius: 0 3px 3px 0; background: var(--navy); }
  .ar-mini.is-red::before { background: var(--red); }
  .ar-mini.is-green::before { background: var(--green); }
  .ar-mini.is-amber::before { background: var(--amber); }
  .ar-mini.is-blue::before { background: #2F6DB5; }
  .ar-mini-label { font-size: 12.5px; font-weight: 650; color: #475467; }
  .ar-mini-value { margin-top: 3px; font-size: 24px; font-weight: 800; letter-spacing: -.02em; color: #101828; line-height: 1.15; }
  .ar-mini-value.is-muted { color: #98A2B3; font-size: 18px; }
  .ar-mini-note { margin-top: 2px; font-size: 12px; color: #667085; line-height: 1.35; }

  /* loading, error, empty */
  .ar-sk { border-radius: 12px; background: linear-gradient(90deg, #F2F4F7 25%, #E9ECF1 50%, #F2F4F7 75%); background-size: 200% 100%; animation: ar-shimmer 1.2s ease-in-out infinite; }
  .ar-skeleton { display: flex; flex-direction: column; gap: 14px; }
  @keyframes ar-shimmer { from { background-position: 100% 0; } to { background-position: -100% 0; } }
  @media (prefers-reduced-motion: reduce) { .ar-sk, .ar-spinner { animation: none; } }
  .ar-callout {
    display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 12px; border-radius: 9px;
    font-size: 13.5px; font-weight: 600; line-height: 1.45;
  }
  .ar-callout svg { flex: 0 0 auto; width: 17px; height: 17px; }
  .ar-callout span { flex: 1 1 200px; }
  .ar-callout--error { background: #FDF3F5; border: 1px solid #F5C9D1; color: #A50E26; }
  .ar-empty { display: flex; flex-direction: column; align-items: center; gap: 4px; text-align: center; padding: clamp(18px, 3vh, 32px) 8px; }
  .ar-empty-icon { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; background: #F2F4F7; color: #667085; margin-bottom: 4px; }
  .ar-empty-icon svg { width: 20px; height: 20px; }
  .ar-empty-title { font-size: 14px; font-weight: 650; color: #344054; }
  .ar-empty-sub { font-size: 13px; color: #667085; }

  /* narrower screens */
  @media (max-width: 1180px) {
    .ar-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .ar-minis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 900px) {
    .ar-row-2 { grid-template-columns: minmax(0, 1fr); }
    .ar-period-note { margin-left: 0; flex: 1 1 100%; }
  }
  @media (max-width: 600px) {
    .ar-toolbar { position: static; }
    .ar-presets { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); width: 100%; }
    .ar-preset { justify-content: center; padding: 8px 6px; }
    .ar-period > svg { display: none; }
    .ar-toolbar-actions { width: 100%; justify-content: space-between; }
    .ar-card-actions { margin-left: 0; width: 100%; }
    .ar-card-actions .ar-btn { flex: 1 1 auto; }
    .ar-field { flex: 1 1 130px; }
    .ar-field input { width: 100%; }
    .ar-kpis { gap: 10px; }
    .ar-kpi { min-height: 118px; }
    .ar-kpi-spark { display: none; }
    .ar-minis, .ar-minis--3 { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
    .ar-icon { width: 36px; height: 36px; }
  }
  @media (max-width: 420px) {
    .ar-kpis { grid-template-columns: minmax(0, 1fr); }
  }

  /* Print / Save as PDF: this page alone, on A4. Every element around it is removed (not just hidden), and the boxes
     that hold it stop clipping or scrolling, so the whole report flows over as many pages as it needs. */
  @media print {
    @page { size: A4 portrait; margin: 12mm; }
    html, body { height: auto !important; overflow: visible !important; background: #FFF !important; }
    body *:has(.ar-root) {
      display: block !important; position: static !important; overflow: visible !important;
      height: auto !important; min-height: 0 !important; max-height: none !important;
      padding: 0 !important; margin: 0 !important; border: 0 !important; box-shadow: none !important; background: none !important;
      width: auto !important; max-width: none !important; transform: none !important;
    }
    body *:has(.ar-root) > *:not(:has(.ar-root)):not(.ar-root):not(style) { display: none !important; }
    .ar-root { display: block !important; overflow: visible !important; padding: 0 !important; }
    .ar-root > * + * { margin-top: 5mm; }
    .ar-print-head { display: block; border-bottom: 2px solid var(--navy); padding-bottom: 3mm; }
    .ar-print-brand { font-size: 11px; font-weight: 700; color: var(--red); letter-spacing: .06em; text-transform: uppercase; }
    .ar-print-title { font-size: 20px; font-weight: 800; color: #101828; margin-top: 1mm; }
    .ar-print-meta { font-size: 11px; color: #475467; margin-top: 1mm; }
    .ar-toolbar, .ar-noprint, .rc-noprint { display: none !important; }
    .ar-card, .rc-block, .ar-kpi { box-shadow: none !important; break-inside: avoid; }
    .ar-section { break-inside: auto; }
    .ar-kpis { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 3mm; }
    .ar-kpi { min-height: 0; }
    .ar-kpi-spark { display: none; }
    .ar-row-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .ar-minis { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    .ar-minis--3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .ar-root .rc-stock-scroll, .ar-root .rc-table-wrap { overflow: visible; }
    .ar-root .rc-stock-name { min-width: 0; position: static; }
    .ar-root .rc-stock-cell, .ar-root .rc-stock-total { min-width: 0; height: 38px; }
    .ar-root .rc-stock-cell .rc-stock-units, .ar-root .rc-stock-total { font-size: 13px; }
    .ar-root, .ar-root * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
`;

/* The page's look, with useSection, Kpi, MiniStat, Skeleton, URGENCY_COLOUR and the icons above, is shared with the
   Hospital Portal's Reports page (Business Rule 38, pages/HospitalReports.jsx), so the two cannot drift apart. */
export { STYLES as REPORT_PAGE_STYLES };
