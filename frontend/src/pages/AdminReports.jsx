import React, { useCallback, useEffect, useState } from "react";
import {
  getStockReport, getRequestReport, getDonationReport, getDonorReport, downloadReportCsv,
} from "../api/admin.js";
import { getBankStockReport, getBankRequestReport, getBankDonationReport, getBankDonorReport, downloadBankReportCsv } from "../api/bankReports.js";
import {
  defaultReportRange, validateReportRange, describeRange, formatRate, barPercent, maxCount,
  describeStockStatus, requestStatusLabel, urgencyLabel, isReportEmpty, countNoun, shareOf,
} from "../lib/reports.js";

/* BloodLink — Admin Console › Reports (Business Rule 23): read-only citywide Stock, Requests, Donations and Donors,
   each with a CSV; figures counted by the database, aggregates only, each section loading on its own. */

const ICON = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };

/**
 * Loads one section with its own { status, data, error }; reload re-runs it, and responses from superseded
 * requests are dropped.
 */
function useSection(load) {
  const [state, setState] = useState({ status: "loading", data: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState((previous) => ({ ...previous, status: "loading", error: null }));
    load()
      .then((data) => { if (!cancelled) setState({ status: "ready", data, error: null }); })
      .catch((err) => { if (!cancelled) setState({ status: "error", data: null, error: err.message }); });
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
  // `range` is what the dated sections show; `draft` is what the inputs hold until
  // Apply, so typing a year digit by digit never fires a request per keystroke.
  const [range, setRange] = useState(() => defaultReportRange());
  const [draft, setDraft] = useState(range);
  const [rangeError, setRangeError] = useState(null);

  const loadStock = useCallback(() => bankScoped ? getBankStockReport(bankId) : getStockReport(), [bankScoped, bankId]);
  const loadDonors = useCallback(() => bankScoped ? getBankDonorReport(bankId) : getDonorReport(), [bankScoped, bankId]);
  const loadRequests = useCallback(() => bankScoped ? getBankRequestReport(bankId, range) : getRequestReport(range), [bankScoped, bankId, range]);
  const loadDonations = useCallback(() => bankScoped ? getBankDonationReport(bankId, range) : getDonationReport(range), [bankScoped, bankId, range]);

  const [stock, reloadStock] = useSection(loadStock);
  const [requests, reloadRequests] = useSection(loadRequests);
  const [donations, reloadDonations] = useSection(loadDonations);
  const [donors, reloadDonors] = useSection(loadDonors);

  function applyRange(event) {
    event.preventDefault();
    const problem = validateReportRange(draft);
    setRangeError(problem);
    if (!problem && (draft.from !== range.from || draft.to !== range.to)) setRange(draft);
  }

  function resetRange() {
    const fresh = defaultReportRange();
    setDraft(fresh);
    setRangeError(null);
    setRange(fresh);
  }


  return (
    <div className="ar-scroll">
      <style>{STYLES}</style>

      {/* ---------- reporting period ---------- */}
      <form className="ar-card ar-toolbar" onSubmit={applyRange} noValidate>
        <div className="ar-toolbar-main">
          <div className="ar-card-heading">
            <span className="ar-icon" aria-hidden="true"><CalendarIcon /></span>
            <div>
              <div className="ar-card-title">Reporting period</div>
              <div className="ar-sub">{describeRange(range)}</div>
            </div>
          </div>
          <div className="ar-toolbar-fields">
            <label className="ar-field">
              <span>From</span>
              <input
                type="date" value={draft.from} max={draft.to || undefined}
                className={rangeError?.field === "from" ? "is-invalid" : ""}
                onChange={(e) => setDraft({ ...draft, from: e.target.value })}
                aria-invalid={rangeError?.field === "from"}
              />
            </label>
            <label className="ar-field">
              <span>To</span>
              <input
                type="date" value={draft.to} min={draft.from || undefined}
                className={rangeError?.field === "to" ? "is-invalid" : ""}
                onChange={(e) => setDraft({ ...draft, to: e.target.value })}
                aria-invalid={rangeError?.field === "to"}
              />
            </label>
            <button type="submit" className="ar-btn ar-btn--primary">Apply</button>
            <button type="button" className="ar-btn" onClick={resetRange}>Last 6 months</button>
          </div>
        </div>
        {rangeError && <div className="ar-range-error" role="alert">{rangeError.message}</div>}
        <div className="ar-toolbar-note">
          <InfoIcon />
          <span>
            The dates apply to request counts, contributed units and <strong>Donations</strong>. Stock and Donors
            always show today. Dates are in UTC (Sierra Leone time).
          </span>
        </div>
      </form>

      <Section
        section="stock" title="Stock overview" icon={<DropIcon />}
        sub={bankScoped ? "This blood bank, as of today" : "All blood banks, as of today"}
        state={stock} onRetry={reloadStock} emptyText="No blood banks yet." bankId={bankId}
      >
        {(data) => <StockBody data={data} bankScoped={bankScoped} />}
      </Section>

      <Section
        section="requests" title="Hospital requests" icon={<ClipboardIcon />} range={range} bankId={bankId}
        sub={`${bankScoped ? "Involving this blood bank, requests raised / units contributed" : "Requests raised / units contributed"} between ${describeRange(range)}`}
        state={requests} onRetry={reloadRequests} emptyText="No data for this period."
      >
        {(data) => <RequestsBody data={data} bankScoped={bankScoped} />}
      </Section>

      <Section
        section="donations" title="Donations" icon={<HeartIcon />} range={range} bankId={bankId}
        sub={`${bankScoped ? "Recorded at this blood bank between" : "Recorded between"} ${describeRange(range)}`}
        state={donations} onRetry={reloadDonations} emptyText="No data for this period."
      >
        {(data) => <DonationsBody data={data} bankScoped={bankScoped} />}
      </Section>

      <Section
        section="donors" title="Donors" icon={<PeopleIcon />}
        sub={bankScoped ? "Donors who have donated here and who can donate today — counts only" : "Registered donors and who can donate today — counts only, no personal details"}
        state={donors} onRetry={reloadDonors} emptyText="No donors registered yet." bankId={bankId}
      >
        {(data) => <DonorsBody data={data} />}
      </Section>
    </div>
  );
}

/**
 * One report section: a header band (icon, title, what it covers, Download CSV for the same range), then its
 * loading, error, empty or content state. A reload after the first (a new range) keeps the last figures on screen,
 * dimmed, rather than collapsing the section to placeholders, so the page does not jump.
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
  // What to draw: this load's figures, or, while a new range loads, the previous ones.
  const shown = state.status === "ready" || (loading && state.data) ? state.data : null;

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
        <div className="ar-card-actions">
          {loading && shown && <span className="ar-updating" role="status">Updating…</span>}
          {downloadError && <span className="ar-csv-error" role="alert">{downloadError}</span>}
          <button type="button" className="ar-btn" onClick={download} disabled={downloading || loading}>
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
            <button type="button" className="ar-btn" onClick={onRetry}>Try again</button>
          </div>
        )}
        {shown && isReportEmpty(section, shown) && (
          <div className="ar-empty">
            <span className="ar-empty-icon" aria-hidden="true">{icon}</span>
            <span className="ar-empty-title">{emptyText}</span>
            {range && <span className="ar-empty-sub">Try a longer reporting period above.</span>}
          </div>
        )}
        {shown && !isReportEmpty(section, shown) && children(shown)}
      </div>
    </section>
  );
}

/** Grey placeholders in the shape of a section, shown on its first load. */
function Skeleton() {
  return (
    <div className="ar-skeleton">
      <span className="ar-sr-only" role="status">Loading…</span>
      <div className="ar-figures" aria-hidden="true">
        <div className="ar-sk ar-sk-tile" /><div className="ar-sk ar-sk-tile" /><div className="ar-sk ar-sk-tile" />
      </div>
      <div className="ar-grid" aria-hidden="true">
        <div className="ar-sk ar-sk-block" /><div className="ar-sk ar-sk-block" />
      </div>
    </div>
  );
}

/** A headline number: its label (with a dot in the figure's colour) above, the value, then an optional note. */
function Figure({ value, label, note, tone = "", noData = false }) {
  return (
    <div className={`ar-figure${tone ? ` is-${tone}` : ""}`}>
      <div className="ar-figure-label">{label}</div>
      <div className={`ar-figure-value${noData ? " is-nodata" : ""}`}>{value}</div>
      {note && <div className="ar-figure-note">{note}</div>}
    </div>
  );
}

/** One titled block inside a section, a chart or a table, framed so the blocks of a section read as a set. */
function Block({ title, children }) {
  return (
    <div className="ar-block">
      <div className="ar-block-title">{title}</div>
      {children}
    </div>
  );
}

/** A ranked list of labelled horizontal bars, all scaled against the largest. `extra` adds a column after the
 *  value (the stock badge); `names` widens the label column for long labels such as bank names. */
function Bars({ rows, label = (r) => r.label, value = (r) => r.count, tone = () => "", extra, names = false }) {
  const max = rows.reduce((m, r) => Math.max(m, value(r)), 0);
  return (
    <div className={`ar-bars${names ? " ar-bars--names" : ""}${extra ? " ar-bars--extra" : ""}`}>
      {rows.map((row) => (
        <div className="ar-bar" key={label(row)}>
          <span className="ar-bar-label" title={label(row)}>{label(row)}</span>
          <div className="ar-bar-track">
            <div className={`ar-bar-fill${tone(row) ? ` is-${tone(row)}` : ""}`} style={{ width: `${barPercent(value(row), max)}%` }} />
          </div>
          <span className={`ar-bar-value${value(row) === 0 ? " ar-zero" : ""}`}>{value(row).toLocaleString("en-GB")}</span>
          {extra && <span className="ar-bar-extra">{extra(row)}</span>}
        </div>
      ))}
    </div>
  );
}

// ---------- section bodies ----------

function StockBody({ data, bankScoped = false }) {
  const criticalGroups = data.groups.filter((g) => g.status === "CRITICAL").length;
  return (
    <>
      <div className="ar-figures">
        <Figure value={data.totalUnits.toLocaleString("en-GB")} label="Total usable units" note={bankScoped ? "At this blood bank, across all groups" : "Every blood bank, every group"} />
        {/* pastExpiryUnits are expired units awaiting write-off: counted in no figure here (Business Rule 24). */}
        <Figure
          value={data.expiringSoonUnits.toLocaleString("en-GB")} tone="amber"
          label={`Expiring within ${data.expiringSoonWindowDays} days`}
          note={data.pastExpiryUnits > 0
            ? `Not counted: ${countNoun(data.pastExpiryUnits, "unit")} already expired, awaiting write-off`
            : "No expired units awaiting write-off"}
        />
        <Figure
          value={criticalGroups} tone={criticalGroups > 0 ? "red" : "green"}
          label={bankScoped ? "Critical groups" : "Critical groups citywide"} note={bankScoped ? "Under 15 usable units at this bank" : "Under 15 units across all banks"}
        />
      </div>

      <div className="ar-grid">
        <Block title={bankScoped ? "Units per blood group" : "Units per blood group, all banks"}>
          <Bars
            rows={data.groups} label={(g) => g.bloodType} value={(g) => g.units}
            tone={(g) => describeStockStatus(g.status).tone}
            extra={(g) => {
              const status = describeStockStatus(g.status);
              return <span className={`ar-badge is-${status.tone}`}>{status.label}</span>;
            }}
          />
        </Block>
        <Block title={bankScoped ? "This blood bank" : "Per blood bank"}>
          <div className="ar-table-scroll">
            <table className="ar-table">
              <thead>
                <tr>
                  <th>Blood bank</th>
                  <th className="ar-num">Total units</th>
                  <th className="ar-num">Critical groups</th>
                  <th className="ar-num">Low groups</th>
                </tr>
              </thead>
              <tbody>
                {data.banks.map((bank) => (
                  <tr key={bank.bankName}>
                    <td className="ar-table-name" title={bank.bankName}>{bank.bankName}</td>
                    <td className="ar-num">{bank.totalUnits.toLocaleString("en-GB")}</td>
                    <td className={`ar-num${bank.criticalGroups === 0 ? " ar-zero" : " ar-num--red"}`}>{bank.criticalGroups} of 8</td>
                    <td className={`ar-num${bank.lowGroups === 0 ? " ar-zero" : " ar-num--amber"}`}>{bank.lowGroups} of 8</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Block>
      </div>
    </>
  );
}

function RequestsBody({ data }) {
  const statusTone = { PENDING: "amber", PARTIALLY_FULFILLED: "", FULFILLED: "green", REJECTED: "red", CANCELLED: "grey" };
  const urgencyTone = { ROUTINE: "", URGENT: "amber", EMERGENCY: "red" };
  return (
    <>
      <div className="ar-figures">
        <Figure value={data.total.toLocaleString("en-GB")} label="Requests raised" />
        <Figure
          value={formatRate(data.fulfilmentRate)} noData={data.fulfilmentRate == null} tone="green"
          label="Fulfilment rate"
          note={data.decided === 0
            ? "None fulfilled or rejected yet in this period"
            : `Fulfilled out of ${countNoun(data.decided, "decided request")}`}
        />
        <Figure
          value={data.filledByMoreThanOneBank.toLocaleString("en-GB")}
          label="Filled by more than one bank" note="Received units from two or more blood banks"
        />
      </div>
      <div className="ar-grid">
        <Block title="By status">
          <Bars rows={data.byStatus} label={(r) => requestStatusLabel(r.label)} tone={(r) => statusTone[r.label]} />
        </Block>
        <Block title="By urgency">
          <Bars rows={data.byUrgency} label={(r) => urgencyLabel(r.label)} tone={(r) => urgencyTone[r.label]} />
        </Block>
        <Block title="Units contributed by blood group">
          <Bars rows={data.byBloodType} tone={() => "red"} />
        </Block>
      </div>
    </>
  );
}

function DonationsBody({ data, bankScoped = false }) {
  const monthMax = maxCount(data.byMonth);
  return (
    <>
      <div className="ar-figures">
        <Figure value={data.total.toLocaleString("en-GB")} label="Donations recorded" tone="red" />
      </div>
      <Block title="Per month (UTC)">
        {/* Scrolls sideways only if a long range gives more months than fit; the labels move with the columns. */}
        <div className="ar-months-wrap">
          <div className="ar-months">
            {data.byMonth.map((m) => (
              <div className="ar-month" key={m.month} title={`${m.label}: ${countNoun(m.count, "donation")}`}>
                <span className={`ar-month-count${m.count === 0 ? " ar-zero" : ""}`}>{m.count.toLocaleString("en-GB")}</span>
                <div className="ar-month-col" style={{ height: `${barPercent(m.count, monthMax)}%` }} />
              </div>
            ))}
          </div>
          <div className="ar-month-labels">
            {data.byMonth.map((m) => <span key={m.month}>{m.label}</span>)}
          </div>
        </div>
      </Block>
      <div className="ar-grid">
        <Block title={bankScoped ? "This blood bank" : "Per blood bank"}>
          <Bars rows={data.byBank} names />
        </Block>
        <Block title="Per blood group (as tested)">
          <Bars rows={data.byBloodType} tone={() => "red"} />
        </Block>
      </div>
    </>
  );
}

function DonorsBody({ data }) {
  return (
    <>
      <div className="ar-figures">
        <Figure value={data.total.toLocaleString("en-GB")} label="Registered donors" />
        <Figure
          value={data.eligible.toLocaleString("en-GB")} tone="green" label="Eligible to donate now"
          note={`${shareOf(data.eligible, data.total)} of donors`}
        />
        <Figure
          value={data.inRecovery.toLocaleString("en-GB")} tone="amber" label="In 90-day recovery"
          note={`${shareOf(data.inRecovery, data.total)} of donors`}
        />
      </div>
      <div className="ar-grid">
        <Block title="Eligible now vs in recovery">
          <div className="ar-split" role="img" aria-label={`${data.eligible} eligible, ${data.inRecovery} in recovery`}>
            <div className="is-green" style={{ width: `${barPercent(data.eligible, data.total)}%` }} />
            <div className="is-amber" style={{ width: `${barPercent(data.inRecovery, data.total)}%` }} />
          </div>
          <div className="ar-split-legend">
            <span><i className="is-green" />Eligible <b>{data.eligible.toLocaleString("en-GB")}</b> · {shareOf(data.eligible, data.total)}</span>
            <span><i className="is-amber" />In recovery <b>{data.inRecovery.toLocaleString("en-GB")}</b> · {shareOf(data.inRecovery, data.total)}</span>
          </div>
        </Block>
        <Block title="Donors by blood group">
          <Bars rows={data.byBloodType.filter((r) => r.label !== "Unknown" || r.count > 0)} tone={() => "red"} />
        </Block>
      </div>
    </>
  );
}

// ---------- icons ----------

function CalendarIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>); }
function InfoIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.5v.01" /></svg>); }
function AlertIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v6M12 16.5v.01" /></svg>); }
function DownloadIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>); }
function DropIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M12 3s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11z" /></svg>); }
function ClipboardIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3" /></svg>); }
function HeartIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg>); }
function PeopleIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8" /></svg>); }

// ---------- styles ----------

/* Self-contained (ar-*): the same page sits inside the Admin Console and the blood bank portal, which share the
   colour variables but not each other's styles. The look is the Admin Console tables' and Settings': quiet borders,
   header bands, soft tinted badges with a dot, tabular figures. */
const STYLES = `
  .ar-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: clamp(10px, 1.6vh, 18px); padding: 2px 4px 12px 2px; }
  .ar-scroll > * { flex: 0 0 auto; }
  .ar-sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

  /* cards: a header band, then the body */
  .ar-card {
    background: var(--card-bg, #FFF); border: 1px solid #E4E7EC; border-radius: 12px;
    box-shadow: 0 1px 3px rgba(16,24,40,.06), 0 1px 2px rgba(16,24,40,.04);
  }
  .ar-card-head {
    display: flex; align-items: center; justify-content: space-between; gap: 10px 16px; flex-wrap: wrap;
    padding: clamp(11px, 1.6vh, 16px) clamp(14px, 1.4vw, 22px); border-bottom: 1px solid #EAECF0;
  }
  .ar-card-heading { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .ar-icon {
    flex: 0 0 auto; width: 38px; height: 38px; border-radius: 10px; display: grid; place-items: center;
    background: #E8EDF3; color: var(--navy);
  }
  .ar-icon svg { width: 18px; height: 18px; }
  .ar-card-title { margin: 0; font-size: 16px; font-weight: 750; letter-spacing: -.01em; color: #101828; }
  .ar-sub { font-size: 13px; color: #667085; margin-top: 2px; line-height: 1.4; }
  .ar-card-actions { display: flex; align-items: center; gap: 10px; margin-left: auto; }
  .ar-card-body {
    display: flex; flex-direction: column; gap: clamp(10px, 1.5vh, 16px);
    padding: clamp(12px, 1.8vh, 18px) clamp(14px, 1.4vw, 22px); transition: opacity .15s ease;
  }
  .ar-card-body.is-updating { opacity: .55; }
  .ar-updating { font-size: 12.5px; color: #667085; font-weight: 600; }
  .ar-csv-error { font-size: 12.5px; color: #A50E26; font-weight: 600; }

  /* buttons */
  .ar-btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 7px; white-space: nowrap;
    background: #FFF; color: #344054; border: 1px solid #D0D5DD; border-radius: 8px; cursor: pointer;
    font-family: inherit; font-size: 13.5px; font-weight: 650; padding: 8px 14px;
    box-shadow: 0 1px 2px rgba(16,24,40,.05); transition: background .15s ease, border-color .15s ease;
  }
  .ar-btn svg { width: 15px; height: 15px; }
  .ar-btn:hover:not(:disabled) { background: #F9FAFB; border-color: #98A2B3; }
  .ar-btn:disabled { opacity: .5; cursor: not-allowed; box-shadow: none; }
  .ar-btn:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }
  .ar-btn--primary { background: var(--navy); border-color: var(--navy); color: #FFF; }
  .ar-btn--primary:hover:not(:disabled) { background: var(--navy-soft); border-color: var(--navy-soft); }

  /* reporting period */
  .ar-toolbar-main {
    display: flex; align-items: flex-end; justify-content: space-between; gap: 12px 20px; flex-wrap: wrap;
    padding: clamp(11px, 1.6vh, 16px) clamp(14px, 1.4vw, 22px);
  }
  .ar-toolbar-main .ar-card-heading { align-self: center; }
  .ar-toolbar-fields { display: flex; align-items: flex-end; gap: 10px; flex-wrap: wrap; }
  .ar-field { display: flex; flex-direction: column; gap: 5px; }
  .ar-field span { font-size: 12.5px; font-weight: 650; color: #344054; }
  .ar-field input {
    font-family: inherit; font-size: 15px; font-weight: 500; color: var(--ink); font-variant-numeric: tabular-nums;
    border: 1px solid #D0D5DD; border-radius: 8px; padding: 6px 10px; background: #FFF;
    box-shadow: 0 1px 2px rgba(16,24,40,.05); transition: border-color .15s ease, box-shadow .15s ease;
  }
  .ar-field input:focus { outline: none; border-color: var(--navy); box-shadow: 0 0 0 3px rgba(28,58,94,.12); }
  .ar-field input.is-invalid { border-color: var(--red); box-shadow: 0 0 0 3px rgba(200,16,46,.1); }
  .ar-range-error { margin: 0 clamp(14px, 1.4vw, 22px) 10px; font-size: 13px; color: #A50E26; font-weight: 600; }
  .ar-toolbar-note {
    display: flex; align-items: flex-start; gap: 8px; font-size: 12.5px; color: #475467; line-height: 1.45;
    padding: 9px clamp(14px, 1.4vw, 22px); border-top: 1px solid #EAECF0; background: #F9FAFB; border-radius: 0 0 12px 12px;
  }
  .ar-toolbar-note svg { flex: 0 0 auto; width: 15px; height: 15px; margin-top: 1px; color: #667085; }
  .ar-toolbar-note strong { color: #344054; }

  /* headline figures */
  .ar-figures { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: clamp(8px, .9vw, 14px); }
  .ar-figure { border: 1px solid #EAECF0; border-radius: 10px; padding: clamp(10px, 1.4vh, 14px) clamp(12px, 1.1vw, 16px); background: #FFF; }
  .ar-figure-label { display: flex; align-items: center; gap: 7px; font-size: 13px; font-weight: 600; color: #475467; }
  .ar-figure-label::before { content: ""; flex: 0 0 auto; width: 8px; height: 8px; border-radius: 50%; background: var(--navy); }
  .ar-figure.is-red .ar-figure-label::before { background: var(--red); }
  .ar-figure.is-green .ar-figure-label::before { background: var(--green); }
  .ar-figure.is-amber .ar-figure-label::before { background: var(--amber); }
  .ar-figure-value {
    margin-top: 4px; font-size: clamp(24px, 2vw, 30px); font-weight: 750; letter-spacing: -.02em; line-height: 1.15;
    color: #101828; font-variant-numeric: tabular-nums;
  }
  .ar-figure-value.is-nodata { color: #98A2B3; font-size: 20px; }
  .ar-figure-note { font-size: 12.5px; color: #667085; margin-top: 3px; line-height: 1.4; }

  /* framed blocks, side by side */
  .ar-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: clamp(10px, 1.1vw, 16px); }
  .ar-block { min-width: 0; border: 1px solid #EAECF0; border-radius: 10px; padding: clamp(11px, 1.5vh, 15px) clamp(12px, 1.1vw, 16px); }
  .ar-block-title { font-size: 13.5px; font-weight: 700; color: #344054; margin-bottom: clamp(8px, 1.1vh, 12px); }

  /* horizontal bars */
  .ar-bars { display: flex; flex-direction: column; gap: clamp(6px, .9vh, 9px); }
  .ar-bar { display: grid; grid-template-columns: minmax(64px, 28%) 1fr 3.2em; align-items: center; gap: 10px; font-size: 13.5px; }
  .ar-bars--extra .ar-bar { grid-template-columns: minmax(44px, 18%) 1fr 3.2em 88px; }
  /* Bank names are long ("Makeni Regional Blood Bank"): each sits on its own line above its bar, so it is read whole
     at any width rather than cut short. */
  .ar-bars--names { gap: clamp(9px, 1.3vh, 13px); }
  .ar-bars--names .ar-bar { grid-template-columns: 1fr 3.2em; grid-template-areas: "label label" "track value"; row-gap: 5px; }
  .ar-bars--names .ar-bar-label { grid-area: label; white-space: normal; }
  .ar-bars--names .ar-bar-track { grid-area: track; }
  .ar-bars--names .ar-bar-value { grid-area: value; }
  .ar-bar-label { font-weight: 600; color: #344054; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ar-bar-track { height: 8px; background: #F2F4F7; border-radius: 999px; overflow: hidden; }
  .ar-bar-fill { height: 100%; background: var(--navy); border-radius: 999px; min-width: 0; }
  .ar-bar-fill.is-critical, .ar-bar-fill.is-red { background: var(--red); }
  .ar-bar-fill.is-low, .ar-bar-fill.is-amber { background: var(--amber); }
  .ar-bar-fill.is-sufficient, .ar-bar-fill.is-green { background: var(--green); }
  .ar-bar-fill.is-grey { background: #98A2B3; }
  .ar-bar-value { font-weight: 650; color: #101828; text-align: right; font-variant-numeric: tabular-nums; }
  .ar-bar-extra { display: flex; justify-content: flex-start; }
  .ar-zero { color: #98A2B3 !important; font-weight: 500 !important; }

  /* stock status: soft badges with a dot, as everywhere else */
  .ar-badge {
    display: inline-flex; align-items: center; gap: 5px; padding: 1px 8px; border-radius: 20px;
    font-size: 12px; font-weight: 650; white-space: nowrap; background: #F2F4F7; color: #475467;
  }
  .ar-badge::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .ar-badge.is-critical { background: #FDECEE; color: #A50E26; }
  .ar-badge.is-low { background: #FBF1E3; color: #8A5410; }
  .ar-badge.is-sufficient { background: #E9F6EE; color: #17663A; }

  /* per-bank table, framed like the Admin Console's */
  .ar-table-scroll { overflow-x: auto; border: 1px solid #EAECF0; border-radius: 8px; }
  .ar-table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  .ar-table th {
    text-align: left; font-size: 11.5px; font-weight: 650; text-transform: uppercase; letter-spacing: .04em;
    color: #475467; background: #F8F9FB; padding: 8px 12px; border-bottom: 1px solid #EAECF0; vertical-align: bottom;
  }
  /* The bank's name takes what the figures leave; headings wrap onto two lines rather than push the table wider. */
  .ar-table td.ar-table-name { white-space: normal; }
  .ar-table td { font-size: 13.5px; color: #344054; padding: 10px 12px; border-bottom: 1px solid #EAECF0; white-space: nowrap; }
  .ar-table tr:last-child td { border-bottom: 0; }
  .ar-table td.ar-table-name { font-weight: 650; color: #101828; }
  .ar-table .ar-num { text-align: right; }
  .ar-num--red { color: #A50E26 !important; font-weight: 650; }
  .ar-num--amber { color: #8A5410 !important; font-weight: 650; }

  /* donations per month */
  .ar-months-wrap { overflow-x: auto; }
  .ar-months {
    display: flex; align-items: flex-end; gap: clamp(6px, .8vw, 14px); height: clamp(130px, 21vh, 190px);
    padding-top: 18px; border-bottom: 1px solid #D0D5DD;
  }
  .ar-month { flex: 1 1 0; min-width: 40px; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 5px; }
  .ar-month-count { font-size: 12.5px; font-weight: 650; color: #344054; font-variant-numeric: tabular-nums; }
  .ar-month-col { width: min(56%, 44px); background: var(--red); border-radius: 6px 6px 0 0; transition: filter .15s ease; }
  .ar-month:hover .ar-month-col { filter: brightness(1.12); }
  .ar-month-labels { display: flex; gap: clamp(6px, .8vw, 14px); margin-top: 6px; }
  /* "Jul 2026" goes onto two lines ("Jul" over "2026") where a column is too narrow for it, never over its neighbour. */
  .ar-month-labels span { flex: 1 1 0; min-width: 40px; text-align: center; font-size: 12px; line-height: 1.3; color: #667085; font-weight: 600; }

  /* eligible / recovery split */
  .ar-split { display: flex; gap: 2px; height: 10px; border-radius: 999px; overflow: hidden; background: #F2F4F7; }
  .ar-split > div { height: 100%; }
  .ar-split .is-green, .ar-split-legend i.is-green { background: var(--green); }
  .ar-split .is-amber, .ar-split-legend i.is-amber { background: var(--amber); }
  .ar-split-legend { display: flex; flex-wrap: wrap; gap: 6px 18px; margin-top: 10px; font-size: 13px; color: #475467; }
  .ar-split-legend span { display: inline-flex; align-items: center; gap: 6px; }
  .ar-split-legend i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; }
  .ar-split-legend b { color: #101828; font-weight: 650; font-variant-numeric: tabular-nums; }

  /* loading, error, empty */
  .ar-sk { border-radius: 10px; background: linear-gradient(90deg, #F2F4F7 25%, #E9ECF1 50%, #F2F4F7 75%); background-size: 200% 100%; animation: ar-shimmer 1.2s ease-in-out infinite; }
  .ar-sk-tile { height: 86px; }
  .ar-sk-block { height: 150px; }
  .ar-skeleton { display: flex; flex-direction: column; gap: clamp(10px, 1.5vh, 16px); }
  @keyframes ar-shimmer { from { background-position: 100% 0; } to { background-position: -100% 0; } }
  @media (prefers-reduced-motion: reduce) { .ar-sk { animation: none; } }
  .ar-callout {
    display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 12px; border-radius: 8px;
    font-size: 13.5px; font-weight: 600; line-height: 1.45;
  }
  .ar-callout svg { flex: 0 0 auto; width: 17px; height: 17px; }
  .ar-callout span { flex: 1 1 200px; }
  .ar-callout--error { background: #FDF3F5; border: 1px solid #F5C9D1; color: #A50E26; }
  .ar-empty { display: flex; flex-direction: column; align-items: center; gap: 4px; text-align: center; padding: clamp(14px, 2.6vh, 28px) 8px; }
  .ar-empty-icon { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; background: #F2F4F7; color: #667085; margin-bottom: 4px; }
  .ar-empty-icon svg { width: 18px; height: 18px; }
  .ar-empty-title { font-size: 14px; font-weight: 650; color: #344054; }
  .ar-empty-sub { font-size: 13px; color: #667085; }

  /* phones: the CSV button under the heading, the period fields full width */
  @media (max-width: 600px) {
    .ar-card-actions { margin-left: 0; width: 100%; }
    .ar-card-actions .ar-btn { flex: 1 1 auto; }
    .ar-toolbar-fields { width: 100%; }
    .ar-field { flex: 1 1 130px; }
    .ar-field input { width: 100%; }
    .ar-toolbar-fields .ar-btn { flex: 1 1 auto; }
    .ar-icon { width: 34px; height: 34px; }
    .ar-bars--extra .ar-bar { grid-template-columns: 40px 1fr 3em 84px; gap: 8px; }
  }
`;
