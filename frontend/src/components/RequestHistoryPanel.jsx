import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getRequestHistory } from "../api/requests.js";
import { getHospitals } from "../api/hospitals.js";
import { formatDateTime } from "../lib/dates.js";
import {
  canGoToPreviousPage, canGoToNextPage, clampPageToAvailable, describePage, describeShowingRange,
} from "../lib/pagination.js";
import {
  DATE_PRESETS, HISTORY_PAGE_SIZES, HISTORY_STATUSES, applyHistoryFilterChange, buildHistoryParams, clearHistoryFilters,
  closingExplanation, customRangeProblem, describeHistoryEmptyState, goToHistoryPage, hasActiveHistoryFilters, historyTotalLabel,
  initialHistoryState, outcomeParts, shortBankName, suppliedBy, suppliedShare, supplierLines, unitsAndGroup,
} from "../lib/requestHistory.js";
import FilterMenu from "./FilterMenu.jsx";
import "../requestHistory.css";

/* BloodLink — Request history (Business Rule 36): finished requests, newest closed first, 13, 20 or 50 a page, with
   filters and a details box. Shared by the Blood Bank and Hospital portals; side is "bank" or "hospital". Dressed as the
   blood bank's Donors table (December 2026, the project owner's request): title and count, a toolbar of filter menus, a
   framed table with one line per request, and the same pager with Rows per page. Styles in requestHistory.css, wording
   in lib/requestHistory.js (tested). */

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];
const OUTCOME_TONES = { FULFILLED: "green", REJECTED: "red", CANCELLED: "grey" };
const URGENCY_TONES = { EMERGENCY: "red", URGENT: "amber", ROUTINE: "grey" };

function titleCase(value) {
  return value.charAt(0) + value.slice(1).toLowerCase();
}

/** "28 Aug 2026" and "09:40" from an instant, for a date with its time under it. */
function dateAndTime(instantIso) {
  if (!instantIso) return { date: "—", time: null };
  const [date, time] = formatDateTime(instantIso).split(", ");
  return { date, time };
}

export default function RequestHistoryPanel({ side }) {
  const isBank = side === "bank";
  const [filters, setFilters] = useState(initialHistoryState());
  const [pageData, setPageData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [hospitals, setHospitals] = useState([]);
  const [selected, setSelected] = useState(null);
  const [today] = useState(() => new Date());

  const rangeProblem = customRangeProblem(filters);
  const closeDetails = useCallback(() => setSelected(null), []);

  // Banks filter by hospital, so they need the list; a failure only leaves that filter empty.
  useEffect(() => {
    if (!isBank) return undefined;
    let cancelled = false;
    getHospitals().then((list) => { if (!cancelled) setHospitals(list); }).catch(() => {});
    return () => { cancelled = true; };
  }, [isBank]);

  // One read per change of filters or page (or Try again); an answer arriving after a newer request started is dropped.
  // The last page stays on screen, dimmed, until the new one arrives.
  useEffect(() => {
    // A backwards range is not sent (the server would refuse it), so nothing is loading while it stands.
    if (rangeProblem) { setLoading(false); return undefined; }
    let cancelled = false;
    setError(null);
    setLoading(true);
    getRequestHistory(buildHistoryParams(filters, today, side))
      .then((data) => { if (!cancelled) setPageData(data); })
      .catch((err) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [filters, today, side, rangeProblem, reloadKey]);

  // A page number past the end (the list shrank) is pulled back to the last page.
  useEffect(() => {
    if (!pageData) return;
    const clamped = clampPageToAvailable(filters.page, pageData.totalPages);
    if (clamped !== filters.page) setFilters((current) => goToHistoryPage(current, clamped));
  }, [pageData, filters.page]);

  function update(changes) {
    setFilters((current) => applyHistoryFilterChange(current, changes));
  }

  const rows = pageData?.content ?? [];
  const totalElements = pageData?.totalElements ?? 0;
  const totalPages = pageData?.totalPages ?? 0;
  const emptyMessage = pageData ? describeHistoryEmptyState(totalElements, filters) : null;
  const filtered = hasActiveHistoryFilters(filters);
  const firstLoad = !pageData && !error;

  // A bank's table has no Hospital column (the project owner's choice, December 2026): the details box names the
  // hospital, and the Hospital filter still narrows by it. A hospital's table keeps "Supplied by".
  const columns = isBank
    ? ["ref", "units", "urgency", "outcome", "raised", "closed", "action"]
    : ["ref", "units", "who", "urgency", "outcome", "raised", "closed", "action"];
  const COLUMNS = columns.length;

  return (
    <section className="rh-card" aria-labelledby="rh-title">
      <div className="rh-head">
        <h2 id="rh-title" className="rh-title">Finished requests</h2>
        <div className="rh-head-right">
          {loading && pageData && <span className="rh-busy" role="status">Updating…</span>}
          {pageData && <span className="rh-total">{historyTotalLabel(totalElements)}</span>}
        </div>
      </div>

      <div className="rh-toolbar" role="group" aria-label="Filter request history">
        <FilterMenu
          className="rh-menu" ariaLabel="Filter by outcome" allLabel="All outcomes"
          groups={[{ options: HISTORY_STATUSES.map((s) => ({ value: s.value, label: s.label, tone: OUTCOME_TONES[s.value] })) }]}
          value={filters.status} onChange={(status) => update({ status })}
        />
        {/* "All time" is the menu's All option, so the menu is tinted while a period narrows the list. */}
        <FilterMenu
          className="rh-menu" ariaLabel="Filter by closed date" allLabel="Closed any time"
          groups={[{ options: DATE_PRESETS.filter((p) => p.value !== "all").map((p) => ({ value: p.value, label: p.label })) }]}
          value={filters.preset === "all" ? "" : filters.preset} onChange={(preset) => update({ preset: preset || "all" })}
        />
        {filters.preset === "custom" && (
          <div className="rh-range">
            <label className="rh-date-field">
              <span>From</span>
              <input type="date" className={`rh-date${rangeProblem ? " is-invalid" : ""}`} value={filters.from}
                     onChange={(e) => update({ from: e.target.value })} />
            </label>
            <label className="rh-date-field">
              <span>To</span>
              <input type="date" className={`rh-date${rangeProblem ? " is-invalid" : ""}`} value={filters.to}
                     onChange={(e) => update({ to: e.target.value })} />
            </label>
          </div>
        )}
        <FilterMenu
          className="rh-menu rh-menu--group" ariaLabel="Filter by blood group" allLabel="All blood groups"
          groups={[{ options: BLOOD_GROUPS.map((g) => ({ value: g, label: g })) }]}
          value={filters.bloodType} onChange={(bloodType) => update({ bloodType })}
        />
        {isBank && (
          <FilterMenu
            className="rh-menu rh-menu--wide" ariaLabel="Filter by hospital" allLabel="All hospitals"
            groups={[{ options: hospitals.map((h) => ({ value: h.id, label: h.name })) }]}
            value={filters.hospitalId} onChange={(hospitalId) => update({ hospitalId })}
          />
        )}
        {filtered && (
          <button type="button" className="rh-clear" onClick={() => setFilters((current) => clearHistoryFilters(current))}>Clear filters</button>
        )}
      </div>
      {rangeProblem && <p className="rh-range-error" role="alert">{rangeProblem}</p>}

      {/* A framed table, one line per request (the full details are one click away). */}
      <div className="rh-scroll">
        <table className={`rh-table rh-table--${side}`}>
          <thead>
            <tr>
              <th scope="col" className="rh-col-ref">Request</th>
              <th scope="col" className="rh-col-units">Blood</th>
              {!isBank && <th scope="col" className="rh-col-who">Supplied by</th>}
              <th scope="col" className="rh-col-urgency">Urgency</th>
              <th scope="col" className="rh-col-outcome">Outcome</th>
              <th scope="col" className="rh-col-raised">Raised</th>
              <th scope="col" className="rh-col-closed">Closed</th>
              <th scope="col" className="rh-col-action"><span className="rh-visually-hidden">Details</span></th>
            </tr>
          </thead>
          <tbody className={loading && pageData ? "is-updating" : ""} aria-busy={loading ? "true" : undefined}>
            {firstLoad && Array.from({ length: filters.size }, (_, i) => (
              <tr key={i} className="rh-skeleton" aria-hidden="true">
                {columns.map((c) => (
                  <td key={c} className={`rh-col-${c}`}><span /></td>
                ))}
              </tr>
            ))}

            {error && (
              <tr><td colSpan={COLUMNS} className="rh-state">
                <span className="rh-state-icon rh-state-icon--red" aria-hidden="true"><AlertIcon /></span>
                <span className="rh-state-title" role="alert">Request history could not be loaded</span>
                <span className="rh-state-sub">{error}</span>
                <button type="button" className="rh-btn" onClick={() => setReloadKey((k) => k + 1)}>Try again</button>
              </td></tr>
            )}

            {!error && emptyMessage && (
              <tr><td colSpan={COLUMNS} className="rh-state">
                <span className="rh-state-icon" aria-hidden="true"><ArchiveIcon /></span>
                <span className="rh-state-title">{filtered ? "No matching requests" : "No finished requests yet"}</span>
                <span className="rh-state-sub">{emptyMessage}</span>
                {filtered && <button type="button" className="rh-btn" onClick={() => setFilters((current) => clearHistoryFilters(current))}>Clear filters</button>}
              </td></tr>
            )}

            {!error && rows.map((entry) => {
              const r = entry.request;
              const outcome = outcomeParts(entry, side);
              const raised = dateAndTime(r.createdAt);
              const closed = dateAndTime(r.closedAt);
              const urgencyTone = URGENCY_TONES[r.urgencyLevel] ?? "grey";
              return (
                <tr key={r.id} className="rh-row" onClick={() => setSelected(entry)}>
                  <td className="rh-col-ref"><span className="rh-ref">#{r.reference}</span></td>
                  <td className="rh-col-units">
                    <span className="rh-units"><span className="rh-group">{r.bloodType}</span>{r.unitsRequested} unit{r.unitsRequested === 1 ? "" : "s"}</span>
                  </td>
                  {!isBank && <td className="rh-col-who"><Suppliers request={r} /></td>}
                  <td className="rh-col-urgency">
                    <span className={`rh-dot-label rh-tone-${urgencyTone}`}><i aria-hidden="true" />{titleCase(r.urgencyLevel)}</span>
                  </td>
                  <td className="rh-col-outcome" title={outcome.detail ? `${outcome.label} · ${outcome.detail}` : outcome.label}>
                    <span className={`rh-badge rh-b-${outcome.tone}`}>{outcome.label}</span>
                    {outcome.detail && <span className="rh-outcome-detail">{outcome.detail}</span>}
                  </td>
                  <td className="rh-col-raised" title={raised.time ? `${raised.date}, ${raised.time}` : raised.date}>{raised.date}</td>
                  <td className="rh-col-closed" title={closed.time ? `${closed.date}, ${closed.time}` : closed.date}>{closed.date}</td>
                  <td className="rh-col-action">
                    <button type="button" className="rh-view"
                            aria-label={`View request #${r.reference}, ${unitsAndGroup(r)}${isBank ? ` from ${r.hospitalName}` : ""}, ${outcome.label}`}
                            onClick={(event) => { event.stopPropagation(); setSelected(entry); }}>
                      <span className="rh-view-text">View</span><ChevronIcon />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* The Donors pager: Rows per page, "Showing 1-13 of N", then Previous / Page 1 of N / Next. */}
      <footer className="rh-pager">
        <div className="rh-size">
          <span aria-hidden="true">Rows per page</span>
          <FilterMenu
            ariaLabel="Rows per page" compact
            groups={[{ options: HISTORY_PAGE_SIZES.map((n) => ({ value: n, label: String(n) })) }]}
            value={filters.size} onChange={(size) => update({ size })}
          />
        </div>
        <span className="rh-pager-count">{pageData ? describeShowingRange(filters.page, filters.size, totalElements) : ""}</span>
        <div className="rh-pager-nav">
          <button type="button" className="rh-page" disabled={!canGoToPreviousPage(filters.page) || loading}
                  onClick={() => setFilters((current) => goToHistoryPage(current, current.page - 1))}>
            <ChevronIcon left />Previous
          </button>
          <span className="rh-pager-label">{describePage(filters.page, totalPages)}</span>
          <button type="button" className="rh-page" disabled={!canGoToNextPage(filters.page, totalPages) || loading}
                  onClick={() => setFilters((current) => goToHistoryPage(current, current.page + 1))}>
            Next<ChevronIcon />
          </button>
        </div>
      </footer>

      {selected && <RequestDetails entry={selected} side={side} onClose={closeDetails} />}
    </section>
  );
}

/**
 * The banks that supplied a request (hospital side), each with its units, on one line: names without "Blood Bank", the
 * full list on hover. "None supplied" when no bank gave any.
 */
function Suppliers({ request }) {
  const lines = supplierLines(request);
  if (lines.length === 0) return <span className="rh-none-cell">None supplied</span>;
  return (
    <ul className="rh-suppliers" title={suppliedBy(request)}>
      {lines.map((line) => (
        <li key={line.name}><span className="rh-supplier-name">{shortBankName(line.name)}</span><b>{line.units}</b></li>
      ))}
    </ul>
  );
}

/**
 * One finished request in full: raised and closed times, each contribution, and how it ended. A bank is never sent
 * the cancellation note or the canceller's name (Business Rule 35), so it shows neither.
 */
function RequestDetails({ entry, side, onClose }) {
  const r = entry.request;
  const outcome = useMemo(() => outcomeParts(entry, side), [entry, side]);
  const closeRef = useRef(null);
  const share = suppliedShare(r);

  // Escape closes; focus starts on the close button and Tab stays inside the box.
  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose();
      if (event.key === "Tab") {
        event.preventDefault();
        closeRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="rh-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="rh-dialog" role="dialog" aria-modal="true" aria-labelledby="rh-dialog-title">
        <div className="rh-dialog-head">
          <span className="rh-dialog-group" aria-hidden="true">{r.bloodType}</span>
          <div className="rh-dialog-heading">
            <div className="rh-dialog-title" id="rh-dialog-title">Request #{r.reference}</div>
            <div className="rh-dialog-sub">
              {unitsAndGroup(r)} · {titleCase(r.urgencyLevel)}{side === "bank" ? ` · ${r.hospitalName}` : ""}
            </div>
          </div>
          <button type="button" className="rh-close" ref={closeRef} onClick={onClose} aria-label="Close"><CloseIcon /></button>
        </div>

        <div className="rh-dialog-body">
          <div className="rh-outcome-box">
            <div className="rh-outcome-line">
              <span className={`rh-badge rh-b-${outcome.tone}`}>{outcome.label}</span>
              <span className="rh-outcome-text">{closingExplanation(r)}</span>
            </div>
            <div className="rh-supply">
              <span className="rh-supply-bar"><i style={{ width: `${share * 100}%` }} /></span>
              <span className="rh-supply-text"><b>{r.unitsContributed}</b> of {r.unitsRequested} units supplied</span>
            </div>
          </div>

          <dl className="rh-facts">
            <div><dt>Raised</dt><dd>{formatDateTime(r.createdAt)}</dd></div>
            <div><dt>Closed</dt><dd>{r.closedAt ? formatDateTime(r.closedAt) : "—"}</dd></div>
            {r.status === "CANCELLED" && r.cancelledByName && <div><dt>Cancelled by</dt><dd>{r.cancelledByName}</dd></div>}
            {side !== "bank" && r.patientReference && <div><dt>Ward / reference</dt><dd>{r.patientReference}</dd></div>}
            {side === "bank" && entry.declinedByYourBank && <div><dt>Your bank</dt><dd>Declined this request</dd></div>}
          </dl>

          <div className="rh-section-title">Units supplied</div>
          {r.contributions.length === 0 ? (
            <p className="rh-none">No units were supplied.</p>
          ) : (
            <ol className="rh-gifts">
              {r.contributions.map((c, index) => (
                <li className="rh-gift" key={index}>
                  <i className="rh-gift-dot" aria-hidden="true" />
                  <span className="rh-gift-bank">{c.bloodBankName}</span>
                  <span className="rh-gift-units">{c.unitsContributed} unit{c.unitsContributed === 1 ? "" : "s"}</span>
                  <span className="rh-gift-when">{formatDateTime(c.contributedAt)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}

const S = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };
function ArchiveIcon() { return (<svg viewBox="0 0 24 24" {...S}><rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/></svg>); }
function AlertIcon() { return (<svg viewBox="0 0 24 24" {...S}><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/></svg>); }
function CloseIcon() { return (<svg viewBox="0 0 24 24" {...S}><path d="M6 6l12 12M18 6 6 18"/></svg>); }
function ChevronIcon({ left = false }) {
  return (<svg viewBox="0 0 24 24" {...S} aria-hidden="true">{left ? <path d="m15 6-6 6 6 6"/> : <path d="m9 6 6 6-6 6"/>}</svg>);
}
