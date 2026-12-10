import React, { useCallback, useMemo, useState } from "react";
import { getHospitalRequestReport } from "../api/hospitalReports.js";
import {
  validateReportRange, formatRate, urgencyLabel, countNoun, shareOf, REPORT_PRESETS, rangeForPreset, presetForRange,
  previousRange, formatRangeShort, describeChange, describePointsChange,
} from "../lib/reports.js";
import { REPORT_COLOURS, requestOutcomeSegments, formatHours, bankShareParts } from "../lib/reportCharts.js";
import {
  ChartBlock, LegendItem, TrendChart, SegmentBar, GroupedColumns, MetricTable, ShareBar, DotLabel, REPORT_CHART_STYLES,
} from "../components/ReportCharts.jsx";
import {
  useSection, Kpi, MiniStat, Skeleton, URGENCY_COLOUR, REPORT_PAGE_STYLES,
  CalendarIcon, AlertIcon, PrinterIcon, DropIcon, ClipboardIcon, TruckIcon, CheckCircleIcon,
} from "./AdminReports.jsx";
import {
  isHospitalReportEmpty, requestTrendPoints, monthlyUnitRows, bloodGroupRows, unitsNotReceived, receivedSummary,
  decidedCount, fulfilmentNote, openNote, emergencyCount, busiestMonthText, suppliedTotal,
} from "../lib/hospitalReports.js";
import { formatFullDate } from "../lib/dates.js";

/* BloodLink — the Hospital Portal's Reports page (Business Rule 38), redesigned in December 2026 in the Admin Reports
   look: it reuses that page's toolbar, headline cards, section cards, styles and charts, so the two cannot drift apart.

   The report is about one cohort: the requests this hospital raised in the chosen period. Units received count every
   contribution to those requests, even one that arrived after the period ended; the toolbar says so under the dates.
   Top to bottom: the sticky toolbar (period shortcuts, a custom range, "Compare with previous period", Print); four
   headline figures with their change against the previous period of the same length; then Requests (what is open,
   the monthly trend, how they ended, by urgency) and Blood received (by blood group, who supplied it, by month).
   Read-only and aggregates only; every figure is counted by the database. */

const fmt = (n) => (n ?? 0).toLocaleString("en-GB");

export default function HospitalReports({ hospitalName = "Your hospital" }) {
  const [range, setRange] = useState(() => rangeForPreset("6m"));
  const [compare, setCompare] = useState(true);
  // The custom From / To fields hold a draft until Apply, so typing a year digit by digit fetches nothing.
  const [customOpen, setCustomOpen] = useState(false);
  const [draft, setDraft] = useState(range);
  const [rangeError, setRangeError] = useState(null);

  const prevRange = useMemo(() => previousRange(range), [range]);
  const activePreset = customOpen ? "custom" : presetForRange(range);

  // One report holds every figure; the previous period's copy is fetched only while comparing.
  const loadReport = useCallback(() => getHospitalRequestReport(range), [range]);
  const loadPrevious = useCallback(() => (compare ? getHospitalRequestReport(prevRange) : Promise.resolve(null)), [compare, prevRange]);
  const [report, reloadReport] = useSection(loadReport);
  const [previous] = useSection(loadPrevious);

  // The comparison figures, only once they belong to the current period.
  const prev = compare && previous.status === "ready" ? previous.data : null;
  const data = report.data;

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

  return (
    <div className="ar-root">
      <style>{REPORT_PAGE_STYLES}{REPORT_CHART_STYLES}</style>

      {/* ---------- printed header (paper only) ---------- */}
      <div className="ar-print-head">
        <div className="ar-print-brand">BloodLink · Request report</div>
        <div className="ar-print-title">{hospitalName}</div>
        <div className="ar-print-meta">
          Requests raised {formatRangeShort(range)}{compare ? ` · compared with ${formatRangeShort(prevRange)}` : ""} · Units received include any that arrived later · Printed {formatFullDate(new Date().toISOString().slice(0, 10))} · Dates in UTC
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
            Requests raised <b>{formatRangeShort(range)}</b>
            {compare && <> <span className="ar-period-vs">compared with</span> {formatRangeShort(prevRange)}</>}
          </span>
          <span className="ar-period-note">Units received include any that arrived after these dates · UTC</span>
        </div>
      </div>

      {/* ---------- headline figures ---------- */}
      <section className="ar-kpis" aria-label="Headline figures for the period">
        <Kpi
          tone="wine" icon={<ClipboardIcon />} label="Requests raised" state={report}
          value={data && fmt(data.totalRequests)}
          change={data && prev && describeChange(data.totalRequests, prev.totalRequests)}
          compare={compare} prevRange={prevRange}
          spark={data?.byMonth.map((m) => m.requestCount)}
        />
        <Kpi
          tone="navy" icon={<TruckIcon />} label="Units received" state={report}
          value={data && fmt(data.unitsReceived)}
          change={data && prev && describeChange(data.unitsReceived, prev.unitsReceived)}
          compare={compare} prevRange={prevRange}
        />
        <Kpi
          tone="green" icon={<CheckCircleIcon />} label="Fulfilment rate" state={report}
          value={data && formatRate(data.fulfilmentRate)}
          noData={data?.fulfilmentRate == null}
          change={data && prev && describePointsChange(data.fulfilmentRate, prev.fulfilmentRate)}
          compare={compare} prevRange={prevRange}
          emptyChange={data && prev && "Nothing to compare"}
        />
        <Kpi
          tone="red" icon={<ClockIcon />} label="Typical time to fill" state={report}
          value={data && formatHours(data.medianHoursToFill)}
          noData={data?.medianHoursToFill == null}
          change={data && prev && describeChange(data.medianHoursToFill, prev.medianHoursToFill)}
          compare={compare} prevRange={prevRange}
          emptyChange={data && prev && "Nothing to compare"}
        />
      </section>

      {/* ---------- requests ---------- */}
      <ReportSection
        id="requests" title="Requests" icon={<ClipboardIcon />} state={report} onRetry={reloadReport}
        sub={`Every request ${hospitalName} raised, ${formatRangeShort(range)}`}
        emptyText="No requests were raised in this period."
      >
        {(d) => <RequestsBody data={d} previous={prev} />}
      </ReportSection>

      {/* ---------- blood received ---------- */}
      <ReportSection
        id="received" title="Blood received" icon={<DropIcon />} state={report} onRetry={reloadReport}
        sub="Units asked for and received for those requests, from every blood bank"
        emptyText="No requests were raised in this period."
      >
        {(d) => <ReceivedBody data={d} />}
      </ReportSection>
    </div>
  );
}

/**
 * One section card in the Admin Reports style: a header, then its loading, error, empty or content state. A new
 * period keeps the last figures on screen, dimmed, until the new ones arrive. (No CSV: the hospital report has none.)
 */
function ReportSection({ id, title, sub, icon, state, onRetry, emptyText, children }) {
  const loading = state.status === "loading";
  const shown = state.data;
  return (
    <section className="ar-card ar-section" aria-labelledby={`hrp-${id}`} aria-busy={loading}>
      <div className="ar-card-head">
        <div className="ar-card-heading">
          <span className="ar-icon" aria-hidden="true">{icon}</span>
          <div>
            <h2 className="ar-card-title" id={`hrp-${id}`}>{title}</h2>
            <div className="ar-sub">{sub}</div>
          </div>
        </div>
        {loading && shown && (
          <div className="ar-card-actions ar-noprint">
            <span className="ar-updating" role="status"><span className="ar-spinner" aria-hidden="true" />Updating…</span>
          </div>
        )}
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
        {shown && isHospitalReportEmpty(shown) && (
          <div className="ar-empty">
            <span className="ar-empty-icon" aria-hidden="true">{icon}</span>
            <span className="ar-empty-title">{emptyText}</span>
            <span className="ar-empty-sub">Choose a longer period above.</span>
          </div>
        )}
        {shown && !isHospitalReportEmpty(shown) && children(shown)}
      </div>
    </section>
  );
}

/** Requests: what is still open, the monthly trend (against the previous period), how they ended, and by urgency. */
function RequestsBody({ data, previous }) {
  const points = requestTrendPoints(data);
  const prevPoints = previous ? requestTrendPoints(previous) : null;
  const comparing = prevPoints != null && prevPoints.length > 1 && points.length > 1;
  const outcomes = requestOutcomeSegments(data.byStatus);
  const emergency = data.byUrgency?.find((u) => u.urgency === "EMERGENCY");
  const fulfilled = data.byStatus.find((s) => s.label === "FULFILLED")?.count ?? 0;
  return (
    <>
      <div className="ar-minis">
        <MiniStat value={fmt(data.openRequests)} label="Still open" tone="amber" note={openNote(data)} />
        <MiniStat value={fmt(fulfilled)} label="Fully supplied" tone="green" note={fulfilmentNote(data)} />
        <MiniStat value={fmt(decidedCount(data) - fulfilled)} label="Declined by every bank" tone="red" note="Closed without any units" />
        <MiniStat
          value={formatHours(emergency?.medianHoursToFill)} muted={emergency?.medianHoursToFill == null}
          label="Emergencies filled in" tone="blue"
          note={emergency?.raised ? `Typical time, ${emergencyCount(emergency.raised)} raised` : "No emergencies raised"}
        />
      </div>

      <ChartBlock
        title="Requests raised per month"
        sub={busiestMonthText(data)}
        legend={comparing ? (
          <>
            <LegendItem line colour={REPORT_COLOURS.navy} label="This period" />
            <LegendItem line colour={REPORT_COLOURS.previous} label="Previous period, month for month" />
          </>
        ) : null}
        table={{
          columns: [
            { key: "label", label: "Month" }, { key: "count", label: "Requests", numeric: true },
            ...(comparing ? [{ key: "prevLabel", label: "Previous period" }, { key: "prevCount", label: "Requests", numeric: true }] : []),
          ],
          rows: points.map((p, i) => ({
            label: p.label, count: p.count,
            ...(comparing ? { prevLabel: prevPoints[i]?.label ?? "—", prevCount: prevPoints[i]?.count ?? "—" } : {}),
          })),
        }}
      >
        <TrendChart
          points={points} previous={comparing ? prevPoints : null} colour={REPORT_COLOURS.navy}
          noun="request" label="Requests raised per month"
        />
      </ChartBlock>

      <div className="ar-row-2">
        <ChartBlock
          title="How your requests ended"
          sub="Open requests are pending or partly filled; cancelled ones were withdrawn by your staff"
          table={{
            columns: [{ key: "label", label: "Outcome" }, { key: "count", label: "Requests", numeric: true }],
            rows: outcomes.map((o) => ({ label: o.label, count: o.value })),
          }}
        >
          <SegmentBar parts={outcomes} noun="request" label="How your requests ended" />
        </ChartBlock>
        <ChartBlock title="By urgency" sub="How urgent each request was, and how each was answered">
          <MetricTable
            label="Requests by urgency"
            rows={(data.byUrgency ?? []).map((u) => ({ ...u, key: u.urgency }))}
            columns={[
              { key: "urgency", label: "Urgency", render: (u) => <DotLabel colour={URGENCY_COLOUR[u.urgency]}>{urgencyLabel(u.urgency)}</DotLabel> },
              { key: "raised", label: "Requests", numeric: true },
              {
                key: "rate", label: "Fulfilled", numeric: true,
                render: (u) => <ShareBar fraction={u.fulfilmentRate} text={u.fulfilmentRate == null ? "—" : `${Math.round(u.fulfilmentRate * 100)}%`} />,
              },
              {
                key: "time", label: "Typical time to fill", numeric: true,
                render: (u) => <span className={u.medianHoursToFill == null ? "ar-muted" : ""}>{formatHours(u.medianHoursToFill)}</span>,
              },
            ]}
          />
        </ChartBlock>
      </div>
    </>
  );
}

/** Blood received: units asked for against received, by blood group and by month of raising, and who supplied them. */
function ReceivedBody({ data }) {
  const groups = bloodGroupRows(data);
  const shares = bankShareParts(data.unitsByBank);
  const supplied = suppliedTotal(data);
  const suppliers = (data.unitsByBank ?? []).filter((b) => b.count > 0).length;
  const monthRows = monthlyUnitRows(data);
  const series = [
    { key: "asked", label: "Requested", colour: REPORT_COLOURS.navy },
    { key: "got", label: "Received", colour: REPORT_COLOURS.green },
  ];
  const legend = (
    <>
      <LegendItem colour={REPORT_COLOURS.navy} label="Requested" />
      <LegendItem colour={REPORT_COLOURS.green} label="Received, from every bank" />
    </>
  );
  return (
    <>
      <div className="ar-minis">
        <MiniStat value={fmt(data.unitsRequested)} label="Units requested" tone="navy" note={`Across ${countNoun(data.totalRequests, "request")}`} />
        <MiniStat value={fmt(data.unitsReceived)} label="Units received" tone="green" note={receivedSummary(data)} />
        <MiniStat
          value={fmt(unitsNotReceived(data))} label="Not received" tone="red"
          note={data.openRequests ? "Includes units still awaited on open requests" : "Declined or cancelled before supply"}
        />
        <MiniStat
          value={fmt(suppliers)} label={suppliers === 1 ? "Blood bank supplied you" : "Blood banks supplied you"} tone="blue"
          note={suppliers ? `Of ${countNoun(data.unitsByBank.length, "bank")} in Makeni` : "No units received yet"}
        />
      </div>

      <div className="ar-row-2 ar-row-2--wide-first">
        <ChartBlock
          title="Requested and received, by blood group"
          sub={`${receivedSummary(data)} · the group each request asked for`}
          legend={legend}
          table={{
            columns: [
              { key: "label", label: "Blood group" }, { key: "asked", label: "Requested", numeric: true },
              { key: "got", label: "Received", numeric: true }, { key: "short", label: "Still short", numeric: true },
              { key: "cover", label: "Received share", numeric: true },
            ],
            rows: groups.map((g) => ({ label: g.bloodType, asked: g.requested, got: g.received, short: g.short, cover: g.cover })),
          }}
        >
          <GroupedColumns
            rows={groups.map((g) => ({ key: g.bloodType, label: g.bloodType, values: [g.requested, g.received] }))}
            series={series} label="Units requested and received by blood group"
          />
        </ChartBlock>
        <ChartBlock
          title="Who supplied you"
          sub={supplied ? `Of the ${countNoun(supplied, "unit")} these requests received` : "Units these requests received, by blood bank"}
          table={{
            columns: [{ key: "label", label: "Blood bank" }, { key: "count", label: "Units", numeric: true }, { key: "share", label: "Share", numeric: true }],
            rows: shares.map((p) => ({ label: p.label, count: p.value, share: shareOf(p.value, supplied) })),
          }}
        >
          {supplied > 0
            ? <SegmentBar parts={shares} noun="unit" label="Units received by blood bank" />
            : <p className="ar-muted ar-note">No units have been received for these requests yet.</p>}
        </ChartBlock>
      </div>

      <ChartBlock
        title="Requested and received, by month raised"
        sub="Units received are counted against the month their request was raised"
        legend={legend}
        table={{
          columns: [
            { key: "label", label: "Month raised" }, { key: "asked", label: "Requested", numeric: true },
            { key: "got", label: "Received", numeric: true },
          ],
          rows: monthRows.map((r) => ({ label: r.label, asked: r.values[0], got: r.values[1] })),
        }}
      >
        <GroupedColumns rows={monthRows} monthly series={series} label="Units requested and received by month raised" />
      </ChartBlock>
    </>
  );
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
    </svg>
  );
}
