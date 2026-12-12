import React, { useEffect, useRef, useState } from "react";
import {
  getAdminUsers, getUserCounts, createStaffAccount, updateUserStatus, editAccountDetails, resetUserPassword, removeUserPhoto, getAuditLog,
  getDonationTrends, getTotalDonationCount, getDonorRegistrationTrends, getRequestOutcomes, getDonorReport, createBloodBank, createHospital,
  getPasswordResetRequests, getWaitingPasswordResetCount, closePasswordResetRequest,
} from "../api/admin.js";
import {
  USER_ACCOUNT_PAGE_SIZES, USER_ACCOUNT_STATUSES, USER_ACCOUNT_ROLE_FILTERS, facilityFilterValue,
  initialUserAccountsState, applyUserAccountsChange, goToUserAccountsPage, sortUserAccountsByColumn,
  ariaSortForColumn, buildUserAccountsParams, hasActiveUserAccountFilters, clearUserAccountFilters,
  describeUserAccountsEmptyState, stateAfterAccountCreated, roleCount, formatJoinedDate,
  initialUserAccountsStateForFacility,
} from "../lib/userAccounts.js";
import FilterMenu from "../components/FilterMenu.jsx";
import { describePage, describeShowingRange } from "../lib/pagination.js";
import { formatPhoneForDisplay } from "../lib/phoneDisplay.js";
import { requiredEmailProblem } from "../lib/emailAddress.js";
import { nameProblem } from "../lib/personName.js";
import { livePhoneState, phoneProblem } from "../lib/phoneNumber.js";
import { FACILITY_NAME_MAX_LENGTH, facilityFormProblems, facilityPayload } from "../lib/facilityForm.js";
import { AREA_MAX_LENGTH } from "../lib/areaName.js";
import { tidyTypedText } from "../lib/typedText.js";
import {
  OWN_ACCOUNT_NOTE, RESET_PASSWORD_HINT, TEMPORARY_PASSWORD_NOTE, manageAccountOptions,
  resetConfirmationText, suspendConfirmationText, facilityMoveSummary, REMOVE_PHOTO_HINT, removePhotoConfirmationText,
  accountDetailsProblems, accountDetailsChanged, newPhoneNote,
} from "../lib/manageAccount.js";
import { getBloodBanks } from "../api/bloodBanks.js";
import { getHospitals } from "../api/hospitals.js";
import ProfileSettings from "../components/ProfileSettings.jsx";
import AdminStockPanel from "../components/AdminStockPanel.jsx";
import AdminStockAlerts from "../components/AdminStockAlerts.jsx";
import NotificationBell from "../components/NotificationBell.jsx";
import AccountMenu from "../components/AccountMenu.jsx";
import Avatar from "../components/Avatar.jsx";
import { useNotifications } from "../realtime/useNotifications.js";
import {
  MAX_NOTE_LENGTH, OWN_REQUEST_NOTE, PASSWORD_REQUEST_NOTIFICATION, badgeLabel, noteProblem, requestActions,
  resolutionLabel, telHref, waitingBannerText,
} from "../lib/passwordRequests.js";
import MobileMenuToggle from "../components/MobileMenuToggle.jsx";
import AdminReports from "./AdminReports.jsx";
import { formatDateTime, formatHeaderDate, formatRelativeTime } from "../lib/dates.js";
import {
  AUDIT_LOG_PAGE_SIZES, canGoToPreviousPage, canGoToNextPage,
  clampPageToAvailable, isAuditLogEmpty, describeAuditLogPage,
} from "../lib/auditLogPaging.js";
import { refreshesAdminStock } from "../lib/adminStockPanel.js";
import ExtrudedBar from "../components/ExtrudedBar.jsx";

/* BloodLink — Admin Console: Dashboard (stats and charts), User Accounts (search, create, and a Manage box per account),
   Audit Log, Blood Banks/Hospitals, Reports and Settings, switched from the sidebar. */

/* Shared SVG stroke presets (declared before any component uses them) */
const ICON = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };
const ICON_W = { fill: "none", stroke: "#FFF", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };
const ADMIN_DASHBOARD_MIN_WIDTH = 1100;
const ADMIN_DASHBOARD_MIN_HEIGHT = 720;

/** DONOR -> "Donor", HOSPITAL_STAFF -> "Hospital Staff", matching how the
 *  mockup's own fixture data phrased each role. */
const ROLE_LABEL = {
  DONOR: "Donor",
  HOSPITAL_STAFF: "Hospital Staff",
  BLOOD_BANK_STAFF: "Blood Bank Staff",
  ADMIN: "Administrator",
};

/** Each role's colour in the Role filter menu: the same colours as the role badges in the table. */
const ROLE_TONE = { ADMIN: "amber", BLOOD_BANK_STAFF: "green", HOSPITAL_STAFF: "navy", DONOR: "red" };
/** Each status's colour in the Status filter menu: the same as the status badges. */
const STATUS_TONE = { ACTIVE: "green", SUSPENDED: "red" };

/** ACTIVE -> "Active", SUSPENDED -> "Suspended" — the only two statuses the
 *  backend can return (see AccountStatus); title-cased for display. */
function statusLabel(status) {
  return status.charAt(0) + status.slice(1).toLowerCase();
}

/** The three roles an administrator may create here; donors self-register (Business Rule 8)
 * and the server refuses DONOR anyway. */
const CREATABLE_ROLES = ["HOSPITAL_STAFF", "BLOOD_BANK_STAFF", "ADMIN"];

/** The views this console switches between, held as plain state like BloodBankPortal's,
 * since App.jsx's hash routing only picks the portal. */
const VIEW = {
  DASHBOARD: "dashboard", USERS: "users", REQUESTS: "requests", FACILITIES: "facilities",
  REPORTS: "reports", AUDIT: "audit", SETTINGS: "settings",
};

/** The views that load their own data and so are not held behind the console
 *  overview's loading state or its errors. */
const SELF_LOADING_VIEWS = [VIEW.SETTINGS, VIEW.AUDIT, VIEW.REPORTS];

/** The header's title and subtitle for each view. */
const HEADINGS = {
  [VIEW.DASHBOARD]: { title: "System Administration", sub: "BloodLink · Makeni City deployment" },
  [VIEW.USERS]: { title: "User Accounts", sub: "Create accounts, and manage each one: details, password reset, suspend and reactivate" },
  [VIEW.REQUESTS]: { title: "Password requests", sub: "People who forgot their password: call the registered number, check who they are, then reset it" },
  [VIEW.FACILITIES]: { title: "Facilities", sub: "Every blood bank and hospital on BloodLink, adding new ones, and who works at each" },
  [VIEW.REPORTS]: { title: "Reports", sub: "Citywide stock, requests, donations and donors — counts only, read-only" },
  [VIEW.AUDIT]: { title: "Audit Log", sub: "Administrator actions, stock write-offs and donor blood group changes by bank staff, request cancellations by hospitals, and sign-in locks, newest first — permanent and read-only" },
  [VIEW.SETTINGS]: { title: "Profile Settings", sub: "Your name, email, password and sign-in phone number" },
};

/** How each audit action reads and its badge tone: suspend red, reactivate green, creations (facilities too) navy,
 * edits amber (a donor blood group change and a password reset too, Business Rules 28, 31), and a write-off red (blood lost). */
const AUDIT_ACTION = {
  ACCOUNT_CREATED: { label: "Created", tone: "ad-au-created" },
  ACCOUNT_EDITED: { label: "Edited", tone: "ad-au-edited" },
  ACCOUNT_SUSPENDED: { label: "Suspended", tone: "ad-au-suspended" },
  ACCOUNT_REACTIVATED: { label: "Reactivated", tone: "ad-au-reactivated" },
  BLOOD_BANK_CREATED: { label: "Created", tone: "ad-au-created" },
  HOSPITAL_CREATED: { label: "Created", tone: "ad-au-created" },
  STOCK_WRITTEN_OFF: { label: "Written off", tone: "ad-au-written-off" },
  DONOR_BLOOD_GROUP_UPDATED: { label: "Blood group", tone: "ad-au-edited" },
  ADMIN_PASSWORD_RESET: { label: "Password reset", tone: "ad-au-edited" },
  PASSWORD_REQUEST_CLOSED: { label: "Request closed", tone: "ad-au-edited" },
  SIGN_IN_LOCKED: { label: "Sign-in locked", tone: "ad-au-suspended" },
  REQUEST_CANCELLED: { label: "Request cancelled", tone: "ad-au-cancelled" },
  AVATAR_REMOVED_BY_ADMIN: { label: "Photo removed", tone: "ad-au-edited" },
  // Business Rule 46: a donor set a new password with their recovery key, so they are both actor and subject.
  PASSWORD_RESET_WITH_RECOVERY_KEY: { label: "Reset with key", tone: "ad-au-edited" },
};

/** The line under an audit entry's subject: the account's role, the kind of facility, a stock batch or a phone number. */
function auditSubjectKind(entry) {
  if (entry.targetType === "BLOOD_BANK") return "Blood bank";
  if (entry.targetType === "HOSPITAL") return "Hospital";
  if (entry.targetType === "BATCH") return "Stock batch";
  if (entry.targetType === "REQUEST") return "Blood request";
  if (entry.targetType === "PHONE_NUMBER") return "Phone number";
  return ROLE_LABEL[entry.targetRole] ?? entry.targetRole;
}

/** What the Facilities page's two tabs differ by — everything else about the two is the same list (FacilitiesView).
 *  filterKind is the User Accounts Facility filter's word for it (lib/userAccounts.js facilityFilterValue). */
const FACILITY_KIND = {
  banks: {
    noun: "blood bank", plural: "Blood Banks", create: createBloodBank, Icon: BankIcon, filterKind: "bank",
    namePlaceholder: "e.g. Kabala Road Blood Bank",
  },
  hospitals: {
    noun: "hospital", plural: "Hospitals", create: createHospital, Icon: HospitalIcon, filterKind: "hospital",
    namePlaceholder: "e.g. Teko Barracks Hospital",
  },
};
/** The Facilities page's tabs, in order. */
const FACILITY_TABS = ["banks", "hospitals"];

/** The role filter's choices, in the order the buttons appear. "ALL" first, then
 *  the four roles in ROLE_LABEL's own order. */

/**
 * The console shell: sidebar, header, data loading and the current view. Account counts are loaded here and shared,
 * reloaded after account changes; the account list itself is paged by the User Accounts view.
 */
export default function AdminConsole({ user, onSignOut, onUserUpdated }) {
  const [view, setView] = useState(VIEW.DASHBOARD);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Switches page at once: no fade. The cross-fade this used to run (a View Transition) showed both pages
  // half-transparent and washed the navy sidebar out to pale blue-grey on every click, which read as a blink.
  function navigateToView(nextView) {
    if (nextView === view) return;
    setUsersPreset(null);
    setView(nextView);
  }

  // "View staff" on the Facilities page: User Accounts opened with its Facility filter already set to that facility.
  // The preset is read once, when User Accounts opens; any other way there (the sidebar) starts unfiltered.
  const [usersPreset, setUsersPreset] = useState(null);
  function viewStaffAt(kind, facility) {
    setUsersPreset(initialUserAccountsStateForFacility(kind.filterKind, facility.id));
    setView(VIEW.USERS);
  }
  // Which Facilities tab is open; kept here, so coming back from "View staff" returns to the same one.
  const [facilityTab, setFacilityTab] = useState("banks");

  const [userCounts, setUserCounts] = useState(null);
  const [donorTrends, setDonorTrends] = useState([]);
  const [donationTrends, setDonationTrends] = useState([]);
  const [donorBloodGroups, setDonorBloodGroups] = useState([]);
  const [totalDonations, setTotalDonations] = useState(0);
  const [outcomes, setOutcomes] = useState(null);
  // Facility lists from the public endpoints, kept for the stat card's total and the Create Account pickers.
  const [banks, setBanks] = useState([]);
  const [hospitals, setHospitals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [today] = useState(() => new Date());

  // Password reset requests waiting (Business Rule 33): the menu badge and the User Accounts banner.
  const [waitingRequests, setWaitingRequests] = useState(0);
  const dashboardStockRefreshRef = useRef(null);
  const dashboardStockAlertsRefreshRef = useRef(null);
  function reloadWaitingRequests() {
    getWaitingPasswordResetCount().then((data) => setWaitingRequests(data.waiting)).catch(() => {});
  }
  useEffect(reloadWaitingRequests, []);
  // The bell poll refreshes its count and the mounted dashboard's stock; relevant stock notices do the same.
  const bell = useNotifications({
    onPoll: () => {
      reloadWaitingRequests();
      dashboardStockRefreshRef.current?.();
      dashboardStockAlertsRefreshRef.current?.();
    },
    onNotification: (notification) => {
      if (notification.type === PASSWORD_REQUEST_NOTIFICATION) reloadWaitingRequests();
      if (refreshesAdminStock(notification.type)) {
        dashboardStockRefreshRef.current?.();
        dashboardStockAlertsRefreshRef.current?.();
      }
    },
  });

  async function load() {
    const [countsData, donorTrendsData, donationTrendsData, totalDonationsData, outcomesData, donorReportData, banks, hospitals] = await Promise.all([
      getUserCounts(),
      getDonorRegistrationTrends(),
      getDonationTrends(),
      getTotalDonationCount(),
      getRequestOutcomes(),
      getDonorReport(),
      getBloodBanks(),
      getHospitals(),
    ]);
    return { countsData, donorTrendsData, donationTrendsData, totalDonationsData, outcomesData, donorReportData, banks, hospitals };
  }

  /** Re-reads account counts after an account change; on failure the old numbers stay rather than an error banner. */
  async function reloadUserCounts() {
    try {
      setUserCounts(await getUserCounts());
    } catch {
      // Left as it was; the next change or visit will try again.
    }
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    load()
      .then(({ countsData, donorTrendsData, donationTrendsData, totalDonationsData, outcomesData, donorReportData, banks: bankRows, hospitals: hospitalRows }) => {
        if (cancelled) return;
        setUserCounts(countsData);
        setDonorTrends(donorTrendsData);
        setDonationTrends(donationTrendsData);
        setDonorBloodGroups(donorReportData.byBloodType);
        setTotalDonations(totalDonationsData);
        setOutcomes(outcomesData);
        setBanks(bankRows);
        setHospitals(hospitalRows);
      })
      .catch((err) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });

    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Passes the administrator's own name/email change up to App; the accounts table refetches itself anyway.
   */
  function handleUserUpdated(changes) {
    onUserUpdated?.(changes);
  }

  return (
    <div className={`ad-root${view === VIEW.DASHBOARD ? " is-dashboard" : ""}${mobileMenuOpen ? " is-menu-open" : ""}`}>
      <style>{`
        /* ===== THEME TOKENS — same palette as the other portals ===== */
        .ad-root {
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
          /* height floor: if 100vh resolves to 0 inside a preview frame,
             min-height keeps the layout from collapsing to nothing */
          height: 100vh;
          min-height: 680px;
          overflow: hidden;
          display: flex;
          -webkit-font-smoothing: antialiased;
        }
        .ad-root.is-dashboard { height: 100dvh; }
        .ad-root *, .ad-root *::before, .ad-root *::after { box-sizing: border-box; }

        /* ===== SIDEBAR ===== */
        .ad-side {
          flex: 0 0 auto;
          /* 210px at the narrowest (other portals: 190px), so "Password requests" and its count fit on one line. */
          width: clamp(210px, 17vw, 250px);
          background: var(--navy);
          display: flex; flex-direction: column;
          padding: clamp(14px, 2.4vh, 26px) clamp(10px, 1vw, 16px);
          gap: clamp(10px, 1.6vh, 18px);
        }
        .ad-brand { display: flex; align-items: center; gap: 9px; padding: 0 6px; }
        .ad-brand-name { font-size: clamp(18px, 1.4vw, 20px); font-weight: 800; letter-spacing: -.02em; line-height: 1; }
        .ad-brand-tag { font-size: 9px; letter-spacing: .1em; color: rgba(255,255,255,.7); margin-top: 4px; font-weight: 600; }
        .ad-role {
          margin: clamp(2px, .8vh, 8px) 6px 0;
          font-size: 11px; font-weight: 700; letter-spacing: .1em;
          color: rgba(255,255,255,.5);
        }

        .ad-nav { display: flex; flex-direction: column; gap: clamp(2px, .5vh, 5px); }
        .ad-nav button {
          display: flex; align-items: center; gap: clamp(7px, .7vw, 11px);
          width: 100%; text-align: left;
          background: transparent; border: none; cursor: pointer;
          color: rgba(255,255,255,.86);
          font-family: inherit;
          font-size: clamp(14px, 1vw, 16px);
          font-weight: 600;
          /* Tighter sideways in a narrow sidebar (190px at 1100px wide), so "Password requests" stays on one line. */
          padding: clamp(7px, 1.24vh, 12px) clamp(8px, .7vw, 12px);
          border-radius: 8px;
          transition: background .15s ease, color .15s ease;
        }
        .ad-nav button svg { width: clamp(14px, 2vh, 18px); height: clamp(14px, 2vh, 18px); flex: 0 0 auto; }
        .ad-nav button:hover { background: rgba(255,255,255,.08); color: #FFF; }
        .ad-nav button.is-active { background: var(--navy-soft); color: #FFF; }
        .ad-nav button:focus-visible, .ad-logout:focus-visible { outline: 2px solid #FFF; outline-offset: 2px; }

        .ad-logout {
          margin-top: auto;
          display: flex; align-items: center; gap: 11px;
          background: rgba(255,255,255,.07); border: none; cursor: pointer; color: #FFF;
          font-family: inherit; font-weight: 600;
          font-size: clamp(14px, 1vw, 16px);
          padding: clamp(8px, 1.3vh, 13px) 14px; border-radius: 8px;
        }
        .ad-logout:hover { background: rgba(255,255,255,.14); }
        .ad-logout svg { width: clamp(14px, 2vh, 18px); height: clamp(14px, 2vh, 18px); }

        /* ===== MAIN ===== */
        .ad-main {
          flex: 1 1 auto; min-width: 0;
          display: flex; flex-direction: column;
          padding: clamp(12px, 2.2vh, 24px) clamp(14px, 1.6vw, 28px);
          gap: clamp(9px, 1.6vh, 18px);
          overflow: hidden;
        }
        .ad-top { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
        .ad-title { font-size: clamp(22px, 2.2vw, 28px); font-weight: 800; letter-spacing: -.025em; }
        .ad-sub { font-size: clamp(13px, 1vw, 14px); color: var(--ink-muted); margin-top: 2px; }
        .ad-top-right { display: flex; align-items: center; gap: clamp(10px, 1vw, 16px); }
        .ad-date { flex: 0 0 auto; white-space: nowrap; display: flex; align-items: center; gap: 8px; font-size: clamp(13px, 1vw, 14px); font-weight: 600; color: #3A3A3A; }
        .ad-date svg { flex: 0 0 auto; width: clamp(14px, 2vh, 17px); height: clamp(14px, 2vh, 17px); }
        /* Password requests (Business Rule 33): the sidebar's red count, the User Accounts banner and the page. */
        /* The label stays on one line whether a request is waiting or not: the count follows it at the row's right end,
           5px from the words, and may use most of the button's right padding (the sidebar is 210px at its narrowest for
           this). Only an unusually long count ("99+") in the narrowest sidebar would cut the label, with an ellipsis. */
        .ad-nav-text { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: 5px; margin-right: calc(2px - clamp(8px, .7vw, 12px)); }
        .ad-nav-label { flex: 0 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .ad-nav-badge {
          flex: 0 0 auto; margin-left: auto; box-sizing: border-box; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 999px;
          background: var(--red); color: #FFF; font-size: 10.5px; font-weight: 800; line-height: 18px; letter-spacing: -.02em; text-align: center;
          font-variant-numeric: tabular-nums;
        }
        /* "N password reset requests waiting." on User Accounts: a red-tinted link in the header row. */
        .ad-req-notice-slot { display: contents; }
        .ad-req-notice {
          display: inline-flex; align-items: center; gap: 7px; padding: 5px 11px; border: 1px solid rgba(200,16,46,.25);
          border-radius: 20px; background: #FDF3F5; color: #8E0B21; font: inherit; font-size: 13px; font-weight: 650;
          cursor: pointer; white-space: nowrap;
        }
        .ad-req-notice:hover { background: #FBE9EC; border-color: var(--red); }
        .ad-req-notice:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }
        .ad-req-notice-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--red); flex: 0 0 auto; }
        .ad-req-notice-go { color: var(--red); font-weight: 750; }
        @media (max-width: 600px) {
          .ad-req-notice { flex: 1 1 100%; flex-wrap: wrap; white-space: normal; text-align: left; }
          .ad-req-notice-go { margin-left: auto; white-space: nowrap; }
        }
        .ad-req-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
        .ad-req-actions a.ad-act { text-decoration: none; display: inline-flex; align-items: center; }
        /* The action and outcome cell wraps (table cells elsewhere stay on one line), so notes are never cut off. */
        .ad-req-table td:last-child { white-space: normal; overflow: visible; }
        .ad-req-own { flex-basis: 100%; font-size: 12px; color: var(--ink-muted); line-height: 1.4; }
        .ad-req-confirm { display: flex; flex-direction: column; gap: 6px; min-width: min(280px, 70vw); }
        .ad-req-confirm textarea {
          font-family: inherit; font-size: 14px; padding: 7px 9px; border: 1.5px solid var(--line); border-radius: 7px;
          resize: vertical; min-height: 54px;
        }
        .ad-req-confirm textarea:focus { outline: none; border-color: var(--navy); }
        .ad-req-confirm-row { display: flex; gap: 6px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
        .ad-req-done { font-size: 13px; line-height: 1.45; }
        .ad-req-done .ad-req-note { color: var(--ink-muted); font-style: italic; overflow-wrap: anywhere; }
        @media (max-width: 720px) {
          /* Cards on a phone, so the shared 560px table minimum (responsive.css) does not apply. */
          .ad-root.ad-root .ad-table.ad-req-table { min-width: 0; }
          .ad-req-table thead { display: none; }
          .ad-req-table, .ad-req-table tbody, .ad-req-table tr, .ad-req-table td { display: block; width: 100%; }
          .ad-req-table tr { border-bottom: 1px solid var(--line); padding: 8px 0; }
          .ad-req-table td { border: none; padding: 3px 4px; }
        }
        /* ===== STAT CARDS ===== */
        .ad-stats { flex: 0 0 auto; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: var(--ad-stats-gap); }
        .ad-stat {
          background: var(--stat-background, var(--card-bg)); border: 1px solid rgba(28,58,94,.1); border-radius: var(--radius);
          box-shadow: 0 2px 7px rgba(28,58,94,.055), inset 0 1px 0 rgba(255,255,255,.72);
          padding: clamp(5px, .7vh, 7px) clamp(9px, .8vw, 14px);
          display: flex; align-items: center; justify-content: space-between; gap: 10px;
        }
        .ad-stat--navy { --stat-background: #F1F4F8; }
        .ad-stat--red { --stat-background: #FDF3F5; }
        .ad-stat--green { --stat-background: #F1F7F3; }
        .ad-stat--amber { --stat-background: #FBF5EA; }
        .ad-stat-figure { font-size: clamp(20px, 1.35vw, 26px); font-weight: 800; line-height: 1.05; letter-spacing: -.02em; }
        .ad-stat-label { font-size: clamp(12px, .75vw, 14px); font-weight: 700; line-height: 1.15; margin-top: 1px; }
        .ad-stat-note { font-size: 11px; color: var(--ink-muted); line-height: 1.2; margin-top: 2px; }
        .ad-stat-icon {
          flex: 0 0 auto;
          width: clamp(30px, 4.6vh, 44px); height: clamp(30px, 4.6vh, 44px);
          border-radius: 50%; display: grid; place-items: center;
        }
        .ad-stat-icon svg { width: 52%; height: 52%; }
        .ad-i-navy { background: var(--navy); }
        .ad-i-red { background: var(--red); }
        .ad-i-green { background: var(--green); }
        .ad-i-amber { background: var(--amber); }

        /* Shared by the stat-card row and the stock panel, so the alert cards can line up under the last stat card. */
        .ad-dashboard-view {
          --ad-stats-gap: clamp(8px, .8vw, 14px); --ad-stock-pad-x: clamp(12px, 1.2vw, 20px);
          flex: 1 1 auto; min-height: 0; min-width: 0; display: flex; flex-direction: column;
          gap: clamp(6px, .8vh, 9px); overflow-y: auto; overflow-x: hidden; padding: 0 2px 2px 0;
        }

        /* ===== PANELS ===== */
        /* Four charts share a balanced two-by-two dashboard grid beneath the stock overview. */
        .ad-charts { flex: 1 1 0; min-height: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: repeat(2, minmax(0, 1fr)); gap: clamp(8px, .9vw, 14px); }
        .ad-panel {
          background: var(--card-bg); border-radius: var(--radius); box-shadow: var(--shadow);
          padding: clamp(11px, 1.7vh, 18px) clamp(12px, 1.2vw, 20px);
          display: flex; flex-direction: column; min-height: 0;
        }
        /* Heading over the chart (left column); the alert cards take the right column, top to bottom. */
        .ad-stock-layout { min-width: 0; min-height: clamp(196px, 22vh, 220px); display: grid; grid-template-columns: minmax(0, 1fr) clamp(220px, 21vw, 260px); grid-template-rows: auto minmax(0, 1fr); gap: clamp(8px, 1vh, 10px) clamp(12px, 1.3vw, 20px); align-items: stretch; }
        .ad-stock-layout > .ad-stock-head { grid-column: 1; grid-row: 1; }
        .ad-stock-layout > .ad-stock-chart-area { grid-column: 1; grid-row: 2; }
        .ad-stock-layout > .ad-stock-alerts { grid-column: 2; grid-row: 1 / span 2; }
        .ad-stock-chart-area { display: grid; grid-template-columns: max-content minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); align-items: stretch; min-width: 0; min-height: clamp(196px, 22vh, 220px); gap: 10px; }
        .ad-stock-chart-content { grid-column: 2; display: flex; min-width: 0; min-height: 0; }
        .ad-stock-chart-content--full { grid-column: 1 / -1; }
        .ad-stock-alerts { min-width: 0; min-height: clamp(196px, 22vh, 220px); display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: repeat(4, minmax(52px, 1fr)); gap: 8px; }
        .ad-stock-alert-card {
          --alert-accent: var(--red); --alert-background: #FDF3F5; --alert-ink: #A50E26;
          position: relative; display: flex; align-items: center; gap: 10px; width: 100%; min-width: 0; min-height: 60px; overflow: hidden; padding: 9px 12px;
          border: 1px solid rgba(28,58,94,.1); border-radius: var(--radius); background: var(--alert-background);
          box-shadow: 0 2px 7px rgba(28,58,94,.055), inset 0 1px 0 rgba(255,255,255,.72); text-align: left; font: inherit;
        }
        .ad-stock-alert-card--expiring { --alert-accent: var(--amber); --alert-background: #FBF5EA; --alert-ink: #80500A; }
        .ad-stock-alert-card--expired { --alert-accent: #6B3442; --alert-background: #F7F1F3; --alert-ink: #552735; }
        .ad-stock-alert-card--writtenOff { --alert-accent: var(--navy); --alert-background: #F1F5FA; --alert-ink: #1C3A5E; }
        .ad-stock-alert-card.is-clear { --alert-accent: var(--green); --alert-background: #F1F7F3; --alert-ink: #17643A; }
        .ad-stock-alert-card--clickable { cursor: pointer; transition: transform .18s ease, box-shadow .18s ease; }
        .ad-stock-alert-card--clickable:hover { transform: translateY(-1px); box-shadow: 0 4px 8px rgba(17,24,39,.045), 0 12px 24px rgba(28,58,94,.1); }
        .ad-stock-alert-copy { order: 1; display: flex; flex: 1 1 auto; flex-direction: column; justify-content: center; min-width: 0; overflow: hidden; gap: 3px; }
        .ad-stock-alert-top { min-width: 0; display: flex; flex-direction: row; align-items: baseline; gap: 7px; }
        .ad-stock-alert-top h2 { flex: 1 1 auto; overflow: hidden; min-width: 0; margin: 0; color: var(--alert-ink); font-size: 11px; font-weight: 750; letter-spacing: .045em; text-overflow: ellipsis; text-transform: uppercase; white-space: nowrap; }
        .ad-stock-alert-icon { order: 2; flex: 0 0 36px; width: 36px; height: 36px; display: grid; place-items: center; margin-left: auto; border-radius: 50%; color: #FFF; background: var(--alert-accent); }
        .ad-stock-alert-icon svg { width: 19px; height: 19px; }
        .ad-stock-alert-icon--critical { background: var(--red); }
        .ad-stock-alert-icon--expiring { background: var(--amber); }
        .ad-stock-alert-icon--expired { background: #6B3442; }
        .ad-stock-alert-icon--writtenOff { background: var(--navy); }
        .ad-stock-alert-icon--clear { background: var(--green); }
        .ad-stock-alert-value { flex: 0 0 auto; overflow: hidden; max-width: 100%; color: var(--ink); font-size: 21px; font-weight: 800; line-height: 1; letter-spacing: -.02em; text-overflow: ellipsis; white-space: nowrap; }
        .ad-stock-alert-subtitle { overflow: hidden; color: #475467; font-size: 11px; font-weight: 600; line-height: 1.2; text-overflow: ellipsis; white-space: nowrap; }
        .ad-stock-alert-groups { display: flex; flex-wrap: nowrap; align-items: center; gap: 4px; min-width: 0; overflow: hidden; white-space: nowrap; }
        .ad-stock-alert-groups span { flex: 0 0 auto; overflow: hidden; max-width: 100%; padding: 1px 3px; border: 1px solid rgba(200,16,46,.18); border-radius: 999px; background: rgba(255,255,255,.75); color: #A50E26; font-size: 11px; font-weight: 750; line-height: 1.25; text-overflow: ellipsis; white-space: nowrap; }
        .ad-stock-alert-note { overflow: hidden; color: var(--alert-ink); font-size: 11px; font-weight: 650; line-height: 1.1; text-overflow: ellipsis; white-space: nowrap; }
        .ad-stock-alert-number-skeleton { flex: 0 0 auto; width: 28px; height: 19px; border-radius: 4px; }
        .ad-stock-alert-line-skeleton { width: 82%; height: 8px; border-radius: 4px; }
        .ad-stock-alert-line-skeleton.short { width: 52%; }
        .ad-stock-alert-loading { display: flex; flex-direction: column; gap: 4px; }
        .ad-stock-alert-link { position: absolute; z-index: 1; inset: 0; width: 100%; height: 100%; padding: 0; border: 0; border-radius: inherit; background: transparent; cursor: pointer; }
        .ad-stock-alert-link:focus-visible { outline: 3px solid var(--navy); outline-offset: -4px; }
        .ad-stock-alert-card--clickable .ad-stock-alert-copy, .ad-stock-alert-card--clickable .ad-stock-alert-icon, .ad-stock-alert-card--clickable .ad-stock-alert-chevron { pointer-events: none; }
        .ad-stock-alert-card--clickable .ad-stock-alert-icon { margin-right: 12px; }
        /* Each card measures itself: one narrower than 230px (lined up under the Pending Requests card on a laptop) drops
           its icon, which only repeats what the card's colour says, so the number, title and lines under it keep their
           words instead of ending in "…". */
        .ad-stock-alert-card { container: ad-stock-alert-card / inline-size; }
        @container ad-stock-alert-card (max-width: 229px) {
          .ad-stock-alert-icon { display: none; }
        }
        .ad-stock-alert-chevron { position: absolute; right: 9px; bottom: 3px; color: var(--alert-ink); font-size: 17px; font-weight: 800; line-height: 1; }
        .ad-stock-alert-error { position: relative; z-index: 2; display: flex; flex-wrap: wrap; align-items: center; gap: 5px; color: #A50E26; font-size: 11px; }
        .ad-stock-panel { flex: 0 0 auto; gap: clamp(8px, 1vh, 10px); padding: clamp(8px, 1.1vh, 12px) var(--ad-stock-pad-x); border: 1px solid rgba(28,58,94,.08); }
        /* From 1025px, where all five stat cards share one row, the alert cards (a column on the right) line up with the
           Pending Requests card above:
           the same width as one of the five stat cards, and running to the panel's outer right edge, where that card
           ends. Percentages here are of the layout, which is the panel minus its side padding and 1px border on each
           side, so the panel's width is 100% + 2 × edge; a stat card is (that − 4 gaps) / 5; the track is a stat card
           minus the edge the cards reach into with their negative margin. */
        @media (min-width: 1025px) {
          .ad-stock-layout { --ad-alerts-edge: calc(var(--ad-stock-pad-x) + 1px); grid-template-columns: minmax(0, 1fr) calc((100% + 2 * var(--ad-alerts-edge) - 4 * var(--ad-stats-gap)) / 5 - var(--ad-alerts-edge)); }
          .ad-stock-layout > .ad-stock-alerts { margin-right: calc(-1 * var(--ad-alerts-edge)); }
        }
        /* Three columns, the middle one the total's, so the total sits centred above the chart. */
        .ad-stock-head { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 18px; }
        .ad-stock-subtitle { margin-top: 4px; color: var(--ink-muted); font-size: 13px; }
        .ad-stock-total { display: flex; flex-direction: column; align-items: center; min-width: 110px; text-align: center; }
        .ad-stock-total strong { color: var(--navy); font-size: clamp(24px, 2.4vw, 32px); font-weight: 800; line-height: 1; }
        .ad-stock-total > span:last-child { margin-top: 5px; color: var(--ink-muted); font-size: 11px; font-weight: 600; }
        .ad-stock-pills { display: flex; flex-direction: column; flex-wrap: nowrap; align-items: flex-start; justify-content: center; gap: 8px; min-height: 0; }
        .ad-stock-pill { display: inline-flex; align-items: center; gap: 6px; border: 1px solid transparent; border-radius: 999px; padding: 5px 10px; font-size: 11px; font-weight: 700; }
        .ad-stock-pill i, .ad-stock-legend-item i { width: 8px; height: 8px; border-radius: 50%; flex: 0 0 auto; }
        .ad-stock-pill--critical { color: #A50E26; background: rgba(200,16,46,.08); border-color: rgba(200,16,46,.16); }
        .ad-stock-pill--critical i, .ad-stock-legend-item--critical i { background: var(--red); }
        .ad-stock-pill--low { color: #8A4B08; background: rgba(217,138,31,.1); border-color: rgba(217,138,31,.2); }
        .ad-stock-pill--low i, .ad-stock-legend-item--low i { background: var(--amber); }
        .ad-stock-pill--healthy { color: #17643A; background: rgba(30,127,69,.09); border-color: rgba(30,127,69,.18); }
        .ad-stock-pill--healthy i, .ad-stock-legend-item--healthy i { background: var(--green); }
        /* The chart's box takes the space the layout gives it; the chart (and its loading skeleton) is laid over it, so
           it never sizes the box. AdminStockPanel measures the box and draws the chart at its proportions, so the chart
           fits it exactly: no minimum width, no sideways scrolling. */
        .ad-stock-chart-box { position: relative; flex: 1 1 auto; width: 100%; min-width: 0; min-height: 0; overflow: hidden; }
        .ad-stock-chart { position: absolute; inset: 0; display: block; width: 100%; height: 100%; }
        .ad-stock-axis-title { fill: var(--ink-muted); font-size: 12px; font-weight: 600; }
        .ad-stock-axis-label { fill: var(--ink-muted); font-size: 12px; font-family: inherit; }
        .ad-stock-baseline { stroke: #C9CED6; stroke-width: 1; }
        .ad-stock-grid { stroke: #E8ECF1; stroke-width: 1; }
        .ad-stock-guide { stroke-width: 1.5; stroke-dasharray: 4 4; }
        .ad-stock-guide--critical { stroke: var(--red); opacity: .48; }
        .ad-stock-guide--low { stroke: var(--amber); opacity: .58; }
        .ad-stock-guide-label { font-size: 12px; font-family: inherit; font-weight: 700; paint-order: stroke; stroke: #FFF; stroke-width: 4px; stroke-linejoin: round; }
        .ad-stock-guide-label--critical { fill: #A50E26; }
        .ad-stock-guide-label--low { fill: #8A4B08; }
        .ad-stock-value { fill: #344054; font-size: 12px; font-family: inherit; font-weight: 700; paint-order: stroke; stroke: #FFF; stroke-width: 4px; stroke-linejoin: round; }
        .ad-stock-area { fill: url(#ad-stock-area-gradient); }
        .ad-stock-line { fill: none; stroke: #1C3A5E; stroke-width: 3.5; stroke-linecap: round; stroke-linejoin: round; }
        .ad-stock-point-halo { fill: #FFF; stroke: #1C3A5E; stroke-width: 2; }
        .ad-stock-point { stroke: #FFF; stroke-width: 1.25; }
        .ad-stock-point--critical { fill: var(--red); }
        .ad-stock-point--low { fill: var(--amber); }
        .ad-stock-point--healthy { fill: var(--green); }
        .ad-stock-group-label { fill: #344054; font-size: 12px; font-family: inherit; font-weight: 700; }
        .ad-stock-axis-status { font-size: 12px; font-family: inherit; font-weight: 700; }
        .ad-stock-axis-status--critical { fill: #A50E26; }
        .ad-stock-axis-status--low { fill: #8A4B08; }
        /* Phone chart only: the group name carries the status colour in place of the status word. */
        .ad-stock-group-label--critical { fill: #A50E26; }
        .ad-stock-group-label--low { fill: #8A4B08; }
        .ad-stock-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; }
        .ad-stock-legend-item { display: inline-flex; align-items: center; gap: 6px; color: #475467; font-size: 11px; font-weight: 600; }
        .ad-stock-message, .ad-stock-empty { min-height: 150px; display: flex; align-items: center; justify-content: center; gap: 12px; color: #475467; font-size: 13px; text-align: center; }
        .ad-stock-message, .ad-stock-empty { flex: 1 1 auto; }
        .ad-stock-empty { border: 1px dashed #D5DAE2; border-radius: 8px; background: #FAFBFC; }
        .ad-stock-retry { border: 0; border-radius: 6px; padding: 7px 12px; background: var(--navy); color: #FFF; font: inherit; font-weight: 700; cursor: pointer; }
        .ad-stock-retry:hover { background: var(--navy-soft); }
        .ad-stock-retry:focus-visible { outline: 2px solid var(--red); outline-offset: 2px; }
        .ad-stock-chart-skeleton { position: absolute; inset: 0; }
        .ad-stock-chart-skeleton svg { display: block; width: 100%; height: 100%; }
        .ad-stock-skeleton-grid { stroke: #E8ECF1; stroke-width: 1; }
        .ad-stock-skeleton-line { fill: none; stroke: #D7DEE7; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
        .ad-stock-skeleton-point { fill: #FFF; stroke: #D7DEE7; stroke-width: 2; }
        .ad-stock-skeleton { display: block; border-radius: 5px 5px 0 0; background: linear-gradient(90deg, #E8EBEF 25%, #F4F6F8 50%, #E8EBEF 75%); background-size: 200% 100%; animation: ad-stock-shimmer 1.4s ease-in-out infinite; }
        .ad-stock-total-skeleton { width: 82px; height: 30px; border-radius: 5px; }
        .ad-stock-pill-skeleton { width: 84px; height: 27px; border-radius: 999px; }
        @keyframes ad-stock-shimmer { to { background-position: -200% 0; } }
        .ad-charts > .ad-panel {
          padding: clamp(7px, .9vh, 10px) clamp(10px, 1.2vw, 18px);
          border: 1px solid rgba(28,58,94,.08);
          box-shadow: 0 2px 4px rgba(17,24,39,.035), 0 10px 24px rgba(28,58,94,.075), inset 0 1px 0 rgba(255,255,255,.9);
          transition: transform .18s ease, box-shadow .18s ease;
        }
        .ad-charts > .ad-panel:hover {
          transform: translateY(-2px);
          box-shadow: 0 4px 8px rgba(17,24,39,.045), 0 16px 30px rgba(28,58,94,.11), inset 0 1px 0 rgba(255,255,255,.9);
        }
        .ad-panel-head { flex: 0 0 auto; display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-bottom: clamp(6px, 1vh, 12px); }
        .ad-charts .ad-panel-head { margin-bottom: clamp(4px, .7vh, 7px); }
        .ad-panel-title { font-size: clamp(15px, 1.2vw, 17px); font-weight: 700; letter-spacing: -.01em; }
        .ad-panel-link { font-size: 13px; font-weight: 600; color: var(--red); cursor: pointer; }
        /* The chart fills its allocated panel height instead of sizing the box from the SVG. */
        .ad-chart-wrap { flex: 1 1 auto; position: relative; min-height: clamp(120px, 15vh, 150px); }
        /* Scaled with the SVG default preserveAspectRatio ("meet"): the chart grows
           until it touches the box's width or height, whichever comes first, and
           is centred in the rest — never stretched out of proportion. */
        .ad-chart-wrap > svg { position: absolute; inset: 0; width: 100%; height: 100%; }

        @media (max-width: 900px) {
          .ad-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .ad-charts { flex: 0 0 auto; min-height: 0; grid-template-columns: minmax(0, 1fr); grid-template-rows: repeat(4, minmax(210px, auto)); overflow: visible; }
          .ad-stock-layout { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto auto; min-height: 0; }
          .ad-stock-layout > .ad-stock-alerts { grid-column: 1; grid-row: 3; }
          .ad-stock-chart-area { min-height: 260px; }
          .ad-stock-alerts { min-height: 0; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: none; }
          .ad-stock-alert-card { min-height: 88px; }
        }
        @media (min-width: 901px) and (max-height: 899px) {
          .ad-charts { flex: 0 0 auto; min-height: 470px; }
          .ad-chart-wrap { min-height: 178px; }
        }
        @media (min-width: ${ADMIN_DASHBOARD_MIN_WIDTH}px) and (min-height: ${ADMIN_DASHBOARD_MIN_HEIGHT}px) {
          .ad-root.is-dashboard .ad-main { padding: clamp(8px, 1.2vh, 14px) clamp(12px, 1.4vw, 24px); gap: clamp(6px, .8vh, 10px); }
          .ad-root.is-dashboard .ad-title { font-size: clamp(20px, 1.7vw, 24px); }
          .ad-root.is-dashboard .ad-sub { font-size: clamp(11px, .8vw, 13px); }
          .ad-root.is-dashboard .ad-dashboard-view {
            display: grid; grid-template-rows: auto minmax(0, 2fr) minmax(0, 3fr);
            gap: clamp(6px, .7vh, 8px); overflow: hidden;
          }
          .ad-dashboard-view { --ad-stock-pad-x: clamp(10px, 1vw, 16px); }
          .ad-stock-panel { min-height: 0; gap: clamp(5px, .6vh, 8px); padding: clamp(6px, .8vh, 8px) var(--ad-stock-pad-x); }
          .ad-stock-layout { flex: 1 1 0; min-height: 0; }
          .ad-stock-chart-area { min-height: 0; gap: 6px; }
          .ad-stock-alerts { min-height: 0; grid-template-rows: repeat(4, minmax(0, 1fr)); gap: 6px; }
          .ad-stock-alert-card { min-height: 0; padding: 6px 9px; }
          /* Four cards share the column: on a short window each tightens so its three lines still fit. */
          .ad-stock-alert-copy { gap: 1px; }
          .ad-stock-alert-subtitle, .ad-stock-alert-note { line-height: 1.15; }
        }
        @media (min-width: ${ADMIN_DASHBOARD_MIN_WIDTH}px) and (min-height: ${ADMIN_DASHBOARD_MIN_HEIGHT}px) and (max-height: 860px) {
          .ad-stock-alert-card { padding: 3px 9px; }
          .ad-stock-alert-value { font-size: 17px; }
          .ad-stock-alert-groups span { line-height: 1.1; }
          .ad-stock-message, .ad-stock-empty { min-height: 0; }
          .ad-charts { flex: 1 1 0; min-height: 0; gap: clamp(6px, .7vw, 10px); }
          .ad-charts > .ad-panel { overflow: hidden; }
          .ad-chart-wrap { min-height: clamp(120px, 15vh, 150px); }
          .ad-legend { gap: clamp(3px, .5vh, 6px); }
        }
        @media (max-width: 700px) {
          .ad-stock-alerts { grid-template-columns: minmax(0, 1fr); grid-template-rows: repeat(4, minmax(72px, auto)); }
        }
        @media (max-width: 560px) {
          .ad-stock-head { grid-template-columns: minmax(0, 1fr) auto; align-items: flex-start; gap: 10px; }
          .ad-stock-total { min-width: 90px; align-items: flex-end; text-align: right; }
          .ad-stock-total strong { font-size: 24px; }
          /* Phones: the pills sit in a row above the chart, and the chart (drawn on its compact geometry,
             ADMIN_STOCK_COMPACT_QUERY) fits the width, so nothing scrolls sideways. */
          .ad-stock-chart-area { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); min-height: 290px; }
          .ad-stock-pills { flex-direction: row; flex-wrap: wrap; justify-content: flex-start; gap: 6px; }
          .ad-stock-chart-content { grid-column: 1; }
          .ad-stock-message { flex-direction: column; }
        }

        /* donut + legend */
        /* The donut and its legend fill the chart box together. The donut takes the
           box's full height as a square, capped at 60% of the width so the legend
           beside it always keeps room for its labels. */
        .ad-donut-row { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: clamp(10px, 1.2vw, 20px); }
        .ad-donut-row svg { flex: 0 1 auto; height: 100%; width: auto; aspect-ratio: 1 / 1; max-width: 60%; }
        .ad-legend { display: flex; flex-direction: column; gap: clamp(4px, .85vh, 9px); min-width: 0; }
        .ad-legend div { display: flex; align-items: center; gap: 7px; font-size: 13px; font-weight: 600; }
        .ad-legend i { width: 9px; height: 9px; border-radius: 2px; flex: 0 0 auto; }
        .ad-legend em { font-style: normal; color: var(--ink-muted); font-weight: 500; }

        /* ===== USER TABLE ===== */
        .ad-table-panel { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
        .ad-table-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
        .ad-table { width: 100%; border-collapse: collapse; }
        .ad-table th {
          text-align: left; font-size: 12px;
          font-weight: 700; color: var(--ink-muted);
          text-transform: uppercase; letter-spacing: .05em;
          padding: 0 8px clamp(5px, .9vh, 9px);
          border-bottom: 1.5px solid var(--line);
          position: sticky; top: 0; background: var(--card-bg);
        }
        .ad-table td {
          font-size: clamp(13px, .95vw, 14px);
          padding: clamp(5px, .95vh, 10px) 8px;
          border-bottom: 1px solid var(--line);
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        }
        .ad-table tr:last-child td { border-bottom: none; }
        .ad-user { display: flex; align-items: center; gap: 9px; }
        .ad-user-av {
          width: clamp(24px, 3.4vh, 31px); height: clamp(24px, 3.4vh, 31px);
          border-radius: 50%; flex: 0 0 auto;
          display: grid; place-items: center; color: #FFF;
          font-size: 11px; font-weight: 700;
        }
        .ad-user-name { font-weight: 700; }
        .ad-pill {
          display: inline-block;
          font-size: 12px; font-weight: 700;
          padding: 3px clamp(7px, .7vw, 10px); border-radius: 20px;
        }
        .ad-p-donor  { background: #FBE9EC; color: var(--red); }
        .ad-p-hosp   { background: #E8EDF3; color: var(--navy); }
        .ad-p-bank   { background: #E7F2EB; color: var(--green); }
        /* Every other pill traces to a colour in the mockup's own legend; there
           was simply no ADMIN row in its fixture data to give one to. Amber is
           already this screen's fourth accent (used generically, not only for
           "pending" — see the System Alerts stat card in the original mockup),
           so it is reused here rather than introducing a fifth palette colour. */
        .ad-p-admin  { background: #FBF1E3; color: #8A5410; }
        .ad-badge { font-size: 12px; font-weight: 700; padding: 3px clamp(7px, .7vw, 11px); border-radius: 20px; color: #FFF; }
        .ad-b-active    { background: var(--green); }
        .ad-b-suspended { background: var(--red); }
        .ad-muted { color: var(--ink-muted); }

        /* row action */
        .ad-act {
          background: transparent; border: 1.5px solid rgba(200,16,46,.35); color: var(--red);
          border-radius: 6px; cursor: pointer; font-family: inherit; font-weight: 700;
          font-size: 12px; padding: clamp(4px, .7vh, 7px) clamp(8px, .8vw, 12px);
          white-space: nowrap;
        }
        .ad-act:hover { background: rgba(200,16,46,.07); border-color: var(--red); }
        .ad-act:disabled { border-color: var(--line); color: var(--ink-muted); cursor: not-allowed; background: transparent; }
        /* Activate is the safe direction (restoring access), so it is styled to
           match — green outline rather than red, the same tone the badge above
           already uses for "Active". */
        .ad-act--go { border-color: rgba(30,127,69,.35); color: var(--green); }
        .ad-act--go:hover { background: rgba(30,127,69,.07); border-color: var(--green); }
        .ad-act-error { font-size: 12px; color: var(--red); font-weight: 600; white-space: normal; margin-top: 3px; }
        /* Edit sits beside Suspend/Activate. Navy outline: it changes an account
           without granting or removing access, so it takes neither the red of
           Suspend nor the green of Activate. */
        .ad-acts { display: flex; align-items: center; gap: 6px; }
        /* The name opens the Manage box too: a button that reads as the name, underlined on hover. */
        .ad-user-link {
          background: none; border: none; padding: 0; cursor: pointer; font-family: inherit; color: inherit;
          text-align: left; font-size: inherit;
        }
        .ad-user-link:hover { text-decoration: underline; color: var(--navy); }
        .ad-user-link:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; border-radius: 3px; }
        .ad-act--edit { border-color: rgba(28,58,94,.35); color: var(--navy); }
        .ad-act--edit:hover { background: rgba(28,58,94,.07); border-color: var(--navy); }

        /* ===== AUDIT LOG ===== */
        .ad-table--log td { vertical-align: top; }
        /* Details are sentences ("Blood bank changed from … to …"): wrap them
           instead of cutting them off with an ellipsis like the other cells. */
        .ad-log-details { white-space: normal !important; line-height: 1.45; color: #3A3A3A; }
        .ad-log-when { font-weight: 600; }
        .ad-log-ago { font-size: 12px; margin-top: 2px; }
        /* Audit actions as soft badges with a dot, in the same tones as before. */
        .ad-au-created     { background: #E8EDF3; color: var(--navy); }
        .ad-au-edited      { background: #FBF1E3; color: #8A5410; }
        .ad-au-suspended   { background: #FDECEE; color: #A50E26; }
        .ad-au-reactivated { background: #E9F6EE; color: #17663A; }
        .ad-au-written-off { background: #FDECEE; color: #A50E26; }
        .ad-au-cancelled   { background: #F2F4F7; color: #475467; }

        /* paging footer, below the table */
        .ad-log-pager {
          flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between;
          flex-wrap: wrap; gap: clamp(8px, 1.2vw, 16px);
          margin-top: clamp(8px, 1.2vh, 14px); padding-top: clamp(7px, 1.1vh, 12px);
          border-top: 1px solid var(--line);
        }
        .ad-log-size { display: flex; align-items: center; gap: 7px; font-size: 13px; font-weight: 600; color: var(--ink-muted); }
        .ad-log-nav { display: flex; align-items: center; gap: clamp(7px, .9vw, 12px); }
        .ad-log-page-label { font-size: 13px; font-weight: 700; color: #3A3A3A; white-space: nowrap; }

        /* Wiring states — additive, same tokens, for real async data. */
        .ad-loading, .ad-error { flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; text-align: center; }
        .ad-error-msg { color: var(--red); font-weight: 600; font-size: 14px; }
        .ad-retry {
          background: var(--navy); color: #FFF; border: none; border-radius: 7px; cursor: pointer;
          font-family: inherit; font-weight: 700; font-size: 14px;
          padding: clamp(7px, 1.15vh, 11px) clamp(14px, 1.4vw, 22px);
        }
        .ad-empty { font-size: 14px; color: var(--ink-muted); padding: clamp(8px, 1.4vh, 14px) 2px; }

        /* ===== SUSPEND CONFIRMATION — lightweight on purpose, see file header ===== */
        .ad-scrim {
          position: fixed; inset: 0; z-index: 50;
          background: rgba(17, 17, 17, .45);
          display: grid; place-items: center;
          padding: 20px;
        }
        .ad-dialog {
          background: var(--card-bg); border-radius: var(--radius);
          box-shadow: 0 12px 40px rgba(0,0,0,.22);
          width: min(400px, 100%);
          padding: clamp(16px, 2.4vh, 24px) clamp(16px, 1.6vw, 26px);
          display: flex; flex-direction: column; gap: clamp(8px, 1.2vh, 13px);
        }
        .ad-dialog-title { font-size: 18px; font-weight: 800; letter-spacing: -.02em; }
        .ad-dialog-body { font-size: 15px; line-height: 1.5; color: #3A3A3A; }
        .ad-dialog-actions { display: flex; justify-content: flex-end; gap: 9px; margin-top: clamp(2px, .6vh, 6px); }
        .ad-dialog-actions button {
          font-family: inherit; font-weight: 700; cursor: pointer;
          font-size: 14px;
          padding: clamp(8px, 1.15vh, 11px) clamp(13px, 1.3vw, 20px);
          border-radius: 7px; border: 1.5px solid transparent;
        }
        .ad-dialog-cancel { background: #FFF; border-color: var(--line); color: #3A3A3A; }
        .ad-dialog-cancel:hover { background: #F6F7F8; border-color: #C9CDD3; }
        .ad-dialog-confirm { background: var(--red); color: #FFF; }
        .ad-dialog-confirm:hover { background: var(--red-dark); }
        .ad-dialog-actions button:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }

        /* ===== CREATE ACCOUNT — button, form, credentials ===== */
        /* The one filled button on this screen: adding a staff account is the only
           thing here that creates something, and navy is this app's "primary
           action" tone everywhere else (Submit Request, Add Batch). */
        .ad-new {
          background: var(--navy); color: #FFF; border: none; border-radius: 7px;
          cursor: pointer; font-family: inherit; font-weight: 700;
          font-size: 14px;
          padding: clamp(5px, .85vh, 8px) clamp(10px, 1vw, 15px);
          display: inline-flex; align-items: center; gap: 6px;
        }
        .ad-new:hover { background: var(--navy-soft); }
        .ad-new:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }
        .ad-new svg { width: clamp(11px, 1.5vh, 14px); height: clamp(11px, 1.5vh, 14px); }
        .ad-panel-head-right { display: flex; align-items: center; gap: clamp(8px, .9vw, 14px); }

        /* ===== ROLE FILTER — User Accounts page ===== */
        /* Pill-shaped to echo the role pills in the table they filter. The chosen
           one is filled navy, this app's "selected / primary" tone, and each shows
           its count so an empty role is visible before it is clicked. */
        .ad-filters { flex: 0 0 auto; display: flex; flex-wrap: wrap; gap: clamp(5px, .5vw, 8px); margin-bottom: clamp(7px, 1.1vh, 12px); }
        .ad-filter {
          display: inline-flex; align-items: center; gap: 6px;
          background: #FFF; color: #3A3A3A; border: 1.5px solid var(--line); border-radius: 20px;
          cursor: pointer; font-family: inherit; font-weight: 700;
          font-size: 13px;
          padding: clamp(4px, .7vh, 6px) clamp(9px, .9vw, 13px);
        }
        .ad-filter:hover { border-color: #C9CDD3; background: #F6F7F8; }
        .ad-filter.is-on { background: var(--navy); border-color: var(--navy); color: #FFF; }
        .ad-filter:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }
        .ad-filter-count { font-weight: 600; opacity: .7; }

        /* ===== SEARCH, STATUS, SORT — User Accounts page ===== */
        .ad-users-controls {
          flex: 0 0 auto; display: flex; align-items: center; flex-wrap: wrap;
          gap: clamp(6px, .6vw, 10px); margin-bottom: clamp(6px, 1vh, 10px);
        }
        .ad-users-search, .ad-users-select, .ad-users-dir, .ad-users-clear {
          font-family: inherit; font-size: 14px; color: var(--ink);
          border: 1.5px solid var(--line); border-radius: 7px; background: #FFF;
          padding: clamp(4px, .7vh, 7px) clamp(8px, .7vw, 11px);
        }
        .ad-users-search { flex: 1 1 200px; min-width: 150px; }
        .ad-users-select, .ad-users-dir { font-weight: 600; cursor: pointer; }
        .ad-users-search:focus, .ad-users-select:focus { outline: none; border-color: var(--navy); }
        .ad-users-dir:hover, .ad-users-clear:hover { background: #F6F7F8; border-color: #C9CDD3; }
        .ad-users-dir:focus-visible, .ad-users-clear:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }
        /* Text-like, red: it undoes something, and it only appears when there is
           something to undo. */
        .ad-users-clear { color: var(--red); font-weight: 700; cursor: pointer; border-color: transparent; background: transparent; }
        .ad-users-busy { font-size: 12px; }
        .ad-users-error { color: var(--red); font-weight: 600; }

        /* Compact rows, so a 13-row page fits a 768px-tall laptop screen with no
           scrolling inside the table. Only this table; the others keep their size. */
        .ad-table--compact td { padding: clamp(3px, .5vh, 6px) 8px; }
        .ad-table--compact .ad-user-av {
          width: clamp(20px, 2.6vh, 26px); height: clamp(20px, 2.6vh, 26px);
          font-size: 10px;
        }
        .ad-table--compact .ad-act { padding: clamp(3px, .5vh, 5px) clamp(7px, .7vw, 11px); }

        /* ===== DATA TABLES — User Accounts and Password requests share this look (ad-dt) ===== */
        /* Quiet controls (thin grey borders, a soft focus ring), a framed table with a tinted header, tinted avatars and
           badges with a dot instead of solid blocks of colour, so the eye goes to names and to what stands out — a
           suspended account. Rows stay one line, so 13 still fit a 768px-tall screen (Business Rule 22). */
        .ad-sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
        .ad-dt .ad-filter { border-width: 1px; border-color: #D0D5DD; color: #344054; font-weight: 650; }
        .ad-dt .ad-filter.is-on { border-color: var(--navy); color: #FFF; }
        .ad-dt .ad-filter-count {
          min-width: 22px; padding: 1px 7px; border-radius: 10px; background: #F2F4F7; color: #475467;
          font-size: 12px; font-weight: 700; text-align: center; opacity: 1; font-variant-numeric: tabular-nums;
        }
        .ad-dt .ad-filter.is-on .ad-filter-count { background: rgba(255,255,255,.18); color: #FFF; }

        .ad-users-searchbox { position: relative; display: flex; flex: 1 1 240px; min-width: 160px; }
        .ad-users-searchbox svg {
          position: absolute; left: 11px; top: 50%; width: 16px; height: 16px; transform: translateY(-50%);
          color: #98A2B3; pointer-events: none;
        }
        .ad-dt .ad-users-search,
        .ad-dt .ad-users-select {
          border: 1px solid #D0D5DD; border-radius: 8px; box-shadow: 0 1px 2px rgba(16,24,40,.05);
          transition: border-color .15s ease, box-shadow .15s ease;
        }
        .ad-dt .ad-users-search { flex: 1 1 auto; width: 100%; min-width: 0; padding-left: 34px; }
        .ad-dt .ad-users-search::placeholder { color: #98A2B3; }
        .ad-dt .ad-users-search:focus,
        .ad-dt .ad-users-select:focus { border-color: var(--navy); box-shadow: 0 0 0 3px rgba(28,58,94,.12); }
        .ad-dt .ad-users-clear:hover { background: #FDF3F5; border-color: transparent; }
        /* The three filter menus (components/FilterMenu.jsx): the outer element is the flex item, the button carries
           the look — the search box's border and height, a chevron that turns over while open, and a navy tint while
           the menu is narrowing the list. Sized to their longest name, so nothing is cut at a laptop's width. */
        .ad-dt .ad-users-filter { flex: 0 0 auto; min-width: 0; max-width: 240px; }
        .ad-dt .ad-users-filter--facility { flex: 0 1 auto; max-width: 270px; }
        .ad-dt .ad-users-filter .fm-trigger { padding-right: 10px; font-size: 14px; color: #344054; background: #FFF; line-height: normal; }
        .ad-dt .ad-users-filter .fm-trigger:hover { border-color: #98A2B3; }
        .ad-dt .ad-users-filter .fm-trigger.is-set { background: #EEF2F7; border-color: rgba(28,58,94,.45); color: var(--navy); }
        .ad-dt .ad-users-filter .fm-trigger.is-set .fm-chevron { color: var(--navy); }
        .ad-dt .ad-users-filter .fm-trigger[aria-expanded="true"] { border-color: var(--navy); box-shadow: 0 0 0 3px rgba(28,58,94,.12); }
        .ad-dt .ad-users-filter .fm-trigger:focus-visible { outline: none; border-color: var(--navy); box-shadow: 0 0 0 3px rgba(28,58,94,.12); }

        .ad-dt-scroll { border: 1px solid var(--line); border-radius: 10px; }
        /* Only the accounts table steps columns aside; Password requests always shows the number to call. */
        .ad-accounts .ad-dt-scroll { container: ad-accounts / inline-size; }
        .ad-accounts .ad-panel-head { align-items: center; flex-wrap: wrap; }
        .ad-accounts .ad-panel-head-right { flex-wrap: wrap; justify-content: flex-end; }
        .ad-dt-table { table-layout: fixed; }
        .ad-dt-table th {
          padding: clamp(6px, .9vh, 9px) 10px; background: #F8F9FB; border-bottom: 1px solid var(--line);
          color: #667085; font-size: 11.5px; letter-spacing: .06em; vertical-align: middle; white-space: nowrap; z-index: 1;
        }
        .ad-dt-table td { padding-left: 10px; padding-right: 10px; color: #344054; }
        /* Account rows only: a loading, error or empty-message row is not something to point at. */
        .ad-dt-row { transition: background-color .12s ease; }
        .ad-dt-row:hover { background: #F9FAFB; }
        .ad-dt-table tbody.is-updating { opacity: .55; transition: opacity .15s ease; }
        .ad-col-user { width: auto; }
        /* Wide enough for a whole number ("+232 76 000 900") with room to spare, since Windows draws the digits a little
           wider than other systems; a phone number is never cut short. */
        .ad-col-phone { width: 164px; font-variant-numeric: tabular-nums; }
        .ad-col-role { width: 150px; }
        .ad-col-facility { width: 20%; }
        .ad-col-status { width: 124px; }
        .ad-col-joined { width: 112px; font-variant-numeric: tabular-nums; }
        .ad-col-action { width: 96px; }
        /* Every column but User is centred, heading and contents alike, so each heading sits over what it labels.
           User stays left: names of different lengths read best from one edge, beside their initials. */
        .ad-accounts .ad-dt-table :is(th, td):not(.ad-col-user) { text-align: center; }
        .ad-accounts .ad-dt-table td.ad-empty { text-align: center; }
        /* Narrow tables drop the least-needed columns rather than squeezing every one: Joined first, then Phone. */
        @container ad-accounts (max-width: 979px) { .ad-col-joined { display: none; } }
        @container ad-accounts (max-width: 799px) { .ad-col-phone { display: none; } }

        .ad-sort {
          position: relative; display: inline-flex; align-items: center; gap: 4px; margin: 0; padding: 0; border: 0; background: none;
          color: inherit; font: inherit; letter-spacing: inherit; text-transform: inherit; cursor: pointer;
        }
        /* The arrow hangs just outside the word, so a centred heading is centred on its word alone. */
        .ad-sort svg {
          position: absolute; left: calc(100% + 4px); top: 50%; transform: translateY(-50%);
          width: 13px; height: 13px; opacity: 0; transition: opacity .12s ease;
        }
        .ad-sort:hover { color: var(--navy); }
        .ad-sort:hover svg { opacity: .5; }
        .ad-sort.is-sorted { color: var(--navy); }
        .ad-sort.is-sorted svg { opacity: 1; }
        .ad-sort:focus-visible { outline: 2px solid var(--navy); outline-offset: 3px; border-radius: 3px; }
        .ad-sort:focus-visible svg { opacity: .5; }

        .ad-dt .ad-user { min-width: 0; }
        .ad-dt .ad-user-link { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #101828; }
        .ad-dt .ad-user-av { font-weight: 750; letter-spacing: .02em; }
        .ad-av-donor { background: #FBE9EC; color: #A50E26; }
        .ad-av-hosp  { background: #E8EDF3; color: var(--navy); }
        .ad-av-bank  { background: #E7F2EB; color: #17663A; }
        .ad-av-admin { background: #FBF1E3; color: #8A5410; }
        .ad-you {
          flex: 0 0 auto; padding: 1px 6px; border-radius: 6px; background: #E8EDF3; color: var(--navy);
          font-size: 11px; font-weight: 750;
        }

        .ad-dt .ad-pill { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; }
        .ad-dt .ad-pill::before,
        .ad-status::before { content: ""; flex: 0 0 auto; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
        .ad-status {
          display: inline-flex; align-items: center; gap: 6px; padding: 2px 9px; border-radius: 20px;
          font-size: 12px; font-weight: 700;
        }
        .ad-status--active { background: #E9F6EE; color: #17663A; }
        .ad-status--suspended { background: #FDECEE; color: #A50E26; }
        /* A suspended account reads as switched off: its name greyed, its avatar without colour. */
        .ad-dt-row.is-suspended .ad-user-link { color: #667085; }
        .ad-dt-row.is-suspended .ad-user-av { background: #F2F4F7; color: #667085; }
        .ad-dt-row.is-suspended .ad-user-av .bl-avatar-img { filter: grayscale(1); opacity: .6; }

        .ad-dt-btn {
          display: inline-flex; align-items: center; padding: clamp(3px, .5vh, 5px) 11px;
          border: 1px solid #D0D5DD; border-radius: 8px; background: #FFF; box-shadow: 0 1px 2px rgba(16,24,40,.05);
          color: var(--navy); font: inherit; font-size: 12.5px; font-weight: 700; cursor: pointer;
          transition: background-color .12s ease, border-color .12s ease;
        }
        .ad-dt-btn:hover { background: #F5F7FA; border-color: var(--navy); }
        .ad-dt-btn:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }

        .ad-dt-skeleton td span {
          display: block; height: 10px; width: 70%; border-radius: 5px;
          background: linear-gradient(90deg, #EEF0F3 25%, #F6F7F9 50%, #EEF0F3 75%) 0 0 / 200% 100%;
          animation: ad-dt-shimmer 1.2s ease-in-out infinite;
        }
        .ad-dt-skeleton td.ad-col-action span { width: 64px; margin: 0 auto; }
        .ad-accounts .ad-dt-skeleton td:not(.ad-col-user) span { margin-left: auto; margin-right: auto; }
        @keyframes ad-dt-shimmer { to { background-position: -200% 0; } }
        @media (prefers-reduced-motion: reduce) { .ad-dt-skeleton td span { animation: none; } }

        .ad-dt-empty { white-space: normal; text-align: center; padding: clamp(18px, 4vh, 40px) 12px; }
        .ad-dt-empty > * { vertical-align: middle; }
        .ad-dt-empty-icon {
          display: grid; place-items: center; width: 40px; height: 40px; margin: 0 auto 8px; border-radius: 50%;
          background: #F2F4F7; color: #667085;
        }
        .ad-dt-empty-icon svg { width: 20px; height: 20px; }
        .ad-dt-empty .ad-users-clear { display: block; margin: 6px auto 0; }

        /* The table's own frame separates it from the pager, so no rule or padding above. */
        .ad-dt-pager { border-top: 0; padding-top: 0; }
        .ad-dt-pager .ad-log-page-label { margin-right: auto; color: #475467; font-weight: 600; font-variant-numeric: tabular-nums; }
        /* Rows per page (PageSizeMenu): a small button in the pager's own style, the same height as Previous / Next. */
        .ad-size-menu .ad-size-btn {
          gap: 6px; padding: 5px 8px 5px 10px; border: 1px solid #D0D5DD; border-radius: 7px; background: #FFF;
          box-shadow: 0 1px 2px rgba(16,24,40,.05); color: #344054; font-size: 13px; font-weight: 700; line-height: 16px;
          font-variant-numeric: tabular-nums; transition: border-color .15s ease, box-shadow .15s ease;
        }
        .ad-size-menu .ad-size-btn .fm-chevron { width: 14px; height: 14px; }
        .ad-size-menu .ad-size-btn:hover { border-color: #98A2B3; }
        .ad-size-menu .ad-size-btn[aria-expanded="true"],
        .ad-size-menu .ad-size-btn:focus-visible { outline: none; border-color: var(--navy); box-shadow: 0 0 0 3px rgba(28,58,94,.12); }
        .ad-dt-page-of { font-size: 13px; font-weight: 700; color: #344054; white-space: nowrap; font-variant-numeric: tabular-nums; }
        .ad-dt-page {
          display: inline-flex; align-items: center; gap: 4px; padding: 5px 11px 5px 9px;
          border: 1px solid #D0D5DD; border-radius: 8px; background: #FFF; box-shadow: 0 1px 2px rgba(16,24,40,.05);
          color: #344054; font: inherit; font-size: 13px; font-weight: 650; cursor: pointer;
        }
        .ad-dt-page:last-child { padding: 5px 9px 5px 11px; }
        .ad-dt-page svg { width: 15px; height: 15px; }
        .ad-dt-page:hover:not(:disabled) { background: #F5F7FA; border-color: var(--navy); color: var(--navy); }
        .ad-dt-page:disabled { color: #98A2B3; background: #F9FAFB; box-shadow: none; cursor: not-allowed; }
        .ad-dt-page:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }
        /* Phones and tablets: the table scrolls sideways in its frame, wide enough for a name beside the rest. */
        @media (max-width: 1024px) {
          .ad-root.ad-root .ad-accounts .ad-table.ad-dt-table { min-width: 680px; }
        }
        @media (max-width: 600px) {
          .ad-root.ad-root .ad-users-searchbox { flex: 1 1 100%; min-width: 0; }
          /* Phones: Role and Status side by side, Facility (the longest names) on its own line under them. */
          .ad-root.ad-root .ad-dt .ad-users-filter { flex: 1 1 calc(50% - 10px); max-width: none; }
          .ad-root.ad-root .ad-dt .ad-users-filter--facility { order: 1; flex-basis: 100%; }
          .ad-root.ad-root .ad-dt .ad-users-controls .ad-users-clear { order: 2; }
          .ad-dt-pager .ad-log-page-label { order: -1; flex: 1 1 100%; }
        }

        /* Buttons in a data table: plain by default, green to call, filled navy for the main action. */
        .ad-dt-btn { gap: 5px; text-decoration: none; white-space: nowrap; }
        .ad-dt-btn svg { width: 14px; height: 14px; flex: 0 0 auto; }
        .ad-dt-btn:disabled { color: #98A2B3; background: #F9FAFB; border-color: #E4E7EC; box-shadow: none; cursor: not-allowed; }
        .ad-dt-btn--call { color: #17663A; }
        .ad-dt-btn--call:hover { background: #EEF7F1; border-color: var(--green); }
        .ad-dt-btn--primary { background: var(--navy); border-color: var(--navy); color: #FFF; }
        .ad-dt-btn--primary:hover:not(:disabled) { background: var(--navy-soft); border-color: var(--navy-soft); }
        .ad-dt-empty-title { display: block; color: #344054; font-weight: 650; }
        .ad-dt-empty-sub { display: block; margin-top: 3px; font-size: 12.5px; color: var(--ink-muted); }
        .ad-dt-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #101828; }
        .ad-status--reset { background: #E9F6EE; color: #17663A; }
        .ad-status--closed { background: #F2F4F7; color: #475467; }

        /* A boxed note: navy for something to know, green once something has been done. */
        /* ===== PASSWORD REQUESTS — its columns, callout and outcome ===== */
        /* Phone and Role sized to their longest value, so a number is never cut; the name takes what is left. Where
           the table is narrower than 900px Role steps aside: the number to call matters more here. */
        .ad-rq-col-user { width: auto; }
        /* As on User Accounts: wide enough for a whole number, with room for Windows' wider digits. */
        .ad-rq-col-phone { width: 164px; font-variant-numeric: tabular-nums; }
        .ad-rq-col-role { width: 150px; }
        .ad-rq-col-when { width: 112px; }
        .ad-rq-col-action { width: 340px; }
        .ad-requests .ad-dt-scroll { container: ad-requests / inline-size; }
        @container ad-requests (max-width: 899px) { .ad-req-table .ad-rq-col-role { display: none; } }
        /* As on User Accounts: every column but User centred, heading and contents alike — the buttons, and a done
           request's outcome, centred under their heading. The Mark done note form stays left-aligned, as forms read.
           Tables only: on a phone each request is a card (below). */
        @media (min-width: 721px) {
          .ad-requests .ad-req-table :is(th, td):not(.ad-rq-col-user) { text-align: center; }
          .ad-requests .ad-req-table td.ad-rq-col-action .ad-req-actions,
          .ad-requests .ad-req-table td.ad-rq-col-action .ad-req-done { justify-content: center; }
          .ad-requests .ad-req-table td.ad-rq-col-action .ad-req-confirm { text-align: left; }
          .ad-requests .ad-dt-skeleton td:not(.ad-rq-col-user) span { margin-left: auto; margin-right: auto; }
        }
        .ad-callout {
          flex: 0 0 auto; display: flex; align-items: flex-start; gap: 10px; margin-bottom: clamp(8px, 1.2vh, 12px);
          padding: clamp(8px, 1.1vh, 11px) 13px; border: 1px solid #D6DEE8; border-radius: 10px; background: #F3F6FA;
          color: var(--navy); font-size: 13px; line-height: 1.45;
        }
        .ad-callout svg { width: 18px; height: 18px; flex: 0 0 auto; margin-top: 1px; }
        .ad-callout--ok { border-color: #CBE5D5; background: #EEF7F1; color: #17663A; }
        .ad-dt-total { font-size: 13px; font-weight: 600; color: #475467; font-variant-numeric: tabular-nums; }

        /* ===== BLOOD BANKS / HOSPITALS ===== */
        .ad-fac-top .ad-callout { margin-bottom: 0; }
        /* The name takes what is left; the phone column always fits a whole number (as on User Accounts). */
        .ad-fc-col-name { width: auto; }
        .ad-fc-col-location { width: 30%; }
        .ad-fc-col-phone { width: 164px; font-variant-numeric: tabular-nums; }
        .ad-fc-col-staff { width: 132px; text-align: right; }
        /* A phone number and the button never break across lines. */
        .ad-fac .ad-dt-table td.ad-fc-col-staff,
        .ad-fac .ad-dt-table td.ad-fc-col-phone { white-space: nowrap; overflow-wrap: normal; }

        /* Facilities: Blood Banks | Hospitals, a segmented switch on the page background above the two panels —
           a light track, the chosen side a raised white tab with navy text, each with its icon and how many. */
        .ad-seg {
          flex: 0 0 auto; align-self: flex-start; display: inline-flex; gap: 3px; padding: 3px;
          margin-bottom: clamp(8px, 1.2vh, 14px); background: #E4E8EE; border-radius: 10px;
        }
        .ad-seg-tab {
          display: inline-flex; align-items: center; gap: 7px; padding: clamp(5px, .8vh, 7px) 14px; border: 0;
          border-radius: 8px; background: transparent; color: #475467; font: inherit; font-size: 14px; font-weight: 650;
          cursor: pointer; transition: background-color .15s ease, color .15s ease, box-shadow .15s ease;
        }
        .ad-seg-tab svg { width: 16px; height: 16px; flex: 0 0 auto; }
        .ad-seg-tab:hover:not(.is-on) { color: #1D2939; background: rgba(255,255,255,.5); }
        .ad-seg-tab.is-on { background: #FFF; color: var(--navy); box-shadow: 0 1px 3px rgba(16,24,40,.12), 0 1px 2px rgba(16,24,40,.06); }
        .ad-seg-tab:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }
        .ad-seg-count {
          min-width: 22px; padding: 1px 7px; border-radius: 10px; background: rgba(16,24,40,.07); color: #475467;
          font-size: 12px; font-weight: 700; text-align: center; font-variant-numeric: tabular-nums;
        }
        .ad-seg-tab.is-on .ad-seg-count { background: #E8EDF3; color: var(--navy); }
        /* The tab panel takes the rest of the page, as the two panels did on their own, and keeps the page's own gap
           between its two cards (inherited from .ad-main), the same space as between any two cards in the console. */
        .ad-fac-panel { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: inherit; }
        @media (max-width: 600px) {
          .ad-seg { align-self: stretch; display: flex; }
          .ad-seg-tab { flex: 1 1 0; justify-content: center; padding-left: 8px; padding-right: 8px; }
        }
        .ad-fac-icon {
          flex: 0 0 auto; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px;
          background: #E8EDF3; color: var(--navy);
        }
        .ad-fac-icon svg { width: 15px; height: 15px; }
        .ad-fac .ad-dt-table td { padding-top: clamp(7px, 1.1vh, 11px); padding-bottom: clamp(7px, 1.1vh, 11px); }
        .ad-new-tag { background: #E9F6EE; color: #17663A; }
        .ad-fac .ad-dt-name { font-weight: 650; }
        /* Three short columns: names and places wrap, so the list fits a phone with no sideways scrolling. */
        .ad-fac .ad-dt-table th, .ad-fac .ad-dt-table td { white-space: normal; overflow-wrap: anywhere; }
        .ad-fac .ad-dt-name { white-space: normal; }
        @media (max-width: 1024px) { .ad-root.ad-root .ad-fac .ad-table { min-width: 0; } }
        /* Phones and small tablets (the width the Audit Log and Password requests also turn into cards): each facility a
           small card — the name, then its location and phone under it, View staff on the right — since four columns on
           a narrow screen squeeze words until they break letter by letter. */
        @media (max-width: 720px) {
          .ad-fac-icon { display: none; }
          .ad-root.ad-root .ad-fac .ad-table.ad-dt-table { min-width: 0; table-layout: auto; }
          .ad-fac .ad-dt-table thead { display: none; }
          .ad-fac .ad-dt-table, .ad-fac .ad-dt-table tbody { display: block; width: 100%; }
          .ad-fac .ad-dt-table tr {
            display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 12px; row-gap: 2px; align-items: center;
            padding: 11px 12px; border-bottom: 1px solid var(--line);
          }
          .ad-fac .ad-dt-table tr:last-child { border-bottom: 0; }
          .ad-fac .ad-dt-table tr.ad-row-new { background: #F3F9F5; }
          .ad-fac .ad-dt-table tr.ad-row-new td { background: none; }
          .ad-fac .ad-dt-table td { display: block; width: auto; padding: 0; border: 0; overflow-wrap: normal; }
          .ad-fac td.ad-fc-col-name { grid-column: 1; }
          .ad-fac td.ad-fc-col-location, .ad-fac td.ad-fc-col-phone { grid-column: 1; font-size: 13px; color: #667085; }
          .ad-fac td.ad-fc-col-staff { grid-column: 2; grid-row: 1 / span 3; }
          .ad-fac td.ad-empty { grid-column: 1 / -1; padding: 14px 4px; }
        }

        /* ===== AUDIT LOG ===== */
        .ad-lg-col-when { width: 172px; }
        .ad-lg-col-action { width: 156px; }
        .ad-lg-col-actor { width: 17%; }
        .ad-lg-col-subject { width: 20%; }
        .ad-lg-col-details { width: auto; }
        /* The two short, fixed-shape columns — the time and the action badge — are centred, heading and contents alike,
           as on User Accounts. Who, about whom and the details are text that wraps onto several lines, which reads
           best from one edge, so those stay left with their headings. Tables only: on a phone each entry is a card. */
        @media (min-width: 721px) {
          .ad-log .ad-dt-table :is(th, td):is(.ad-lg-col-when, .ad-lg-col-action) { text-align: center; }
          .ad-log .ad-dt-skeleton td:is(.ad-lg-col-when, .ad-lg-col-action) span { margin-left: auto; margin-right: auto; }
        }
        .ad-log .ad-dt-table td { padding-top: clamp(7px, 1.1vh, 11px); padding-bottom: clamp(7px, 1.1vh, 11px); }
        .ad-log .ad-log-when { font-weight: 650; color: #101828; font-variant-numeric: tabular-nums; }
        .ad-log .ad-log-ago { margin-top: 2px; font-size: 12px; color: #667085; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .ad-log .ad-log-details { color: #344054; }
        .ad-log .ad-lg-subject { display: block; font-weight: 650; }
        /* Rows here grow with their details anyway, so names wrap rather than being cut. */
        .ad-log td.ad-lg-col-actor, .ad-log td.ad-lg-col-subject, .ad-log .ad-dt-name { white-space: normal; overflow-wrap: anywhere; }
        .ad-log td.ad-lg-col-actor .ad-user { align-items: flex-start; }
        .ad-av-actor { background: #EEF1F5; color: var(--navy); }
        .ad-av-actor.is-system svg { width: 13px; height: 13px; }
        /* Phones: each entry a small card — what and when, then the details, then who and about whom. */
        @media (max-width: 720px) {
          .ad-root.ad-root .ad-log .ad-table.ad-dt-table { min-width: 0; table-layout: auto; }
          .ad-log .ad-dt-table thead { display: none; }
          .ad-log .ad-dt-table, .ad-log .ad-dt-table tbody { display: block; width: 100%; }
          .ad-log .ad-dt-table tr {
            display: flex; flex-wrap: wrap; align-items: center; gap: 5px 10px; padding: 11px 12px;
            border-bottom: 1px solid var(--line);
          }
          .ad-log .ad-dt-table tr:last-child { border-bottom: 0; }
          .ad-log .ad-dt-table td { display: block; width: auto; padding: 0; border: 0; white-space: normal; }
          .ad-log td.ad-lg-col-action { order: 1; }
          .ad-log td.ad-lg-col-when { order: 2; }
          .ad-log td.ad-lg-col-when .ad-log-when { font-size: 12.5px; font-weight: 600; color: #475467; }
          .ad-log td.ad-lg-col-when .ad-log-ago { display: none; }
          .ad-log td.ad-lg-col-details { order: 3; flex: 1 1 100%; }
          .ad-log td.ad-lg-col-actor { order: 4; }
          /* The arrow, the subject and its kind run on as one line of text, so a long subject (a stock batch names its
             group, expiry and bank) wraps like a sentence rather than being cut short or leaving the arrow alone. */
          .ad-log td.ad-lg-col-subject { order: 5; min-width: 0; }
          .ad-log td.ad-lg-col-subject .ad-lg-subject { display: inline; margin-right: 6px; }
          .ad-log td.ad-lg-col-subject .ad-log-ago { display: inline; white-space: normal; overflow: visible; }
          .ad-log td.ad-lg-col-subject::before { content: "→"; margin-right: 6px; color: #98A2B3; }
          .ad-log td.ad-lg-col-subject .ad-log-ago { margin-top: 0; }
          .ad-log tr.ad-dt-skeleton td { flex: 1 1 100%; }
          .ad-log td.ad-empty { flex: 1 1 100%; padding: 14px 4px; }
        }
        .ad-rq-hint { margin-bottom: clamp(8px, 1.2vh, 12px); }
        .ad-requests .ad-req-done { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
        .ad-requests .ad-req-done .ad-req-note { flex-basis: 100%; }
        .ad-rq-by { flex-basis: 100%; font-size: 12.5px; color: #475467; }
        /* Rows here may grow (no fit rule, unlike accounts), so a long name wraps rather than being cut. */
        .ad-requests .ad-req-table td.ad-rq-col-user,
        .ad-requests .ad-dt-name { white-space: normal; overflow-wrap: anywhere; }
        .ad-requests .ad-req-confirm textarea {
          border: 1px solid #D0D5DD; border-radius: 8px; box-shadow: 0 1px 2px rgba(16,24,40,.05);
        }
        .ad-requests .ad-req-confirm textarea:focus { border-color: var(--navy); box-shadow: 0 0 0 3px rgba(28,58,94,.12); }
        /* Phones: each request a small card — the name, then number, role and when on one line, then the buttons. */
        @media (max-width: 720px) {
          .ad-requests .ad-req-table tr {
            display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; width: 100%; padding: 11px 12px;
            border-bottom: 1px solid var(--line);
          }
          .ad-requests .ad-req-table tr:last-child { border-bottom: 0; }
          .ad-requests .ad-req-table td { width: auto; padding: 0; border: 0; }
          .ad-requests .ad-req-table td.ad-rq-col-user,
          .ad-requests .ad-req-table td.ad-rq-col-action,
          .ad-requests .ad-req-table td.ad-empty { flex: 1 1 100%; }
          .ad-requests .ad-req-table td.ad-empty { padding: 14px 4px; }
          .ad-requests .ad-req-table .ad-rq-col-role { display: block; }
          .ad-requests .ad-req-table td.ad-rq-col-when { color: var(--ink-muted); font-size: 12.5px; }
          .ad-requests .ad-req-table td.ad-rq-col-when::before { content: "Requested · "; }
          .ad-requests .ad-req-table td.ad-rq-col-action { margin-top: 5px; }
          .ad-requests .ad-req-table tr.ad-dt-skeleton td { flex: 1 1 100%; }
        }

        /* A wider dialog than the suspend confirmation: this one holds a form,
           not a sentence. Scrolls internally rather than growing past the viewport
           on a short screen. */
        .ad-dialog--form { width: min(480px, 100%); max-height: min(86vh, 720px); overflow-y: auto; }

        .ad-form { display: flex; flex-direction: column; gap: clamp(8px, 1.15vh, 13px); }
        .ad-field { display: flex; flex-direction: column; gap: 4px; }
        .ad-label { font-size: 13px; font-weight: 700; color: #3A3A3A; }
        .ad-input, .ad-select {
          font-family: inherit; font-size: 16px;
          padding: clamp(7px, 1.1vh, 10px) 11px;
          border: 1px solid #D0D5DD; border-radius: 8px; background: #FFF; color: var(--ink);
          box-shadow: 0 1px 2px rgba(16,24,40,.05); transition: border-color .15s ease, box-shadow .15s ease;
          width: 100%;
        }
        .ad-input::placeholder { color: #98A2B3; }
        .ad-input:focus, .ad-select:focus { outline: none; border-color: var(--navy); box-shadow: 0 0 0 3px rgba(28,58,94,.12); }
        .ad-input--bad, .ad-select--bad { border-color: var(--red); }
        /* A FilterMenu as a form field (Create Account's Role and facility): the full width of the field and the look of
           the inputs around it — same height, border, text size and focus ring — with the menu's own chevron and list. */
        .ad-form-menu { display: flex; width: 100%; }
        /* The Manage box's "Moves X from A to B when you save." line: a quiet navy note with an arrow, not an alert. */
        .ad-move {
          display: flex; align-items: flex-start; gap: 7px; font-size: 13px; line-height: 1.4; color: var(--navy);
          background: #EEF2F7; border-radius: 8px; padding: 7px 10px; margin-top: 2px;
        }
        .ad-move::before { content: "→"; font-weight: 700; flex: 0 0 auto; }
        /* The Manage box's line under a whole new phone number: what they will sign in with, in the success green. */
        .ad-phone-ok { font-size: 13px; line-height: 1.4; color: var(--green, #1E7F45); font-weight: 500; }
        .ad-phone-ok::before { content: "✓ "; font-weight: 700; }
        .ad-form-menu .ad-select.fm-trigger { font-size: 16px; font-weight: 400; line-height: normal; color: var(--ink); cursor: pointer; }
        .ad-form-menu .ad-select.fm-trigger:hover { border-color: #98A2B3; }
        .ad-form-menu .ad-select.fm-trigger[aria-expanded="true"],
        .ad-form-menu .ad-select.fm-trigger:focus-visible { outline: none; border-color: var(--navy); box-shadow: 0 0 0 3px rgba(28,58,94,.12); }
        .ad-form-menu .ad-select.fm-trigger[aria-invalid="true"] { border-color: var(--red); }
        .ad-hint { font-size: 12px; color: var(--ink-muted); }
        .ad-err { font-size: 12px; color: var(--red); font-weight: 600; }
        .ad-form-alert {
          background: #FBE9EC; color: var(--red); font-weight: 600;
          font-size: 14px; line-height: 1.45;
          padding: clamp(7px, 1.1vh, 10px) 11px; border-radius: 7px;
        }
        .ad-dialog-confirm:disabled, .ad-dialog-cancel:disabled { opacity: .55; cursor: not-allowed; }
        .ad-dialog-confirm--go { background: var(--navy); }
        .ad-dialog-confirm--go:hover { background: var(--navy-soft); }

        /* The password, shown once. Deliberately the most prominent thing in the
           dialog — monospace so an l and a 1 can be told apart when it is read out
           (the generator avoids those characters anyway, belt and braces). */
        .ad-cred {
          background: #F6F7F8; border: 1.5px dashed #C9CDD3; border-radius: 8px;
          padding: clamp(10px, 1.5vh, 15px) clamp(11px, 1.1vw, 16px);
          display: flex; flex-direction: column; gap: 8px;
        }
        .ad-cred-label { font-size: 12px; font-weight: 700; letter-spacing: .06em; color: var(--ink-muted); text-transform: uppercase; }
        .ad-cred-row { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
        .ad-cred-value {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: clamp(16px, 1.4vw, 20px); font-weight: 700; letter-spacing: .04em;
          color: var(--ink); word-break: break-all; flex: 1 1 auto; min-width: 0;
        }
        .ad-copy {
          flex: 0 0 auto;
          background: var(--navy); color: #FFF; border: none; border-radius: 6px; cursor: pointer;
          font-family: inherit; font-weight: 700; font-size: 13px;
          padding: clamp(6px, .95vh, 9px) clamp(10px, 1vw, 14px);
        }
        .ad-copy:hover { background: var(--navy-soft); }
        .ad-copy--done { background: var(--green); }
        /* Amber, not red: nothing has gone wrong — this is a deadline, not an error. */
        .ad-warn {
          background: #FBF1E3; color: #8A5A10; border-radius: 7px;
          font-size: 14px; font-weight: 600; line-height: 1.45;
          padding: clamp(8px, 1.15vh, 11px) 11px;
        }
        /* ===== MANAGE BOX — Business Rules 17, 31 ===== */
        .ad-manage { width: min(540px, 100%); max-height: min(92vh, 860px); }
        .ad-manage-head { display: flex; align-items: center; gap: 12px; }
        .ad-manage-who { flex: 1 1 auto; min-width: 0; }
        .ad-manage-head .ad-manage-x { align-self: flex-start; }
        /* The account's photo or initials beside its name (Business Rule 41). */
        .ad-manage-av {
          width: 48px; height: 48px; font-size: 17px; font-weight: 750; letter-spacing: .02em;
          box-shadow: 0 0 0 2px #FFF, 0 0 0 3px var(--line);
        }
        .ad-manage-photo { display: flex; align-items: center; gap: 12px; }
        .ad-manage-photo .ad-manage-hint { flex: 1 1 auto; min-width: 0; }
        .ad-manage-photo .ad-act { flex: 0 0 auto; }
        .ad-manage-photo-av { width: 64px; height: 64px; font-size: 22px; font-weight: 750; box-shadow: 0 0 0 1px var(--line); }
        .ad-manage-sub { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin-top: 5px; }
        .ad-manage-x {
          flex: 0 0 auto; width: 32px; height: 32px; border-radius: 7px; cursor: pointer;
          background: #FFF; border: 1.5px solid var(--line); color: #3A3A3A; font-size: 20px; line-height: 1;
        }
        .ad-manage-x:hover { background: #F6F7F8; border-color: #C9CDD3; }
        .ad-manage-x:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }
        .ad-manage-section {
          border-top: 1px solid var(--line); padding-top: clamp(9px, 1.3vh, 14px);
          display: flex; flex-direction: column; gap: clamp(6px, .9vh, 10px);
        }
        .ad-manage-h { margin: 0; font-size: 15px; font-weight: 800; color: var(--navy); }
        .ad-manage-hint { font-size: 13px; }
        .ad-manage-note {
          background: #EEF2F7; color: var(--navy); border-radius: 7px; font-weight: 600; line-height: 1.45;
          font-size: 14px; padding: clamp(8px, 1.15vh, 11px) 11px;
        }
        /* The risky section: red heading on a pale red band, set apart from the two above. */
        .ad-manage-danger {
          border-top: 2px solid rgba(200,16,46,.35); background: #FDF3F5;
          margin: 0 calc(-1 * clamp(16px, 1.6vw, 26px)); padding: clamp(10px, 1.4vh, 14px) clamp(16px, 1.6vw, 26px);
        }
        .ad-manage-danger .ad-manage-h { color: var(--red); }
        .ad-manage-confirm {
          border: 1.5px solid var(--line); border-radius: 8px; background: #FFF;
          padding: clamp(9px, 1.3vh, 13px) 12px; display: flex; flex-direction: column; gap: 8px;
        }
        .ad-manage-confirm .ad-dialog-actions { flex-wrap: wrap; }
        .ad-cred-value--big { font-size: clamp(18px, 2.8vh, 24px); }
        @media (max-width: 520px) {
          .ad-scrim { padding: 8px; }
          .ad-manage { max-height: 96vh; }
          .ad-manage-photo { flex-wrap: wrap; }
          .ad-manage .ad-dialog-actions button { flex: 1 1 auto; }
        }
        .ad-summary { font-size: 14px; line-height: 1.6; color: #3A3A3A; }
        .ad-summary b { color: var(--ink); }

        /* ===== BLOOD BANKS / HOSPITALS — Business Rule 19 ===== */
        /* The "add one" panel sits above the list and sizes to its content; the
           list below takes the rest of the page, like the User Accounts table. */
        .ad-fac-top { flex: 0 0 auto; }
        .ad-fac-head { align-items: center; }
        .ad-fac-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: clamp(8px, .9vw, 14px); }
        /* Green: something was added and it worked — the app's success tone. */
        .ad-fac-done {
          background: #E7F2EB; color: var(--green); border-radius: 7px;
          font-size: 14px; font-weight: 600; line-height: 1.45;
          padding: clamp(7px, 1.1vh, 10px) 11px;
        }
        .ad-fac-done b { color: var(--green); }
        .ad-row-new td { background: #F3F9F5; }

        @media (prefers-reduced-motion: reduce) { .ad-root * { transition: none !important; } }
      `}</style>

      {/* ================= SIDEBAR ================= */}
      {mobileMenuOpen && <button type="button" className="mobile-menu-backdrop" aria-label="Close navigation menu" onClick={() => setMobileMenuOpen(false)} />}
      <aside className="ad-side" id="ad-sidebar">
        <div className="ad-brand">
          <svg width="28" height="32" viewBox="0 0 34 38" aria-hidden="true">
            <path d="M17 2s13 14 13 22a13 13 0 0 1-26 0C4 16 17 2 17 2z" fill="#C8102E" />
            <path d="M7 24h5l2.5-6 3.5 12 3-8 2 2h5" fill="none" stroke="#FFF"
                  strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div>
            <div className="ad-brand-name">
              <span style={{ color: "#C8102E" }}>Blood</span>
              <span style={{ color: "#FFFFFF" }}>Link</span>
            </div>
            <div className="ad-brand-tag">GIVE BLOOD · SAVE LIVES</div>
          </div>
        </div>

        <div className="ad-role">ADMINISTRATOR</div>

        <nav className="ad-nav" onClick={() => setMobileMenuOpen(false)}>
          <NavButton view={VIEW.DASHBOARD} current={view} onSelect={navigateToView}><GridIcon /> Dashboard</NavButton>
          <NavButton view={VIEW.USERS} current={view} onSelect={navigateToView}><UsersIcon /> Manage Users</NavButton>
          <NavButton view={VIEW.REQUESTS} current={view} onSelect={navigateToView}>
            <KeyIcon />
            <span className="ad-nav-text">
              <span className="ad-nav-label">Password requests</span>
              {badgeLabel(waitingRequests) && (
                <span className="ad-nav-badge" aria-label={waitingBannerText(waitingRequests)}>{badgeLabel(waitingRequests)}</span>
              )}
            </span>
          </NavButton>
          <NavButton view={VIEW.FACILITIES} current={view} onSelect={navigateToView}><HospitalIcon /> Facilities</NavButton>
          <NavButton view={VIEW.REPORTS} current={view} onSelect={navigateToView}><ChartIcon /> Reports</NavButton>
          <NavButton view={VIEW.AUDIT} current={view} onSelect={navigateToView}><LogIcon /> Audit Log</NavButton>
          <NavButton view={VIEW.SETTINGS} current={view} onSelect={navigateToView}><GearIcon /> Settings</NavButton>
        </nav>

        <button type="button" className="ad-logout" onClick={onSignOut}><LogoutIcon /> Logout</button>
      </aside>

      {/* ================= MAIN ================= */}
      <main className="ad-main">
        <div className="ad-top">
          <MobileMenuToggle open={mobileMenuOpen} onClick={() => setMobileMenuOpen((open) => !open)} controls="ad-sidebar" />
          <div>
            <div className="ad-title">{HEADINGS[view].title}</div>
            <div className="ad-sub">{HEADINGS[view].sub}</div>
          </div>
          <div className="ad-top-right">
            <div className="ad-date"><CalendarIcon /> Today, {formatHeaderDate(today)}</div>
            {/* Live since Business Rule 33 sends administrators PASSWORD_RESET_REQUESTED; that notice opens the page. */}
            <NotificationBell
              notifications={bell.notifications} unreadCount={bell.unreadCount} connected={bell.connected}
              onMarkAllRead={bell.markAllRead}
              onOpen={{
                canOpen: (item) => item.type === PASSWORD_REQUEST_NOTIFICATION,
                open: () => navigateToView(VIEW.REQUESTS),
              }}
            />
            <AccountMenu user={user} onOpenSettings={() => navigateToView(VIEW.SETTINGS)} onSignOut={onSignOut} onUserUpdated={onUserUpdated} />
          </div>
        </div>

        {/* Settings is not held behind the overview data's loading or errors,
            so an administrator can still change their password. */}
        {view === VIEW.SETTINGS && <ProfileSettings onUserUpdated={handleUserUpdated} />}

        {/* Like Settings, the log fetches its own data and does not wait on the
            console overview's. */}
        {view === VIEW.AUDIT && <AuditLogView />}

        {/* Reports (Business Rule 23) loads each of its sections itself. */}
        {view === VIEW.REPORTS && <AdminReports />}

        {!SELF_LOADING_VIEWS.includes(view) && loading && (
          <div className="ad-loading"><div className="ad-sub">Loading system overview…</div></div>
        )}

        {!SELF_LOADING_VIEWS.includes(view) && !loading && error && (
          <div className="ad-error">
            <div className="ad-error-msg">{error}</div>
            <button type="button" className="ad-retry" onClick={() => window.location.reload()}>
              Try again
            </button>
          </div>
        )}

        {!SELF_LOADING_VIEWS.includes(view) && !loading && !error && outcomes && (
          view === VIEW.USERS ? (
            <UserAccountsView
              user={user}
              initialQuery={usersPreset}
              onAccountsChanged={reloadUserCounts}
              banks={banks}
              hospitals={hospitals}
              waitingRequests={waitingRequests}
              onViewRequests={() => navigateToView(VIEW.REQUESTS)}
            />
          ) : view === VIEW.REQUESTS ? (
            <PasswordRequestsView
              user={user}
              banks={banks}
              hospitals={hospitals}
              waitingRequests={waitingRequests}
              onRequestsChanged={reloadWaitingRequests}
            />
          ) : view === VIEW.FACILITIES ? (
            <FacilitiesPage
              tab={facilityTab}
              onTabChange={setFacilityTab}
              banks={banks}
              hospitals={hospitals}
              setBanks={setBanks}
              setHospitals={setHospitals}
              onViewStaff={viewStaffAt}
            />
          ) : (
            <DashboardView
              counts={userCounts}
              donorTrends={donorTrends}
              donationTrends={donationTrends}
              donorBloodGroups={donorBloodGroups}
              totalDonations={totalDonations}
              outcomes={outcomes}
              facilityCount={banks.length + hospitals.length}
              refreshRef={dashboardStockRefreshRef}
              alertsRefreshRef={dashboardStockAlertsRefreshRef}
              onViewReports={() => navigateToView(VIEW.REPORTS)}
            />
          )
        )}
      </main>
    </div>
  );
}

/** Dashboard: five stat cards, citywide stock and four charts; counts come from GET /api/admin/reports/users. */
function DashboardView({ counts, donorTrends, donationTrends, donorBloodGroups, totalDonations, outcomes, facilityCount, refreshRef, alertsRefreshRef, onViewReports }) {
  const totalUsers = roleCount(counts, "");
  const registeredDonors = roleCount(counts, "DONOR");
  const pendingRequests = outcomes.pending ?? 0;

  return (
    <div className="ad-dashboard-view">
      {/* ---- stat cards ---- */}
      <div className="ad-stats">
        <Stat tone="navy" icon={<UsersFillIcon />} figure={totalUsers} label="Total Users" note="All roles" />
        <Stat tone="red" icon={<DropletIcon />} figure={registeredDonors} label="Registered Donors" note="Voluntary donors" />
        <Stat tone="green" icon={<DonationIcon />} figure={totalDonations} label="Total Donations" note="All recorded donations" />
        <Stat tone="green" icon={<BuildingIcon />} figure={facilityCount} label="Partner Facilities" note="Hospitals & blood banks" />
        <Stat tone="amber" icon={<AlertIcon />} figure={pendingRequests} label="Pending Requests" note="Needs attention" />
      </div>

      <AdminStockPanel refreshRef={refreshRef}>
        <AdminStockAlerts refreshRef={alertsRefreshRef} onViewReports={onViewReports} />
      </AdminStockPanel>

      {/* ---- charts ---- */}
      <div className="ad-charts">
        <div className="ad-panel">
          <div className="ad-panel-head">
            <div className="ad-panel-title">Donors Trend</div>
            <div className="ad-panel-link">January–December 2026</div>
          </div>
          <div className="ad-chart-wrap"><TrendChart data={donorTrends} /></div>
        </div>

        <div className="ad-panel">
          <div className="ad-panel-head">
            <div className="ad-panel-title">Donation Trend</div>
            <div className="ad-panel-link">January–December 2026</div>
          </div>
          <div className="ad-chart-wrap"><DonationTrendChart data={donationTrends} /></div>
        </div>

        <div className="ad-panel">
          <div className="ad-panel-head">
            <div className="ad-panel-title">Donors by Blood Group</div>
            <div className="ad-panel-link">8 blood groups</div>
          </div>
          <div className="ad-chart-wrap"><DonorBloodGroupChart data={donorBloodGroups} /></div>
        </div>

        <div className="ad-panel">
          <div className="ad-panel-head">
            <div className="ad-panel-title">Request Outcomes</div>
            <div className="ad-panel-link">{outcomes.total.toLocaleString()} total</div>
          </div>
          <div className="ad-chart-wrap">
            <div className="ad-donut-row">
              <DonutChart outcomes={outcomes} />
              <div className="ad-legend">
                {outcomeSlices(outcomes).map((o) => (
                  <div key={o.label}>
                    <i style={{ background: o.color }} />
                    {o.label} <em>{o.pct}%</em>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * User Accounts: create, edit, suspend and reactivate accounts. Search, filters, sort and paging go to the server
 * one page at a time (logic in lib/userAccounts.js); after a change the page is refetched, not patched.
 */
function UserAccountsView({ user, initialQuery = null, onAccountsChanged, banks, hospitals, waitingRequests = 0, onViewRequests }) {
  // Usually unfiltered; opened from a facility's "View staff", with that facility's filter already set.
  const [query, setQuery] = useState(() => initialQuery ?? initialUserAccountsState());
  // What is in the search box right now. It reaches `query` (and the server) only
  // after typing pauses — see the debounce effect below.
  const [searchText, setSearchText] = useState("");
  const [pageData, setPageData] = useState(null);
  const [loadingPage, setLoadingPage] = useState(true);
  const [loadError, setLoadError] = useState(null);
  // Bumped to fetch the same query again after an action changes an account.
  const [reloadToken, setReloadToken] = useState(0);
  const reloadPage = () => setReloadToken((token) => token + 1);

  // Waits 350ms after typing pauses before searching; unchanged text returns the same state, so no extra request.
  useEffect(() => {
    const handle = setTimeout(() => {
      setQuery((current) => (current.q.trim() === searchText.trim()
        ? current
        : applyUserAccountsChange(current, { q: searchText })));
    }, 350);
    return () => clearTimeout(handle);
  }, [searchText]);

  // Fetches exactly one page whenever the query or reload token changes, dropping responses for stale queries.
  useEffect(() => {
    let cancelled = false;
    setLoadingPage(true);
    setLoadError(null);
    getAdminUsers(buildUserAccountsParams(query))
      .then((data) => { if (!cancelled) setPageData(data); })
      .catch((err) => { if (!cancelled) setLoadError(err.message); })
      .finally(() => { if (!cancelled) setLoadingPage(false); });
    return () => { cancelled = true; };
  }, [query, reloadToken]);

  // A page past the end (after a suspend under the Active filter emptied the last
  // page, say) is pulled back to the real last page — the Donors page's rule.
  useEffect(() => {
    if (!pageData) return;
    const clamped = clampPageToAvailable(query.page, pageData.totalPages);
    if (clamped !== query.page) setQuery((current) => goToUserAccountsPage(current, clamped));
  }, [pageData, query.page]);

  function changeQuery(changes) {
    setQuery((current) => applyUserAccountsChange(current, changes));
  }

  // A click on a sortable column header (Business Rule 22's four sorts).
  function sortBy(column) {
    setQuery((current) => sortUserAccountsByColumn(current, column));
  }

  function clearFilters() {
    setSearchText("");
    setQuery((current) => clearUserAccountFilters(current));
  }

  // The Create Account form and its credentials screen, separate state because the password screen
  // outlives the form until dismissed.
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [newCredentials, setNewCredentials] = useState(null);

  // The account open in the Manage box (Business Rules 17, 31), or null when it is closed.
  const [managing, setManaging] = useState(null);

  // Focus goes back to the row's Manage button when the box closes.
  const returnFocusRef = useRef(null);

  function openManage(account, event) {
    returnFocusRef.current = event?.currentTarget ?? null;
    setManaging(account);
  }

  function closeManage() {
    setManaging(null);
    returnFocusRef.current?.focus();
  }

  /**
   * After creation: refetch the page and reload counts, switching a filter that would hide the new account.
   * The password lives in state only while the credentials screen is open, never stored.
   */
  function handleAccountCreated(result) {
    const next = stateAfterAccountCreated(query, result.account);
    if (next === query) reloadPage(); else setQuery(next);
    onAccountsChanged?.();
    setCreatingAccount(false);
    setNewCredentials(result);
  }

  const rows = pageData?.content ?? [];
  const totalElements = pageData?.totalElements ?? 0;
  const totalPages = pageData?.totalPages ?? 0;
  const emptyMessage = pageData && !loadError ? describeUserAccountsEmptyState(totalElements, query) : null;
  const filtersActive = hasActiveUserAccountFilters(query) || searchText.trim() !== "";

  return (
    <>
      <div className="ad-panel ad-table-panel ad-dt ad-accounts">
        <div className="ad-panel-head">
          <div className="ad-panel-title">All Accounts</div>
          <div className="ad-panel-head-right">
            {loadingPage && pageData && <div className="ad-muted ad-users-busy" role="status">Updating…</div>}
            {/* Business Rule 33: someone is waiting for a call back about a forgotten password. In the header row
                rather than a banner above the table, so it takes no height from the 13 rows that must fit. */}
            <span role="status" className="ad-req-notice-slot">
              {waitingBannerText(waitingRequests) && (
                <button type="button" className="ad-req-notice" onClick={onViewRequests}>
                  <span className="ad-req-notice-dot" aria-hidden="true" />
                  {waitingBannerText(waitingRequests)} <span className="ad-req-notice-go">View requests →</span>
                </button>
              )}
            </span>
            {/* The only way to create a staff or administrator account
                without writing SQL — see Business Rule 14. */}
            <button type="button" className="ad-new" onClick={() => setCreatingAccount(true)}>
              <PlusIcon /> Create Account
            </button>
          </div>
        </div>

        {/* One toolbar: search, then Role, Facility and Status, all applied together by the server in one request.
            Each menu is a FilterMenu (a designed list in place of the browser's own); one that is narrowing the list
            is tinted so what is applied can be seen at a glance. Sorting is on the column headers. */}
        <div className="ad-users-controls" role="group" aria-label="Search and filter accounts">
          <div className="ad-users-searchbox">
            <SearchIcon />
            <input
              className="ad-users-search" type="search" placeholder="Search name, phone or email…"
              aria-label="Search accounts by name, phone or email"
              value={searchText} onChange={(e) => setSearchText(e.target.value)}
            />
          </div>
          <FilterMenu
            className="ad-users-filter" buttonClassName="ad-users-select" ariaLabel="Filter by role" allLabel="All roles"
            groups={[{ options: USER_ACCOUNT_ROLE_FILTERS.map((role) => ({ value: role, label: ROLE_LABEL[role], tone: ROLE_TONE[role] })) }]}
            value={query.role} onChange={(role) => changeQuery({ role })}
          />
          {/* A blood bank or a hospital by name; donors and administrators belong to neither, so they never match one. */}
          <FilterMenu
            className="ad-users-filter ad-users-filter--facility" buttonClassName="ad-users-select"
            ariaLabel="Filter by facility" allLabel="All facilities"
            groups={[
              { heading: "Blood Banks", options: banks.map((bank) => ({ value: facilityFilterValue("bank", bank.id), label: bank.name, icon: <BankIcon /> })) },
              { heading: "Hospitals", options: hospitals.map((hospital) => ({ value: facilityFilterValue("hospital", hospital.id), label: hospital.name, icon: <HospitalIcon /> })) },
            ]}
            value={query.facility} onChange={(facility) => changeQuery({ facility })}
          />
          <FilterMenu
            className="ad-users-filter" buttonClassName="ad-users-select" ariaLabel="Filter by status" allLabel="All statuses"
            groups={[{ options: USER_ACCOUNT_STATUSES.map((status) => ({ ...status, tone: STATUS_TONE[status.value] })) }]}
            value={query.status} onChange={(status) => changeQuery({ status })}
          />
          {filtersActive && (
            <button type="button" className="ad-users-clear" onClick={clearFilters}>Clear filters</button>
          )}
        </div>

        {/* Fixed column widths, so the columns stay put from one page to the next. Where the table is narrow
            the Joined column, then Phone, step aside (container queries below) rather than cutting names short. */}
        <div className="ad-table-scroll ad-dt-scroll">
          <table className="ad-table ad-table--compact ad-dt-table">
            <thead>
              <tr>
                <SortableHeader column="name" label="User" className="ad-col-user" query={query} onSort={sortBy} />
                <th className="ad-col-phone">Phone</th>
                <SortableHeader column="role" label="Role" className="ad-col-role" query={query} onSort={sortBy} />
                <th className="ad-col-facility">Facility</th>
                <SortableHeader column="status" label="Status" className="ad-col-status" query={query} onSort={sortBy} />
                <SortableHeader column="createdAt" label="Joined" className="ad-col-joined" query={query} onSort={sortBy} />
                <th className="ad-col-action"><span className="ad-sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className={loadingPage && pageData ? "is-updating" : undefined} aria-busy={loadingPage}>
              {/* The first load: grey bars where the rows will be, so the page does not jump when they arrive. */}
              {!pageData && loadingPage && !loadError && Array.from({ length: query.size }, (_, index) => (
                <tr key={index} className="ad-dt-skeleton" aria-hidden="true">
                  {ACCOUNT_COLUMNS.map((column) => <td key={column} className={`ad-col-${column}`}><span /></td>)}
                </tr>
              ))}
              {loadError && (
                // Not a sign-out: apiRequest only clears the session on a session-level 401.
                <tr>
                  <td colSpan={ACCOUNT_COLUMNS.length} className="ad-empty">
                    <span className="ad-users-error">Could not load accounts: {loadError}</span>{" "}
                    <button type="button" className="ad-act ad-act--edit" onClick={reloadPage}>Try again</button>
                  </td>
                </tr>
              )}
              {emptyMessage && (
                <tr>
                  <td colSpan={ACCOUNT_COLUMNS.length} className="ad-empty ad-dt-empty">
                    <span className="ad-dt-empty-icon" aria-hidden="true"><UsersIcon /></span>
                    <span>{emptyMessage}</span>
                    {filtersActive && (
                      <button type="button" className="ad-users-clear" onClick={clearFilters}>Clear filters</button>
                    )}
                  </td>
                </tr>
              )}
              {!loadError && rows.map((u) => {
                const facility = u.bloodBankName ?? u.hospitalName;
                const isSelf = u.id === user.id;

                return (
                  <tr key={u.id} className={`ad-dt-row${u.status === "SUSPENDED" ? " is-suspended" : ""}`}>
                    <td className="ad-col-user">
                      <div className="ad-user">
                        <Avatar
                          userId={u.id} version={u.avatarVersion} name={u.fullName}
                          className={`ad-user-av ad-av-${roleTone(u.role)}`}
                        />
                        <button
                          type="button" className="ad-user-name ad-user-link" title={u.email ?? undefined}
                          aria-label={`Manage ${u.fullName}`} onClick={(event) => openManage(u, event)}
                        >
                          {u.fullName}
                        </button>
                        {isSelf && <span className="ad-you">You</span>}
                      </div>
                    </td>
                    <td className="ad-col-phone">{formatPhoneForDisplay(u.phone)}</td>
                    <td className="ad-col-role">
                      <span className={`ad-pill ${rolePill(u.role)}`}>{ROLE_LABEL[u.role] ?? u.role}</span>
                    </td>
                    <td className={`ad-col-facility${facility ? "" : " ad-muted"}`} title={facility ?? undefined}>
                      {facility ?? "—"}
                    </td>
                    <td className="ad-col-status">
                      <span className={`ad-status ad-status--${u.status.toLowerCase()}`}>{statusLabel(u.status)}</span>
                    </td>
                    <td className="ad-col-joined" title={formatDateTime(u.createdAt)}>{formatJoinedDate(u.createdAt)}</td>
                    <td className="ad-col-action">
                      {/* One button for everything about the account: details, password and status. */}
                      <button
                        type="button" className="ad-dt-btn"
                        aria-label={`Manage ${u.fullName}`} onClick={(event) => openManage(u, event)}
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* "Showing 1-13 of N", Previous / Next (disabled at either end) around "Page 1 of N", and a page
            size limited to what fits on screen without scrolling. */}
        <div className="ad-log-pager ad-dt-pager">
          <div className="ad-log-size">
            <span aria-hidden="true">Rows per page</span>
            <PageSizeMenu sizes={USER_ACCOUNT_PAGE_SIZES} value={query.size} onChange={(size) => changeQuery({ size })} />
          </div>
          <span className="ad-log-page-label">{describeShowingRange(query.page, query.size, totalElements)}</span>
          <div className="ad-log-nav">
            <button
              type="button" className="ad-dt-page"
              disabled={!canGoToPreviousPage(query.page) || loadingPage}
              onClick={() => setQuery((current) => goToUserAccountsPage(current, current.page - 1))}
            >
              <ChevronIcon direction="left" /> Previous
            </button>
            <span className="ad-dt-page-of">{describePage(query.page, totalPages)}</span>
            <button
              type="button" className="ad-dt-page"
              disabled={!canGoToNextPage(query.page, totalPages) || loadingPage}
              onClick={() => setQuery((current) => goToUserAccountsPage(current, current.page + 1))}
            >
              Next <ChevronIcon direction="right" />
            </button>
          </div>
        </div>
      </div>

      {creatingAccount && (
        <CreateAccountDialog
          banks={banks}
          hospitals={hospitals}
          onCancel={() => setCreatingAccount(false)}
          onCreated={handleAccountCreated}
        />
      )}

      {managing && (
        <ManageAccountDialog
          account={managing}
          currentUserId={user.id}
          banks={banks}
          hospitals={hospitals}
          onClose={closeManage}
          onChanged={reloadPage}
        />
      )}

      {newCredentials && (
        <NewAccountCredentials
          result={newCredentials}
          onDone={() => setNewCredentials(null)}
        />
      )}
    </>
  );
}

/**
 * The "Manage" box for one account: Details (phone and facility, Business Rule 17), Password (reset, Business Rule 31)
 * and Account status (suspend / reactivate). Rules from lib/manageAccount.js; the server enforces each one again.
 */
function ManageAccountDialog({
  account: initialAccount, currentUserId, banks, hospitals, onClose, onChanged, focusSection = null,
}) {
  const [account, setAccount] = useState(initialAccount);
  // Which confirmation is open inside the box ("reset" or "suspend"), and which write is running.
  const [confirming, setConfirming] = useState(null);
  const [busy, setBusy] = useState(null);
  const [actionError, setActionError] = useState(null);
  // The temporary password, held only while the box is open: closing unmounts this and clears it too.
  const [temporaryPassword, setTemporaryPassword] = useState(null);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const dialogRef = useRef(null);
  const confirmCancelRef = useRef(null);
  const copyRef = useRef(null);
  const resetButtonRef = useRef(null);

  const options = manageAccountOptions(account, { currentUserId });

  /** Closes the box, clearing the temporary password first; never while a write is running. */
  function close() {
    if (busy) return;
    setTemporaryPassword(null);
    onClose();
  }

  // Focus starts inside the box; Escape cancels an open confirmation first, then closes; Tab stays inside.
  // Opened from Password requests (Business Rule 33), it starts at Reset password instead.
  useEffect(() => {
    const start = focusSection === "password" ? resetButtonRef.current : null;
    if (start) {
      start.scrollIntoView({ block: "center" });
      start.focus();
    } else {
      focusables(dialogRef.current)[0]?.focus();
    }
  }, []);
  useEffect(() => {
    if (confirming) confirmCancelRef.current?.focus();
  }, [confirming]);
  useEffect(() => {
    if (temporaryPassword) copyRef.current?.focus();
  }, [temporaryPassword]);
  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (confirming && !busy) setConfirming(null); else close();
      } else if (event.key === "Tab") {
        trapTab(event, dialogRef.current);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  /** After any change: the box shows the account as it now is, and the table fetches its page again. */
  function applied(updated) {
    setAccount(updated);
    onChanged(updated);
  }

  async function handleReset() {
    setBusy("reset");
    setActionError(null);
    try {
      const result = await resetUserPassword(account.id);
      setConfirming(null);
      setTemporaryPassword(result.temporaryPassword);
      applied(result.account);
    } catch (err) {
      setConfirming(null);
      setActionError({ section: "password", message: err.message });
    } finally {
      setBusy(null);
    }
  }

  /** Removes the account's photo (Business Rule 41): audited on the server and the holder told. */
  async function handleRemovePhoto() {
    setBusy("photo");
    setActionError(null);
    try {
      applied(await removeUserPhoto(account.id));
      setConfirming(null);
    } catch (err) {
      setConfirming(null);
      setActionError({ section: "photo", message: err.message });
    } finally {
      setBusy(null);
    }
  }

  async function handleStatus(status) {
    setBusy("status");
    setActionError(null);
    try {
      applied(await updateUserStatus(account.id, status));
      setConfirming(null);
    } catch (err) {
      setConfirming(null);
      setActionError({ section: "status", message: err.message });
    } finally {
      setBusy(null);
    }
  }

  async function copyPassword() {
    try {
      await navigator.clipboard.writeText(temporaryPassword);
      setCopied(true);
      setCopyFailed(false);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopyFailed(true);
    }
  }

  const facility = account.hospitalName ?? account.bloodBankName;

  return (
    <div
      className="ad-scrim"
      // A click outside closes only when no password is on screen, so it cannot be lost by a stray click.
      onMouseDown={(event) => { if (event.target === event.currentTarget && !temporaryPassword) close(); }}
    >
      <div
        ref={dialogRef}
        className="ad-dialog ad-dialog--form ad-manage"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ad-manage-title"
      >
        <div className="ad-manage-head">
          <Avatar
            userId={account.id} version={account.avatarVersion} name={account.fullName}
            className={`ad-manage-av ad-av-${roleTone(account.role)}`}
          />
          <div className="ad-manage-who">
            <div className="ad-dialog-title" id="ad-manage-title">Manage {account.fullName}</div>
            <div className="ad-manage-sub">
              <span className={`ad-pill ${rolePill(account.role)}`}>{ROLE_LABEL[account.role] ?? account.role}</span>
              <span className={`ad-badge ad-b-${account.status.toLowerCase()}`}>{statusLabel(account.status)}</span>
            </div>
          </div>
          <button type="button" className="ad-manage-x" aria-label={`Close Manage ${account.fullName}`} onClick={close}>
            ×
          </button>
        </div>

        <section className="ad-manage-section" aria-labelledby="ad-manage-details">
          <h3 className="ad-manage-h" id="ad-manage-details">Details</h3>
          {options.canEditDetails ? (
            <AccountDetailsForm account={account} banks={banks} hospitals={hospitals} onSaved={applied} />
          ) : (
            <div className="ad-summary">
              Signs in with <b>{account.phone}</b>
              {facility && <><br />Works at <b>{facility}</b></>}
            </div>
          )}
        </section>

        {options.isSelf && <div className="ad-manage-note">{OWN_ACCOUNT_NOTE}</div>}

        {options.canRemovePhoto && (
          <section className="ad-manage-section" aria-labelledby="ad-manage-photo">
            <h3 className="ad-manage-h" id="ad-manage-photo">Profile photo</h3>
            {confirming === "photo" ? (
              <InlineConfirmation
                text={removePhotoConfirmationText(account)} confirmLabel="Remove photo" busy={busy === "photo"}
                cancelRef={confirmCancelRef} onCancel={() => setConfirming(null)} onConfirm={handleRemovePhoto}
              />
            ) : (
              <div className="ad-manage-photo">
                <Avatar
                  userId={account.id} version={account.avatarVersion} name={account.fullName}
                  className={`ad-manage-photo-av ad-av-${roleTone(account.role)}`} label={`Profile photo of ${account.fullName}`}
                />
                <div className="ad-hint ad-manage-hint">{REMOVE_PHOTO_HINT}</div>
                <button
                  type="button" className="ad-act" disabled={Boolean(busy)}
                  onClick={() => { setActionError(null); setConfirming("photo"); }}
                >
                  Remove photo
                </button>
              </div>
            )}
            {actionError?.section === "photo" && <div className="ad-form-alert" role="alert">{actionError.message}</div>}
          </section>
        )}

        {options.canResetPassword && (
          <section className="ad-manage-section" aria-labelledby="ad-manage-password">
            <h3 className="ad-manage-h" id="ad-manage-password">Password</h3>
            {temporaryPassword ? (
              <div className="ad-cred">
                <div className="ad-cred-label">Temporary password</div>
                <div className="ad-cred-row">
                  <span className="ad-cred-value ad-cred-value--big">{temporaryPassword}</span>
                  <button
                    type="button" ref={copyRef} className={`ad-copy${copied ? " ad-copy--done" : ""}`}
                    aria-label="Copy the temporary password" onClick={copyPassword}
                  >
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
                {copyFailed && (
                  <span className="ad-err">Could not copy automatically — select the password above and copy it.</span>
                )}
                <div className="ad-warn">{TEMPORARY_PASSWORD_NOTE}</div>
              </div>
            ) : confirming === "reset" ? (
              <InlineConfirmation
                text={resetConfirmationText(account)} confirmLabel="Reset password" busy={busy === "reset"}
                cancelRef={confirmCancelRef} onCancel={() => setConfirming(null)} onConfirm={handleReset}
              />
            ) : (
              <>
                <div className="ad-hint ad-manage-hint">{RESET_PASSWORD_HINT}</div>
                <div>
                  <button
                    type="button" className="ad-act ad-act--edit" disabled={Boolean(busy)} ref={resetButtonRef}
                    onClick={() => { setActionError(null); setConfirming("reset"); }}
                  >
                    Reset password
                  </button>
                </div>
              </>
            )}
            {actionError?.section === "password" && <div className="ad-form-alert" role="alert">{actionError.message}</div>}
          </section>
        )}

        {options.showStatus && (
          <section className="ad-manage-section ad-manage-danger" aria-labelledby="ad-manage-status">
            <h3 className="ad-manage-h" id="ad-manage-status">Account status</h3>
            {options.statusAction === "SUSPENDED" ? (
              confirming === "suspend" ? (
                <InlineConfirmation
                  text={suspendConfirmationText(account)} confirmLabel="Suspend account" busy={busy === "status"}
                  cancelRef={confirmCancelRef} onCancel={() => setConfirming(null)}
                  onConfirm={() => handleStatus("SUSPENDED")}
                />
              ) : (
                <>
                  <div className="ad-hint ad-manage-hint">
                    Suspending signs them out at once and stops them signing in. Any administrator can reactivate it.
                  </div>
                  <div>
                    <button
                      type="button" className="ad-act" disabled={Boolean(busy)}
                      onClick={() => { setActionError(null); setConfirming("suspend"); }}
                    >
                      Suspend account
                    </button>
                  </div>
                </>
              )
            ) : (
              <>
                <div className="ad-hint ad-manage-hint">This account is suspended and cannot sign in.</div>
                <div>
                  <button
                    type="button" className="ad-act ad-act--go" disabled={Boolean(busy)}
                    onClick={() => handleStatus("ACTIVE")}
                  >
                    {busy === "status" ? "Reactivating…" : "Reactivate account"}
                  </button>
                </div>
              </>
            )}
            {actionError?.section === "status" && <div className="ad-form-alert" role="alert">{actionError.message}</div>}
          </section>
        )}

        <div className="ad-dialog-actions">
          <button type="button" className="ad-dialog-cancel" onClick={close} disabled={Boolean(busy)}>Close</button>
        </div>
      </div>
    </div>
  );
}

/** A confirmation step shown inside the Manage box, in place of the button that opened it. */
function InlineConfirmation({ text, confirmLabel, busy, cancelRef, onCancel, onConfirm }) {
  return (
    <div className="ad-manage-confirm" role="group" aria-label="Confirm">
      <div className="ad-dialog-body">{text}</div>
      <div className="ad-dialog-actions">
        <button type="button" className="ad-dialog-cancel" ref={cancelRef} onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="ad-dialog-confirm" onClick={onConfirm} disabled={busy}>
          {busy ? "Working…" : confirmLabel}
        </button>
      </div>
    </div>
  );
}

/**
 * The Manage box's facility field (Business Rule 17): the same designed menu as the filters and Create Account, the
 * account's present facility tagged "Current" in the list, and, once another is chosen, a line naming the move
 * ("Moves X from A to B when you save.") so it is read before Save. Wording in lib/manageAccount.js.
 */
function FacilityField({ id, label, placeholder, icon, account, facilities, currentId, value, onChange, error }) {
  const nameOf = (facilityId) => facilities.find((f) => f.id === facilityId)?.name ?? null;
  const move = facilityMoveSummary(account, nameOf(currentId), nameOf(value));
  return (
    <div className="ad-field">
      <label className="ad-label" htmlFor={id}>{label}</label>
      <FilterMenu
        id={id} className="ad-form-menu" buttonClassName="ad-select" ariaLabel={label} placeholder={placeholder}
        groups={[{ options: facilities.map((f) => ({
          value: f.id, label: f.name, icon, tag: f.id === currentId ? "Current" : undefined,
        })) }]}
        value={value} onChange={onChange} invalid={Boolean(error)}
      />
      {error && <span className="ad-err">{error}</span>}
      {move && <span className="ad-move" role="status">{move}</span>}
    </div>
  );
}

/**
 * The Manage box's Details section: phone and facility, pre-filled. Checked as it is filled in (Business Rule 45,
 * lib/manageAccount.js): the phone by the sign-in phone rule, its wrong characters and extra digits as they are typed and
 * an unfinished number once the box is left, with a green line naming a whole new number; the facility the role uses is
 * required. The server's own answer shows first until that field changes. Save enables only on a real change (their own
 * number typed another way is none) that would be accepted.
 */
function AccountDetailsForm({ account, banks, hospitals, onSaved }) {
  const needsHospital = account.role === "HOSPITAL_STAFF";
  const needsBank = account.role === "BLOOD_BANK_STAFF";

  const [phone, setPhone] = useState(account.phone);
  const [hospitalId, setHospitalId] = useState(account.hospitalId ?? "");
  const [bloodBankId, setBloodBankId] = useState(account.bloodBankId ?? "");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  // Whether the phone box has been left, and whether Save was pressed: an unfinished number is only an error after either.
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const values = { phone, hospitalId, bloodBankId };
  const problems = accountDetailsProblems(account, values);
  const changed = accountDetailsChanged(account, values);
  const ready = Object.keys(problems).length === 0;
  const phoneNote = newPhoneNote(account, phone);

  /** The server's answer first (until the field changes), then the browser's. */
  function shown(field) {
    if (fieldErrors[field]) return fieldErrors[field];
    if (field === "phone") {
      const finished = phoneTouched || submitted;
      return livePhoneState(phone, { finished, newNumber: true, currentPhone: account.phone }).message
        ?? (finished ? problems.phone ?? null : null);
    }
    // A missing facility shows once anything has changed, since Save stays disabled until it is chosen.
    return submitted || changed ? problems[field] ?? null : null;
  }

  function clearServerError(field) {
    setFieldErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  }

  function inputClass(base, field) {
    return `${base}${shown(field) ? ` ${base}--bad` : ""}`;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving || !changed) return;
    setSubmitted(true);
    if (!ready) return;

    setSaving(true);
    setSaved(false);
    setError(null);
    setFieldErrors({});
    try {
      const updated = await editAccountDetails(account.id, {
        // Sent as typed; the server normalises it (Business Rule 13).
        phone: phone.trim(),
        hospitalId: needsHospital ? hospitalId || null : null,
        bloodBankId: needsBank ? bloodBankId || null : null,
      });
      setPhone(updated.phone);
      setSaved(true);
      onSaved(updated);
    } catch (err) {
      // A phone already in use (409), a malformed phone or a missing facility (400, keyed to the field).
      setError(err.message);
      setFieldErrors(err.fieldErrors ?? {});
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="ad-form" onSubmit={handleSubmit} noValidate>
      <div className="ad-hint">
        A new sign-in phone number works from their next sign-in. Every change is recorded in the Audit Log under your name.
      </div>
      {error && <div className="ad-form-alert" role="alert">{error}</div>}
      {saved && !changed && <div className="ad-fac-done" role="status">Changes saved.</div>}

      <div className="ad-field">
        <label className="ad-label" htmlFor="ad-edit-phone">Phone number</label>
        <input
          id="ad-edit-phone" className={inputClass("ad-input", "phone")} type="tel"
          autoComplete="off" placeholder="076 900 005 or +232 76 900 005" maxLength={20}
          aria-invalid={Boolean(shown("phone"))} aria-describedby="ad-edit-phone-note"
          value={phone}
          onChange={(e) => { setPhone(e.target.value); setSaved(false); clearServerError("phone"); }}
          onBlur={() => setPhoneTouched(true)}
        />
        {shown("phone") && <span className="ad-err">{shown("phone")}</span>}
        {!shown("phone") && phoneNote
          ? <span id="ad-edit-phone-note" className="ad-phone-ok" role="status">{phoneNote}</span>
          : <span id="ad-edit-phone-note" className="ad-hint">This is what they sign in with. Role cannot be changed here.</span>}
      </div>

      {needsHospital && (
        <FacilityField
          id="ad-edit-hospital" label="Hospital" placeholder="Select a hospital…" icon={<HospitalIcon />}
          account={account} facilities={hospitals} currentId={account.hospitalId}
          value={hospitalId} onChange={(id) => { setHospitalId(id); setSaved(false); clearServerError("hospitalId"); }}
          error={shown("hospitalId")}
        />
      )}

      {needsBank && (
        <FacilityField
          id="ad-edit-bank" label="Blood bank" placeholder="Select a blood bank…" icon={<BankIcon />}
          account={account} facilities={banks} currentId={account.bloodBankId}
          value={bloodBankId} onChange={(id) => { setBloodBankId(id); setSaved(false); clearServerError("bloodBankId"); }}
          error={shown("bloodBankId")}
        />
      )}

      <div>
        <button type="submit" className="ad-act ad-act--edit" disabled={saving || !changed || !ready}>
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </form>
  );
}

/** The enabled, visible controls inside a box, in tab order. */
function focusables(root) {
  if (!root) return [];
  return Array.from(root.querySelectorAll(
    'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
  ));
}

/** Keeps Tab and Shift+Tab inside the box, wrapping from the last control to the first and back. */
function trapTab(event, root) {
  const items = focusables(root);
  if (items.length === 0) return;
  const first = items[0];
  const last = items[items.length - 1];
  const inside = root.contains(document.activeElement);
  if (event.shiftKey && (document.activeElement === first || !inside)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || !inside)) {
    event.preventDefault();
    first.focus();
  }
}

/** Requests per page on the Password requests page. */
const REQUEST_PAGE_SIZE = 10;
/** The Password requests table's columns, each also a class (ad-rq-col-<name>) that sets its width. */
const REQUEST_COLUMNS = ["user", "phone", "role", "when", "action"];

/**
 * Password requests (Business Rule 33): who asked for help with a forgotten password. Waiting rows offer Call, Reset
 * password (the Manage box at its Password section) and Mark done; done rows say who handled each, when and how.
 */
function PasswordRequestsView({ user, banks, hospitals, waitingRequests, onRequestsChanged }) {
  const [status, setStatus] = useState("WAITING");
  const [page, setPage] = useState(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [managing, setManaging] = useState(null);
  const returnFocusRef = useRef(null);

  // Re-read on a filter or page change, after any action, and whenever the waiting count moves (the 30-second poll).
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getPasswordResetRequests({ status, page, size: REQUEST_PAGE_SIZE })
      .then((result) => {
        if (cancelled) return;
        // The last row of a later page was handled: step back rather than show an empty page.
        if (result.content.length === 0 && page > 0) { setPage(page - 1); return; }
        setData(result);
        setLoadError(null);
      })
      .catch((err) => { if (!cancelled) setLoadError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [status, page, reloadKey, waitingRequests]);

  function refresh() {
    setReloadKey((key) => key + 1);
    onRequestsChanged?.();
  }

  function showStatus(next) {
    setStatus(next);
    setPage(0);
    setData(null);
  }

  function openReset(request, event) {
    returnFocusRef.current = event?.currentTarget ?? null;
    setManaging(request.account);
  }

  function closeManage() {
    setManaging(null);
    returnFocusRef.current?.focus();
  }

  const rows = data?.content ?? [];
  const waiting = status === "WAITING";

  return (
    <>
      <div className="ad-panel ad-table-panel ad-dt ad-requests">
        <div className="ad-panel-head">
          <div className="ad-panel-title">{waiting ? "Waiting for a call back" : "Handled requests"}</div>
          <div className="ad-panel-head-right">
            {loading && data && <div className="ad-muted ad-users-busy" role="status">Updating…</div>}
          </div>
        </div>

        <div className="ad-filters" role="group" aria-label="Show requests">
          {[["WAITING", "Waiting"], ["DONE", "Done"]].map(([value, label]) => (
            <button
              key={value} type="button" className={`ad-filter${status === value ? " is-on" : ""}`}
              aria-pressed={status === value} onClick={() => showStatus(value)}
            >
              {label}
              {value === "WAITING" && <span className="ad-filter-count">{waitingRequests.toLocaleString("en-GB")}</span>}
            </button>
          ))}
        </div>

        {/* The one rule that keeps this safe (Business Rule 33), in a box rather than small grey print. */}
        {waiting ? (
          <div className="ad-callout" role="note">
            <ShieldIcon />
            <span>
              Call the registered number, make sure you are speaking to the account holder, then reset the password.{" "}
              <b>Never reset it for anyone calling from a different number.</b>
            </span>
          </div>
        ) : (
          <div className="ad-hint ad-rq-hint">Every request an administrator has handled, most recently handled first.</div>
        )}

        {/* No column sorting here: the server lists requests in one fixed order (Business Rule 33). */}
        <div className="ad-table-scroll ad-dt-scroll">
          <table className="ad-table ad-table--compact ad-dt-table ad-req-table">
            <thead>
              <tr>
                <th className="ad-rq-col-user">User</th>
                <th className="ad-rq-col-phone">Phone (registered)</th>
                <th className="ad-rq-col-role">Role</th>
                <th className="ad-rq-col-when">Requested</th>
                <th className="ad-rq-col-action">{waiting ? "Action" : "Outcome"}</th>
              </tr>
            </thead>
            <tbody className={loading && data ? "is-updating" : undefined} aria-busy={loading}>
              {!data && loading && !loadError && Array.from({ length: 4 }, (_, index) => (
                <tr key={index} className="ad-dt-skeleton" aria-hidden="true">
                  {REQUEST_COLUMNS.map((column) => <td key={column} className={`ad-rq-col-${column}`}><span /></td>)}
                </tr>
              ))}
              {loadError && (
                <tr>
                  <td colSpan={REQUEST_COLUMNS.length} className="ad-empty">
                    <span className="ad-users-error">Could not load requests: {loadError}</span>{" "}
                    <button type="button" className="ad-dt-btn" onClick={refresh}>Try again</button>
                  </td>
                </tr>
              )}
              {data && !loadError && rows.length === 0 && (
                <tr>
                  <td colSpan={REQUEST_COLUMNS.length} className="ad-empty ad-dt-empty">
                    <span className="ad-dt-empty-icon" aria-hidden="true"><KeyIcon /></span>
                    <span className="ad-dt-empty-title">
                      {waiting ? "No password reset requests are waiting." : "No requests have been handled yet."}
                    </span>
                    {waiting && (
                      <span className="ad-dt-empty-sub">
                        When someone uses “Forgot password?” on the Sign in page, their request appears here.
                      </span>
                    )}
                  </td>
                </tr>
              )}
              {!loadError && rows.map((request) => (
                <PasswordRequestRow
                  key={request.id} request={request} currentUserId={user.id}
                  onReset={(event) => openReset(request, event)} onClosed={refresh}
                />
              ))}
            </tbody>
          </table>
        </div>

        {data && data.totalElements > 0 && (
          <div className="ad-log-pager ad-dt-pager">
            <span className="ad-log-page-label">{describeShowingRange(page, REQUEST_PAGE_SIZE, data.totalElements)}</span>
            <div className="ad-log-nav">
              <button
                type="button" className="ad-dt-page"
                disabled={!canGoToPreviousPage(page) || loading} onClick={() => setPage(page - 1)}
              >
                <ChevronIcon direction="left" /> Previous
              </button>
              <span className="ad-dt-page-of">{describePage(page, data.totalPages)}</span>
              <button
                type="button" className="ad-dt-page"
                disabled={!canGoToNextPage(page, data.totalPages) || loading} onClick={() => setPage(page + 1)}
              >
                Next <ChevronIcon direction="right" />
              </button>
            </div>
          </div>
        )}
      </div>

      {managing && (
        <ManageAccountDialog
          account={managing}
          currentUserId={user.id}
          banks={banks}
          hospitals={hospitals}
          focusSection="password"
          onClose={closeManage}
          // A reset closes the request on the server, so the row leaves the Waiting list.
          onChanged={refresh}
        />
      )}
    </>
  );
}

/** One request row: its actions while waiting (Mark done opens inline with an optional note), its outcome once done. */
function PasswordRequestRow({ request, currentUserId, onReset, onClosed }) {
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const noteRef = useRef(null);
  const markDoneRef = useRef(null);

  const actions = requestActions(request, currentUserId);
  const account = request.account;
  const problem = noteProblem(note);

  useEffect(() => {
    if (confirming) noteRef.current?.focus();
  }, [confirming]);

  function cancel() {
    setConfirming(false);
    setNote("");
    setError(null);
    setTimeout(() => markDoneRef.current?.focus(), 0);
  }

  async function markDone() {
    if (problem || busy) return;
    setBusy(true);
    setError(null);
    try {
      await closePasswordResetRequest(request.id, note.trim() || null);
      onClosed();
    } catch (err) {
      // Already handled by someone else (409): the list is re-read so the row moves on.
      setError(err.fieldErrors?.note ?? err.message);
      if (err.status === 409) onClosed();
      setBusy(false);
    }
  }

  return (
    <tr className="ad-dt-row">
      <td className="ad-rq-col-user">
        <div className="ad-user">
          <Avatar
            userId={account.id} version={account.avatarVersion} name={account.fullName}
            className={`ad-user-av ad-av-${roleTone(account.role)}`}
          />
          <span className="ad-user-name ad-dt-name" title={account.email ?? undefined}>{account.fullName}</span>
          {account.id === currentUserId && <span className="ad-you">You</span>}
        </div>
      </td>
      <td className="ad-rq-col-phone">{formatPhoneForDisplay(account.phone)}</td>
      <td className="ad-rq-col-role">
        <span className={`ad-pill ${rolePill(account.role)}`}>{ROLE_LABEL[account.role] ?? account.role}</span>
      </td>
      <td className="ad-rq-col-when" title={formatDateTime(request.requestedAt)}>{formatRelativeTime(request.requestedAt)}</td>
      <td className="ad-rq-col-action">
        {request.status === "DONE" ? (
          <div className="ad-req-done">
            {/* What happened as a badge, then who and when, quieter. */}
            <span className={`ad-status ad-status--${request.resolution === "RESET" ? "reset" : "closed"}`}>
              {resolutionLabel(request.resolution)}
            </span>
            <span className="ad-rq-by">by {request.handledByName} · {formatDateTime(request.handledAt)}</span>
            {request.note && <div className="ad-req-note">“{request.note}”</div>}
          </div>
        ) : confirming ? (
          <div className="ad-req-confirm" role="group" aria-label={`Mark the request from ${account.fullName} done`}>
            <label className="ad-hint" htmlFor={`ad-req-note-${request.id}`}>
              Close without a reset. Note (optional), e.g. why:
            </label>
            <textarea
              id={`ad-req-note-${request.id}`} ref={noteRef} value={note} rows={2}
              aria-invalid={Boolean(problem)} onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); cancel(); } }}
            />
            <div className="ad-req-confirm-row">
              <span className={problem ? "ad-err" : "ad-hint"}>{problem ?? `${note.length}/${MAX_NOTE_LENGTH}`}</span>
              <div className="ad-req-actions">
                <button type="button" className="ad-dt-btn" onClick={cancel} disabled={busy}>Cancel</button>
                <button
                  type="button" className="ad-dt-btn ad-dt-btn--primary" onClick={markDone}
                  disabled={busy || Boolean(problem)}
                >
                  {busy ? "Saving…" : "Mark done"}
                </button>
              </div>
            </div>
            {error && <div className="ad-err" role="alert">{error}</div>}
          </div>
        ) : (
          // Call first (it comes first in the job), Reset password the main action, Mark done the quiet way out.
          <div className="ad-req-actions">
            {actions.canCall && (
              <a
                className="ad-dt-btn ad-dt-btn--call" href={telHref(account.phone)}
                aria-label={`Call ${account.fullName} on ${account.phone}`}
              >
                <PhoneIcon /> Call
              </a>
            )}
            {actions.canReset && (
              <button type="button" className="ad-dt-btn ad-dt-btn--primary" onClick={onReset}>
                <KeyIcon /> Reset password
              </button>
            )}
            {actions.canMarkDone && (
              <button type="button" className="ad-dt-btn" ref={markDoneRef} onClick={() => setConfirming(true)}>
                Mark done
              </button>
            )}
            {actions.ownRequest && <span className="ad-req-own">{OWN_REQUEST_NOTE}</span>}
          </div>
        )}
      </td>
    </tr>
  );
}

/**
 * Facilities: one sidebar item for blood banks and hospitals, with a tab for each (Business Rule 19). Each tab is the
 * same FacilitiesView, keyed by tab so switching starts it with its own closed, empty form rather than carrying one over.
 * The tabs follow the WAI-ARIA tabs pattern: Left / Right (and Home / End) move between them.
 */
function FacilitiesPage({ tab, onTabChange, banks, hospitals, setBanks, setHospitals, onViewStaff }) {
  const lists = { banks, hospitals };
  const tabRefs = useRef({});

  function onTabKeyDown(event) {
    const index = FACILITY_TABS.indexOf(tab);
    const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: FACILITY_TABS.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = FACILITY_TABS[(next + FACILITY_TABS.length) % FACILITY_TABS.length];
    onTabChange(target);
    tabRefs.current[target]?.focus();
  }

  return (
    <>
      <div className="ad-seg" role="tablist" aria-label="Kind of facility">
        {FACILITY_TABS.map((key) => {
          const { plural, Icon } = FACILITY_KIND[key];
          const on = tab === key;
          return (
            <button
              key={key} type="button" role="tab" id={`ad-fac-tab-${key}`} aria-selected={on}
              aria-controls="ad-fac-panel" tabIndex={on ? 0 : -1} className={`ad-seg-tab${on ? " is-on" : ""}`}
              ref={(element) => { tabRefs.current[key] = element; }}
              onClick={() => onTabChange(key)} onKeyDown={onTabKeyDown}
            >
              <Icon /> {plural}
              <span className="ad-seg-count">{lists[key].length.toLocaleString("en-GB")}</span>
            </button>
          );
        })}
      </div>
      <div id="ad-fac-panel" role="tabpanel" aria-labelledby={`ad-fac-tab-${tab}`} className="ad-fac-panel">
        <FacilitiesView
          key={tab}
          kind={FACILITY_KIND[tab]}
          facilities={lists[tab]}
          setFacilities={tab === "banks" ? setBanks : setHospitals}
          onViewStaff={(facility) => onViewStaff(FACILITY_KIND[tab], facility)}
        />
      </div>
    </>
  );
}

/**
 * One kind of facility (Business Rule 19): the list plus an inline "Create New" form; create only.
 * The list is the shell's shared one, so a new facility appears everywhere without a reload. Each row's
 * "View staff" opens User Accounts filtered to it.
 */
function FacilitiesView({ kind, facilities, setFacilities, onViewStaff }) {
  const [creating, setCreating] = useState(false);
  const [justAdded, setJustAdded] = useState(null);

  /** Adds the new row in name order — the order the GET endpoint returns — so it
   *  sits where a reload would put it. */
  function handleCreated(created) {
    setFacilities((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name)));
    setCreating(false);
    setJustAdded(created);
  }

  const { Icon } = kind;

  return (
    <>
      <div className="ad-panel ad-fac-top ad-dt">
        <div className="ad-panel-head ad-fac-head">
          <div className="ad-panel-title">Add a {kind.noun}</div>
          {!creating && (
            <button type="button" className="ad-new" onClick={() => { setCreating(true); setJustAdded(null); }}>
              <PlusIcon /> Create New
            </button>
          )}
        </div>

        {creating ? (
          <CreateFacilityForm kind={kind} onCancel={() => setCreating(false)} onCreated={handleCreated} />
        ) : justAdded ? (
          <div className="ad-callout ad-callout--ok" role="status">
            <CheckCircleIcon />
            <span><b>{justAdded.name}</b> has been added and recorded in the Audit Log.</span>
          </div>
        ) : (
          // The one thing to know before creating one: there is no undo (Business Rule 19, create only).
          <div className="ad-callout" role="note">
            <InfoIcon />
            <span>
              New {kind.noun}s are available immediately — in staff pickers and across BloodLink.{" "}
              <b>They cannot be edited or removed here once created, so check the name before saving.</b>
            </span>
          </div>
        )}
      </div>

      <div className="ad-panel ad-table-panel ad-dt ad-fac">
        <div className="ad-panel-head">
          <div className="ad-panel-title">All {kind.plural}</div>
          <div className="ad-dt-total">{facilities.length.toLocaleString("en-GB")} total</div>
        </div>
        <div className="ad-table-scroll ad-dt-scroll">
          <table className="ad-table ad-dt-table">
            <thead>
              <tr>
                <th className="ad-fc-col-name">Name</th>
                <th className="ad-fc-col-location">Location</th>
                <th className="ad-fc-col-phone">Contact phone</th>
                <th className="ad-fc-col-staff"><span className="ad-sr-only">Staff</span></th>
              </tr>
            </thead>
            <tbody>
              {facilities.length === 0 && (
                <tr>
                  <td colSpan={4} className="ad-empty ad-dt-empty">
                    <span className="ad-dt-empty-icon" aria-hidden="true"><Icon /></span>
                    <span className="ad-dt-empty-title">No {kind.noun}s on record.</span>
                    <span className="ad-dt-empty-sub">Use Create New above to add the first one.</span>
                  </td>
                </tr>
              )}
              {facilities.map((f) => (
                <tr key={f.id} className={`ad-dt-row${justAdded?.id === f.id ? " ad-row-new" : ""}`}>
                  <td className="ad-fc-col-name">
                    <div className="ad-user">
                      <span className="ad-fac-icon" aria-hidden="true"><Icon /></span>
                      <span className="ad-dt-name" title={f.name}>{f.name}</span>
                      {justAdded?.id === f.id && <span className="ad-you ad-new-tag">New</span>}
                    </div>
                  </td>
                  <td className="ad-fc-col-location" title={f.location}>{f.location}</td>
                  {/* Shown as entered: a facility's number is display-only and never normalised (Business Rule 13). */}
                  <td className="ad-fc-col-phone">{formatPhoneForDisplay(f.contactPhone)}</td>
                  <td className="ad-fc-col-staff">
                    <button
                      type="button" className="ad-dt-btn" onClick={() => onViewStaff(f)}
                      aria-label={`View staff at ${f.name}`} title={`Open User Accounts showing the staff of ${f.name}`}
                    >
                      View staff <ChevronIcon direction="right" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

/**
 * The inline "Create New" form: three required fields, each checked as it is filled in by the twins of the server's
 * rules (Business Rule 45, lib/facilityForm.js): a field's problem shows once the box is left (or Create pressed), the
 * server's own answer first until that box changes, and Create stays disabled until all three would be accepted.
 * A duplicate name is still the server's 409; the phone is sent as typed, only its spacing tidied.
 */
function CreateFacilityForm({ kind, onCancel, onCreated }) {
  const [form, setForm] = useState({ name: "", location: "", contactPhone: "" });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  // Boxes left at least once, and whether Create was pressed: a box's problem shows only after either.
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const nameRef = useRef(null);

  useEffect(() => { nameRef.current?.focus(); }, []);

  const localProblems = facilityFormProblems(form);
  const formReady = Object.keys(localProblems).length === 0;

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  }

  function touch(field) {
    setTouched((current) => (current[field] ? current : { ...current, [field]: true }));
  }

  /** The server's answer first (until the box changes), then the browser's once the box has been left; the phone's
   *  wrong characters and extra digits as they are typed, as on the sign-up form. */
  function shown(field) {
    if (fieldErrors[field]) return fieldErrors[field];
    const finished = Boolean(touched[field] || submitted);
    if (field === "contactPhone" && livePhoneState(form.contactPhone, { finished }).message) {
      return localProblems.contactPhone;
    }
    return finished ? localProblems[field] ?? null : null;
  }

  function inputClass(field) {
    return `ad-input${shown(field) ? " ad-input--bad" : ""}`;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    setSubmitted(true);
    if (!formReady) return;

    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    try {
      const created = await kind.create(facilityPayload(form));
      onCreated(created);
    } catch (err) {
      setError(err.message);
      setFieldErrors(err.fieldErrors ?? {});
      setSubmitting(false);
    }
  }

  return (
    <form className="ad-form" onSubmit={handleSubmit} noValidate aria-label={`New ${kind.noun}`}>
      {error && <div className="ad-form-alert" role="alert">{error}</div>}

      <div className="ad-fac-fields">
        <div className="ad-field">
          <label className="ad-label" htmlFor="ad-fac-name">Name</label>
          <input
            id="ad-fac-name" ref={nameRef} className={inputClass("name")} type="text" autoComplete="off"
            placeholder={kind.namePlaceholder} maxLength={FACILITY_NAME_MAX_LENGTH + 20}
            aria-invalid={Boolean(shown("name"))} aria-describedby={shown("name") ? "ad-fac-name-err" : undefined}
            value={form.name} onChange={(e) => update("name", e.target.value)} onBlur={() => touch("name")}
          />
          {shown("name") && <span id="ad-fac-name-err" className="ad-err">{shown("name")}</span>}
        </div>

        <div className="ad-field">
          <label className="ad-label" htmlFor="ad-fac-location">Location</label>
          <input
            id="ad-fac-location" className={inputClass("location")} type="text" autoComplete="off"
            placeholder="e.g. Kabala Road, Makeni" maxLength={AREA_MAX_LENGTH + 20}
            aria-invalid={Boolean(shown("location"))}
            aria-describedby={shown("location") ? "ad-fac-location-err" : undefined}
            value={form.location} onChange={(e) => update("location", e.target.value)} onBlur={() => touch("location")}
          />
          {shown("location") && <span id="ad-fac-location-err" className="ad-err">{shown("location")}</span>}
        </div>

        <div className="ad-field">
          <label className="ad-label" htmlFor="ad-fac-phone">Contact phone</label>
          <input
            id="ad-fac-phone" className={inputClass("contactPhone")} type="tel" autoComplete="off"
            placeholder="076 900 005 or +232 76 900 005" maxLength={20}
            aria-invalid={Boolean(shown("contactPhone"))}
            aria-describedby={shown("contactPhone") ? "ad-fac-phone-err" : undefined}
            value={form.contactPhone} onChange={(e) => update("contactPhone", e.target.value)}
            onBlur={() => touch("contactPhone")}
          />
          {shown("contactPhone") && <span id="ad-fac-phone-err" className="ad-err">{shown("contactPhone")}</span>}
        </div>
      </div>

      <div className="ad-dialog-actions">
        <button type="button" className="ad-dialog-cancel" onClick={onCancel} disabled={submitting}>
          Cancel
        </button>
        <button
          type="submit" className="ad-dialog-confirm ad-dialog-confirm--go" disabled={submitting || !formReady}
          title={formReady ? undefined : "Fill in all three fields correctly to continue."}
        >
          {submitting ? "Saving…" : `Create ${kind.noun}`}
        </button>
      </div>
    </form>
  );
}

/**
 * Audit Log (Business Rule 17): read-only, newest first, one page at a time, fetched fresh on each change
 * so new entries always show. Paging arithmetic lives in lib/auditLogPaging.js.
 */
function AuditLogView() {
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(AUDIT_LOG_PAGE_SIZES[0]);
  const [pageData, setPageData] = useState(null); // { content, page, size, totalElements, totalPages }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  // Bumped by Try again, to read the same page once more.
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setLoading(true);
    getAuditLog(page, size)
      .then((data) => { if (!cancelled) setPageData(data); })
      .catch((err) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [page, size, reloadKey]);

  // Once the real page count is known, pull a stale page number back to the last page.
  useEffect(() => {
    if (!pageData) return;
    const clamped = clampPageToAvailable(page, pageData.totalPages);
    if (clamped !== page) setPage(clamped);
  }, [pageData, page]);

  const entries = pageData?.content ?? [];
  const totalElements = pageData?.totalElements ?? 0;
  const totalPages = pageData?.totalPages ?? 0;

  return (
    <div className="ad-panel ad-table-panel ad-dt ad-log">
      <div className="ad-panel-head">
        <div className="ad-panel-title">Recorded actions</div>
        <div className="ad-panel-head-right">
          {loading && pageData && <div className="ad-muted ad-users-busy" role="status">Updating…</div>}
          {pageData && <div className="ad-dt-total">{totalElements.toLocaleString("en-GB")} total</div>}
        </div>
      </div>
      <div className="ad-table-scroll ad-dt-scroll">
        <table className="ad-table ad-table--log ad-dt-table">
          <thead>
            <tr>
              <th className="ad-lg-col-when">When</th>
              <th className="ad-lg-col-action">Action</th>
              <th className="ad-lg-col-actor">Performed by</th>
              {/* "Subject" rather than "Account": since Business Rule 19 an entry can
                  be about a blood bank or hospital as well as an account. */}
              <th className="ad-lg-col-subject">Subject</th>
              <th className="ad-lg-col-details">Details</th>
            </tr>
          </thead>
          <tbody className={loading && pageData ? "is-updating" : undefined} aria-busy={loading}>
            {/* A failed or first load shows inside the table, so the page keeps its shape. A failure never ends the
                session, so the administrator can simply try again. */}
            {!pageData && !error && Array.from({ length: 8 }, (_, index) => (
              <tr key={index} className="ad-dt-skeleton" aria-hidden="true">
                {LOG_COLUMNS.map((column) => <td key={column} className={`ad-lg-col-${column}`}><span /></td>)}
              </tr>
            ))}
            {error && (
              <tr>
                <td colSpan={LOG_COLUMNS.length} className="ad-empty">
                  <span className="ad-users-error">Could not load the audit log: {error}</span>{" "}
                  <button type="button" className="ad-dt-btn" onClick={() => setReloadKey((key) => key + 1)}>Try again</button>
                </td>
              </tr>
            )}
            {pageData && !error && isAuditLogEmpty(totalElements) && (
              <tr>
                <td colSpan={LOG_COLUMNS.length} className="ad-empty ad-dt-empty">
                  <span className="ad-dt-empty-icon" aria-hidden="true"><LogIcon /></span>
                  <span className="ad-dt-empty-title">Nothing has been recorded yet.</span>
                  <span className="ad-dt-empty-sub">
                    Account changes, stock write-offs, blood group changes, sign-in locks and request cancellations
                    appear here.
                  </span>
                </td>
              </tr>
            )}
            {!error && entries.map((entry) => {
              const action = AUDIT_ACTION[entry.action] ?? { label: entry.action, tone: "" };
              // No acting user: something the system did itself, such as a sign-in lock (Business Rule 34).
              const bySystem = entry.actorId == null;
              return (
                <tr key={entry.id} className="ad-dt-row">
                  <td className="ad-lg-col-when">
                    <div className="ad-log-when">{formatDateTime(entry.createdAt)}</div>
                    <div className="ad-log-ago">{formatRelativeTime(entry.createdAt)}</div>
                  </td>
                  <td className="ad-lg-col-action"><span className={`ad-status ${action.tone}`}>{action.label}</span></td>
                  <td className="ad-lg-col-actor">
                    <div className="ad-user">
                      {bySystem ? (
                        <span className="ad-user-av ad-av-actor is-system" aria-hidden="true"><GearIcon /></span>
                      ) : (
                        <Avatar
                          userId={entry.actorId} version={entry.actorAvatarVersion} name={entry.actorName}
                          className="ad-user-av ad-av-actor"
                        />
                      )}
                      <span className="ad-dt-name" title={entry.actorName}>{entry.actorName}</span>
                    </div>
                  </td>
                  <td className="ad-lg-col-subject">
                    <div className="ad-dt-name ad-lg-subject" title={entry.targetName}>{entry.targetName}</div>
                    <div className="ad-log-ago">{auditSubjectKind(entry)}</div>
                  </td>
                  <td className="ad-lg-col-details ad-log-details">{entry.details}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {pageData && (
        <div className="ad-log-pager ad-dt-pager">
          <div className="ad-log-size">
            <span aria-hidden="true">Rows per page</span>
            <PageSizeMenu sizes={AUDIT_LOG_PAGE_SIZES} value={size} onChange={(next) => { setSize(next); setPage(0); }} />
          </div>
          <span className="ad-log-page-label">{describeShowingRange(page, size, totalElements)}</span>
          <div className="ad-log-nav">
            <button
              type="button" className="ad-dt-page"
              disabled={!canGoToPreviousPage(page) || loading} onClick={() => setPage((p) => p - 1)}
            >
              <ChevronIcon direction="left" /> Previous
            </button>
            <span className="ad-dt-page-of">{describeAuditLogPage(page, totalPages)}</span>
            <button
              type="button" className="ad-dt-page"
              disabled={!canGoToNextPage(page, totalPages) || loading} onClick={() => setPage((p) => p + 1)}
            >
              Next <ChevronIcon direction="right" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The Audit Log table's columns, each also a class (ad-lg-col-<name>) that sets its width. */
const LOG_COLUMNS = ["when", "action", "actor", "subject", "details"];

/**
 * The Create Account form: role first, then only the facility picker that role needs (Business Rule 14).
 * No Donor option and no password field; the server generates one (see NewAccountCredentials).
 */
function CreateAccountDialog({ banks, hospitals, onCancel, onCreated }) {
  const [form, setForm] = useState({
    role: "HOSPITAL_STAFF", fullName: "", phone: "", email: "", bloodBankId: "", hospitalId: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  // Boxes left at least once, and whether Create was pressed: a box's problem shows only after either.
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const cancelRef = useRef(null);

  // Business Rule 45: the name, phone and email judged by the twins of the server's rules as they are filled in.
  const localProblems = {
    fullName: nameProblem(form.fullName),
    phone: phoneProblem(form.phone, { newNumber: true }),
    email: requiredEmailProblem(form.email),
  };
  const formReady = !localProblems.fullName && !localProblems.phone && !localProblems.email;

  /** The server's answer first (until the box changes), then the browser's once the box has been left; the phone's
   *  wrong characters and extra digits as they are typed. */
  function shown(field) {
    if (fieldErrors[field]) return fieldErrors[field];
    const finished = Boolean(touched[field] || submitted);
    if (field === "phone") {
      return livePhoneState(form.phone, { finished, newNumber: true }).message ?? (finished ? localProblems.phone : null);
    }
    return finished ? localProblems[field] : null;
  }

  function touch(field) {
    setTouched((current) => (current[field] ? current : { ...current, [field]: true }));
  }

  /** Escape closes the form and focus starts on the role selector, as in the suspend confirmation. An open menu
   *  inside the form takes Escape for itself first, so Escape there closes only the menu. */
  useEffect(() => {
    document.getElementById("ad-role")?.focus();
    const onKeyDown = (event) => { if (event.key === "Escape") onCancel(); };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  }

  /** Changing role clears the facility that no longer applies, so a bank chosen
   *  before switching to Administrator cannot be submitted invisibly. */
  function changeRole(role) {
    setForm((current) => ({ ...current, role, bloodBankId: "", hospitalId: "" }));
    setFieldErrors({});
  }

  const needsHospital = form.role === "HOSPITAL_STAFF";
  const needsBank = form.role === "BLOOD_BANK_STAFF";

  function inputClass(base, field) {
    return `${base}${(fieldErrors[field] || (["fullName", "phone", "email"].includes(field) && shown(field))) ? ` ${base}--bad` : ""}`;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    setSubmitted(true);
    if (!formReady) return;

    setSubmitting(true);
    setError(null);
    setFieldErrors({});

    try {
      const created = await createStaffAccount({
        // Tidied as the server tidies (Business Rule 45); the server judges it again.
        fullName: tidyTypedText(form.fullName),
        // Sent as typed: the server normalises it (Business Rule 13), and doing
        // it here as well would be a second copy of that rule free to drift.
        phone: form.phone.trim(),
        email: form.email.trim(),
        role: form.role,
        // Only ever the one the chosen role calls for; the other stays null.
        bloodBankId: needsBank ? form.bloodBankId || null : null,
        hospitalId: needsHospital ? form.hospitalId || null : null,
      });
      onCreated(created);
    } catch (err) {
      // Shows a duplicate phone/email (409) or a bad phone or missing facility (400) verbatim, as worded by the backend.
      setError(err.message);
      setFieldErrors(err.fieldErrors ?? {});
      setSubmitting(false);
    }
  }

  return (
    <div
      className="ad-scrim"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !submitting) onCancel(); }}
    >
      <form
        className="ad-dialog ad-dialog--form"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ad-create-title"
        onSubmit={handleSubmit}
      >
        <div className="ad-dialog-title" id="ad-create-title">Create staff account</div>
        <div className="ad-dialog-body">
          The new account is ready to use immediately. A password is generated for it and
          shown to you once, on the next screen.
        </div>

        {error && <div className="ad-form-alert" role="alert">{error}</div>}

        <div className="ad-form">
          <div className="ad-field">
            <label className="ad-label" htmlFor="ad-role">Role</label>
            {/* The same designed menu as the User Accounts filters (components/FilterMenu.jsx), role dots included. */}
            <FilterMenu
              id="ad-role" className="ad-form-menu" buttonClassName="ad-select" ariaLabel="Role"
              groups={[{ options: CREATABLE_ROLES.map((role) => ({ value: role, label: ROLE_LABEL[role], tone: ROLE_TONE[role] })) }]}
              value={form.role} onChange={changeRole} invalid={Boolean(fieldErrors.role)}
            />
            {fieldErrors.role && <span className="ad-err">{fieldErrors.role}</span>}
            <span className="ad-hint">Donors sign themselves up and are not created here.</span>
          </div>

          {needsHospital && (
            <div className="ad-field">
              <label className="ad-label" htmlFor="ad-hospital">Hospital</label>
              <FilterMenu
                id="ad-hospital" className="ad-form-menu" buttonClassName="ad-select" ariaLabel="Hospital"
                placeholder="Select a hospital…"
                groups={[{ options: hospitals.map((h) => ({ value: h.id, label: h.name, icon: <HospitalIcon /> })) }]}
                value={form.hospitalId} onChange={(id) => update("hospitalId", id)} invalid={Boolean(fieldErrors.hospitalId)}
              />
              {fieldErrors.hospitalId && <span className="ad-err">{fieldErrors.hospitalId}</span>}
            </div>
          )}

          {needsBank && (
            <div className="ad-field">
              <label className="ad-label" htmlFor="ad-bank">Blood bank</label>
              <FilterMenu
                id="ad-bank" className="ad-form-menu" buttonClassName="ad-select" ariaLabel="Blood bank"
                placeholder="Select a blood bank…"
                groups={[{ options: banks.map((b) => ({ value: b.id, label: b.name, icon: <BankIcon /> })) }]}
                value={form.bloodBankId} onChange={(id) => update("bloodBankId", id)} invalid={Boolean(fieldErrors.bloodBankId)}
              />
              {fieldErrors.bloodBankId && <span className="ad-err">{fieldErrors.bloodBankId}</span>}
            </div>
          )}

          <div className="ad-field">
            <label className="ad-label" htmlFor="ad-fullname">Full name</label>
            <input
              id="ad-fullname" className={inputClass("ad-input", "fullName")} type="text"
              placeholder="e.g. Fatmata Conteh" autoComplete="off" maxLength={120}
              value={form.fullName} onChange={(e) => update("fullName", e.target.value)} onBlur={() => touch("fullName")}
              aria-invalid={Boolean(shown("fullName"))}
            />
            {shown("fullName") && <span className="ad-err">{shown("fullName")}</span>}
          </div>

          <div className="ad-field">
            <label className="ad-label" htmlFor="ad-phone">Phone number</label>
            <input
              id="ad-phone" className={inputClass("ad-input", "phone")} type="tel"
              placeholder="076 900 005 or +232 76 900 005" autoComplete="off" maxLength={20}
              value={form.phone} onChange={(e) => update("phone", e.target.value)} onBlur={() => touch("phone")}
              aria-invalid={Boolean(shown("phone"))}
            />
            {shown("phone") && <span className="ad-err">{shown("phone")}</span>}
            <span className="ad-hint">This is what they sign in with.</span>
          </div>

          <div className="ad-field">
            <label className="ad-label" htmlFor="ad-email">Email address</label>
            <input
              id="ad-email" className={inputClass("ad-input", "email")} type="email"
              placeholder="name@example.com" autoComplete="off" maxLength={254}
              value={form.email} onChange={(e) => update("email", e.target.value)} onBlur={() => touch("email")}
              aria-invalid={Boolean(shown("email"))}
            />
            {shown("email") && <span className="ad-err">{shown("email")}</span>}
          </div>
        </div>

        <div className="ad-dialog-actions">
          <button
            type="button" className="ad-dialog-cancel" ref={cancelRef}
            onClick={onCancel} disabled={submitting}
          >
            Cancel
          </button>
          <button type="submit" className="ad-dialog-confirm ad-dialog-confirm--go" disabled={submitting || !formReady}>
            {submitting ? "Creating…" : "Create account"}
          </button>
        </div>
      </form>
    </div>
  );
}

/**
 * The one-time credentials screen: only the hash is stored, so the password can never be shown again.
 * No scrim-click or Escape dismissal; the administrator relays it in person.
 */
function NewAccountCredentials({ result, onDone }) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const doneRef = useRef(null);

  useEffect(() => { doneRef.current?.focus(); }, []);

  async function copyPassword() {
    try {
      await navigator.clipboard.writeText(result.temporaryPassword);
      setCopied(true);
      setCopyFailed(false);
      // Reverts to "Copy" so the button can be used again — the password is still
      // on screen, and a confirmation that never resets reads as stuck.
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard access can be refused, so say so rather than silently failing; the password is still visible.
      setCopyFailed(true);
    }
  }

  const account = result.account;

  return (
    <div className="ad-scrim">
      <div
        className="ad-dialog ad-dialog--form"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ad-cred-title"
      >
        <div className="ad-dialog-title" id="ad-cred-title">Account created</div>

        <div className="ad-summary">
          <b>{account.fullName}</b> — {ROLE_LABEL[account.role] ?? account.role}
          {(account.hospitalName || account.bloodBankName) && (
            <> at <b>{account.hospitalName ?? account.bloodBankName}</b></>
          )}
          <br />
          Signs in with <b>{account.phone}</b>
        </div>

        <div className="ad-cred">
          <div className="ad-cred-label">Temporary password</div>
          <div className="ad-cred-row">
            <span className="ad-cred-value">{result.temporaryPassword}</span>
            <button
              type="button"
              className={`ad-copy${copied ? " ad-copy--done" : ""}`}
              onClick={copyPassword}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          {copyFailed && (
            <span className="ad-err">Could not copy automatically — select the password above and copy it.</span>
          )}
        </div>

        <div className="ad-warn">
          This password will not be shown again. Write it down or copy it now, and give it to
          {" "}{account.fullName} directly — they should change it after signing in. If it is lost,
          the account has to be created again.
        </div>

        <div className="ad-dialog-actions">
          <button type="button" className="ad-dialog-confirm ad-dialog-confirm--go" ref={doneRef} onClick={onDone}>
            I have saved the password
          </button>
        </div>
      </div>
    </div>
  );
}

/* ================= HELPERS ================= */

/** A sidebar entry wired to one of the console's views: highlighted, and marked
 *  as the current page for screen readers, when that view is showing. */
function NavButton({ view, current, onSelect, children }) {
  const active = view === current;
  return (
    <button
      type="button"
      className={active ? "is-active" : ""}
      aria-current={active ? "page" : undefined}
      onClick={() => onSelect(view)}
    >
      {children}
    </button>
  );
}

/** The User Accounts table's columns, in order, each also a class (ad-col-<name>) that sets its width. */
const ACCOUNT_COLUMNS = ["user", "phone", "role", "facility", "status", "joined", "action"];

/** The tint an account's avatar takes, the same tone as its role pill. */
function roleTone(role) {
  if (role === "DONOR") return "donor";
  if (role === "HOSPITAL_STAFF") return "hosp";
  if (role === "BLOOD_BANK_STAFF") return "bank";
  return "admin";
}

/**
 * A column header that sorts the table by its column: a button inside the header cell, with aria-sort on the cell
 * so a screen reader announces the column and direction. The arrow shows only on the sorted column (and on hover).
 */
/**
 * "Rows per page" beside a table's pager: the same designed menu as the User Accounts filters, small and with no
 * "All" option. Near the bottom of the window it opens upwards. A screen reader hears "Rows per page: 13".
 */
function PageSizeMenu({ sizes, value, onChange }) {
  return (
    <FilterMenu
      className="ad-size-menu" buttonClassName="ad-size-btn" ariaLabel="Rows per page" compact
      groups={[{ options: sizes.map((n) => ({ value: n, label: String(n) })) }]}
      value={value} onChange={onChange}
    />
  );
}

function SortableHeader({ column, label, className, query, onSort }) {
  const ariaSort = ariaSortForColumn(query, column);
  return (
    <th className={className} aria-sort={ariaSort}>
      <button
        type="button" className={`ad-sort${ariaSort === "none" ? "" : " is-sorted"}`}
        title={`Sort by ${label}`} onClick={() => onSort(column)}
      >
        {label}
        <SortIcon state={ariaSort} />
      </button>
    </th>
  );
}

function rolePill(role) {
  if (role === "DONOR") return "ad-p-donor";
  if (role === "HOSPITAL_STAFF") return "ad-p-hosp";
  if (role === "BLOOD_BANK_STAFF") return "ad-p-bank";
  return "ad-p-admin";
}

/**
 * The donut's five slices from the server's counts, each rounded independently,
 * so the total may be a point or two off 100.
 */
function outcomeSlices(outcomes) {
  const pct = (n) => (outcomes.total === 0 ? 0 : Math.round((n / outcomes.total) * 100));
  return [
    { label: "Fulfilled", pct: pct(outcomes.fulfilled), color: "#1E7F45" },
    // The slice "Approved" used to hold. Since Business Rule 20 a request is never
    // approved — it is filled cooperatively, so the middle state is part-filled.
    { label: "Partly filled", pct: pct(outcomes.partiallyFulfilled), color: "#1C3A5E" },
    { label: "Pending", pct: pct(outcomes.pending), color: "#D98A1F" },
    { label: "Rejected", pct: pct(outcomes.rejected), color: "#C8102E" },
    { label: "Cancelled", pct: pct(outcomes.cancelled), color: "#5F6570" },
  ];
}

function Stat({ tone, icon, figure, label, note }) {
  return (
    <div className={`ad-stat ad-stat--${tone} bl-summary bl-summary--${tone}`}>
      <div>
        <div className="ad-stat-figure">{figure}</div>
        <div className="ad-stat-label">{label}</div>
        <div className="ad-stat-note">{note}</div>
      </div>
      <div className={`ad-stat-icon ad-i-${tone}`}>{icon}</div>
    </div>
  );
}

/* ================= CHARTS ================= */

/* The charts' vertical scale follows the data (rounded up to a multiple of 4, minimum 4) so small real numbers
   aren't drawn as slivers. Their 3D columns are the shared ExtrudedBar (components/ExtrudedBar.jsx). */

/** Donor registrations use dimensional columns with a common, rounded scale. */
function TrendChart({ data }) {
  const CW = 430, CH = 180, PAD_L = 34, PAD_B = 26, PAD_T = 23, DEPTH = 5;
  const highest = Math.max(0, ...data.map((d) => d.totalDonors));
  const max = Math.max(4, Math.ceil(highest / 4) * 4);
  const plotH = CH - PAD_B - PAD_T;
  const plotW = CW - PAD_L - 15;
  const slot = plotW / Math.max(data.length, 1);
  const barW = Math.min(30, slot * 0.52);
  const baseY = PAD_T + plotH;
  const ticks = [0, max / 4, max / 2, (max * 3) / 4, max];

  return (
    <svg viewBox={`0 0 ${CW} ${CH}`} role="img"
         aria-label="Three-dimensional bar chart of monthly registered donors from January through December 2026">
      <defs>
        <linearGradient id="donorTrendBar" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#A50E26" />
          <stop offset="1" stopColor="#D92C49" />
        </linearGradient>
      </defs>
      {ticks.map((t) => {
        const y = PAD_T + plotH - (t / max) * plotH;
        return (
          <g key={t}>
            <line x1={PAD_L} y1={y} x2={CW - 10} y2={y} stroke="#E9EDF2" strokeWidth="1" />
            <text x={PAD_L - 7} y={y + 3.5} textAnchor="end"
                  fontSize="11" fill="#8792A0" fontFamily="Inter, Arial, sans-serif">{Math.round(t)}</text>
          </g>
        );
      })}
      {data.map((d, i) => {
        const h = (d.totalDonors / max) * plotH;
        const x = PAD_L + slot * i + (slot - barW) / 2;
        const y = baseY - h;
        return (
          <g key={d.month + i}>
            <ExtrudedBar x={x} y={y} baseY={baseY} width={barW} depth={DEPTH}
                         front="url(#donorTrendBar)" top="#F06B7D" side="#85091F" />
            <text x={x + barW / 2 + DEPTH / 2} y={Math.max(11, y - DEPTH - 5)} textAnchor="middle"
                  fontSize="11" fontWeight="700" fill="#344054" fontFamily="Inter, Arial, sans-serif">
              {d.totalDonors}
            </text>
            <text x={x + barW / 2} y={CH - 9} textAnchor="middle"
                  fontSize="11" fill="#667085" fontFamily="Inter, Arial, sans-serif">
              {d.month}
            </text>
          </g>
        );
      })}
      <line x1={PAD_L} y1={baseY} x2={CW - 10} y2={baseY} stroke="#C9D1DB" strokeWidth="1.2" />
    </svg>
  );
}

/** A softly raised line and shaded area keep the monthly donation trend legible. */
function DonationTrendChart({ data }) {
  const CW = 430, CH = 180, PAD_L = 34, PAD_B = 26, PAD_T = 20, PAD_R = 10;
  const highest = Math.max(0, ...data.map((d) => d.totalDonations));
  const max = Math.max(4, Math.ceil(highest / 4) * 4);
  const plotH = CH - PAD_B - PAD_T;
  const plotW = CW - PAD_L - PAD_R;
  const baseY = PAD_T + plotH;
  const step = data.length > 1 ? plotW / (data.length - 1) : 0;
  const ticks = [0, max / 4, max / 2, (max * 3) / 4, max];
  const points = data.map((d, i) => ({
    ...d,
    x: PAD_L + step * i,
    y: PAD_T + plotH - (d.totalDonations / max) * plotH,
  }));
  const pointList = points.map((point) => `${point.x},${point.y}`).join(" ");
  const areaPoints = points.length > 0
    ? `${points[0].x},${baseY} ${pointList} ${points[points.length - 1].x},${baseY}`
    : "";

  return (
    <svg viewBox={`0 0 ${CW} ${CH}`} role="img"
         aria-label="Shaded line chart of monthly donations from January through December 2026">
      <defs>
        <linearGradient id="donationTrendArea" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#1C3A5E" stopOpacity=".23" />
          <stop offset="1" stopColor="#1C3A5E" stopOpacity=".015" />
        </linearGradient>
        <linearGradient id="donationTrendLine" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#385F8A" />
          <stop offset="1" stopColor="#1C3A5E" />
        </linearGradient>
      </defs>
      {ticks.map((t) => {
        const y = PAD_T + plotH - (t / max) * plotH;
        return (
          <g key={t}>
            <line x1={PAD_L} y1={y} x2={CW - PAD_R} y2={y} stroke="#E9EDF2" strokeWidth="1" />
            <text x={PAD_L - 7} y={y + 3.5} textAnchor="end"
                  fontSize="11" fill="#8792A0" fontFamily="Inter, Arial, sans-serif">{Math.round(t)}</text>
          </g>
        );
      })}
      {points.length > 1 && (
        <>
          <polygon points={areaPoints} fill="url(#donationTrendArea)" />
          <polyline points={points.map((point) => `${point.x},${point.y + 3}`).join(" ")}
                    fill="none" stroke="#142B46" strokeWidth="6" strokeOpacity=".15"
                    strokeLinecap="round" strokeLinejoin="round" />
          <polyline points={pointList} fill="none" stroke="url(#donationTrendLine)" strokeWidth="4"
                    strokeLinecap="round" strokeLinejoin="round" />
          <polyline points={pointList} fill="none" stroke="#7190B2" strokeWidth="1"
                    strokeOpacity=".65" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {points.map((point, i) => (
        <g key={point.month + i}>
          <circle cx={point.x} cy={point.y + 2.5} r="5" fill="#10243A" fillOpacity=".2" />
          <circle cx={point.x} cy={point.y} r="4.2" fill="#1C3A5E" stroke="#FFF" strokeWidth="1.8" />
          <circle cx={point.x - 1} cy={point.y - 1} r="1.1" fill="#FFF" fillOpacity=".9" />
          <text x={point.x} y={Math.max(PAD_T + 9, point.y - 8)} textAnchor="middle"
                fontSize="11" fontWeight="700" fill="#344054" fontFamily="Inter, Arial, sans-serif">
            {point.totalDonations}
          </text>
          <text x={point.x} y={CH - 9} textAnchor="middle"
                fontSize="11" fill="#667085" fontFamily="Inter, Arial, sans-serif">
            {point.month}
          </text>
        </g>
      ))}
      <line x1={PAD_L} y1={baseY} x2={CW - PAD_R} y2={baseY} stroke="#C9D1DB" strokeWidth="1.2" />
    </svg>
  );
}

function DonorBloodGroupChart({ data = [] }) {
  const groups = data.filter((group) => group.label !== "Unknown");
  const CW = 430, CH = 180, PAD_L = 34, PAD_B = 29, PAD_T = 23, DEPTH = 5;
  const highest = Math.max(0, ...groups.map((group) => group.count));
  const average = groups.length ? groups.reduce((total, group) => total + group.count, 0) / groups.length : 0;
  const max = Math.max(4, Math.ceil(highest / 4) * 4);
  const plotH = CH - PAD_B - PAD_T;
  const plotW = CW - PAD_L - 15;
  const slot = plotW / Math.max(groups.length, 1);
  const barW = Math.min(34, slot * 0.52);
  const baseY = PAD_T + plotH;
  const ticks = [0, max / 4, max / 2, (max * 3) / 4, max];

  return (
    <svg viewBox={`0 0 ${CW} ${CH}`} role="img"
         aria-label="Three-dimensional bar chart showing registered donor counts for each of the eight blood groups; untyped donors are not included">
      {ticks.map((t) => {
        const y = PAD_T + plotH - (t / max) * plotH;
        return (
          <g key={t}>
            <line x1={PAD_L} y1={y} x2={CW - 10} y2={y} stroke="#E9EDF2" strokeWidth="1" />
            <text x={PAD_L - 7} y={y + 3.5} textAnchor="end"
                  fontSize="11" fill="#8792A0" fontFamily="Inter, Arial, sans-serif">{Math.round(t)}</text>
          </g>
        );
      })}
      {groups.map((group, i) => {
        const h = (group.count / max) * plotH;
        const x = PAD_L + slot * i + (slot - barW) / 2;
        const y = baseY - h;
        const palette = group.count === highest
          ? { front: "#C8102E", top: "#F06B7D", side: "#85091F" }
          : group.count < average
            ? { front: "#7B91A8", top: "#A8B6C5", side: "#566A7F" }
            : { front: "#1C3A5E", top: "#52759A", side: "#102944" };
        return (
          <g key={group.label}>
            <ExtrudedBar x={x} y={y} baseY={baseY} width={barW} depth={DEPTH}
                         front={palette.front} top={palette.top} side={palette.side} />
            <text x={x + barW / 2 + DEPTH / 2} y={Math.max(11, y - DEPTH - 5)} textAnchor="middle"
                  fontSize="11" fontWeight="700" fill="#344054" fontFamily="Inter, Arial, sans-serif">
              {group.count}
            </text>
            <text x={x + barW / 2} y={CH - 9} textAnchor="middle"
                  fontSize="11" fontWeight="600" fill="#667085" fontFamily="Inter, Arial, sans-serif">
              {group.label}
            </text>
          </g>
        );
      })}
      <line x1={PAD_L} y1={baseY} x2={CW - 10} y2={baseY} stroke="#C9D1DB" strokeWidth="1.2" />
    </svg>
  );
}

function DonutChart({ outcomes }) {
  const R = 52, C = 2 * Math.PI * R;
  const slices = outcomeSlices(outcomes);
  let offset = 0;
  const segments = slices.map((slice) => {
    const length = (slice.pct / 100) * C;
    const segment = { ...slice, length, offset };
    offset += length;
    return segment;
  });

  return (
    <svg viewBox="0 0 140 140" role="img" aria-label="Donut chart of blood request outcomes">
      <g transform="translate(70 70) rotate(-90)">
        <circle r={R} fill="none" stroke="#F0F1F3" strokeWidth="20" />
        {outcomes.total > 0 && segments.map((segment) => (
          <circle key={segment.label} r={R} fill="none" stroke={segment.color} strokeWidth="20"
                  strokeDasharray={`${segment.length} ${C - segment.length}`} strokeDashoffset={-segment.offset} />
        ))}
      </g>
      <text x="70" y="66" textAnchor="middle" fontSize="20" fontWeight="800"
            fill="#111" fontFamily="Inter, Arial, sans-serif">{outcomes.total.toLocaleString()}</text>
      <text x="70" y="82" textAnchor="middle" fontSize="11"
            fill="#8A8A8A" fontFamily="Inter, Arial, sans-serif">Requests</text>
    </svg>
  );
}

/* ================= ICONS ================= */

function GridIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>); }
function UsersIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.6 3.1-5.6 7-5.6s7 2 7 5.6"/><path d="M17 8.5a3 3 0 1 0 0-.2M18 14.6c2.4.5 4 2.4 4 5.4"/></svg>); }
function BankIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M3 21h18M4 21V9l8-5 8 5v12M9 21v-6h6v6"/></svg>); }
function HospitalIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M4 21V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v15M2 21h20"/><path d="M12 8v6M9 11h6"/></svg>); }
function ChartIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>); }
function LogIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>); }
function GearIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><circle cx="12" cy="12" r="3.4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/></svg>); }
function LogoutIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>); }
function CalendarIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>); }
/* Drawn white, not currentColor: it only ever sits inside the filled navy
   "Create Account" button, where the surrounding text is white too. */
function PlusIcon() { return (<svg viewBox="0 0 24 24" {...ICON_W}><path d="M12 5v14M5 12h14"/></svg>); }
function SearchIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>); }
function ChevronIcon({ direction }) {
  return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><path d={direction === "left" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"}/></svg>);
}
/* Up for ascending, down for descending, both for a column that is not sorted (shown on hover only). */
function SortIcon({ state }) {
  const d = state === "ascending" ? "M12 19V5M6 11l6-6 6 6" : state === "descending" ? "M12 5v14M6 13l6 6 6-6" : "M8 9l4-4 4 4M8 15l4 4 4-4";
  return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><path d={d}/></svg>);
}
function PhoneIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>); }
function ShieldIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><path d="M12 3 4 7v5c0 5 3.4 8 8 9 4.6-1 8-4 8-9V7l-8-4z"/><path d="m9 12 2 2 4-4"/></svg>); }
function InfoIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.01"/></svg>); }
function CheckCircleIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>); }
function KeyIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/></svg>); }
function UsersFillIcon() { return (<svg viewBox="0 0 24 24" fill="#FFF"><circle cx="9" cy="8" r="3.4"/><circle cx="17" cy="9" r="2.7"/><path d="M2 20c0-3.6 3.1-5.8 7-5.8s7 2.2 7 5.8z"/><path d="M16.5 14.4c3 .3 5.5 2.3 5.5 5.6h-5.2c0-2-.4-3.9-.3-5.6z"/></svg>); }
function DropletIcon() { return (<svg viewBox="0 0 24 24" fill="#FFF"><path d="M12 2S5 10 5 14.5a7 7 0 0 0 14 0C19 10 12 2 12 2z"/></svg>); }
function BuildingIcon() { return (<svg viewBox="0 0 24 24" {...ICON_W}><path d="M4 21V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v15M2 21h20"/><path d="M12 8v6M9 11h6"/></svg>); }
function DonationIcon() { return (<svg viewBox="0 0 24 24" fill="none" stroke="#FFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 4 7v5c0 5 3.4 8 8 9 4.6-1 8-4 8-9V7l-8-4z"/><path d="M12 8v8M8 12h8"/></svg>); }
function AlertIcon() { return (<svg viewBox="0 0 24 24" {...ICON_W} strokeWidth="2.2"><path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17.5v.01"/></svg>); }
