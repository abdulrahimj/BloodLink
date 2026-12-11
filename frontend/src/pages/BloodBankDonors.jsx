import React, { useEffect, useRef, useState } from "react";
import { getDonorRoster, getDonorHistoryAtBank, correctDonorBloodGroup } from "../api/donors.js";
import {
  BLOOD_GROUP_NOTE_MAX, bloodGroupEditProblems, describeBloodGroupEditQuestion,
} from "../lib/bloodGroup.js";
import { RecordDonationModal } from "./BloodBankInventory.jsx";
import { formatFullDate, formatHeaderDate, formatShortDate, initials } from "../lib/dates.js";
import {
  canGoToPreviousPage, canGoToNextPage, clampPageToAvailable, describePage, describeShowingRange,
} from "../lib/pagination.js";
import {
  initialDonorRosterState, applyDonorRosterFilterChange, goToDonorRosterPage,
  buildDonorRosterParams, describeDonorRosterEmptyState, describeDonorEligibility, hasActiveDonorRosterFilters,
  ariaSortForDonorColumn, sortDonorRosterByColumn, clearDonorRosterFilters,
  DONOR_ROSTER_BLOOD_GROUPS, DONOR_ROSTER_ELIGIBILITY_FILTERS, DONOR_ROSTER_PAGE_SIZES,
} from "../lib/donorRoster.js";
import { formatPhoneForDisplay } from "../lib/phoneDisplay.js";
import FilterMenu from "../components/FilterMenu.jsx";
import "../donorRoster.css";
import NotificationBell from "../components/NotificationBell.jsx";
import AccountMenu from "../components/AccountMenu.jsx";
import MobileMenuToggle from "../components/MobileMenuToggle.jsx";
import { useNotifications } from "../realtime/useNotifications.js";

/* BloodLink — Blood Bank: Donors (Business Rule 21): donors with a donation at this bank, paged and filtered,
   with a history side panel and a "Record donation" shortcut reusing RecordDonationModal. */

const ICON = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };
/** The table's columns, in order: used for the skeleton rows and the colSpan of a full-width message. */
const ROSTER_COLUMNS = ["donor", "group", "phone", "last", "elig", "here", "action"];

export default function BloodBankDonors({ bloodBankId, user, onSignOut, onNavigate, onUserUpdated }) {
  const [filters, setFilters] = useState(initialDonorRosterState());
  const [searchText, setSearchText] = useState("");
  const [pageData, setPageData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0); // bumped by "Try again" to fetch the same page again
  const [today] = useState(() => new Date());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedDonor, setSelectedDonor] = useState(null); // a roster row, or null
  const [recordingDonationFor, setRecordingDonationFor] = useState(null); // a roster row, or null
  const [editingGroupFor, setEditingGroupFor] = useState(null); // a roster row, or null

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Debounces the search box so each keystroke isn't a request; kept here so the lib stays pure functions.
  useEffect(() => {
    const handle = setTimeout(() => {
      // Unchanged text (the first render, or a box Clear filters already emptied) keeps the same state: no refetch.
      setFilters((current) => (current.q === searchText ? current : applyDonorRosterFilterChange(current, { q: searchText })));
    }, 350);
    return () => clearTimeout(handle);
  }, [searchText]);

  // The page on screen stays (dimmed) while the next one loads, so the table does not jump between pages or filters.
  useEffect(() => {
    let cancelled = false;
    setError(null);
    setLoading(true);
    getDonorRoster(buildDonorRosterParams(filters), bloodBankId)
      .then((data) => { if (!cancelled) setPageData(data); })
      .catch((err) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [filters, bloodBankId, reloadKey]);

  // Once the real page count is known, pull a stale page number back to the last page.
  useEffect(() => {
    if (!pageData) return;
    const clamped = clampPageToAvailable(filters.page, pageData.totalPages);
    if (clamped !== filters.page) {
      setFilters((current) => goToDonorRosterPage(current, clamped));
    }
  }, [pageData, filters.page]);

  const { notifications, unreadCount, connected, markAllRead } = useNotifications();

  function updateFilter(changes) {
    setFilters((current) => applyDonorRosterFilterChange(current, changes));
  }

  /** A sortable column header clicked: its sort, from page 0; the one already applied changes nothing. */
  function sortBy(sort) {
    setFilters((current) => sortDonorRosterByColumn(current, sort));
  }

  /** "Clear filters": the search box and both menus emptied; the sort and rows per page are kept. */
  function clearFilters() {
    setSearchText("");
    setFilters((current) => clearDonorRosterFilters(current));
  }

  /** After a donation or a blood group edit, close every overlay and reload, since the donor's row changed. */
  async function handleDonorChanged() {
    setRecordingDonationFor(null);
    setEditingGroupFor(null);
    setSelectedDonor(null);
    try {
      const data = await getDonorRoster(buildDonorRosterParams(filters), bloodBankId);
      if (mountedRef.current) setPageData(data);
    } catch {
      // Left as it was; the next load or action will try again.
    }
  }

  const rows = pageData?.content ?? [];
  const totalElements = pageData?.totalElements ?? 0;
  const totalPages = pageData?.totalPages ?? 0;
  const emptyMessage = pageData && !error ? describeDonorRosterEmptyState(totalElements, filters) : null;
  const filtersActive = hasActiveDonorRosterFilters(filters) || searchText.trim() !== "";

  return (
    <div className={`bd-root${mobileMenuOpen ? " is-menu-open" : ""}`}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap');

        .bd-root {
          --navy:#1C3A5E; --navy-soft:#2A4E77; --red:#C8102E; --red-dark:#A50E26;
          --green:#1E7F45; --amber:#D98A1F; --page-bg:#F1F2F4; --card-bg:#FFFFFF;
          --ink:#111111; --ink-muted:#7A7A7A; --line:#E6E8EB;
          --radius:10px; --shadow:0 2px 10px rgba(0,0,0,0.07);

          font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
          color: var(--ink); background: var(--page-bg);
          height: 100vh; min-height: 680px; overflow: hidden; display: flex;
          -webkit-font-smoothing: antialiased;
        }
        .bd-root *, .bd-root *::before, .bd-root *::after { box-sizing: border-box; }

        .bd-side {
          flex: 0 0 auto; width: clamp(190px, 17vw, 250px); background: var(--navy);
          display: flex; flex-direction: column;
          padding: clamp(14px, 2.4vh, 26px) clamp(10px, 1vw, 16px); gap: clamp(10px, 1.6vh, 18px);
        }
        .bd-brand { display: flex; align-items: center; gap: 9px; padding: 0 6px; }
        .bd-brand-name { font-size: clamp(18px, 1.4vw, 20px); font-weight: 800; letter-spacing: -.02em; line-height: 1; }
        .bd-brand-tag { font-size: 9px; letter-spacing: .1em; color: rgba(255,255,255,.7); margin-top: 4px; font-weight: 600; }
        .bd-role { margin: clamp(2px, .8vh, 8px) 6px 0; font-size: 11px; font-weight: 700; letter-spacing: .1em; color: rgba(255,255,255,.5); }
        .bd-nav { display: flex; flex-direction: column; gap: clamp(2px, .5vh, 5px); }
        .bd-nav button {
          display: flex; align-items: center; gap: 11px; width: 100%; text-align: left;
          background: transparent; border: none; cursor: pointer; color: rgba(255,255,255,.86);
          font-family: inherit; font-size: clamp(14px, 1vw, 16px); font-weight: 600;
          padding: clamp(7px, 1.24vh, 12px) 12px; border-radius: 8px; transition: background .15s ease;
        }
        .bd-nav button svg { width: clamp(14px, 2vh, 18px); height: clamp(14px, 2vh, 18px); flex: 0 0 auto; }
        .bd-nav button:hover { background: rgba(255,255,255,.08); color: #FFF; }
        .bd-nav button.is-active { background: var(--navy-soft); color: #FFF; }
        .bd-logout {
          margin-top: auto; display: flex; align-items: center; gap: 11px;
          background: rgba(255,255,255,.07); border: none; cursor: pointer; color: #FFF;
          font-family: inherit; font-weight: 600; font-size: clamp(14px, 1vw, 16px);
          padding: clamp(8px, 1.3vh, 13px) 14px; border-radius: 8px;
        }
        .bd-logout svg { width: clamp(14px, 2vh, 18px); height: clamp(14px, 2vh, 18px); }

        .bd-main {
          flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column;
          padding: clamp(12px, 2.2vh, 24px) clamp(14px, 1.6vw, 28px);
          gap: clamp(9px, 1.6vh, 18px); overflow: hidden;
        }
        .bd-top { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
        .bd-title { font-size: clamp(22px, 2.2vw, 28px); font-weight: 800; letter-spacing: -.025em; }
        .bd-sub { font-size: clamp(13px, 1vw, 14px); color: var(--ink-muted); margin-top: 2px; }
        .bd-top-right { display: flex; align-items: center; gap: clamp(10px, 1vw, 16px); }
        .bd-date { display: flex; align-items: center; gap: 8px; font-size: clamp(13px, 1vw, 14px); font-weight: 600; color: #3A3A3A; }
        .bd-date svg { width: clamp(14px, 2vh, 17px); height: clamp(14px, 2vh, 17px); }

        /* The donor roster table is styled in donorRoster.css (the Admin Console look); these few serve the history panel. */
        .bd-grp { font-weight: 800; letter-spacing: -.02em; }
        .bd-empty { font-size: clamp(12px, 1.5vh, 13px); color: var(--ink-muted); padding: clamp(8px, 1.4vh, 14px) 2px; }
        .bd-error-msg { color: var(--red); font-weight: 600; font-size: clamp(12px, 1.6vh, 14px); }
        .bd-sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

        /* ===== DONOR HISTORY PANEL ===== */
        .bd-panel-backdrop {
          position: fixed; inset: 0; z-index: 30; background: rgba(17,17,17,.45);
          display: flex; justify-content: flex-end;
        }
        .bd-side-panel {
          background: var(--card-bg); width: min(420px, 100%); height: 100%;
          box-shadow: -8px 0 30px rgba(0,0,0,.18); padding: clamp(16px, 2.6vh, 26px);
          display: flex; flex-direction: column; gap: clamp(10px, 1.6vh, 16px); overflow-y: auto;
        }
        .bd-side-panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
        .bd-side-panel-title { font-size: clamp(15px, 2.2vh, 19px); font-weight: 800; letter-spacing: -.02em; }
        .bd-side-panel-sub { font-size: clamp(12px, 1.45vh, 12.5px); color: var(--ink-muted); margin-top: 3px; }
        .bd-panel-close {
          background: transparent; border: none; cursor: pointer; color: var(--ink-muted);
          font-size: 20px; line-height: 1; padding: 2px 6px;
        }
        .bd-history-row {
          display: flex; align-items: center; justify-content: space-between; gap: 8px;
          padding: clamp(7px, 1.1vh, 10px) 0; border-bottom: 1px solid var(--line);
          font-size: clamp(12px, 1.45vh, 13px);
        }
        .bd-history-row:last-child { border-bottom: none; }
        .bd-history-date { font-weight: 600; }
        .bd-history-units { color: var(--ink-muted); }
        .bd-record-btn {
          background: var(--navy); color: #FFF; border: none; border-radius: 8px; cursor: pointer;
          font-family: inherit; font-weight: 700; font-size: clamp(12px, 1.6vh, 13.5px);
          padding: clamp(9px, 1.5vh, 12px); display: flex; align-items: center; justify-content: center; gap: 8px;
        }
        .bd-record-btn:hover { background: var(--navy-soft); }

        /* ===== the Record Donation modal this page reuses from BloodBankInventory.jsx —
           same class names, since that component's JSX refers to them directly. ===== */
        .bi-modal-backdrop {
          position: fixed; inset: 0; background: rgba(17,17,17,.45);
          display: flex; align-items: center; justify-content: center; z-index: 40;
        }
        .bi-modal {
          background: var(--card-bg); border-radius: var(--radius); box-shadow: 0 12px 40px rgba(0,0,0,.25);
          width: min(420px, calc(100vw - 32px)); padding: clamp(16px, 2.6vh, 26px);
          font-family: inherit; color: var(--ink);
        }
        .bi-modal-title { font-size: clamp(15px, 2.2vh, 19px); font-weight: 800; letter-spacing: -.02em; margin-bottom: 4px; }
        .bi-modal-sub { font-size: clamp(12px, 1.5vh, 13px); color: var(--ink-muted); margin-bottom: clamp(12px, 2vh, 18px); }
        .bi-field { display: flex; flex-direction: column; gap: 5px; margin-bottom: clamp(10px, 1.6vh, 15px); }
        .bi-field label { font-size: clamp(12px, 1.4vh, 12.5px); font-weight: 600; color: #3D3D3D; }
        .bi-field select, .bi-field input, .bi-field textarea {
          width: 100%; font-family: inherit; font-size: clamp(12px, 1.6vh, 14px); font-weight: 500;
          color: var(--ink); padding: clamp(8px, 1.35vh, 11px) 12px;
          border: 1.5px solid var(--line); border-radius: 8px; background: #FBFBFC;
        }
        .bi-field select:focus, .bi-field input:focus, .bi-field textarea:focus { outline: none; border-color: var(--navy); background: #FFF; }
        .bi-field textarea { resize: vertical; min-height: 64px; }
        .bi-field-count { font-size: 12px; color: var(--ink-muted); align-self: flex-end; }
        .bi-field-err { font-size: 12px; font-weight: 500; color: var(--red); }
        .bi-field-note { font-size: 12px; font-weight: 600; color: var(--green); }
        .bi-modal-alert {
          background: rgba(200,16,46,.07); border: 1.5px solid rgba(200,16,46,.28); color: #8E0B21;
          border-radius: 8px; padding: clamp(7px, 1.2vh, 10px) 12px;
          font-size: clamp(12px, 1.42vh, 12.5px); font-weight: 500; margin-bottom: clamp(9px, 1.5vh, 14px);
        }
        .bi-modal-actions { display: flex; gap: 10px; margin-top: clamp(4px, 1vh, 8px); }
        .bi-modal-cancel {
          flex: 1 1 auto; background: #FFF; border: 1.5px solid var(--line); border-radius: 8px; cursor: pointer;
          font-family: inherit; font-weight: 700; font-size: clamp(12px, 1.6vh, 13.5px); color: #3D3D3D;
          padding: clamp(9px, 1.5vh, 12px);
        }
        .bi-modal-submit {
          flex: 1 1 auto; background: var(--red); color: #FFF; border: none; border-radius: 8px; cursor: pointer;
          font-family: inherit; font-weight: 700; font-size: clamp(12px, 1.6vh, 13.5px);
          padding: clamp(9px, 1.5vh, 12px);
        }
        .bi-modal-submit:hover { background: var(--red-dark); }
        .bi-modal-submit:disabled { opacity: .65; cursor: progress; }
        .bi-lookup { display: flex; gap: 8px; align-items: flex-start; }
        .bi-lookup input { flex: 1 1 auto; }
        .bi-lookup-btn {
          flex: 0 0 auto; background: var(--navy); color: #FFF; border: none; border-radius: 8px;
          cursor: pointer; font-family: inherit; font-weight: 700; font-size: clamp(12px, 1.55vh, 13px);
          padding: clamp(8px, 1.35vh, 11px) clamp(11px, 1.1vw, 15px); white-space: nowrap;
        }
        .bi-lookup-btn:hover { background: var(--navy-soft); }
        .bi-lookup-btn:disabled { background: #C9CDD3; cursor: not-allowed; }
        .bi-donor-card {
          background: #F6F7F8; border: 1.5px solid var(--line); border-radius: 8px;
          padding: clamp(9px, 1.5vh, 13px) clamp(11px, 1.1vw, 15px); margin-bottom: clamp(10px, 1.7vh, 16px);
        }
        .bi-donor-name { font-size: clamp(12px, 1.75vh, 14.5px); font-weight: 800; letter-spacing: -.01em; }
        .bi-donor-meta { font-size: clamp(12px, 1.35vh, 12px); color: var(--ink-muted); margin-top: 3px; line-height: 1.45; }
        .bi-donor-warn {
          margin-top: 8px; font-size: clamp(12px, 1.35vh, 12px); font-weight: 600; line-height: 1.45;
          color: #8A5510; background: #FBF1E3; border-left: 3px solid var(--amber); border-radius: 6px;
          padding: clamp(7px, 1.1vh, 10px) clamp(9px, .9vw, 12px);
        }
        .bi-donor-ok { margin-top: 8px; font-size: clamp(12px, 1.35vh, 12px); font-weight: 600; color: var(--green); }

        @media (prefers-reduced-motion: reduce) { .bd-root * { transition: none !important; } }
      `}</style>

      {mobileMenuOpen && <button type="button" className="mobile-menu-backdrop" aria-label="Close navigation menu" onClick={() => setMobileMenuOpen(false)} />}
      <aside className="bd-side" id="bd-sidebar">
        <div className="bd-brand">
          <svg width="28" height="32" viewBox="0 0 34 38" aria-hidden="true">
            <path d="M17 2s13 14 13 22a13 13 0 0 1-26 0C4 16 17 2 17 2z" fill="#C8102E" />
            <path d="M7 24h5l2.5-6 3.5 12 3-8 2 2h5" fill="none" stroke="#FFF" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div>
            <div className="bd-brand-name">
              <span style={{ color: "#C8102E" }}>Blood</span><span style={{ color: "#FFFFFF" }}>Link</span>
            </div>
            <div className="bd-brand-tag">GIVE BLOOD · SAVE LIVES</div>
          </div>
        </div>

        <div className="bd-role">{user.role === "ADMIN" ? "ADMINISTRATOR" : "BLOOD BANK STAFF"}</div>

        <nav className="bd-nav" onClick={() => setMobileMenuOpen(false)}>
          <button type="button" onClick={() => onNavigate("dashboard")}><GridIcon /> Dashboard</button>
          <button type="button" onClick={() => onNavigate("requests")}><InboxIcon /> Requests &amp; Visits</button>
          <button type="button" onClick={() => onNavigate("inventory")}><DropletOutlineIcon /> Blood Inventory</button>
          <button type="button" onClick={() => onNavigate("reports")}><ChartIcon /> Reports</button>
          <button type="button" className="is-active"><UsersIcon /> Donors</button>
          <button type="button" onClick={() => onNavigate("history")}><ClockIcon /> Request history</button>
          <button type="button" onClick={() => onNavigate("settings")}><GearIcon /> Settings</button>
        </nav>

        <button type="button" className="bd-logout" onClick={onSignOut}><LogoutIcon /> Logout</button>
      </aside>

      <main className="bd-main">
        <div className="bd-top">
          <MobileMenuToggle open={mobileMenuOpen} onClick={() => setMobileMenuOpen((open) => !open)} controls="bd-sidebar" />
          <div>
            <div className="bd-title">Donors</div>
            <div className="bd-sub">Donors who have donated at this blood bank</div>
          </div>
          <div className="bd-top-right">
            <div className="bd-date"><CalendarIcon /> Today, {formatHeaderDate(today)}</div>
            <NotificationBell
              notifications={notifications}
              unreadCount={unreadCount}
              connected={connected}
              onMarkAllRead={markAllRead}
            />
            <AccountMenu user={user} onOpenSettings={() => onNavigate("settings")} onSignOut={onSignOut} onUserUpdated={onUserUpdated} />
          </div>
        </div>

        {/* One card, as the Admin Console's User Accounts: title and count, a toolbar of search and filter menus applied
            together by the server, a framed table, and the console's pager. */}
        <section className="dr-card" aria-label="Donor roster">
          <div className="dr-head">
            <div className="dr-title">Donor roster</div>
            <div className="dr-head-right">
              {loading && pageData && <span className="dr-busy" role="status">Updating…</span>}
              {pageData && (
                <span className="dr-total">{totalElements.toLocaleString("en-GB")} {totalElements === 1 ? "donor" : "donors"}</span>
              )}
            </div>
          </div>

          <div className="dr-toolbar" role="group" aria-label="Search and filter donors">
            <div className="dr-searchbox">
              <SearchIcon />
              <input
                className="dr-search" type="search" placeholder="Search name or phone…"
                aria-label="Search donors by name or phone"
                value={searchText} onChange={(e) => setSearchText(e.target.value)}
              />
            </div>
            <FilterMenu
              className="dr-menu" ariaLabel="Filter by blood group" allLabel="All blood groups"
              groups={[{ options: DONOR_ROSTER_BLOOD_GROUPS.map((group) => ({ value: group, label: group, tone: "red" })) }]}
              value={filters.bloodType} onChange={(bloodType) => updateFilter({ bloodType })}
            />
            <FilterMenu
              className="dr-menu" ariaLabel="Filter by eligibility" allLabel="Any eligibility"
              groups={[{ options: DONOR_ROSTER_ELIGIBILITY_FILTERS }]}
              value={filters.eligibility} onChange={(eligibility) => updateFilter({ eligibility })}
            />
            {filtersActive && (
              <button type="button" className="dr-clear" onClick={clearFilters}>Clear filters</button>
            )}
          </div>

          {/* Fixed column widths, so the columns stay put from one page to the next; where the table is narrow,
              Donations and then Phone step aside (container queries in donorRoster.css). */}
          <div className="dr-scroll">
            <table className="dr-table">
              <thead>
                <tr>
                  <SortHeader column="name" label="Donor" className="dr-col-donor" filters={filters} onSort={sortBy} />
                  <th className="dr-col-group">Blood group</th>
                  <th className="dr-col-phone">Phone</th>
                  <SortHeader column="lastDonation" label="Last donation" className="dr-col-last" filters={filters} onSort={sortBy} />
                  <th className="dr-col-elig">Eligibility</th>
                  <th className="dr-col-here" title="Donations recorded at this blood bank">Donations</th>
                  <th className="dr-col-action"><span className="bd-sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className={loading && pageData ? "is-updating" : undefined} aria-busy={loading}>
                {/* The first load: grey bars where the rows will be, so the page does not jump when they arrive. */}
                {!pageData && !error && Array.from({ length: 8 }, (_, index) => (
                  <tr key={index} className="dr-skeleton" aria-hidden="true">
                    {ROSTER_COLUMNS.map((column) => <td key={column} className={`dr-col-${column}`}><span /></td>)}
                  </tr>
                ))}
                {error && (
                  <tr>
                    <td colSpan={ROSTER_COLUMNS.length} className="dr-state">
                      <span className="dr-state-icon dr-state-icon--red" aria-hidden="true"><AlertIcon /></span>
                      <span className="dr-state-title">Could not load donors: {error}</span>
                      <button type="button" className="dr-btn" onClick={() => setReloadKey((key) => key + 1)}>Try again</button>
                    </td>
                  </tr>
                )}
                {emptyMessage && (
                  <tr>
                    <td colSpan={ROSTER_COLUMNS.length} className="dr-state">
                      <span className="dr-state-icon" aria-hidden="true"><UsersIcon /></span>
                      <span className="dr-state-title">{emptyMessage}</span>
                      {filtersActive && (
                        <button type="button" className="dr-clear" onClick={clearFilters}>Clear filters</button>
                      )}
                    </td>
                  </tr>
                )}
                {!error && rows.map((row) => {
                  const badge = describeDonorEligibility(
                    row.eligibility, row.eligibleFrom ? formatShortDate(row.eligibleFrom) : null);
                  return (
                    <tr key={row.donorId} className="dr-row" onClick={() => setSelectedDonor(row)}>
                      <td className="dr-col-donor">
                        <div className="dr-donor">
                          <span className="dr-av" aria-hidden="true">{initials(row.fullName)}</span>
                          {/* The name opens the donor's history, as a click anywhere on the row does. */}
                          <button
                            type="button" className="dr-name" title={row.fullName}
                            aria-label={`View ${row.fullName}'s donations at this bank`}
                            onClick={(e) => { e.stopPropagation(); setSelectedDonor(row); }}
                          >
                            {row.fullName}
                          </button>
                        </div>
                      </td>
                      <td className="dr-col-group">
                        {row.bloodType
                          ? <span className="dr-group">{row.bloodType}</span>
                          : <span className="dr-muted" title="Blood group not recorded yet">—</span>}
                      </td>
                      <td className="dr-col-phone">{formatPhoneForDisplay(row.phone)}</td>
                      <td className={`dr-col-last${row.lastDonationDate ? "" : " dr-muted"}`} title="Last donation at any blood bank">
                        {row.lastDonationDate ? formatShortDate(row.lastDonationDate) : "Never"}
                      </td>
                      <td className="dr-col-elig">
                        <span className={`dr-badge dr-badge--${badge.tone}`} title={badge.text}>{badge.text}</span>
                      </td>
                      <td className="dr-col-here">{row.donationsHere}</td>
                      <td className="dr-col-action">
                        {/* Its own action, so the click must not also open the history panel. */}
                        <button
                          type="button" className="dr-btn"
                          aria-label={`Edit ${row.fullName}'s blood group`}
                          onClick={(e) => { e.stopPropagation(); setEditingGroupFor(row); }}
                        >
                          Edit blood group
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* "Showing 1-20 of N", Previous / Next (disabled at either end, and while a page loads) around "Page 1 of N". */}
          <div className="dr-pager">
            <div className="dr-size">
              <span aria-hidden="true">Rows per page</span>
              <FilterMenu
                ariaLabel="Rows per page" compact
                groups={[{ options: DONOR_ROSTER_PAGE_SIZES.map((n) => ({ value: n, label: String(n) })) }]}
                value={filters.size} onChange={(size) => updateFilter({ size })}
              />
            </div>
            <span className="dr-showing">{pageData ? describeShowingRange(filters.page, filters.size, totalElements) : ""}</span>
            <div className="dr-nav">
              <button
                type="button" className="dr-page"
                disabled={!canGoToPreviousPage(filters.page) || loading}
                onClick={() => setFilters((current) => goToDonorRosterPage(current, current.page - 1))}
              >
                <ChevronIcon direction="left" /> Previous
              </button>
              <span className="dr-page-of">{describePage(filters.page, totalPages)}</span>
              <button
                type="button" className="dr-page"
                disabled={!canGoToNextPage(filters.page, totalPages) || loading}
                onClick={() => setFilters((current) => goToDonorRosterPage(current, current.page + 1))}
              >
                Next <ChevronIcon direction="right" />
              </button>
            </div>
          </div>
        </section>
      </main>

      {selectedDonor && (
        <DonorHistoryPanel
          donor={selectedDonor}
          bloodBankId={bloodBankId}
          onClose={() => setSelectedDonor(null)}
          onRecordDonation={() => setRecordingDonationFor(selectedDonor)}
        />
      )}

      {recordingDonationFor && (
        <RecordDonationModal
          bloodBankId={bloodBankId}
          initialPhone={recordingDonationFor.phone}
          onClose={() => setRecordingDonationFor(null)}
          onRecorded={handleDonorChanged}
        />
      )}

      {editingGroupFor && (
        <EditBloodGroupModal
          donor={editingGroupFor}
          onClose={() => setEditingGroupFor(null)}
          onSaved={handleDonorChanged}
        />
      )}
    </div>
  );
}

/**
 * "Edit blood group" (Business Rule 28): the tested group and a required note, then a confirmation step;
 * the checks are lib/bloodGroup.js's, and the server still decides.
 */
function EditBloodGroupModal({ donor, onClose, onSaved }) {
  const [bloodType, setBloodType] = useState("");
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  function handleContinue(event) {
    event.preventDefault();
    const problems = bloodGroupEditProblems({ currentBloodType: donor.bloodType, bloodType, note });
    setFieldErrors(problems);
    setError(null);
    if (Object.keys(problems).length === 0) setConfirming(true);
  }

  async function handleConfirm() {
    setSaving(true);
    setError(null);
    try {
      await correctDonorBloodGroup(donor.donorId, { bloodType, note: note.trim() });
      await onSaved();
    } catch (err) {
      // Back to the form so a field the server refused can be corrected.
      setError(err.message);
      setFieldErrors(err.fieldErrors ?? {});
      setConfirming(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bi-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="bi-modal" onSubmit={handleContinue} noValidate>
        <div className="bi-modal-title">Edit blood group</div>
        <div className="bi-modal-sub">
          {donor.fullName} · {donor.bloodType ? `currently ${donor.bloodType}` : "no group on file"}.
          Use this after a test, when no donation is being recorded.
        </div>

        {error && <div className="bi-modal-alert" role="alert">{error}</div>}

        <div className="bi-field">
          <label htmlFor="edit-group">Blood Group (as tested)</label>
          <select id="edit-group" value={bloodType} disabled={confirming}
                  onChange={(e) => setBloodType(e.target.value)}>
            <option value="">Select tested group…</option>
            {DONOR_ROSTER_BLOOD_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
          {fieldErrors.bloodType && <span className="bi-field-err">{fieldErrors.bloodType}</span>}
        </div>

        <div className="bi-field">
          <label htmlFor="edit-group-note">Note — how or where the test was done</label>
          <textarea id="edit-group-note" value={note} disabled={confirming} maxLength={BLOOD_GROUP_NOTE_MAX}
                    placeholder="e.g. Retested at our lab, sample 4471"
                    onChange={(e) => setNote(e.target.value)} />
          <span className="bi-field-count">{note.length} / {BLOOD_GROUP_NOTE_MAX}</span>
          {fieldErrors.note && <span className="bi-field-err">{fieldErrors.note}</span>}
        </div>

        {confirming ? (
          <div className="bi-donor-warn" role="alert">
            <strong>{describeBloodGroupEditQuestion(donor.fullName, donor.bloodType, bloodType)}</strong>
            <div className="bi-modal-actions">
              <button type="button" className="bi-modal-cancel" onClick={() => setConfirming(false)}>Go back</button>
              <button type="button" className="bi-modal-submit" disabled={saving} onClick={handleConfirm}>
                {saving ? "Saving…" : "Confirm"}
              </button>
            </div>
          </div>
        ) : (
          <div className="bi-modal-actions">
            <button type="button" className="bi-modal-cancel" onClick={onClose}>Cancel</button>
            <button type="submit" className="bi-modal-submit">Continue</button>
          </div>
        )}
      </form>
    </div>
  );
}

/**
 * One donor's history at this bank in a side panel; "Record donation" opens the existing RecordDonationModal,
 * pre-filled with their phone.
 */
function DonorHistoryPanel({ donor, bloodBankId, onClose, onRecordDonation }) {
  const [history, setHistory] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setHistory(null);
    setError(null);
    getDonorHistoryAtBank(donor.donorId, bloodBankId)
      .then((data) => { if (!cancelled) setHistory(data); })
      .catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [donor.donorId, bloodBankId]);

  return (
    <div className="bd-panel-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bd-side-panel" role="dialog" aria-modal="true" aria-label={`${donor.fullName}'s history at this bank`}>
        <div className="bd-side-panel-head">
          <div>
            <div className="bd-side-panel-title">{donor.fullName}</div>
            <div className="bd-side-panel-sub">{donor.phone} · {donor.bloodType ?? "No group on file"}</div>
          </div>
          <button type="button" className="bd-panel-close" onClick={onClose} aria-label="Close">×</button>
        </div>

        <button type="button" className="bd-record-btn" onClick={onRecordDonation}>
          <DropletOutlineIcon /> Record donation
        </button>

        {error && <div className="bd-error-msg">{error}</div>}
        {!error && !history && <div className="bd-sub">Loading history…</div>}
        {!error && history && history.length === 0 && (
          <div className="bd-empty">No donations recorded at this bank yet.</div>
        )}
        {!error && history && history.length > 0 && (
          <div>
            {history.map((item, index) => (
              <div className="bd-history-row" key={index}>
                <span className="bd-history-date">{formatFullDate(item.donationDate)}</span>
                <span className="bd-grp">{item.bloodType}</span>
                <span className="bd-history-units">{item.unitsDonated} unit{item.unitsDonated === 1 ? "" : "s"}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * A column header the roster can be sorted by (Donor A-Z, Last donation newest first), as User Accounts' headers: the
 * word is a button, and an arrow shows the direction while that sort is applied (aria-sort says the same).
 */
function SortHeader({ column, label, className, filters, onSort }) {
  const ariaSort = ariaSortForDonorColumn(filters, column);
  return (
    <th className={className} aria-sort={ariaSort}>
      <button
        type="button" className={`dr-sort${ariaSort === "none" ? "" : " is-sorted"}`}
        title={ariaSort === "none" ? `Sort by ${label}` : undefined} onClick={() => onSort(column)}
      >
        {label}
        <SortIcon state={ariaSort} />
      </button>
    </th>
  );
}

/* Up for ascending, down for descending, both for a column that is not sorted (shown on hover only). */
function SortIcon({ state }) {
  const d = state === "ascending" ? "M12 19V5M6 11l6-6 6 6" : state === "descending" ? "M12 5v14M6 13l6 6 6-6" : "M8 9l4-4 4 4M8 15l4 4 4-4";
  return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><path d={d}/></svg>);
}
function SearchIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>); }
function ChevronIcon({ direction }) {
  return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><path d={direction === "left" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"}/></svg>);
}
function AlertIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>); }
function GridIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>); }
function InboxIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5.5 5h13L21 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-6z"/></svg>); }
function DropletOutlineIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M12 2S5 10 5 14.5a7 7 0 0 0 14 0C19 10 12 2 12 2z"/></svg>); }
function TruckIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M2 7h11v10H2zM13 10h4.5l3.5 3.5V17h-8"/><circle cx="6.5" cy="18.5" r="1.8"/><circle cx="17" cy="18.5" r="1.8"/></svg>); }
function UsersIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.6 3.1-5.6 7-5.6s7 2 7 5.6"/><path d="M17 8.5a3 3 0 1 0 0-.2M18 14.6c2.4.5 4 2.4 4 5.4"/></svg>); }
function ChartIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>); }
function ClockIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>); }
function GearIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><circle cx="12" cy="12" r="3.4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/></svg>); }
function LogoutIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>); }
function CalendarIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>); }
