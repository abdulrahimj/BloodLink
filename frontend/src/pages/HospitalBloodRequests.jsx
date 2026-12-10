import React from "react";
import { formatDateTime, formatRelativeTime } from "../lib/dates.js";
import { canCancelRequest } from "../lib/requestCancellation.js";
import {
  BLOOD_GROUPS, MAX_REFERENCE_LENGTH, MAX_UNITS, MIN_UNITS, URGENCY_OPTIONS, openRequestTotals, referenceProblem,
  raisedLabel, requestProgress, requestSummary, statusPill, stepUnits, unitsProblem, urgencyMeta,
} from "../lib/bloodRequestDesk.js";
import "../bloodRequests.css";

/*
 * BloodLink — the Hospital Portal's Blood Requests page (Business Rule 43): a request form on the left and the hospital's
 * open requests on the right, followed until the blood arrives. Drawing only: the form's values, the list and every
 * action live in HospitalDashboard.jsx, so a half-typed request survives a visit to another page. Checks and wording are
 * in lib/bloodRequestDesk.js (tested); the server still decides.
 */
export default function HospitalBloodRequests({
  loading, error, requests, form, onFormChange, submitting, formError, formNotice, onSubmit,
  listNotice, cancelRefusal, onCancel, onOpenHistory,
}) {
  const unitsError = unitsProblem(form.units);
  const referenceError = referenceProblem(form.ward);
  const canSend = !submitting && !unitsError && !referenceError;
  const totals = openRequestTotals(requests);

  /** Sends the form; the button is disabled while anything typed would be refused, so this never sends a known mistake. */
  function submit(event) {
    event.preventDefault();
    if (canSend) onSubmit();
  }

  return (
    <div className="br-desk">
      {/* ---------- New request ---------- */}
      <form className="br-card br-form" onSubmit={submit} noValidate aria-labelledby="br-form-title">
        <header className="br-card-head">
          <span className="br-head-icon br-head-icon--red" aria-hidden="true"><DropPlusIcon /></span>
          <div className="br-head-text">
            <h2 id="br-form-title" className="br-card-title">New blood request</h2>
            <p className="br-card-sub">Every blood bank in Makeni sees it at once.</p>
          </div>
        </header>

        <div className="br-form-body">
          <fieldset className="br-field">
            <legend className="br-label">Blood group</legend>
            <div className="br-groups">
              {BLOOD_GROUPS.map((group) => (
                <label key={group} className={`br-group${form.group === group ? " is-on" : ""}`}>
                  <input type="radio" name="br-group" value={group} checked={form.group === group}
                         onChange={() => onFormChange({ group })} />
                  <span>{group}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="br-field">
            <label className="br-label" htmlFor="hp-units">Units needed</label>
            <div className={`br-stepper${unitsError ? " is-invalid" : ""}`}>
              <button type="button" className="br-step" aria-label="One unit fewer"
                      disabled={Number(form.units) <= MIN_UNITS}
                      onClick={() => onFormChange({ units: stepUnits(form.units, -1) })}>
                <MinusIcon />
              </button>
              <input id="hp-units" className="br-units" type="text" inputMode="numeric" autoComplete="off"
                     value={form.units} aria-invalid={unitsError ? "true" : undefined}
                     aria-describedby={unitsError ? "br-units-hint" : undefined}
                     onChange={(e) => onFormChange({ units: e.target.value.replace(/\s/g, "") })} />
              <span className="br-units-suffix" aria-hidden="true">units</span>
              <button type="button" className="br-step" aria-label="One unit more"
                      disabled={Number(form.units) >= MAX_UNITS}
                      onClick={() => onFormChange({ units: stepUnits(form.units, 1) })}>
                <PlusIcon />
              </button>
            </div>
            {/* The stepper keeps the figure between 1 and 500; a typed mistake is named here and holds the button. */}
            {unitsError && <p id="br-units-hint" className="br-hint br-hint--error">{unitsError}</p>}
          </div>

          <fieldset className="br-field">
            <legend className="br-label">Urgency</legend>
            <div className="br-urgency">
              {URGENCY_OPTIONS.map((option) => (
                <label key={option.value}
                       className={`br-urgent br-urgent--${option.tone}${form.urgency === option.value ? " is-on" : ""}`}>
                  <input type="radio" name="br-urgency" value={option.value} checked={form.urgency === option.value}
                         onChange={() => onFormChange({ urgency: option.value })} />
                  <i className="br-urgent-dot" aria-hidden="true" />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="br-field">
            <label className="br-label" htmlFor="hp-ward">
              Ward or patient reference <span className="br-optional">Optional</span>
            </label>
            <input id="hp-ward" className={`br-input${referenceError ? " is-invalid" : ""}`} type="text"
                   placeholder="e.g. Maternity Ward, Bed 12" maxLength={MAX_REFERENCE_LENGTH + 20}
                   value={form.ward} aria-invalid={referenceError ? "true" : undefined}
                   onChange={(e) => onFormChange({ ward: e.target.value })} />
            {referenceError
              ? <p className="br-hint br-hint--error">{referenceError}</p>
              : <p className="br-hint">Helps your team match the blood to the patient when it arrives.</p>}
          </div>
        </div>

        <footer className="br-form-foot">
          {formError && <div className="br-msg br-msg--error" role="alert"><AlertIcon />{formError}</div>}
          {formNotice && <div className="br-msg br-msg--ok" role="status"><CheckIcon />{formNotice}</div>}
          <div className="br-review">
            <span className="br-review-label">You are requesting</span>
            <span className={`br-review-value br-review-value--${urgencyMeta(form.urgency).tone}`}>
              {requestSummary(form.group, form.units, form.urgency)}
            </span>
          </div>
          <button type="submit" className="br-send" disabled={!canSend}>
            <SendIcon /> {submitting ? "Sending…" : "Send request"}
          </button>
        </footer>
      </form>

      {/* ---------- Open requests ---------- */}
      <section className="br-card br-open" aria-labelledby="br-open-title">
        <header className="br-card-head">
          <span className="br-head-icon br-head-icon--navy" aria-hidden="true"><ListIcon /></span>
          <div className="br-head-text">
            <h2 id="br-open-title" className="br-card-title">
              Open requests {!loading && !error && <span className="br-count">{totals.open}</span>}
            </h2>
            <p className="br-card-sub">Updated as blood banks send units.</p>
          </div>
          <button type="button" className="br-link" onClick={onOpenHistory}>
            Request History<span aria-hidden="true">›</span>
          </button>
        </header>

        {loading && (
          <div className="br-skeleton" aria-live="polite" aria-busy="true">
            <span className="br-visually-hidden">Loading your requests…</span>
            {[0, 1, 2, 3].map((i) => <div key={i} className="br-skeleton-row" />)}
          </div>
        )}

        {!loading && error && (
          <div className="br-state" role="alert">
            <span className="br-state-icon br-state-icon--red" aria-hidden="true"><AlertIcon /></span>
            <p className="br-state-title">Your requests could not be loaded</p>
            <p className="br-state-text">{error}</p>
          </div>
        )}

        {!loading && !error && (
          <>
            <dl className="br-strip">
              <div><dt>Open</dt><dd>{totals.open}</dd></div>
              <div className={totals.emergencies > 0 ? "is-alert" : ""}><dt>Emergencies</dt><dd>{totals.emergencies}</dd></div>
              <div><dt>Units needed</dt><dd>{totals.outstanding}</dd></div>
              <div><dt>Units received</dt><dd>{totals.received}</dd></div>
            </dl>

            {listNotice && <div className="br-msg br-msg--ok br-msg--list" role="status"><CheckIcon />{listNotice}</div>}
            {/* A refused cancel on a request that has since left this list has no row left to show it on. */}
            {cancelRefusal && !requests.some((r) => r.id === cancelRefusal.requestId) && (
              <div className="br-msg br-msg--error br-msg--list" role="alert"><AlertIcon />{cancelRefusal.message}</div>
            )}

            {requests.length === 0 ? (
              <div className="br-state">
                <span className="br-state-icon" aria-hidden="true"><InboxIcon /></span>
                <p className="br-state-title">No open requests</p>
                <p className="br-state-text">Requests you send appear here until all their blood arrives.</p>
              </div>
            ) : (
              <ul className="br-list">
                {requests.map((request) => (
                  <RequestRow key={request.id} request={request}
                              refusal={cancelRefusal?.requestId === request.id ? cancelRefusal.message : null}
                              onCancel={() => onCancel(request)} />
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </div>
  );
}

/** One open request: group, units and urgency; its reference, ward and age; how much has arrived and from where. */
function RequestRow({ request, refusal, onCancel }) {
  const urgency = urgencyMeta(request.urgencyLevel);
  const status = statusPill(request.status);
  const progress = requestProgress(request);
  return (
    <li className={`br-row br-row--${urgency.tone}`}>
      <span className="br-row-group" aria-hidden="true">{request.bloodType}</span>
      <div className="br-row-main">
        <div className="br-row-title">
          <span className="br-row-units">{request.unitsRequested} unit{request.unitsRequested === 1 ? "" : "s"} of {request.bloodType}</span>
          <span className={`br-tag br-tag--${urgency.tone}`}>{urgency.label}</span>
        </div>
        <div className="br-row-meta">
          <span className="br-ref">#{request.reference}</span>
          {request.patientReference && <span>{request.patientReference}</span>}
          <span title={formatDateTime(request.createdAt)}>{raisedLabel(formatRelativeTime(request.createdAt))}</span>
        </div>
        <div className="br-progress">
          <span className="br-bar" role="progressbar" aria-valuemin={0} aria-valuemax={progress.requested}
                aria-valuenow={progress.received} aria-label={`${progress.received} of ${progress.requested} units received`}>
            <i style={{ width: `${progress.share * 100}%` }} />
          </span>
          <span className="br-progress-text">
            <b>{progress.label}</b>
            {progress.sources.length > 0 && <span> · {progress.sources.join(", ")}</span>}
          </span>
        </div>
        {refusal && <div className="br-row-error" role="alert">{refusal}</div>}
      </div>
      <div className="br-row-side">
        <span className={`br-status br-status--${status.tone}`}>{status.label}</span>
        {canCancelRequest(request) && (
          <button type="button" className="br-cancel" onClick={onCancel}>Cancel request</button>
        )}
      </div>
    </li>
  );
}

/* ---------- icons (stroke, currentColor) ---------- */
const S = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };
function DropPlusIcon() { return (<svg viewBox="0 0 24 24" {...S}><path d="M12 3s6 6.8 6 11a6 6 0 0 1-12 0c0-4.2 6-11 6-11z"/><path d="M12 11v6M9 14h6"/></svg>); }
function ListIcon() { return (<svg viewBox="0 0 24 24" {...S}><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/></svg>); }
function MinusIcon() { return (<svg viewBox="0 0 24 24" {...S} strokeWidth="2.4"><path d="M5 12h14"/></svg>); }
function PlusIcon() { return (<svg viewBox="0 0 24 24" {...S} strokeWidth="2.4"><path d="M12 5v14M5 12h14"/></svg>); }
function SendIcon() { return (<svg viewBox="0 0 24 24" {...S}><path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>); }
function CheckIcon() { return (<svg viewBox="0 0 24 24" {...S} aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.6 2.6L16 9.8"/></svg>); }
function AlertIcon() { return (<svg viewBox="0 0 24 24" {...S} aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/></svg>); }
function InboxIcon() { return (<svg viewBox="0 0 24 24" {...S}><path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5.5 5h13L21 13v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5z"/></svg>); }
