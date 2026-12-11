import React, { useEffect, useMemo, useState } from "react";
import { formatDateTime, formatRelativeTime } from "../lib/dates.js";
import { raisedLabel, statusPill, urgencyMeta } from "../lib/bloodRequestDesk.js";
import {
  REQUEST_FILTERS, bankCover, bankProgress, bankRequestTotals, canGiveUnits, emptyFilterText, filterCounts,
  filterRequests, hasGiven, stepGiveUnits, visitDetails, visitTotals, visitsByDay,
} from "../lib/bankRequestDesk.js";
import "../requestsVisits.css";

/* BloodLink — the Blood Bank's Requests & Visits page (Business Rule 44): every open hospital request this bank can
   still answer, with Contribute and a confirmed Decline (Business Rule 20), beside the donors booked to give here
   (Business Rule 29). It only draws: the data, the actions and the Decline dialog belong to BloodBankDashboard.jsx,
   so a quiet re-read never loses a half-typed number. From 1025px both cards share the window and only their lists
   scroll; below that the page stacks and scrolls. Wording and figures in lib/bankRequestDesk.js (tested). */

export default function BloodBankRequestsVisits({
  requests, stock, bloodBankId, loading, error, onRetry, actingOn, actionError, onContribute, onDecline, onOpenHistory,
  visits, onRetryVisits,
}) {
  const [filter, setFilter] = useState("ALL");
  const totals = useMemo(() => bankRequestTotals(requests, stock), [requests, stock]);
  const counts = useMemo(() => filterCounts(requests, stock), [requests, stock]);
  const shown = useMemo(() => filterRequests(requests, stock, filter), [requests, stock, filter]);
  const empty = emptyFilterText(filter);

  return (
    <div className="rv-desk">
      {/* ---------- incoming hospital requests ---------- */}
      <section className="rv-card rv-requests" aria-labelledby="rv-requests-title">
        <header className="rv-card-head">
          <span className="rv-head-icon rv-head-icon--red" aria-hidden="true"><InboxIcon /></span>
          <div className="rv-head-text">
            <h2 id="rv-requests-title" className="rv-card-title">
              Incoming hospital requests {!loading && !error && <span className="rv-count">{totals.open}</span>}
            </h2>
            <p className="rv-card-sub">Open requests from every hospital, newest first.</p>
          </div>
          <button type="button" className="rv-link" onClick={onOpenHistory}>
            Request history<span aria-hidden="true">›</span>
          </button>
        </header>

        {loading && <Skeleton label="Loading hospital requests…" rows={4} height={96} />}

        {!loading && error && (
          <div className="rv-state" role="alert">
            <span className="rv-state-icon rv-state-icon--red" aria-hidden="true"><AlertIcon /></span>
            <p className="rv-state-title">Requests could not be loaded</p>
            <p className="rv-state-text">{error}</p>
            <button type="button" className="rv-retry" onClick={onRetry}>Try again</button>
          </div>
        )}

        {!loading && !error && (
          <>
            <dl className="rv-strip">
              <div><dt>Open requests</dt><dd>{totals.open}</dd></div>
              <div className={totals.emergencies > 0 ? "is-alert" : ""}><dt>Emergencies</dt><dd>{totals.emergencies}</dd></div>
              <div><dt>Units still needed</dt><dd>{totals.outstanding}</dd></div>
              <div className={totals.canHelp > 0 ? "is-good" : ""}><dt>You can help</dt><dd>{totals.canHelp}</dd></div>
            </dl>

            <div className="rv-filters" role="group" aria-label="Show requests">
              {REQUEST_FILTERS.map((option) => (
                <button key={option.value} type="button" aria-pressed={filter === option.value}
                        className={`rv-filter${filter === option.value ? " is-on" : ""}${option.value === "EMERGENCY" ? " rv-filter--red" : ""}`}
                        onClick={() => setFilter(option.value)}>
                  {option.label} <span className="rv-filter-count">{counts[option.value]}</span>
                </button>
              ))}
            </div>

            {/* A refused action on a request that has since left this list has no row left to show it on. */}
            {actionError && !requests.some((r) => r.id === actionError.requestId) && (
              <div className="rv-msg rv-msg--error" role="alert"><AlertIcon />{actionError.message}</div>
            )}

            {shown.length === 0 ? (
              <div className="rv-state">
                <span className="rv-state-icon" aria-hidden="true"><InboxIcon /></span>
                <p className="rv-state-title">{empty.title}</p>
                <p className="rv-state-text">{empty.text}</p>
              </div>
            ) : (
              <ul className="rv-list">
                {shown.map((request) => (
                  <RequestRow
                    key={request.id}
                    request={request}
                    stock={stock}
                    bloodBankId={bloodBankId}
                    busy={actingOn === request.id}
                    error={actionError?.requestId === request.id ? actionError.message : null}
                    onContribute={(units) => onContribute(request.id, units)}
                    onDecline={() => onDecline(request)}
                  />
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      {/* ---------- upcoming donation visits ---------- */}
      <VisitsCard visits={visits} onRetry={onRetryVisits} />
    </div>
  );
}

/**
 * One open request: its group, units and urgency; hospital, reference, ward and age; how much has arrived and from
 * which banks; what this bank holds of the group; then its status, a units box capped at the most this bank can give,
 * Contribute and Decline.
 */
function RequestRow({ request, stock, bloodBankId, busy, error, onContribute, onDecline }) {
  const urgency = urgencyMeta(request.urgencyLevel);
  const status = statusPill(request.status);
  const progress = bankProgress(request, bloodBankId);
  const cover = bankCover(request, stock);
  const max = cover.mostWeCanGive;

  // The units box starts at the most this bank can give, and follows that figure when another bank gives or stock falls.
  const [units, setUnits] = useState(max);
  useEffect(() => { setUnits(max); }, [max]);
  const canGive = canGiveUnits(units, max);
  // A bank that has given to a request cannot also decline it (Business Rule 20), so Decline is not offered.
  const canDecline = !hasGiven(request, bloodBankId);

  return (
    <li className={`rv-row rv-row--${urgency.tone}${busy ? " is-busy" : ""}`}>
      <span className="rv-row-group" aria-hidden="true">{request.bloodType}</span>

      <div className="rv-row-main">
        <div className="rv-row-title">
          <span className="rv-row-units">{request.unitsRequested} unit{request.unitsRequested === 1 ? "" : "s"} of {request.bloodType}</span>
          <span className={`rv-tag rv-tag--${urgency.tone}`}>{urgency.label}</span>
          <span className={`rv-status rv-status--${status.tone}`}>{status.label}</span>
        </div>
        {/* Every detail carries a leading dot; the one that starts a line falls outside the box and is clipped. */}
        <div className="rv-row-meta">
          <div className="rv-row-meta-line">
            <span className="rv-hospital">{request.hospitalName}</span>
            <span className="rv-ref">#{request.reference}</span>
            {request.patientReference && <span>{request.patientReference}</span>}
            <span title={formatDateTime(request.createdAt)}>{raisedLabel(formatRelativeTime(request.createdAt))}</span>
          </div>
        </div>
        <div className="rv-progress">
          <span className="rv-bar" role="progressbar" aria-valuemin={0} aria-valuemax={progress.requested}
                aria-valuenow={progress.received} aria-label={`${progress.received} of ${progress.requested} units received`}>
            <i style={{ width: `${progress.share * 100}%` }} />
          </span>
          <span className="rv-progress-text">
            <b>{progress.label}</b>
            {progress.sources.map((source) => (
              <span key={source.label} className={source.ours ? "rv-ours" : undefined}> · {source.label}</span>
            ))}
          </span>
        </div>
        <div className={`rv-cover rv-cover--${cover.level}`}><DropIcon />{cover.label}</div>
        {error && <div className="rv-row-error" role="alert">{error}</div>}
      </div>

      <div className="rv-row-side">
        <div className={`rv-stepper${max === 0 ? " is-off" : ""}`}>
          <button type="button" className="rv-step" aria-label="One unit fewer"
                  disabled={busy || max === 0 || Number(units) <= 1}
                  onClick={() => setUnits((value) => stepGiveUnits(value, -1, max))}><MinusIcon /></button>
          <input className="rv-units" inputMode="numeric" aria-label={`Units of ${request.bloodType} to give, up to ${max}`}
                 value={units} disabled={busy || max === 0}
                 onChange={(e) => setUnits(e.target.value.replace(/[^\d]/g, ""))} />
          <button type="button" className="rv-step" aria-label="One unit more"
                  disabled={busy || max === 0 || Number(units) >= max}
                  onClick={() => setUnits((value) => stepGiveUnits(value, 1, max))}><PlusIcon /></button>
        </div>
        <div className={`rv-actions${canDecline ? "" : " rv-actions--single"}`}>
          <button type="button" className="rv-give" disabled={busy || !canGive}
                  onClick={() => onContribute(Number(units))}>
            {busy ? "Saving…" : "Contribute"}
          </button>
          {/* Confirmed first: a decline takes the request off this bank's list for good. */}
          {canDecline && <button type="button" className="rv-decline" disabled={busy} onClick={onDecline}>Decline</button>}
        </div>
      </div>
    </li>
  );
}

/** The donors booked to give here, grouped by day, with today's, this week's and every booked visit counted. */
function VisitsCard({ visits, onRetry }) {
  const rows = visits.rows;
  const totals = visitTotals(rows ?? []);
  const days = visitsByDay(rows ?? []);

  return (
    <section className="rv-card rv-visits" aria-labelledby="rv-visits-title">
      <header className="rv-card-head">
        <span className="rv-head-icon rv-head-icon--navy" aria-hidden="true"><CalendarIcon /></span>
        <div className="rv-head-text">
          <h2 id="rv-visits-title" className="rv-card-title">
            Upcoming donation visits {rows && <span className="rv-count rv-count--navy">{totals.all}</span>}
          </h2>
          <p className="rv-card-sub">Donors booked to give at this blood bank.</p>
        </div>
      </header>

      {!rows && !visits.error && <Skeleton label="Loading visits…" rows={5} height={52} />}

      {!rows && visits.error && (
        <div className="rv-state" role="alert">
          <span className="rv-state-icon rv-state-icon--red" aria-hidden="true"><AlertIcon /></span>
          <p className="rv-state-title">Visits could not be loaded</p>
          <p className="rv-state-text">{visits.error}</p>
          <button type="button" className="rv-retry" onClick={onRetry}>Try again</button>
        </div>
      )}

      {rows && (
        <>
          <dl className="rv-strip rv-strip--three">
            <div className={totals.today > 0 ? "is-navy" : ""}><dt>Today</dt><dd>{totals.today}</dd></div>
            <div><dt>Next 7 days</dt><dd>{totals.week}</dd></div>
            <div><dt>All booked</dt><dd>{totals.all}</dd></div>
          </dl>
          {visits.error && <div className="rv-msg rv-msg--error" role="alert"><AlertIcon />{visits.error}</div>}

          {days.length === 0 ? (
            <div className="rv-state">
              <span className="rv-state-icon" aria-hidden="true"><CalendarIcon /></span>
              <p className="rv-state-title">No visits booked</p>
              <p className="rv-state-text">When an eligible donor books a visit to this blood bank, it appears here.</p>
            </div>
          ) : (
            <div className="rv-days">
              {days.map((day) => (
                <section key={day.date} className="rv-day" aria-label={`${day.label}, ${day.count}`}>
                  <h3 className={`rv-day-head${day.isToday ? " is-today" : ""}`}>
                    <span>{day.label}</span><span className="rv-day-count">{day.count}</span>
                  </h3>
                  <ul className="rv-visit-list">
                    {day.visits.map((visit) => {
                      const details = visitDetails(visit);
                      return (
                        // A card in the request cards' style: the group tile, the donor and their blood group, and the
                        // visit's time as a chip on the right (amber before noon, navy after); today's visits carry a
                        // navy edge, later ones a grey one.
                        <li key={visit.id} className={`rv-visit${day.isToday ? " is-today" : ""}`}>
                          <span className={`rv-visit-group${visit.bloodType ? "" : " is-unknown"}`} aria-hidden="true">{details.group}</span>
                          <span className="rv-visit-text">
                            <span className="rv-visit-name">{visit.donorName}</span>
                            <span className={`rv-visit-sub${visit.bloodType ? "" : " rv-visit-note"}`}>{details.groupLabel}</span>
                          </span>
                          <time className={`rv-half rv-half--${details.period}`} dateTime={`${visit.bookingDate}T${visit.visitTime}`}>
                            {details.period === "morning" ? <SunIcon /> : <SunsetIcon />}{details.time}
                          </time>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** Grey placeholder rows while a list loads, with the words a screen reader hears. */
function Skeleton({ label, rows, height }) {
  return (
    <div className="rv-skeleton" aria-live="polite" aria-busy="true">
      <span className="rv-visually-hidden">{label}</span>
      {Array.from({ length: rows }, (_, i) => <div key={i} className="rv-skeleton-row" style={{ height }} />)}
    </div>
  );
}

/* ---------- icons (stroke, currentColor) ---------- */
const S = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };
function InboxIcon() { return (<svg viewBox="0 0 24 24" {...S}><path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5.5 5h13L21 13v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5z"/></svg>); }
function CalendarIcon() { return (<svg viewBox="0 0 24 24" {...S}><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>); }
function AlertIcon() { return (<svg viewBox="0 0 24 24" {...S} aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/></svg>); }
function DropIcon() { return (<svg viewBox="0 0 24 24" {...S} aria-hidden="true"><path d="M12 3s6 6.8 6 11a6 6 0 0 1-12 0c0-4.2 6-11 6-11z"/></svg>); }
function MinusIcon() { return (<svg viewBox="0 0 24 24" {...S} strokeWidth="2.4" aria-hidden="true"><path d="M5 12h14"/></svg>); }
function PlusIcon() { return (<svg viewBox="0 0 24 24" {...S} strokeWidth="2.4" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>); }
function SunIcon() { return (<svg viewBox="0 0 24 24" {...S} aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>); }
function SunsetIcon() { return (<svg viewBox="0 0 24 24" {...S} aria-hidden="true"><path d="M17 18a5 5 0 0 0-10 0M12 9V3M4.2 10.2l1.4 1.4M1 18h2M21 18h2M18.4 11.6l1.4-1.4M23 22H1"/></svg>); }
