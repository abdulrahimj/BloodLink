import React, { useCallback, useEffect, useRef, useState } from "react";
import { getBloodBanks } from "../api/bloodBanks.js";
import { getInventory } from "../api/inventory.js";
import { getRequests, submitBloodRequest } from "../api/requests.js";
import { formatDateTime, formatHeaderDate, formatRelativeTime } from "../lib/dates.js";
import { canCancelRequest } from "../lib/requestCancellation.js";
import { createRefresher, isRequestNotice } from "../lib/requestRefresh.js";
import CancelRequestDialog from "../components/CancelRequestDialog.jsx";
import RequestHistoryPanel from "../components/RequestHistoryPanel.jsx";
import NotificationBell from "../components/NotificationBell.jsx";
import AccountMenu from "../components/AccountMenu.jsx";
import MobileMenuToggle from "../components/MobileMenuToggle.jsx";
import ProfileSettings from "../components/ProfileSettings.jsx";
import { useNotifications } from "../realtime/useNotifications.js";
import HospitalReports from "./HospitalReports.jsx";
import HospitalOverview from "./HospitalOverview.jsx";
import "../hospitalDashboard.css";

/* BloodLink — Hospital Portal (the hospital half of Figure 3.5). The Dashboard is a read-only summary
   (HospitalOverview, Business Rule 43); requests are raised and followed on Blood Requests; Request History,
   Blood Availability, Reports and Settings follow. A request notice triggers a reload, never a patch. */

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];

/** The form's three buttons, paired with the UrgencyLevel enum they post. */
const URGENCIES = [
  { label: "Routine", value: "ROUTINE" },
  { label: "Urgent", value: "URGENT" },
  { label: "Emergency", value: "EMERGENCY" },
];

/** PENDING -> Pending, EMERGENCY -> Emergency: the enum name as the mockup's
 *  badge text and CSS class suffixes already spell it. */
function titleCase(value) {
  return value.charAt(0) + value.slice(1).toLowerCase();
}

/** Keeps each bank's stock and status beside a citywide total for the detailed availability table. */
function availabilityTableRows(banks, inventoriesByBank) {
  return BLOOD_GROUPS.map((group) => {
    const bankRows = banks.map((bank, index) => {
      const stock = inventoriesByBank[index]?.find((row) => row.bloodType === group);
      return {
        bankId: bank.id,
        bankName: bank.name,
        units: stock?.unitsAvailable ?? 0,
        status: stock?.status ?? "CRITICAL",
      };
    });
    return {
      group,
      totalUnits: bankRows.reduce((total, bank) => total + bank.units, 0),
      banks: bankRows,
    };
  });
}

/** Most recent stock change reported by any bank and blood group, or null if no stock was recorded. */
function latestStockUpdate(inventoriesByBank) {
  return inventoriesByBank
    .flat()
    .map((row) => row.lastUpdated)
    .filter(Boolean)
    .reduce((latest, candidate) => !latest || Date.parse(candidate) > Date.parse(latest) ? candidate : latest, null);
}

/** Each page's heading and the line under it; the Dashboard's heading is the hospital's own name. */
const PAGE_TITLES = {
  requests: "Blood Requests",
  history: "Request History",
  availability: "Blood Availability",
  reports: "Hospital Reports",
  settings: "Profile Settings",
};
const PAGE_SUBTITLES = {
  dashboard: "Your hospital's requests and the blood in Makeni at a glance",
  requests: "Send a request and follow it until the blood arrives",
  history: "Your hospital's fulfilled, rejected and cancelled requests",
  availability: "Current usable stock across Makeni blood banks",
  reports: "Request demand and fulfillment over time",
  settings: "Your name, email and password",
};

export default function HospitalDashboard({ hospital, user, onSignOut, onUserUpdated }) {
  // The selected portal view; the form's half-typed contents survive,
  // as this component stays mounted.
  const [view, setView] = useState("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Switches page at once: no fade. The cross-fade this used to run (a View Transition) showed both pages
  // half-transparent and washed the navy sidebar out to pale blue-grey on every click, which read as a blink.
  function navigateToView(nextView) {
    if (nextView === view) return;
    setView(nextView);
  }

  const [group, setGroup] = useState("O-");
  const [units, setUnits] = useState(2);
  const [urgency, setUrgency] = useState("EMERGENCY");
  const [ward, setWard] = useState("");

  const [requests, setRequests] = useState([]);
  const [availabilityRows, setAvailabilityRows] = useState([]);
  const [stockUpdatedAt, setStockUpdatedAt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);
  const [formNotice, setFormNotice] = useState(null);
  const [today] = useState(() => new Date());

  // The request in the Cancel box (Business Rule 35), and a refusal shown against its row afterwards.
  const [cancelling, setCancelling] = useState(null);
  const [cancelRefusal, setCancelRefusal] = useState(null);

  // A short line after a cancellation, since the row leaves the open list.
  const [listNotice, setListNotice] = useState(null);

  /**
   * Loads the open requests (Blood Requests) and per-bank availability (Blood Availability); a bank's contribution
   * triggers refresh below. Finished requests are on Request History; the Dashboard reads its own figures.
   */
  const load = useCallback(async () => {
    const [myRequests, banks] = await Promise.all([getRequests(), getBloodBanks()]);
    // Sequential rather than folded into the Promise.all above: which banks exist
    // is only known once that first call returns.
    const inventories = await Promise.all(banks.map((bank) => getInventory(bank.id)));
    return { myRequests, banks, inventories };
  }, []);

  // Quiet re-reads: no spinner, never two at once, stopped when the page closes (lib/requestRefresh.js).
  // They never touch the form or an open Cancel box, so nothing the clerk is doing is reset.
  const refresherRef = useRef(null);
  useEffect(() => {
    const refresher = createRefresher(load, ({ myRequests, banks, inventories }) => {
      setRequests(myRequests);
      setAvailabilityRows(availabilityTableRows(banks, inventories));
      setStockUpdatedAt(latestStockUpdate(inventories));
    });
    refresherRef.current = refresher;
    return () => refresher.stop();
  }, [load]);
  const refresh = useCallback(() => refresherRef.current?.background(), []);

  // The Dashboard's own quiet re-read, set by HospitalOverview while it is open.
  const overviewRefreshRef = useRef(null);

  // A request notice (units arrived, fulfilled, declined by every bank) re-reads the request list and the Dashboard;
  // the 30-second check catches anything a dropped live connection missed, and keeps stock figures current.
  const { notifications, unreadCount, connected, markAllRead } = useNotifications({
    onNotification: (notification) => {
      if (!isRequestNotice(notification.type)) return;
      refresh();
      overviewRefreshRef.current?.();
    },
    onPoll: () => {
      if (view === "dashboard") overviewRefreshRef.current?.();
      if (view === "requests" || view === "availability") refresh();
    },
  });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    load()
      .then(({ myRequests, banks, inventories }) => {
        if (cancelled) return;
        setRequests(myRequests);
        setAvailabilityRows(availabilityTableRows(banks, inventories));
        setStockUpdatedAt(latestStockUpdate(inventories));
      })
      .catch((err) => { if (!cancelled) setError(err.message); })
      // Cleared last, so the panels never render for a frame with the data still
      // empty — otherwise a full request list flashes "No requests yet" first.
      .finally(() => { if (!cancelled) setLoading(false); });

    return () => { cancelled = true; };
  }, [load]);

  /**
   * Submits the form and puts the new request straight at the top of the tracking
   * list from the 201 response, so the clerk sees it land without a refetch.
   */
  async function handleSubmit() {
    setSubmitting(true);
    setFormError(null);
    setFormNotice(null);
    try {
      const created = await submitBloodRequest({
        bloodType: group,
        unitsRequested: Number(units),
        urgencyLevel: urgency,
        patientReference: ward,
      });
      // A quiet read begun before the submit would not include it, so it is discarded.
      refresherRef.current?.invalidate();
      setRequests((current) => [created, ...current]);
      setListNotice(null);
      // Read again quietly, so every figure matches the server.
      refresh();
      setFormNotice(`Request sent — ${created.unitsRequested} unit${created.unitsRequested > 1 ? "s" : ""} of ${created.bloodType}.`);
      // Only the ward clears: the group and urgency a ward is working through are
      // usually the same across consecutive requests, so re-typing them is friction.
      setWard("");
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  /** The server accepted: a cancelled request is finished, so it leaves this list for Request history (Rule 36). */
  function handleCancelled(updated) {
    setCancelling(null);
    setCancelRefusal(null);
    refresherRef.current?.invalidate();
    setRequests((current) => current.filter((r) => r.id !== updated.id));
    setListNotice(`Request #${updated.reference} was cancelled. It is now in Request history.`);
    refresh();
  }

  /** A 409: the request closed a moment ago, so the row says why and the list is read afresh. */
  function handleCancelRefused(message) {
    setCancelRefusal({ requestId: cancelling.id, message });
    setCancelling(null);
    refresherRef.current?.now();
  }

  return (
    <div className={`hp-root${mobileMenuOpen ? " is-menu-open" : ""}${view === "dashboard" ? " is-dashboard" : ""}`}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap');

        /* ===== THEME TOKENS — same palette as the other portals ===== */
        .hp-root {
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
          height: 100vh;
          min-height: 680px;
          overflow: hidden;
          display: flex;
          -webkit-font-smoothing: antialiased;
        }
        .hp-root *, .hp-root *::before, .hp-root *::after { box-sizing: border-box; }

        /* ===== SIDEBAR ===== */
        .hp-side {
          flex: 0 0 auto;
          width: clamp(190px, 17vw, 250px);
          background: var(--navy);
          display: flex;
          flex-direction: column;
          padding: clamp(14px, 2.4vh, 26px) clamp(10px, 1vw, 16px);
          gap: clamp(10px, 1.6vh, 18px);
        }
        .hp-brand { display: flex; align-items: center; gap: 9px; padding: 0 6px; }
        .hp-brand-name { font-size: clamp(18px, 1.4vw, 20px); font-weight: 800; letter-spacing: -.02em; line-height: 1; }
        .hp-brand-tag { font-size: 9px; letter-spacing: .1em; color: rgba(255,255,255,.7); margin-top: 4px; font-weight: 600; }
        .hp-role { margin: clamp(2px, .8vh, 8px) 6px 0; font-size: 11px; font-weight: 700; letter-spacing: .1em; color: rgba(255,255,255,.5); }

        .hp-nav { display: flex; flex-direction: column; gap: clamp(2px, .5vh, 5px); margin-top: clamp(4px, 1.2vh, 12px); }
        .hp-nav button {
          display: flex; align-items: center; gap: 11px;
          width: 100%; text-align: left;
          background: transparent; border: none; cursor: pointer;
          color: rgba(255,255,255,.86);
          font-family: inherit;
          font-size: clamp(14px, 1vw, 16px);
          font-weight: 600;
          padding: clamp(7px, 1.24vh, 12px) 12px;
          border-radius: 8px;
          transition: background .15s ease, color .15s ease;
        }
        .hp-nav button svg { width: clamp(14px, 2vh, 18px); height: clamp(14px, 2vh, 18px); flex: 0 0 auto; }
        .hp-nav button:hover { background: rgba(255,255,255,.08); color: #FFF; }
        .hp-nav button.is-active { background: var(--navy-soft); color: #FFF; }
        .hp-nav button:focus-visible, .hp-logout:focus-visible { outline: 2px solid #FFF; outline-offset: 2px; }

        .hp-logout {
          margin-top: auto;
          display: flex; align-items: center; gap: 11px;
          background: rgba(255,255,255,.07);
          border: none; cursor: pointer; color: #FFF;
          font-family: inherit; font-weight: 600;
          font-size: clamp(14px, 1vw, 16px);
          padding: clamp(8px, 1.3vh, 13px) 14px;
          border-radius: 8px;
        }
        .hp-logout:hover { background: rgba(255,255,255,.14); }
        .hp-logout svg { width: clamp(14px, 2vh, 18px); height: clamp(14px, 2vh, 18px); }

        /* ===== MAIN ===== */
        .hp-main {
          flex: 1 1 auto; min-width: 0;
          display: flex; flex-direction: column;
          padding: clamp(12px, 2.2vh, 24px) clamp(14px, 1.6vw, 28px);
          gap: clamp(9px, 1.6vh, 18px);
          overflow: hidden;
        }

        .hp-top { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
        .hp-title { font-size: clamp(22px, 2.2vw, 28px); font-weight: 800; letter-spacing: -.025em; }
        .hp-sub { font-size: clamp(13px, 1vw, 14px); color: var(--ink-muted); margin-top: 2px; }
        .hp-top-right { display: flex; align-items: center; gap: clamp(10px, 1vw, 16px); }
        .hp-date {
          display: flex; align-items: center; gap: 8px;
          font-size: clamp(13px, 1vw, 14px); font-weight: 600; color: #3A3A3A;
        }
        .hp-date svg { width: clamp(14px, 2vh, 17px); height: clamp(14px, 2vh, 17px); }
        /* The bell moved to <NotificationBell>, which brings its own styles and
           inherits the tokens declared above. The mockup's .hp-bell rules were a
           fixed red dot that was always on; a count that is sometimes zero cannot
           be drawn with a ::after pseudo-element, and leaving them here would mean
           two sets of bell styles with only one bell. */
        /* ===== STAT CARDS (the Dashboard's, HospitalOverview) ===== */
        .hp-stat {
          background: var(--card-bg); border-radius: var(--radius); box-shadow: var(--shadow);
          padding: clamp(9px, 1.5vh, 16px) clamp(11px, 1.1vw, 18px);
          display: flex; align-items: center; justify-content: space-between; gap: 10px;
        }
        .hp-stat-figure { font-size: clamp(22px, 2.3vw, 30px); font-weight: 800; line-height: 1.05; letter-spacing: -.02em; }
        .hp-stat-label { font-size: clamp(13px, 1vw, 15px); font-weight: 700; margin-top: 1px; }
        .hp-stat-note { font-size: 12px; color: var(--ink-muted); margin-top: 2px; }
        .hp-stat-icon {
          flex: 0 0 auto;
          width: clamp(30px, 4.6vh, 44px); height: clamp(30px, 4.6vh, 44px);
          border-radius: 50%; display: grid; place-items: center;
        }
        .hp-stat-icon svg { width: 52%; height: 52%; }

        /* ===== PANELS ===== */
        .hp-panels {
          flex: 1 1 auto; min-height: 0;
          display: grid; grid-template-columns: 1fr 1.25fr;
          gap: clamp(9px, 1.1vw, 18px);
        }
        .hp-col { min-height: 0; display: flex; flex-direction: column; gap: clamp(9px, 1.1vh, 16px); }
        .hp-panel {
          background: var(--card-bg); border-radius: var(--radius); box-shadow: var(--shadow);
          padding: clamp(11px, 1.7vh, 18px) clamp(12px, 1.2vw, 20px);
          display: flex; flex-direction: column; min-height: 0;
        }
        .hp-panel-head { flex: 0 0 auto; display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-bottom: clamp(7px, 1.2vh, 13px); }
        .hp-panel-title { font-size: clamp(15px, 1.2vw, 17px); font-weight: 700; letter-spacing: -.01em; }
        .hp-panel-link { font-size: 13px; font-weight: 600; color: var(--red); cursor: pointer; }
        .hp-link-btn { background: transparent; border: none; padding: 0; font-family: inherit; }
        .hp-link-btn:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }

        /* ===== FORM ===== */
        .hp-form { display: flex; flex-direction: column; gap: clamp(7px, 1.25vh, 13px); min-height: 0; }
        .hp-field { display: flex; flex-direction: column; gap: 4px; }
        .hp-label { font-size: clamp(12px, 1.35vh, 12px); font-weight: 600; color: #444; }
        .hp-input, .hp-select {
          font-family: inherit;
          font-size: clamp(12px, 1.6vh, 14px);
          font-weight: 500; color: var(--ink);
          padding: clamp(7px, 1.15vh, 11px) 12px;
          border: 1.5px solid var(--line); border-radius: 7px;
          background: #FBFBFC; width: 100%;
        }
        .hp-input:focus, .hp-select:focus { outline: none; border-color: var(--navy); background: #FFF; }
        .hp-row { display: grid; grid-template-columns: 1fr 1fr; gap: clamp(8px, .8vw, 12px); }

        .hp-urgency { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
        .hp-urgency button {
          font-family: inherit; cursor: pointer;
          font-size: clamp(12px, 1.38vh, 12.5px); font-weight: 700;
          padding: clamp(6px, 1.1vh, 10px) 4px;
          border-radius: 7px; border: 1.5px solid var(--line);
          background: #FBFBFC; color: #555;
          transition: all .15s ease;
        }
        .hp-urgency button:hover { border-color: #C9CDD3; }
        .hp-urgency button.on-routine   { background: #EAF4EE; border-color: var(--green); color: var(--green); }
        .hp-urgency button.on-urgent    { background: #FBF1E3; border-color: var(--amber); color: #A8690F; }
        .hp-urgency button.on-emergency { background: #FBE9EC; border-color: var(--red);   color: var(--red); }

        .hp-submit {
          margin-top: auto;
          display: flex; align-items: center; justify-content: center; gap: 9px;
          background: var(--red); color: #FFF; border: none; border-radius: 8px;
          font-family: inherit; font-weight: 700;
          font-size: clamp(12px, 1.8vh, 15px);
          padding: clamp(9px, 1.5vh, 14px);
          cursor: pointer; transition: background .15s ease;
        }
        .hp-submit:hover { background: var(--red-dark); }
        .hp-submit svg { width: clamp(14px, 2vh, 17px); height: clamp(14px, 2vh, 17px); }
        .hp-submit:disabled { background: #C9CDD3; cursor: not-allowed; }

        /* ===== DETAILED BLOOD AVAILABILITY ===== */
        .hp-availability-page { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: clamp(9px, 1.2vh, 14px); padding: 2px 2px 12px; }
        .hp-availability-panel { background: var(--card-bg); border-radius: var(--radius); box-shadow: var(--shadow); padding: clamp(12px, 1.7vh, 18px) clamp(12px, 1.4vw, 20px); }
        .hp-availability-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; margin-bottom: 12px; }
        .hp-availability-heading { font-size: clamp(15px, 1.2vw, 17px); font-weight: 700; }
        .hp-availability-note { color: var(--ink-muted); font-size: 12px; line-height: 1.45; margin-top: 3px; }
        .hp-availability-updated { flex: 0 0 auto; text-align: right; color: var(--ink-muted); font-size: 12px; line-height: 1.4; }
        .hp-availability-updated strong { display: block; color: var(--ink); font-weight: 700; }
        .hp-availability-scroll-note { color: var(--ink-muted); font-size: 12px; margin: 0 0 7px; }
        .hp-availability-table-wrap { width: 100%; overflow-x: auto; border: 1px solid var(--line); border-radius: 8px; }
        .hp-availability-table { width: 100%; min-width: 620px; border-collapse: collapse; }
        .hp-availability-table th { padding: 10px 12px; background: #F8F9FA; color: var(--ink-muted); font-size: 12px; font-weight: 700; text-align: left; white-space: nowrap; border-bottom: 1px solid var(--line); }
        .hp-availability-table td { padding: 10px 12px; font-size: 13px; border-bottom: 1px solid var(--line); vertical-align: middle; }
        .hp-availability-table tbody tr:last-child td { border-bottom: 0; }
        .hp-availability-group { font-weight: 800; color: var(--navy); }
        .hp-availability-total { font-weight: 800; white-space: nowrap; }
        .hp-availability-bank { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
        .hp-availability-badge { display: inline-flex; align-items: center; border-radius: 20px; padding: 3px 8px; font-size: 11px; font-weight: 700; white-space: nowrap; }
        .hp-availability-badge--sufficient { color: var(--green); background: #EAF4EE; }
        .hp-availability-badge--low { color: #A8690F; background: #FBF1E3; }
        .hp-availability-badge--critical { color: var(--red); background: #FBE9EC; }
        .hp-availability-legend { display: flex; flex-wrap: wrap; gap: 8px 16px; margin-top: 11px; }
        .hp-availability-legend span { display: inline-flex; align-items: center; gap: 5px; color: var(--ink-muted); font-size: 12px; }
        .hp-availability-legend i { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
        .hp-availability-empty { color: var(--ink-muted); font-size: 13px; padding: 14px 2px; }

        /* ===== REQUEST LIST ===== */
        .hp-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: clamp(4px, .75vh, 8px); }
        .hp-item {
          display: flex; align-items: center; gap: clamp(8px, .8vw, 12px);
          padding: clamp(5px, .95vh, 9px) clamp(7px, .7vw, 11px);
          border: 1px solid var(--line); border-radius: 8px;
        }
        .hp-item-group {
          flex: 0 0 auto;
          width: clamp(28px, 4.2vh, 38px); height: clamp(28px, 4.2vh, 38px);
          border-radius: 50%; background: #FBE9EC; color: var(--red);
          display: grid; place-items: center;
          font-weight: 800; font-size: clamp(12px, 1.4vh, 12.5px); letter-spacing: -.02em;
        }
        .hp-item-body { flex: 1 1 auto; min-width: 0; }
        .hp-item-main { font-size: clamp(12px, 1.55vh, 13.5px); font-weight: 700; }
        .hp-item-sub {
          font-size: 12px; color: var(--ink-muted); margin-top: 1px;
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        }
        .hp-badge {
          flex: 0 0 auto;
          font-size: 12px; font-weight: 700;
          padding: 4px clamp(7px, .7vw, 11px); border-radius: 20px; color: #FFF;
        }
        .hp-b-pending   { background: var(--amber); }
        /* Part way there (Business Rule 20): green, because units really have
           arrived — the line underneath says how many, and how many have not. */
        .hp-b-partially-fulfilled { background: var(--green); }
        .hp-b-fulfilled { background: var(--navy); }
        .hp-b-rejected  { background: var(--red); }
        .hp-b-cancelled { background: #5F6570; }

        /* Outlined, not filled: it withdraws a request, so it must not compete with the badge beside it. */
        .hp-item-cancel {
          flex: 0 0 auto; background: transparent; color: var(--red);
          border: 1.5px solid var(--line); border-radius: 6px; cursor: pointer;
          font-family: inherit; font-weight: 700; font-size: 12px;
          padding: clamp(4px, .75vh, 7px) clamp(7px, .7vw, 11px);
        }
        .hp-item-cancel:hover { background: #FBE9EC; border-color: var(--red); }
        .hp-item-cancel:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }
        /* Grey, like the badge: the same line shape as the green progress line, for a closed request. */
        .hp-item-cancelled {
          font-size: 12px; font-weight: 600;
          color: #5F6570; margin-top: 2px; line-height: 1.35; overflow-wrap: anywhere;
        }
        .hp-item-error {
          font-size: 12px; font-weight: 600;
          color: var(--red); margin-top: 2px; line-height: 1.35;
        }

        /* "2 of 4 units received · 2 still to come · from …". Wraps rather than
           truncating like .hp-item-sub above: every part of it is load-bearing,
           and an ellipsis would cut off the banks' names. */
        .hp-item-progress {
          font-size: 12px; font-weight: 600;
          color: var(--green); margin-top: 2px; line-height: 1.35;
        }

        /* Wiring states — additive, same tokens, for real async data and a real form. */
        .hp-loading, .hp-error { flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; text-align: center; }
        .hp-error-msg { color: var(--red); font-weight: 600; font-size: clamp(12px, 1.6vh, 14px); }
        .hp-empty { font-size: clamp(12px, 1.5vh, 13px); color: var(--ink-muted); padding: clamp(8px, 1.4vh, 14px) 2px; }
        .hp-form-msg { font-size: clamp(12px, 1.35vh, 12px); font-weight: 600; line-height: 1.35; }
        .hp-form-msg--error { color: var(--red); }
        .hp-form-msg--ok { color: var(--green); }

        @media (prefers-reduced-motion: reduce) { .hp-root * { transition: none !important; } }
      `}</style>

      {/* ================= SIDEBAR ================= */}
      {mobileMenuOpen && <button type="button" className="mobile-menu-backdrop" aria-label="Close navigation menu" onClick={() => setMobileMenuOpen(false)} />}
      <aside className="hp-side" id="hp-sidebar">
        <div className="hp-brand">
          <svg width="28" height="32" viewBox="0 0 34 38" aria-hidden="true">
            <path d="M17 2s13 14 13 22a13 13 0 0 1-26 0C4 16 17 2 17 2z" fill="#C8102E" />
            <path d="M7 24h5l2.5-6 3.5 12 3-8 2 2h5" fill="none" stroke="#FFF"
                  strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div>
            <div className="hp-brand-name">
              <span style={{ color: "#C8102E" }}>Blood</span>
              <span style={{ color: "#FFFFFF" }}>Link</span>
            </div>
            <div className="hp-brand-tag">GIVE BLOOD · SAVE LIVES</div>
          </div>
        </div>

        <div className="hp-role">{user.role === "ADMIN" ? "ADMINISTRATOR" : "HOSPITAL STAFF"}</div>

        {/* Dashboard, Blood Requests, Request History, Blood Availability, Reports and Settings. */}
        <nav className="hp-nav" onClick={() => setMobileMenuOpen(false)}>
          <button
            type="button" className={view === "dashboard" ? "is-active" : ""}
            aria-current={view === "dashboard" ? "page" : undefined}
            onClick={() => navigateToView("dashboard")}
          >
            <GridIcon /> Dashboard
          </button>
          <button
            type="button" className={view === "requests" ? "is-active" : ""}
            aria-current={view === "requests" ? "page" : undefined}
            onClick={() => navigateToView("requests")}
          >
            <SendNavIcon /> Blood Requests
          </button>
          <button
            type="button" className={view === "history" ? "is-active" : ""}
            aria-current={view === "history" ? "page" : undefined}
            onClick={() => navigateToView("history")}
          >
            <ClockIcon /> Request History
          </button>
          <button
            type="button" className={view === "availability" ? "is-active" : ""}
            aria-current={view === "availability" ? "page" : undefined}
            onClick={() => navigateToView("availability")}
          >
            <DropletIcon /> Blood Availability
          </button>
          <button
            type="button" className={view === "reports" ? "is-active" : ""}
            aria-current={view === "reports" ? "page" : undefined}
            onClick={() => navigateToView("reports")}
          ><ChartIcon /> Reports</button>
          <button
            type="button" className={view === "settings" ? "is-active" : ""}
            aria-current={view === "settings" ? "page" : undefined}
            onClick={() => navigateToView("settings")}
          >
            <GearIcon /> Settings
          </button>
        </nav>

        <button type="button" className="hp-logout" onClick={onSignOut}><LogoutIcon /> Logout</button>
      </aside>

      {/* ================= MAIN ================= */}
      <main className="hp-main">
        <div className="hp-top">
          <MobileMenuToggle open={mobileMenuOpen} onClick={() => setMobileMenuOpen((open) => !open)} controls="hp-sidebar" />
          <div>
            <div className="hp-title">{PAGE_TITLES[view] ?? (hospital.name ?? "Hospital Portal")}</div>
            <div className="hp-sub">{PAGE_SUBTITLES[view]}</div>
          </div>
          <div className="hp-top-right">
            <div className="hp-date"><CalendarIcon /> Today, {formatHeaderDate(today)}</div>
            <NotificationBell
              notifications={notifications}
              unreadCount={unreadCount}
              connected={connected}
              onMarkAllRead={markAllRead}
            />
            <AccountMenu user={user} onOpenSettings={() => navigateToView("settings")} onSignOut={onSignOut} onUserUpdated={onUserUpdated} />
          </div>
        </div>

        {view === "settings" && <ProfileSettings onUserUpdated={onUserUpdated} />}

        {view === "history" && <RequestHistoryPanel side="hospital" />}

        {view === "reports" && <HospitalReports />}

        {view === "availability" && loading && (
          <div className="hp-loading"><div className="hp-sub">Loading blood availability…</div></div>
        )}

        {view === "availability" && !loading && error && (
          <div className="hp-error"><div className="hp-error-msg">{error}</div></div>
        )}

        {view === "availability" && !loading && !error && (
          <section className="hp-availability-page" aria-label="Blood availability by blood group and blood bank">
            <div className="hp-availability-panel">
              <div className="hp-availability-head">
                <div>
                  <div className="hp-availability-heading">Current usable stock</div>
                  <div className="hp-availability-note">Expired units are excluded. Status is based on each bank's own stock.</div>
                </div>
                <div className="hp-availability-updated" aria-live="polite">
                  Latest stock change
                  <strong>{stockUpdatedAt ? formatDateTime(stockUpdatedAt) : "No stock update recorded"}</strong>
                </div>
              </div>

              {availabilityRows[0]?.banks.length === 0 ? (
                <div className="hp-availability-empty">No blood banks are currently available.</div>
              ) : (
                <>
                  <div className="hp-availability-scroll-note">Scroll horizontally on smaller screens to view every blood bank.</div>
                  <div className="hp-availability-table-wrap">
                    <table className="hp-availability-table">
                      <thead>
                        <tr>
                          <th scope="col">Blood group</th>
                          <th scope="col">Total usable units</th>
                          {availabilityRows[0]?.banks.map((bank) => (
                            <th scope="col" key={bank.bankId}>{bank.bankName}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {availabilityRows.map((row) => (
                          <tr key={row.group}>
                            <td className="hp-availability-group">{row.group}</td>
                            <td className="hp-availability-total">{row.totalUnits.toLocaleString("en-GB")} units</td>
                            {row.banks.map((bank) => (
                              <td key={bank.bankId}>
                                <div className="hp-availability-bank">
                                  <strong>{bank.units.toLocaleString("en-GB")} units</strong>
                                  <span className={`hp-availability-badge hp-availability-badge--${bank.status.toLowerCase()}`}>
                                    {titleCase(bank.status)}
                                  </span>
                                </div>
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="hp-availability-legend" aria-label="Stock status guide">
                    <span><i style={{ background: "#1E7F45" }} /> Sufficient</span>
                    <span><i style={{ background: "#D98A1F" }} /> Low</span>
                    <span><i style={{ background: "#C8102E" }} /> Critical</span>
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {view === "dashboard" && <HospitalOverview refreshRef={overviewRefreshRef} onNavigate={navigateToView} />}

        {view === "requests" && loading && (
          <div className="hp-loading"><div className="hp-sub">Loading your requests…</div></div>
        )}

        {view === "requests" && !loading && error && (
          <div className="hp-error"><div className="hp-error-msg">{error}</div></div>
        )}

        {view === "requests" && !loading && !error && (
          <>
            {/* ---- panels ---- */}
            <div className="hp-panels">
              {/* left: request form */}
              <div className="hp-col">
                <div className="hp-panel" style={{ flex: "1 1 auto" }}>
                  <div className="hp-panel-head">
                    <div className="hp-panel-title">Send a Blood Request</div>
                  </div>

                  <div className="hp-form">
                    <div className="hp-row">
                      <div className="hp-field">
                        <label className="hp-label" htmlFor="hp-group">Blood Group</label>
                        <select id="hp-group" className="hp-select" value={group}
                                onChange={(e) => setGroup(e.target.value)}>
                          {BLOOD_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
                        </select>
                      </div>
                      <div className="hp-field">
                        <label className="hp-label" htmlFor="hp-units">Units Required</label>
                        <input id="hp-units" className="hp-input" type="number" min="1" value={units}
                               onChange={(e) => setUnits(e.target.value)} />
                      </div>
                    </div>

                    <div className="hp-field">
                      <span className="hp-label">Urgency Level</span>
                      <div className="hp-urgency">
                        {URGENCIES.map((u) => (
                          <button key={u.value} type="button"
                                  className={urgency === u.value ? `on-${u.label.toLowerCase()}` : ""}
                                  onClick={() => setUrgency(u.value)}>
                            {u.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="hp-field">
                      <label className="hp-label" htmlFor="hp-ward">Patient Ward / Reference</label>
                      <input id="hp-ward" className="hp-input" type="text"
                             placeholder="e.g. Maternity Ward — Bed 12"
                             value={ward} onChange={(e) => setWard(e.target.value)} />
                    </div>

                    {formError && <div className="hp-form-msg hp-form-msg--error">{formError}</div>}
                    {formNotice && <div className="hp-form-msg hp-form-msg--ok">{formNotice}</div>}

                    <button type="button" className="hp-submit" onClick={handleSubmit} disabled={submitting}>
                      <SendIcon /> {submitting ? "Sending…" : "Send Request"}
                    </button>
                  </div>
                </div>
              </div>

              {/* right: the open requests, followed until the blood arrives */}
              <div className="hp-col">
                <div className="hp-panel" style={{ flex: "1 1 auto" }}>
                  <div className="hp-panel-head">
                    <div className="hp-panel-title">Open Requests{requests.length > 0 ? ` (${requests.length})` : ""}</div>
                    <button type="button" className="hp-panel-link hp-link-btn" onClick={() => navigateToView("history")}>
                      Request History
                    </button>
                  </div>
                  <div className="hp-list">
                    {listNotice && <div className="hp-form-msg hp-form-msg--ok" role="status">{listNotice}</div>}
                    {/* A refused cancel on a request that has since left this list has no row left to show it on. */}
                    {cancelRefusal && !requests.some((r) => r.id === cancelRefusal.requestId) && (
                      <div className="hp-item-error" role="alert">{cancelRefusal.message}</div>
                    )}
                    {requests.length === 0 && (
                      <div className="hp-empty">No open requests. Send one with the form; finished ones are on Request History.</div>
                    )}
                    {requests.map((r) => (
                      <div className="hp-item" key={r.id}>
                        <div className="hp-item-group">{r.bloodType}</div>
                        <div className="hp-item-body">
                          <div className="hp-item-main">{r.bloodType} · {r.unitsRequested} Unit{r.unitsRequested > 1 ? "s" : ""}</div>
                          <div className="hp-item-sub">
                            {/* No bank is named until one contributes (Business Rules 6
                                and 20) — saying so is more useful than an empty gap. */}
                            #{r.reference} · {r.lastContributedByBloodBankName ?? (r.status === "CANCELLED" ? "No units supplied" : "Awaiting a blood bank")} · {formatRelativeTime(r.createdAt)}
                            {r.patientReference ? ` · ${r.patientReference}` : ""}
                          </div>
                          {/* Where the blood came from and how much is still coming (Business Rule 20), naming each
                              contributing bank. Only open requests are listed; finished ones are on Request history. */}
                          {r.unitsContributed > 0 && (
                            <div className="hp-item-progress">
                              {r.unitsContributed} of {r.unitsRequested} units received
                              {r.unitsOutstanding > 0 ? ` · ${r.unitsOutstanding} still to come` : ""}
                              {` · ${r.contributions
                                .map((c) => `${c.unitsContributed} from ${c.bloodBankName}`)
                                .join(", ")}`}
                            </div>
                          )}
                          {cancelRefusal?.requestId === r.id && (
                            <div className="hp-item-error" role="alert">{cancelRefusal.message}</div>
                          )}
                        </div>
                        <div className={`hp-badge hp-b-${r.status.toLowerCase().replace(/_/g, "-")}`}>
                          {titleCase(r.status).replace(/_/g, " ")}
                        </div>
                        {canCancelRequest(r) && (
                          <button type="button" className="hp-item-cancel" onClick={() => setCancelling(r)}>
                            Cancel request
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </main>

      {cancelling && (
        <CancelRequestDialog
          request={cancelling}
          onClose={() => setCancelling(null)}
          onCancelled={handleCancelled}
          onRefused={handleCancelRefused}
        />
      )}
    </div>
  );
}

/* ================= ICONS ================= */
const S = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };

function GridIcon() { return (<svg viewBox="0 0 24 24" {...S}><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>); }
function ClockIcon() { return (<svg viewBox="0 0 24 24" {...S}><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>); }
function DropletIcon() { return (<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2S5 10 5 14.5a7 7 0 0 0 14 0C19 10 12 2 12 2z"/></svg>); }
function ChartIcon() { return (<svg viewBox="0 0 24 24" {...S}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>); }
function GearIcon() { return (<svg viewBox="0 0 24 24" {...S}><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 7.5 19.4a1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7H1a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 2.6 7.5a1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 2.7-1.1V1a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H23a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1.6z" transform="scale(0.86) translate(2 2)"/></svg>); }
function LogoutIcon() { return (<svg viewBox="0 0 24 24" {...S}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>); }
function CalendarIcon() { return (<svg viewBox="0 0 24 24" {...S}><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>); }
function SendNavIcon() { return (<svg viewBox="0 0 24 24" {...S}><path d="M12 3s6 6.8 6 11a6 6 0 0 1-12 0c0-4.2 6-11 6-11z"/><path d="M12 11v6M9 14h6"/></svg>); }
function SendIcon() { return (<svg viewBox="0 0 24 24" fill="none" stroke="#FFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>); }
