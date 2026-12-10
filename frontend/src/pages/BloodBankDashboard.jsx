import React, { useCallback, useEffect, useRef, useState } from "react";
import { getInventory } from "../api/inventory.js";
import { getBankDashboard } from "../api/bloodBanks.js";
import { actOnRequest, getRequests } from "../api/requests.js";
import { getUpcomingBookings } from "../api/bookings.js";
import { refreshesBookings } from "../lib/donationBooking.js";
import { formatHeaderDate } from "../lib/dates.js";
import { createRefresher, refreshesBankDashboard } from "../lib/requestRefresh.js";
import { refreshesInventory } from "../lib/batchStock.js";
import NotificationBell from "../components/NotificationBell.jsx";
import AccountMenu from "../components/AccountMenu.jsx";
import MobileMenuToggle from "../components/MobileMenuToggle.jsx";
import ProfileSettings from "../components/ProfileSettings.jsx";
import BloodBankOverview from "./BloodBankOverview.jsx";
import BloodBankRequestsVisits from "./BloodBankRequestsVisits.jsx";
import { useNotifications } from "../realtime/useNotifications.js";

/* BloodLink — the Blood Bank portal's main page, with three views: the Dashboard (BloodBankOverview, Business Rule 44),
   Requests & Visits (BloodBankRequestsVisits: incoming requests with Contribute / confirmed Decline, Business Rule 20,
   beside booked donation visits, Rule 29; this page holds their data and actions) and Profile Settings. Live notifications trigger a reload, never a patch. */

const ICON = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };

/** SUFFICIENT/LOW/CRITICAL -> Sufficient/Low/Critical, matching the CSS class
 *  suffixes and badge text the mockup already defines. */
function titleCase(status) {
  return status.charAt(0) + status.slice(1).toLowerCase();
}

export default function BloodBankDashboard({ bloodBankId, user, onSignOut, onNavigate, activeView, onUserUpdated }) {
  // BloodBankPortal shows this page for both "dashboard" and "settings"; on the
  // latter, the main area is the shared Profile Settings screen (Business Rule 16).
  const onSettings = activeView === "settings";
  // Requests & Visits (Business Rule 44 moved the request list off the dashboard); anything else is the dashboard.
  const onRequests = activeView === "requests";
  const onOverview = !onSettings && !onRequests;
  // The dashboard's quiet re-read, set by BloodBankOverview while it is shown.
  const overviewRefreshRef = useRef(null);
  const refreshOverview = useCallback(() => overviewRefreshRef.current?.(), []);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [stock, setStock] = useState([]);
  const [dashboard, setDashboard] = useState(null);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [today] = useState(() => new Date());
  // Bumped by "Try again" after a failed first load, which runs the load below again.
  const [loadAttempt, setLoadAttempt] = useState(0);

  // Which request is mid-action and the last failure, both shown against that row.
  const [actingOn, setActingOn] = useState(null);
  const [actionError, setActionError] = useState(null);

  // The request awaiting a confirmed Reject (null when closed), held whole so the dialog can name it.
  const [confirmingReject, setConfirmingReject] = useState(null);
  const cancelRejectRef = useRef(null);

  // Booked donation visits (Business Rule 29), loaded on their own so a failure here never blanks the dashboard.
  const [visits, setVisits] = useState({ rows: null, error: null });
  const loadVisits = useCallback(() => {
    getUpcomingBookings()
      .then((rows) => setVisits({ rows, error: null }))
      .catch((err) => setVisits((current) => ({ rows: current.rows, error: err.message })));
  }, []);
  useEffect(() => { loadVisits(); }, [loadVisits]);

  /**
   * Loads the screen's three calls together; reused after an action, since contributing changes the cards
   * and the stock table.
   */
  const load = useCallback(async () => {
    const [inventory, dashboardData, requestList] = await Promise.all([
      getInventory(bloodBankId),
      getBankDashboard(bloodBankId),
      getRequests(bloodBankId),
    ]);
    return { inventory, dashboardData, requestList };
  }, [bloodBankId]);

  // Quiet re-reads: no spinner, never two at once, stopped when the page closes (lib/requestRefresh.js).
  // Rows keep their key, so an open units box, the Decline dialog and the scroll position survive them.
  const refresherRef = useRef(null);
  useEffect(() => {
    const refresher = createRefresher(load, ({ inventory, dashboardData, requestList }) => {
      setStock(inventory);
      setDashboard(dashboardData);
      setRequests(requestList);
    });
    refresherRef.current = refresher;
    return () => refresher.stop();
  }, [load]);
  const refresh = useCallback(() => refresherRef.current?.background(), []);

  // Any request notice or low-stock alert re-reads the screen; so does the 30-second check, because a bank
  // with none of a new request's group gets no NEW_REQUEST yet still lists it (Business Rule 20).
  const { notifications, unreadCount, connected, markAllRead } = useNotifications({
    onNotification: (notification) => {
      if (refreshesBankDashboard(notification.type)) { refresh(); refreshOverview(); }
      if (refreshesBookings(notification.type)) { loadVisits(); refreshOverview(); }
      if (refreshesInventory(notification.type)) refreshOverview();
    },
    onPoll: () => {
      if (onRequests) { refresh(); loadVisits(); }
      if (onOverview) refreshOverview();
    },
  });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    load()
      .then(({ inventory, dashboardData, requestList }) => {
        if (cancelled) return;
        setStock(inventory);
        setDashboard(dashboardData);
        setRequests(requestList);
      })
      .catch((err) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });

    return () => { cancelled = true; };
  }, [load, loadAttempt]);

  /**
   * While the reject dialog is open, Escape closes it and focus lands on Cancel, the safe default
   * for an irreversible action.
   */
  useEffect(() => {
    if (!confirmingReject) return;

    cancelRejectRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") setConfirmingReject(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [confirmingReject]);

  /**
   * Contributes to or declines a request (Business Rule 20); bloodBankId matters only for an ADMIN.
   * A 409 is an ordinary outcome, shown against the row before the screen reloads.
   */
  async function handleAction(requestId, action, units = null) {
    setActingOn(requestId);
    setActionError(null);
    try {
      await actOnRequest(requestId, action, bloodBankId, units);
    } catch (err) {
      setActionError({ requestId, message: err.message });
    }
    // Re-read either way, as a refusal usually means this copy is stale; now() also drops any older quiet read.
    await refresherRef.current?.now();
    setActingOn(null);
  }

  /**
   * Confirmed Reject: the dialog closes first so the row's busy state and any refusal are visible.
   */
  function handleConfirmReject() {
    const requestId = confirmingReject.id;
    setConfirmingReject(null);
    handleAction(requestId, "REJECT");
  }

  return (
    <div className={`bb-root${onOverview ? " is-dashboard" : ""}${mobileMenuOpen ? " is-menu-open" : ""}`}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap');

        .bb-root {
          --navy:       #1C3A5E;
          --navy-soft:  #2A4E77;
          --red:        #C8102E;
          --red-dark:   #A50E26;
          --green:      #1E7F45;
          --amber:      #D98A1F;
          --page-bg:    #F1F2F4;
          --card-bg:    #FFFFFF;
          --ink:        #111111;
          --ink-muted:  #7A7A7A;
          --line:       #E6E8EB;
          --radius:     10px;
          --shadow:     0 2px 10px rgba(0,0,0,0.07);

          font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
          color: var(--ink);
          background: var(--page-bg);
          height: 100vh; min-height: 680px; overflow: hidden;
          display: flex;
          -webkit-font-smoothing: antialiased;
        }
        .bb-root *, .bb-root *::before, .bb-root *::after { box-sizing: border-box; }

        /* ===== SIDEBAR ===== */
        .bb-side {
          flex: 0 0 auto; width: clamp(190px, 17vw, 250px);
          background: var(--navy); display: flex; flex-direction: column;
          padding: clamp(14px, 2.4vh, 26px) clamp(10px, 1vw, 16px);
          gap: clamp(10px, 1.6vh, 18px);
        }
        .bb-brand { display: flex; align-items: center; gap: 9px; padding: 0 6px; }
        .bb-brand-name { font-size: clamp(18px, 1.4vw, 20px); font-weight: 800; letter-spacing: -.02em; line-height: 1; }
        .bb-brand-tag { font-size: 9px; letter-spacing: .1em; color: rgba(255,255,255,.7); margin-top: 4px; font-weight: 600; }
        .bb-role { margin: clamp(2px, .8vh, 8px) 6px 0; font-size: 11px; font-weight: 700; letter-spacing: .1em; color: rgba(255,255,255,.5); }

        .bb-nav { display: flex; flex-direction: column; gap: clamp(2px, .5vh, 5px); }
        .bb-nav button {
          display: flex; align-items: center; gap: 11px; width: 100%; text-align: left;
          background: transparent; border: none; cursor: pointer;
          color: rgba(255,255,255,.86); font-family: inherit;
          font-size: clamp(14px, 1vw, 16px); font-weight: 600;
          padding: clamp(7px, 1.24vh, 12px) 12px; border-radius: 8px;
          transition: background .15s ease, color .15s ease;
        }
        .bb-nav button svg { width: clamp(14px, 2vh, 18px); height: clamp(14px, 2vh, 18px); flex: 0 0 auto; }
        .bb-nav button:hover { background: rgba(255,255,255,.08); color: #FFF; }
        .bb-nav button.is-active { background: var(--navy-soft); color: #FFF; }
        .bb-nav button:focus-visible, .bb-logout:focus-visible { outline: 2px solid #FFF; outline-offset: 2px; }

        .bb-logout {
          margin-top: auto; display: flex; align-items: center; gap: 11px;
          background: rgba(255,255,255,.07); border: none; cursor: pointer; color: #FFF;
          font-family: inherit; font-weight: 600; font-size: clamp(14px, 1vw, 16px);
          padding: clamp(8px, 1.3vh, 13px) 14px; border-radius: 8px;
        }
        .bb-logout:hover { background: rgba(255,255,255,.14); }
        .bb-logout svg { width: clamp(14px, 2vh, 18px); height: clamp(14px, 2vh, 18px); }

        /* ===== MAIN ===== */
        .bb-main {
          flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column;
          padding: clamp(12px, 2.2vh, 24px) clamp(14px, 1.6vw, 28px);
          gap: clamp(9px, 1.6vh, 18px); overflow: hidden;
        }
        .bb-top { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
        .bb-title { font-size: clamp(22px, 2.2vw, 28px); font-weight: 800; letter-spacing: -.025em; }
        .bb-sub { font-size: clamp(13px, 1vw, 14px); color: var(--ink-muted); margin-top: 2px; }
        .bb-top-right { display: flex; align-items: center; gap: clamp(10px, 1vw, 16px); }
        .bb-date { display: flex; align-items: center; gap: 8px; font-size: clamp(13px, 1vw, 14px); font-weight: 600; color: #3A3A3A; }
        .bb-date svg { width: clamp(14px, 2vh, 17px); height: clamp(14px, 2vh, 17px); }
        /* The bell moved to <NotificationBell>, which brings its own styles and
           inherits the tokens declared above. The mockup's .bb-bell rules were a
           fixed red dot that was always on; a count that is sometimes zero cannot
           be drawn with a ::after pseudo-element, and leaving them here would mean
           two sets of bell styles with only one bell. */
        /* ===== SUMMARY CARDS (BloodBankOverview) ===== */
        .bb-stat {
          background: var(--card-bg); border-radius: var(--radius); box-shadow: var(--shadow);
          padding: clamp(9px, 1.5vh, 16px) clamp(11px, 1.1vw, 18px);
          display: flex; align-items: center; justify-content: space-between; gap: 10px;
        }
        .bb-stat-figure { font-size: clamp(22px, 2.3vw, 30px); font-weight: 800; line-height: 1.05; letter-spacing: -.02em; }
        .bb-stat-label { font-size: clamp(13px, 1vw, 15px); font-weight: 700; margin-top: 1px; }
        .bb-stat-note { font-size: 12px; color: var(--ink-muted); margin-top: 2px; }
        .bb-stat-icon { flex: 0 0 auto; width: clamp(30px, 4.6vh, 44px); height: clamp(30px, 4.6vh, 44px); border-radius: 50%; display: grid; place-items: center; }
        .bb-stat-icon svg { width: 52%; height: 52%; }

        /* ===== REJECT CONFIRMATION ===== */
        /* Fixed to the viewport, not the panel: .bb-list scrolls and .bb-root is
           overflow:hidden, so anything absolutely positioned inside the panel
           would be clipped or would scroll away with the row it belongs to. */
        .bb-scrim {
          position: fixed; inset: 0; z-index: 50;
          background: rgba(17, 17, 17, .45);
          display: grid; place-items: center;
          padding: 20px;
        }
        .bb-dialog {
          background: var(--card-bg); border-radius: var(--radius);
          box-shadow: 0 12px 40px rgba(0,0,0,.22);
          width: min(440px, 100%);
          padding: clamp(16px, 2.4vh, 24px) clamp(16px, 1.6vw, 26px);
          display: flex; flex-direction: column; gap: clamp(8px, 1.2vh, 13px);
        }
        .bb-dialog-head { display: flex; align-items: center; gap: 11px; }
        .bb-dialog-icon {
          flex: 0 0 auto; width: 36px; height: 36px; border-radius: 50%;
          background: var(--red); display: grid; place-items: center;
        }
        .bb-dialog-icon svg { width: 52%; height: 52%; }
        .bb-dialog-title { font-size: clamp(14px, 2vh, 17px); font-weight: 800; letter-spacing: -.02em; }
        .bb-dialog-body { font-size: clamp(12px, 1.55vh, 13.5px); line-height: 1.5; color: #3A3A3A; }
        /* The plain "cannot be undone" confirmation — given the same amber the
           "needs attention" states already use on this screen. */
        .bb-dialog-warn {
          font-size: clamp(12px, 1.5vh, 13px); line-height: 1.5; font-weight: 600;
          color: #8A5510; background: #FBF1E3;
          border-left: 3px solid var(--amber); border-radius: 6px;
          padding: clamp(8px, 1.2vh, 12px) clamp(10px, 1vw, 14px);
        }
        /* The stronger warning for an Emergency request this bank could actually
           cover — red rather than amber, the same escalation the stock badges on
           this screen already use between Low and Critical. */
        .bb-dialog-warn--critical {
          color: var(--red-dark); background: #FBE7EA;
          border-left-color: var(--red);
        }
        .bb-dialog-actions { display: flex; justify-content: flex-end; gap: 9px; margin-top: clamp(2px, .6vh, 6px); }
        .bb-dialog-actions button {
          font-family: inherit; font-weight: 700; cursor: pointer;
          font-size: clamp(12px, 1.55vh, 13.5px);
          padding: clamp(8px, 1.15vh, 11px) clamp(13px, 1.3vw, 20px);
          border-radius: 7px; border: 1.5px solid transparent;
        }
        .bb-dialog-cancel { background: #FFF; border-color: var(--line); color: #3A3A3A; }
        .bb-dialog-cancel:hover { background: #F6F7F8; border-color: #C9CDD3; }
        .bb-dialog-confirm { background: var(--red); color: #FFF; }
        .bb-dialog-confirm:hover { background: var(--red-dark); }
        .bb-dialog-actions button:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }

        @media (prefers-reduced-motion: reduce) { .bb-root * { transition: none !important; } }
      `}</style>

      {mobileMenuOpen && <button type="button" className="mobile-menu-backdrop" aria-label="Close navigation menu" onClick={() => setMobileMenuOpen(false)} />}
      <aside className="bb-side" id="bb-sidebar">
        <div className="bb-brand">
          <svg width="28" height="32" viewBox="0 0 34 38" aria-hidden="true">
            <path d="M17 2s13 14 13 22a13 13 0 0 1-26 0C4 16 17 2 17 2z" fill="#C8102E" />
            <path d="M7 24h5l2.5-6 3.5 12 3-8 2 2h5" fill="none" stroke="#FFF" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div>
            <div className="bb-brand-name">
              <span style={{ color: "#C8102E" }}>Blood</span><span style={{ color: "#FFFFFF" }}>Link</span>
            </div>
            <div className="bb-brand-tag">GIVE BLOOD · SAVE LIVES</div>
          </div>
        </div>

        <div className="bb-role">{user.role === "ADMIN" ? "ADMINISTRATOR" : "BLOOD BANK STAFF"}</div>

        <nav className="bb-nav" onClick={() => setMobileMenuOpen(false)}>
          <button
            type="button" className={onOverview ? "is-active" : ""}
            aria-current={onOverview ? "page" : undefined}
            onClick={() => onNavigate("dashboard")}
          >
            <GridIcon /> Dashboard
          </button>
          <button
            type="button" className={onRequests ? "is-active" : ""}
            aria-current={onRequests ? "page" : undefined}
            onClick={() => onNavigate("requests")}
          >
            <InboxIcon /> Requests &amp; Visits
          </button>
          <button type="button" onClick={() => onNavigate("inventory")}><DropletOutlineIcon /> Blood Inventory</button>
          <button type="button" className={activeView === "reports" ? "is-active" : ""} aria-current={activeView === "reports" ? "page" : undefined} onClick={() => onNavigate("reports")}><ChartIcon /> Reports</button>
          <button type="button" onClick={() => onNavigate("donors")}><UsersIcon /> Donors</button>
          <button type="button" onClick={() => onNavigate("history")}><ClockIcon /> Request history</button>
          <button
            type="button" className={onSettings ? "is-active" : ""}
            aria-current={onSettings ? "page" : undefined}
            onClick={() => onNavigate("settings")}
          >
            <GearIcon /> Settings
          </button>
        </nav>

        <button type="button" className="bb-logout" onClick={onSignOut}><LogoutIcon /> Logout</button>
      </aside>

      <main className="bb-main">
        <div className="bb-top">
          <MobileMenuToggle open={mobileMenuOpen} onClick={() => setMobileMenuOpen((open) => !open)} controls="bb-sidebar" />
          <div>
            <div className="bb-title">
              {onSettings ? "Profile Settings" : onRequests ? "Requests & Visits" : (dashboard?.bloodBankName ?? "Blood Bank Dashboard")}
            </div>
            <div className="bb-sub">
              {onSettings ? "Your name, email and password"
                : onRequests ? "Answer hospital requests and see who is booked to donate"
                : "Stock, requests and donations at a glance"}
            </div>
          </div>
          <div className="bb-top-right">
            <div className="bb-date"><CalendarIcon /> Today, {formatHeaderDate(today)}</div>
            <NotificationBell
              notifications={notifications}
              unreadCount={unreadCount}
              connected={connected}
              onMarkAllRead={markAllRead}
            />
            <AccountMenu user={user} onOpenSettings={() => onNavigate("settings")} onSignOut={onSignOut} onUserUpdated={onUserUpdated} />
          </div>
        </div>

        {onSettings && <ProfileSettings onUserUpdated={onUserUpdated} />}

        {onOverview && (
          <BloodBankOverview bloodBankId={bloodBankId} refreshRef={overviewRefreshRef} />
        )}

        {onRequests && (
          <BloodBankRequestsVisits
            requests={requests}
            stock={stock}
            bloodBankId={bloodBankId}
            loading={loading}
            error={error}
            onRetry={() => setLoadAttempt((n) => n + 1)}
            actingOn={actingOn}
            actionError={actionError}
            onContribute={(requestId, units) => handleAction(requestId, "CONTRIBUTE", units)}
            onDecline={(request) => setConfirmingReject(request)}
            onOpenHistory={() => onNavigate("history")}
            visits={visits}
            onRetryVisits={loadVisits}
          />
        )}
      </main>

      {confirmingReject && (
        <RejectConfirmation
          request={confirmingReject}
          stock={stock}
          cancelRef={cancelRejectRef}
          onCancel={() => setConfirmingReject(null)}
          onConfirm={handleConfirmReject}
        />
      )}
    </div>
  );
}

/**
 * Asks before a Decline, which can't be undone: a plain confirmation normally, a stronger warning for an Emergency
 * this bank could cover. A styled dialog; clicking the scrim or Escape cancels.
 */
function RejectConfirmation({ request, stock, cancelRef, onCancel, onConfirm }) {
  const units = `${request.unitsRequested} unit${request.unitsRequested > 1 ? "s" : ""}`;

  // Looks up the same unitsAvailable the stock table shows and judges it against the units still outstanding
  // (Business Rule 20).
  const matchingStock = stock.find((s) => s.bloodType === request.bloodType);
  const bankCanCoverIt = (matchingStock?.unitsAvailable ?? 0) >= request.unitsOutstanding;
  const isUnhelpedEmergency = request.urgencyLevel === "EMERGENCY" && bankCanCoverIt;

  return (
    <div
      className="bb-scrim"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}
    >
      <div
        className="bb-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bb-reject-title"
        aria-describedby="bb-reject-body"
      >
        <div className="bb-dialog-head">
          <div className="bb-dialog-icon"><AlertIcon /></div>
          <div className="bb-dialog-title" id="bb-reject-title">Decline this request?</div>
        </div>

        <div className="bb-dialog-body" id="bb-reject-body">
          {request.hospitalName} asked for <strong>{units} of {request.bloodType}</strong>
          {request.patientReference ? <> for {request.patientReference}</> : null}
          {" "}({titleCase(request.urgencyLevel).toLowerCase()}).
          {request.unitsContributed > 0 && (
            <> {request.unitsContributed} of those units have already been received from other banks,
              leaving <strong>{request.unitsOutstanding}</strong> outstanding.</>
          )}
        </div>

        {isUnhelpedEmergency ? (
          <div className="bb-dialog-warn bb-dialog-warn--critical">
            This is an <strong>Emergency</strong> request, and your bank currently has enough
            units of <strong>{request.bloodType}</strong> to cover what is still outstanding.
            Declining could delay life-saving treatment for the patient. Are you sure?
          </div>
        ) : (
          <div className="bb-dialog-warn">
            Are you sure? This request leaves your queue for good, and your bank will not be able
            to contribute to it afterwards.
          </div>
        )}

        <div className="bb-dialog-actions">
          <button type="button" className="bb-dialog-cancel" ref={cancelRef} onClick={onCancel}>
            Keep request
          </button>
          <button type="button" className="bb-dialog-confirm" onClick={onConfirm}>
            Decline request
          </button>
        </div>
      </div>
    </div>
  );
}

function GridIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>); }
function InboxIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5.5 5h13L21 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-6z"/></svg>); }
function DropletOutlineIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M12 2S5 10 5 14.5a7 7 0 0 0 14 0C19 10 12 2 12 2z"/></svg>); }
function UsersIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.6 3.1-5.6 7-5.6s7 2 7 5.6"/><path d="M17 8.5a3 3 0 1 0 0-.2M18 14.6c2.4.5 4 2.4 4 5.4"/></svg>); }
function ChartIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>); }
function ClockIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>); }
function GearIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><circle cx="12" cy="12" r="3.4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/></svg>); }
function LogoutIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>); }
function CalendarIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>); }
/* The reject dialog's badge — the same warning triangle the Hospital Portal
   already uses for its "Emergency Cases" card, so the two screens agree. */
function AlertIcon() { return (<svg viewBox="0 0 24 24" fill="none" stroke="#FFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17.5v.01"/></svg>); }
