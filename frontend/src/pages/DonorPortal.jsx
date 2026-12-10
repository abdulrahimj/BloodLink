import React, { useCallback, useEffect, useState } from "react";
import { getMyDonorProfile, getMyDonationHistory, getMyGroupNeed } from "../api/donors.js";
import { respondToDonationAppeal } from "../api/appeals.js";
import { getMyDonationAppeals, getUnreadDonationAppealCount } from "../api/notifications.js";
import { getBloodBanks } from "../api/bloodBanks.js";
import { cancelMyBooking, createBooking, getMyBooking } from "../api/bookings.js";
import MobileMenuToggle from "../components/MobileMenuToggle.jsx";
import NotificationBell from "../components/NotificationBell.jsx";
import AccountMenu from "../components/AccountMenu.jsx";
import ProfileSettings from "../components/ProfileSettings.jsx";
import {
  AppealAnswersChart, BankDonut, ChartEmpty, DonationTrendChart, GroupNeedGauge, RecoveryRing,
} from "../components/DonorDashboardCharts.jsx";
import { useNotifications } from "../realtime/useNotifications.js";
import { describeDonorPortalBloodGroup } from "../lib/bloodGroup.js";
import { getDonationMilestone } from "../lib/donorCertificate.js";
import { DEVELOPMENT_DONATION_HISTORY_PREVIEW } from "../lib/donorHistoryPreview.js";
import {
  bankColours, dateTile, describeGap, describeYear, donationsPerYear, donationYears, filterDonations, groupByYear,
  describeAverageGap, historyCards, historyHighlights, numberedDonations,
} from "../lib/donationHistory.js";
import {
  appealColumns, appealTally, bankShares, describeGroupNeed, describeRecovery, describeRecoveryText,
  describeTrend, formatDay, latestAppeal, milestoneSegments, milestoneSummary, monthlyDonationSeries, nextDonationCard,
  recoveryBands, unitsSummary,
} from "../lib/donorDashboard.js";
import { mergeDonationAppeals, sortDonationAppeals } from "../lib/donationAppeals.js";
import {
  bookingDateRange, bookingFormProblems, canCancelBooking, describeBookingQuestion, describeCancelQuestion,
  timeOfDayLabel, utcToday,
} from "../lib/donationBooking.js";

/* BloodLink — Donor Portal: history, eligibility, booking a donation visit (Business Rule 29) and live appeals from
   blood banks (Business Rule 1), from /api/donors/me, /me/donations, /api/bookings/me and the donor's notifications. */

const ICON = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };
const ICON_W = { fill: "none", stroke: "#FFF", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Parses "YYYY-MM-DD" as a local date, since new Date("YYYY-MM-DD") would shift a day west of UTC. */
function parseIsoDate(isoDate) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** "12 May 2026" — used for the Certificate panel and Donation History. */
function formatFullDate(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate || "")) return "Date unavailable";
  const d = parseIsoDate(isoDate);
  if (Number.isNaN(d.getTime())) return "Date unavailable";
  return `${d.getDate()} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
}

/** "Feb 2025" — for the Donations card's "Since {month year}", short so it fits the card at 1100px. */
function formatMonthYear(isoDate) {
  const d = parseIsoDate(isoDate);
  return `${MONTH_NAMES[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`;
}

/** "September 5 2026" — matches the mockup's header date, computed for real. */
function formatHeaderDate(date) {
  return `${MONTH_NAMES[date.getMonth()]} ${date.getDate()} ${date.getFullYear()}`;
}

/**
 * "2 hrs ago" for a recent appeal, a plain date once older; takes an Instant, unlike the date-only helpers above.
 */
function formatAppealTime(instantIso) {
  const minutes = Math.floor((Date.now() - new Date(instantIso).getTime()) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return formatFullDate(instantIso.slice(0, 10));
}


export default function DonorPortal({ user, onSignOut, onUserUpdated }) {
  // The selected donor view; settings uses shared Profile Settings (Business Rule 16).
  const [view, setView] = useState("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Switches page at once: no fade. The cross-fade this used to run (a View Transition) showed both pages
  // half-transparent and washed the navy sidebar out to pale blue-grey on every click, which read as a blink.
  function navigateToView(nextView) {
    if (nextView === view) return;
    setView(nextView);
  }

  const [profile, setProfile] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [historyError, setHistoryError] = useState(null);
  const [profileError, setProfileError] = useState(null);
  const [reloadCount, setReloadCount] = useState(0);
  // Only the header date needs "now"; computed once per mount rather than ticking.
  const [today] = useState(() => new Date());

  const [unreadAppealCount, setUnreadAppealCount] = useState(0);
  const refreshUnreadAppealCount = useCallback(async () => {
    try {
      const { unreadCount: count } = await getUnreadDonationAppealCount();
      setUnreadAppealCount(count);
    } catch {
      // The sidebar badge is secondary; keep its last known count if this request fails.
    }
  }, []);

  // The bell, and the appeals panel below it, are both fed from here: one live
  // socket per screen rather than one per feature.
  // How much of the donor's own blood group Makeni holds (Business Rule 42): null until read; a failed re-read keeps
  // the last figures and only a first failure shows the error.
  const [groupNeed, setGroupNeed] = useState(null);
  const [groupNeedError, setGroupNeedError] = useState(null);
  const refreshGroupNeed = useCallback(async () => {
    try {
      setGroupNeed(await getMyGroupNeed());
      setGroupNeedError(null);
    } catch (err) {
      setGroupNeed((current) => {
        if (!current) setGroupNeedError(err.message || "Could not load city stock.");
        return current;
      });
    }
  }, []);

  const { notifications, unreadCount, connected, markAllRead, updateNotification } = useNotifications({
    onNotification: (notification) => {
      if (notification.type === "DONATION_APPEAL") refreshUnreadAppealCount();
    },
    onPoll: () => {
      refreshUnreadAppealCount();
      if (view === "dashboard") refreshGroupNeed();
    },
  });
  const [acceptingAppealId, setAcceptingAppealId] = useState(null);
  const [appealFeedback, setAppealFeedback] = useState({});
  const [appealReasons, setAppealReasons] = useState({});
  const [appealChoices, setAppealChoices] = useState({});
  const [donationAppeals, setDonationAppeals] = useState([]);
  const [appealsLoading, setAppealsLoading] = useState(false);
  const [appealsError, setAppealsError] = useState(null);
  const [appealsReloadCount, setAppealsReloadCount] = useState(0);

  const orderedDonationAppeals = sortDonationAppeals(donationAppeals);

  useEffect(() => {
    refreshUnreadAppealCount();
  }, [refreshUnreadAppealCount]);

  // The donor's open donation visit (Business Rule 29), or null; the booking form and the cancel step.
  const [booking, setBooking] = useState(null);
  const [bookingFormOpen, setBookingFormOpen] = useState(false);
  const [cancelStep, setCancelStep] = useState({ confirming: false, busy: false, error: null });

  useEffect(() => {
    setDonationAppeals((current) => mergeDonationAppeals(current, notifications));
  }, [notifications]);

  useEffect(() => {
    if (view !== "appeals" && view !== "dashboard") return undefined;

    let cancelled = false;
    setAppealsLoading(true);
    setAppealsError(null);
    getMyDonationAppeals()
      .then((records) => {
        if (!cancelled) setDonationAppeals((current) => mergeDonationAppeals(records, current));
      })
      .catch((err) => {
        if (!cancelled) setAppealsError(err.message || "Could not load your donation appeals.");
      })
      .finally(() => {
        if (!cancelled) setAppealsLoading(false);
      });

    return () => { cancelled = true; };
  }, [view, appealsReloadCount]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      setHistoryError(null);
      setProfileError(null);
      try {
        const [profileResult, historyResult, bookingResult] = await Promise.allSettled([
          getMyDonorProfile(),
          getMyDonationHistory(),
          getMyBooking(),
        ]);
        if (!cancelled) {
          if (profileResult.status === "fulfilled") {
            setProfile(profileResult.value);
          } else {
            const message = profileResult.reason?.message || "Could not load your donor profile.";
            setProfileError(message);
            setError((current) => current ?? message);
          }
          if (historyResult.status === "fulfilled") {
            setHistory(historyResult.value);
          } else {
            const message = historyResult.reason?.message || "Could not load your donation history.";
            setHistoryError(message);
            setError((current) => current ?? message);
          }
          if (bookingResult.status === "fulfilled") {
            setBooking(bookingResult.value);
          } else {
            setError((current) => current ?? bookingResult.reason?.message ?? "Could not load your booking.");
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => { cancelled = true; };
  }, [reloadCount]);

  useEffect(() => {
    if (view === "dashboard") refreshGroupNeed();
  }, [view, reloadCount, profile?.bloodType, refreshGroupNeed]);

  // The name from the session, shown at once and updated by Profile Settings; the profile's is the fallback.
  const displayName = user?.fullName ?? profile?.fullName ?? "";
  const firstName = displayName.split(" ")[0] || displayName;

  const isEligible = profile?.eligibilityStatus === "ELIGIBLE";

  // "Respond" accepts the appeal (Business Rule 25); a 409 means the server found the donor ineligible,
  // so the profile is re-read and the button disappears.
  async function respondToAppeal(appeal, decision) {
    const reason = (appealReasons[appeal.id] || "").trim();
    if ((decision === "ACCEPTED" && !isEligible) || appeal.response || appeal.accepted || acceptingAppealId) return;
    if (reason.length < 5 || reason.length > 500) {
      setAppealFeedback((current) => ({ ...current, [appeal.id]: "Enter a reason between 5 and 500 characters." }));
      return;
    }
    setAcceptingAppealId(appeal.id);
    setAppealFeedback((current) => ({ ...current, [appeal.id]: null }));
    try {
      const updated = await respondToDonationAppeal(appeal.id, { decision, reason });
      updateNotification(updated);
      setDonationAppeals((current) => mergeDonationAppeals(current, [updated]));
      refreshUnreadAppealCount();
      setAppealFeedback((current) => ({
        ...current,
        [appeal.id]: updated.response ? "Your response was sent successfully." : "Could not submit your response.",
      }));
    } catch (err) {
      if (err.status === 409) {
        try {
          setProfile(await getMyDonorProfile());
        } catch {
          // Keep the existing profile if refreshing also fails.
        }
      }
      setAppealFeedback((current) => ({ ...current, [appeal.id]: err.message || "Could not accept this appeal. Try again." }));
    } finally {
      setAcceptingAppealId(null);
    }
  }
  /** After a refused booking (409: no longer eligible, or already booked), re-read profile and booking. */
  async function refreshProfileAndBooking() {
    try {
      const [profileData, bookingData] = await Promise.all([getMyDonorProfile(), getMyBooking()]);
      setProfile(profileData);
      setBooking(bookingData);
    } catch {
      // Keep what is shown; the next load will try again.
    }
  }

  async function confirmCancelBooking() {
    setCancelStep({ confirming: true, busy: true, error: null });
    try {
      await cancelMyBooking();
      setBooking(null);
      setCancelStep({ confirming: false, busy: false, error: null });
    } catch (err) {
      setCancelStep({ confirming: false, busy: false, error: err.message });
      refreshProfileAndBooking();
    }
  }

  const bloodGroupCard = describeDonorPortalBloodGroup(profile?.bloodType);
  const usesDonationPreview = import.meta.env.DEV && history.length === 0;
  const donationHistoryForDisplay = usesDonationPreview ? DEVELOPMENT_DONATION_HISTORY_PREVIEW : history;
  // Donation History: the filters (year, month and a bank chosen under "Where you gave"), and what they leave shown.
  const [historyMonth, setHistoryMonth] = useState("");
  const [historyYear, setHistoryYear] = useState("");
  const [historyBank, setHistoryBank] = useState("");
  const numberedHistory = numberedDonations(donationHistoryForDisplay);
  const shownHistory = filterDonations(numberedHistory, { year: historyYear, month: historyMonth, bank: historyBank });
  const historyGroups = groupByYear(shownHistory);
  const historyYears = donationYears(donationHistoryForDisplay);
  const historyBanks = bankColours(donationHistoryForDisplay);
  const historyFiltered = Boolean(historyYear || historyMonth || historyBank);
  const clearHistoryFilters = () => { setHistoryYear(""); setHistoryMonth(""); setHistoryBank(""); };
  const donationMilestone = getDonationMilestone(history);

  // The dashboard's figures (Business Rule 42), all from lib/donorDashboard.js and judged on the UTC date. Real
  // donations only: the development preview rows never reach the dashboard.
  const todayIso = utcToday(today);
  const recovery = describeRecovery(profile, todayIso);
  const recoveryText = describeRecoveryText(recovery);
  const nextDonation = nextDonationCard(recovery);
  const appeals = appealTally(orderedDonationAppeals);
  const newestAppeal = latestAppeal(orderedDonationAppeals);
  const milestone = milestoneSummary(donationMilestone);

  const trendSeries = monthlyDonationSeries(history, todayIso);
  const unitsCard = unitsSummary(history, profile?.totalUnitsDonated, todayIso);
  const historyCard = historyCards(donationHistoryForDisplay, todayIso);
  const historyPerYear = donationsPerYear(donationHistoryForDisplay, todayIso);
  const historyPerYearMax = Math.max(1, ...historyPerYear.map((row) => row.count));
  const historyFacts = historyHighlights(donationHistoryForDisplay);
  const trendBands = recoveryBands(history, trendSeries);
  const trendTotal = trendSeries.reduce((sum, month) => sum + month.count, 0);
  const gauge = describeGroupNeed(groupNeed);
  const shares = bankShares(history);
  const historyViewError = historyError || profileError;

  return (
    <div className={`dn-root${mobileMenuOpen ? " is-menu-open" : ""}${view === "dashboard" ? " is-dashboard" : ""}`}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap');

        /* ===== THEME TOKENS — identical to the other portals ===== */
        .dn-root {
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
          width: 100%; max-width: 100vw; min-width: 0;
          min-height: 680px;
          overflow: hidden;
          display: flex;
          -webkit-font-smoothing: antialiased;
        }
        .dn-root *, .dn-root *::before, .dn-root *::after { box-sizing: border-box; }

        /* ===== SIDEBAR ===== */
        .dn-side {
          flex: 0 0 auto;
          width: clamp(190px, 17vw, 250px);
          background: var(--navy);
          display: flex; flex-direction: column;
          padding: clamp(14px, 2.4vh, 26px) clamp(10px, 1vw, 16px);
          gap: clamp(10px, 1.6vh, 18px);
        }
        .dn-brand { display: flex; align-items: center; gap: 9px; padding: 0 6px; }
        .dn-brand-name { font-size: clamp(18px, 1.4vw, 20px); font-weight: 800; letter-spacing: -.02em; line-height: 1; }
        .dn-brand-tag { font-size: 9px; letter-spacing: .1em; color: rgba(255,255,255,.7); margin-top: 4px; font-weight: 600; }
        .dn-role { margin: clamp(2px, .8vh, 8px) 6px 0; font-size: 11px; font-weight: 700; letter-spacing: .1em; color: rgba(255,255,255,.5); }

        .dn-nav { display: flex; flex-direction: column; gap: clamp(2px, .5vh, 5px); }
        .dn-nav button {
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
        .dn-nav button svg { width: clamp(14px, 2vh, 18px); height: clamp(14px, 2vh, 18px); flex: 0 0 auto; }
        .dn-nav-label { min-width: 0; }
        .dn-nav-badge {
          flex: 0 0 auto; margin-left: auto; min-width: 20px; height: 20px; padding: 0 6px;
          border-radius: 999px; background: var(--red); color: #FFF; font-size: 11px;
          font-weight: 800; line-height: 20px; text-align: center;
        }
        .dn-nav button:hover { background: rgba(255,255,255,.08); color: #FFF; }
        .dn-nav button.is-active { background: var(--navy-soft); color: #FFF; }
        .dn-nav button:focus-visible, .dn-logout:focus-visible { outline: 2px solid #FFF; outline-offset: 2px; }

        .dn-logout {
          margin-top: auto;
          display: flex; align-items: center; gap: 11px;
          background: rgba(255,255,255,.07); border: none; cursor: pointer; color: #FFF;
          font-family: inherit; font-weight: 600;
          font-size: clamp(14px, 1vw, 16px);
          padding: clamp(8px, 1.3vh, 13px) 14px; border-radius: 8px;
        }
        .dn-logout:hover { background: rgba(255,255,255,.14); }
        .dn-logout svg { width: clamp(14px, 2vh, 18px); height: clamp(14px, 2vh, 18px); }

        /* ===== MAIN ===== */
        .dn-main {
          flex: 1 1 auto; min-width: 0; max-width: 100%;
          display: flex; flex-direction: column;
          padding: clamp(12px, 2.2vh, 24px) clamp(14px, 1.6vw, 28px);
          gap: clamp(9px, 1.6vh, 18px);
          overflow: hidden;
        }
        .dn-top { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
        .dn-title { font-size: clamp(22px, 2.2vw, 28px); font-weight: 800; letter-spacing: -.025em; }
        .dn-sub { font-size: clamp(13px, 1vw, 14px); color: var(--ink-muted); margin-top: 2px; }
        .dn-top-right { display: flex; align-items: center; gap: clamp(10px, 1vw, 16px); }
        .dn-date { display: flex; align-items: center; gap: 8px; font-size: clamp(13px, 1vw, 14px); font-weight: 600; color: #3A3A3A; }
        .dn-date svg { width: clamp(14px, 2vh, 17px); height: clamp(14px, 2vh, 17px); }
        /* The bell moved to <NotificationBell>, which brings its own styles and
           inherits the tokens declared above. The mockup's .dn-bell rules were a
           fixed red dot that was always on; a count that is sometimes zero cannot
           be drawn with a ::after pseudo-element, and leaving them here would mean
           two sets of bell styles with only one bell. */
        /* ===== STAT CARDS ===== */
        /* The Admin Dashboard's cards (.ad-stat), so the two portals read as one system (Business Rule 42). */
        .dn-stats { flex: 0 0 auto; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: clamp(8px, .8vw, 14px); }
        .dn-stats.dd-stats { grid-template-columns: repeat(5, minmax(0, 1fr)); }
        .dn-stat {
          background: var(--card-bg); border: 1px solid rgba(28,58,94,.1); border-radius: var(--radius);
          box-shadow: 0 2px 7px rgba(28,58,94,.055), inset 0 1px 0 rgba(255,255,255,.72);
          padding: clamp(6px, .9vh, 10px) clamp(9px, .8vw, 14px); min-width: 0;
          display: flex; align-items: center; justify-content: space-between; gap: 10px;
        }
        .dn-stat-copy { min-width: 0; }
        .dn-stat-figure { font-size: clamp(20px, 1.35vw, 26px); font-weight: 800; line-height: 1.05; letter-spacing: -.02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .dn-stat-figure.dd-stat-figure--text { font-size: clamp(16px, 1.1vw, 20px); line-height: 1.3; }
        .dn-stat-label { font-size: clamp(12px, .75vw, 14px); font-weight: 700; line-height: 1.15; margin-top: 1px; }
        .dn-stat-note { font-size: 11px; color: var(--ink-muted); line-height: 1.2; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .dn-stat-icon {
          flex: 0 0 auto;
          width: clamp(30px, 4.6vh, 44px); height: clamp(30px, 4.6vh, 44px);
          border-radius: 50%; display: grid; place-items: center;
        }
        .dn-stat-icon svg { width: 52%; height: 52%; }
        .dn-i-red { background: var(--red); }
        .dn-i-navy { background: var(--navy); }
        .dn-i-green { background: var(--green); }
        .dn-i-amber { background: var(--amber); }
        .dn-i-wine { background: #6B3442; }

        .dn-modal-backdrop {
          position: fixed; inset: 0; z-index: 50; background: rgba(17,17,17,.45);
          display: grid; place-items: center; padding: 16px;
        }
        .dn-modal {
          background: var(--card-bg); border-radius: var(--radius); box-shadow: 0 12px 40px rgba(0,0,0,.22);
          width: min(440px, 100%); max-height: calc(100dvh - 32px); overflow-y: auto;
          padding: clamp(16px, 2.4vh, 24px) clamp(16px, 1.6vw, 26px);
        }
        .dn-modal-title { font-size: clamp(15px, 2.2vh, 19px); font-weight: 800; letter-spacing: -.02em; margin-bottom: 4px; }
        .dn-modal-sub { font-size: clamp(12px, 1.5vh, 13px); color: var(--ink-muted); margin-bottom: clamp(12px, 2vh, 18px); }
        .dn-modal-alert {
          background: rgba(200,16,46,.07); border: 1.5px solid rgba(200,16,46,.28); color: #8E0B21;
          border-radius: 8px; padding: clamp(7px, 1.2vh, 10px) 12px;
          font-size: clamp(12px, 1.42vh, 12.5px); font-weight: 500; margin-bottom: clamp(9px, 1.5vh, 14px);
        }
        .dn-field { display: flex; flex-direction: column; gap: 5px; margin: 0 0 clamp(10px, 1.6vh, 15px); border: none; padding: 0; }
        .dn-field label, .dn-field legend { font-size: clamp(12px, 1.4vh, 12.5px); font-weight: 600; color: #3D3D3D; padding: 0; }
        .dn-field select, .dn-field input[type="date"] {
          width: 100%; font-family: inherit; font-size: clamp(12px, 1.6vh, 14px); font-weight: 500;
          color: var(--ink); padding: clamp(8px, 1.35vh, 11px) 12px;
          border: 1.5px solid var(--line); border-radius: 8px; background: #FBFBFC;
        }
        .dn-field select:focus, .dn-field input:focus { outline: none; border-color: var(--navy); background: #FFF; }
        .dn-field--choice { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 8px 18px; }
        .dn-field--choice legend { width: 100%; margin-bottom: 5px; }
        .dn-choice { display: flex; align-items: center; gap: 6px; font-size: clamp(12px, 1.55vh, 13.5px); font-weight: 600; cursor: pointer; }
        .dn-field-err { width: 100%; font-size: 12px; font-weight: 500; color: var(--red); }
        .dn-modal-confirm {
          font-size: clamp(12px, 1.5vh, 13px); line-height: 1.45; color: #8A5510; background: #FBF1E3;
          border-left: 3px solid var(--amber); border-radius: 6px; padding: clamp(8px, 1.2vh, 12px) clamp(10px, 1vw, 14px);
        }
        .dn-modal-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: clamp(8px, 1.2vh, 12px); }
        .dn-modal-primary, .dn-modal-secondary {
          font-family: inherit; font-weight: 700; cursor: pointer; border-radius: 7px;
          font-size: clamp(12px, 1.55vh, 13.5px); padding: clamp(8px, 1.15vh, 11px) clamp(13px, 1.3vw, 20px);
        }
        .dn-modal-primary { background: var(--red); color: #FFF; border: 1.5px solid var(--red); }
        .dn-modal-primary:hover { background: var(--red-dark); }
        .dn-modal-primary:disabled { opacity: .65; cursor: progress; }
        .dn-modal-secondary { background: #FFF; color: #3A3A3A; border: 1.5px solid var(--line); }

        /* ===== PANELS ===== */
        .dn-panel {
          background: var(--card-bg); border-radius: var(--radius); box-shadow: var(--shadow);
          padding: clamp(11px, 1.7vh, 18px) clamp(12px, 1.2vw, 20px);
          display: flex; flex-direction: column; min-height: 0;
        }
        .dn-panel-head { flex: 0 0 auto; display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-bottom: clamp(7px, 1.2vh, 13px); }
        .dn-panel-title { font-size: clamp(15px, 1.2vw, 17px); font-weight: 700; letter-spacing: -.01em; }
        .dn-panel-link { font-size: 13px; font-weight: 600; color: var(--red); cursor: pointer; }

        .dn-history-empty { color: var(--ink-muted); padding: clamp(20px, 4vh, 40px) 12px; text-align: center; }

        .dn-appeals-panel { flex: 1 1 0; min-height: 0; width: 100%; overflow: auto; }
        .dn-appeal-list { display: flex; flex-direction: column; gap: 10px; }
        .dn-appeal-card {
          display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: start;
          gap: 12px; padding: clamp(11px, 1.5vh, 16px); border: 1px solid var(--line); border-radius: 9px;
        }
        .dn-appeal-card .dn-item-badge { margin-top: 2px; }
        .dn-appeal-content { min-width: 0; }
        .dn-appeal-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
        .dn-appeal-bank { font-size: 14px; font-weight: 800; }
        .dn-appeal-time { flex: 0 0 auto; color: var(--ink-muted); font-size: 12px; }
        .dn-appeal-group { color: var(--ink-muted); font-size: 12px; font-weight: 600; margin-top: 3px; }
        .dn-appeal-message { font-size: 13px; line-height: 1.5; margin: 8px 0 0; overflow-wrap: anywhere; }
        .dn-appeal-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: 11px; }
        .dn-appeal-pending { background: #FBF1E3; color: #80510B; }
        .dn-appeal-action {
          background: var(--red); color: #FFF; border: 0; border-radius: 6px; cursor: pointer;
          font-family: inherit; font-size: 12px; font-weight: 700; padding: 7px 11px;
        }
        .dn-appeal-action:hover { background: var(--red-dark); }
        .dn-appeal-action:disabled { opacity: .65; cursor: progress; }
        .dn-appeal-note { color: var(--ink-muted); font-size: 12px; }
        .dn-appeal-feedback { flex-basis: 100%; font-size: 12px; line-height: 1.4; }
        .dn-appeal-feedback.is-error { color: var(--red); }
        .dn-appeal-feedback.is-success { color: var(--green); }
        .dn-appeal-reason { width: 100%; min-height: 68px; resize: vertical; font: inherit; font-size: 13px; border: 1px solid var(--line); border-radius: 7px; padding: 9px; }
        .dn-appeal-reason:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }
        .dn-appeal-action--decline { background: #FFF; color: var(--red); border: 1px solid rgba(200,16,46,.45); }
        .dn-appeal-action--decline:hover { background: #FBE9EC; }
        .dn-preview-note { margin: 0 0 10px; border-left: 3px solid var(--amber); border-radius: 5px; background: #FBF1E3; color: #80510B; padding: 8px 10px; font-size: 11px; line-height: 1.4; }
        .dn-cert-badges { display: flex; flex-wrap: wrap; gap: 10px; width: 100%; max-width: 860px; }
        .dn-cert-badge { flex: 1 1 180px; padding: 13px; border: 1px solid var(--line); border-radius: 9px; background: #FFF; }
        .dn-cert-badge strong { display: block; color: var(--navy); font-size: 14px; }
        .dn-cert-badge span { display: block; color: var(--ink-muted); font-size: 12px; margin-top: 4px; }

        .dn-item-badge {
          flex: 0 0 auto;
          width: clamp(28px, 4.2vh, 38px); height: clamp(28px, 4.2vh, 38px);
          border-radius: 50%; display: grid; place-items: center;
          font-weight: 800; font-size: clamp(12px, 1.4vh, 12.5px); letter-spacing: -.02em;
          background: #FBE9EC; color: var(--red);
        }
        .dn-item-badge--navy { background: #E8EDF3; color: var(--navy); }
        .dn-pill { flex: 0 0 auto; font-size: 12px; font-weight: 700; padding: 4px clamp(7px, .7vw, 11px); border-radius: 20px; color: #FFF; }
        .dn-p-urgent { background: var(--red); }
        .dn-p-planned { background: var(--green); }

        /* ===== CERTIFICATE ===== */
        .dn-cert-page {
          flex: 1 1 auto; min-height: 0; overflow-y: auto;
          display: flex; flex-direction: column; align-items: flex-start; gap: clamp(12px, 2vh, 20px);
          padding-bottom: 4px;
        }
        .dn-cert-progress {
          width: 100%; max-width: 860px; background: var(--card-bg); border-radius: var(--radius); box-shadow: var(--shadow);
          padding: clamp(14px, 2vh, 22px); display: flex; flex-direction: column; gap: 10px;
        }
        .dn-cert-progress-title { font-size: clamp(15px, 1.8vh, 17px); font-weight: 800; }
        .dn-cert-progress-copy { font-size: clamp(12px, 1.5vh, 13px); color: var(--ink-muted); line-height: 1.45; }
        .dn-cert-progress-track { height: 10px; overflow: hidden; background: #E8EBEF; border-radius: 999px; }
        .dn-cert-progress-fill { height: 100%; background: var(--red); border-radius: inherit; transition: width .2s ease; }
        .dn-cert-progress-count { font-size: 13px; font-weight: 800; color: var(--navy); }
        .dn-certificate-print {
          width: 100%; max-width: 860px; margin: 0 auto; padding: clamp(24px, 5vw, 56px);
          border: 8px double #C8102E; outline: 1px solid #D5B46A; outline-offset: -17px;
          background: #FFF; color: #1C3A5E; text-align: center; box-shadow: var(--shadow);
        }
        .dn-cert-kicker { color: #A50E26; font-size: 12px; font-weight: 800; letter-spacing: .18em; text-transform: uppercase; }
        .dn-cert-award { margin-top: 12px; font-size: clamp(23px, 4vw, 38px); font-weight: 900; letter-spacing: -.03em; }
        .dn-cert-presented { margin-top: 24px; color: var(--ink-muted); font-size: 14px; }
        .dn-cert-recipient { margin-top: 5px; font-family: Georgia, serif; font-size: clamp(24px, 4vw, 36px); font-weight: 700; }
        .dn-cert-reason { max-width: 580px; margin: 16px auto 0; font-size: 15px; line-height: 1.6; }
        .dn-cert-date { margin-top: 22px; font-size: 13px; font-weight: 700; }
        .dn-certificate-actions { display: flex; justify-content: center; margin-top: 20px; }
        .dn-certificate-actions button {
          background: var(--navy); color: #FFF; border: none; border-radius: 7px; cursor: pointer;
          font-family: inherit; font-weight: 700; font-size: 13px; padding: 10px 16px;
        }
        .dn-certificate-actions button:hover { background: var(--navy-soft); }

        /* Wiring states — additive, same tokens, for real async data. */
        .dn-loading, .dn-error { flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; text-align: center; }
        .dn-error-msg { color: var(--red); font-weight: 600; font-size: clamp(12px, 1.6vh, 14px); }
        .dn-retry {
          background: var(--navy); color: #FFF; border: none; border-radius: 7px; cursor: pointer;
          font-family: inherit; font-weight: 700; font-size: clamp(12px, 1.5vh, 13px);
          padding: clamp(7px, 1.15vh, 11px) clamp(14px, 1.4vw, 22px);
        }
        .dn-empty { font-size: clamp(12px, 1.5vh, 13px); color: var(--ink-muted); padding: clamp(8px, 1.4vh, 14px) 2px; }

        @media (max-width: 760px) {
          .dn-main { overflow-x: hidden; overflow-y: auto; }
          .dn-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        }
        @media (max-width: 640px) {
          .dn-appeals-panel { flex: 0 0 auto; overflow: visible; }
          .dn-appeal-heading { align-items: flex-start; flex-direction: column; gap: 2px; }
        }

        @media (prefers-reduced-motion: reduce) { .dn-root * { transition: none !important; } }
        @media print {
          @page { size: landscape; margin: .5in; }
          body * { visibility: hidden !important; }
          .dn-certificate-print, .dn-certificate-print * { visibility: visible !important; }
          .dn-certificate-print {
            position: fixed !important; inset: 0 !important; z-index: 9999; width: 100% !important; height: 100% !important;
            max-width: none !important; margin: 0 !important; display: flex !important; flex-direction: column;
            justify-content: center; box-shadow: none !important; background: #FFF !important;
          }
          .dn-certificate-actions { display: none !important; }
        }
      `}</style>

      {/* ================= SIDEBAR ================= */}
      {mobileMenuOpen && <button type="button" className="mobile-menu-backdrop" aria-label="Close navigation menu" onClick={() => setMobileMenuOpen(false)} />}
      <aside className="dn-side" id="dn-sidebar">
        <div className="dn-brand">
          <svg width="28" height="32" viewBox="0 0 34 38" aria-hidden="true">
            <path d="M17 2s13 14 13 22a13 13 0 0 1-26 0C4 16 17 2 17 2z" fill="#C8102E" />
            <path d="M7 24h5l2.5-6 3.5 12 3-8 2 2h5" fill="none" stroke="#FFF"
                  strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div>
            <div className="dn-brand-name">
              <span style={{ color: "#C8102E" }}>Blood</span>
              <span style={{ color: "#FFFFFF" }}>Link</span>
            </div>
            <div className="dn-brand-tag">GIVE BLOOD · SAVE LIVES</div>
          </div>
        </div>

        <div className="dn-role">DONOR</div>

        {/* Dashboard, Donation History, Donation Appeals, Certificate and Settings are wired. */}
        <nav className="dn-nav" onClick={() => setMobileMenuOpen(false)}>
          <button
            type="button" className={view === "dashboard" ? "is-active" : ""}
            aria-current={view === "dashboard" ? "page" : undefined}
            onClick={() => navigateToView("dashboard")}
          >
            <GridIcon /> Dashboard
          </button>
          <button
            type="button" className={view === "history" ? "is-active" : ""}
            aria-current={view === "history" ? "page" : undefined}
            onClick={() => navigateToView("history")}
          >
            <ClockIcon /> Donation History
          </button>
          <button
            type="button" className={view === "appeals" ? "is-active" : ""}
            aria-current={view === "appeals" ? "page" : undefined}
            aria-label={unreadAppealCount > 0 ? `Donation Appeals, ${unreadAppealCount} unread` : "Donation Appeals"}
            onClick={() => navigateToView("appeals")}
          >
            <DropletOutlineIcon />
            <span className="dn-nav-label">Donation Appeals</span>
            {unreadAppealCount > 0 && (
              <span className="dn-nav-badge" aria-hidden="true">
                {unreadAppealCount > 99 ? "99+" : unreadAppealCount}
              </span>
            )}
          </button>
          <button
            type="button" className={view === "certificate" ? "is-active" : ""}
            aria-current={view === "certificate" ? "page" : undefined}
            onClick={() => navigateToView("certificate")}
          >
            <AwardIcon /> Certificate
          </button>
          <button
            type="button" className={view === "settings" ? "is-active" : ""}
            aria-current={view === "settings" ? "page" : undefined}
            onClick={() => navigateToView("settings")}
          >
            <GearIcon /> Settings
          </button>
        </nav>

        <button type="button" className="dn-logout" onClick={onSignOut}><LogoutIcon /> Logout</button>
      </aside>

      {/* ================= MAIN ================= */}
      <main className="dn-main">
        <div className="dn-top">
          <MobileMenuToggle open={mobileMenuOpen} onClick={() => setMobileMenuOpen((open) => !open)} controls="dn-sidebar" />
          <div>
            <div className="dn-title">
              {view === "settings" ? "Profile Settings" : view === "history" ? "Donation History" : view === "appeals" ? "Donation Appeals" : view === "certificate" ? "Certificates" : `Hello${firstName ? `, ${firstName}` : ""}`}
            </div>
            <div className="dn-sub">
              {view === "settings" ? "Your name, email and password" : view === "history" ? "Your donations recorded with BloodLink" : view === "appeals" ? "Requests from blood banks for your blood group" : view === "certificate" ? "Your five-donation milestone" : "Voluntary donor · Makeni City"}
            </div>
          </div>
          <div className="dn-top-right">
            <div className="dn-date"><CalendarIcon /> Today, {formatHeaderDate(today)}</div>
            <NotificationBell
              notifications={notifications}
              unreadCount={unreadCount}
              connected={connected}
              onMarkAllRead={async () => {
                await markAllRead();
                await refreshUnreadAppealCount();
              }}
            />
            <AccountMenu
              user={{ ...user, fullName: displayName }} onOpenSettings={() => navigateToView("settings")}
              onSignOut={onSignOut} onUserUpdated={onUserUpdated}
            />
          </div>
        </div>

        {view === "appeals" && appealsLoading && (
          <div className="dn-loading" role="status">
            <div className="dn-sub">Loading your donation appeals…</div>
          </div>
        )}

        {view === "appeals" && !appealsLoading && appealsError && (
          <div className="dn-error" role="alert">
            <div className="dn-error-msg">Could not load your donation appeals. {appealsError}</div>
            <button type="button" className="dn-retry" onClick={() => setAppealsReloadCount((count) => count + 1)}>
              Try again
            </button>
          </div>
        )}

        {view === "appeals" && !appealsLoading && !appealsError && (
          <section className="dn-panel dn-appeals-panel" aria-label="Donation appeals">
            <div className="dn-panel-head">
              <div className="dn-panel-title">Your appeals</div>
              <div className="dn-panel-link">Pending appeals appear first</div>
            </div>
            <p className="dn-sub" style={{ margin: "-4px 0 12px" }}>
              Saying you can donate tells the blood bank you are willing; it does not book or record a donation.
            </p>
            {orderedDonationAppeals.length === 0 ? (
              <div className="dn-history-empty" role="status">
                No donation appeals right now. Blood banks will contact you here when your blood group is needed.
              </div>
            ) : (
              <div className="dn-appeal-list">
                {orderedDonationAppeals.map((appeal) => {
                  const accepted = appeal.accepted || appeal.response === "ACCEPTED";
                  const declined = appeal.response === "DECLINED";
                  const feedback = appealFeedback[appeal.id];
                  const canRespond = !accepted && !declined;
                  const feedbackIsSuccess = Boolean((accepted || declined) && feedback?.includes("successfully"));

                  return (
                    <article className="dn-appeal-card" key={appeal.id}>
                      <div className="dn-item-badge">{appeal.bloodType || "?"}</div>
                      <div className="dn-appeal-content">
                        <div className="dn-appeal-heading">
                          <div className="dn-appeal-bank">{appeal.bloodBankName || "Blood bank"}</div>
                          <time className="dn-appeal-time" dateTime={appeal.createdAt}
                            title={new Date(appeal.createdAt).toLocaleString()}>
                            {formatAppealTime(appeal.createdAt)}
                          </time>
                        </div>
                        <div className="dn-appeal-group">Blood group needed: {appeal.bloodType || "Not specified"}</div>
                        <p className="dn-appeal-message">{appeal.message}</p>
                        <div className="dn-appeal-actions">
                          {accepted || declined ? (
                            <>
                            <span className={`dn-pill ${accepted ? "dn-p-planned" : "dn-appeal-pending"}`} aria-label={`Appeal ${accepted ? "accepted" : "declined"}`}>{accepted ? "Accepted" : "Declined"}</span>
                            {appeal.responseReason && <p className="dn-appeal-message"><strong>Your reason:</strong> {appeal.responseReason}</p>}
                            </>
                          ) : (
                            <span className="dn-pill dn-appeal-pending">Awaiting your response</span>
                          )}
                          {canRespond && (
                            <>
                              {!appealChoices[appeal.id] ? (
                                <>
                                  <button type="button" className="dn-appeal-action" disabled={acceptingAppealId !== null || !isEligible}
                                    onClick={() => setAppealChoices((current) => ({ ...current, [appeal.id]: "ACCEPTED" }))}>Accept</button>
                                  <button type="button" className="dn-appeal-action dn-appeal-action--decline" disabled={acceptingAppealId !== null}
                                    onClick={() => setAppealChoices((current) => ({ ...current, [appeal.id]: "DECLINED" }))}>Decline</button>
                                </>
                              ) : (
                                <>
                                  <label className="dn-appeal-note" htmlFor={`appeal-reason-${appeal.id}`}>Reason for {appealChoices[appeal.id] === "ACCEPTED" ? "accepting" : "declining"} (5–500 characters)</label>
                                  <textarea id={`appeal-reason-${appeal.id}`} className="dn-appeal-reason" minLength={5} maxLength={500}
                                    value={appealReasons[appeal.id] || ""} onChange={(event) => setAppealReasons((current) => ({ ...current, [appeal.id]: event.target.value }))}
                                    placeholder="Enter your reason" autoFocus />
                                  <button type="button" className="dn-appeal-action" disabled={acceptingAppealId !== null || (appealChoices[appeal.id] === "ACCEPTED" && !isEligible)}
                                    onClick={() => respondToAppeal(appeal, appealChoices[appeal.id])}>{acceptingAppealId === appeal.id ? "Sending…" : "Submit response"}</button>
                                  <button type="button" className="dn-appeal-action dn-appeal-action--decline" disabled={acceptingAppealId !== null}
                                    onClick={() => setAppealChoices((current) => ({ ...current, [appeal.id]: null }))}>Cancel</button>
                                </>
                              )}
                            </>
                          )}
                          {!accepted && !declined && !isEligible && (
                            <span className="dn-appeal-note">
                              {profile ? "You are not currently eligible to accept this appeal." : "Your eligibility could not be confirmed."}
                            </span>
                          )}
                          {feedback && (
                            <div role="status" className={`dn-appeal-feedback${feedbackIsSuccess ? " is-success" : " is-error"}`}>
                              {feedback}
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {view === "certificate" && loading && (
          <div className="dn-loading" role="status">
            <div className="dn-sub">Loading your donation records…</div>
          </div>
        )}

        {view === "certificate" && !loading && historyError && (
          <div className="dn-error" role="alert">
            <div className="dn-error-msg">Could not load your donation records. {historyError}</div>
            <button type="button" className="dn-retry" onClick={() => setReloadCount((count) => count + 1)}>
              Try again
            </button>
          </div>
        )}

        {view === "certificate" && !loading && !historyError && (
          <section className="dn-cert-page" aria-label="Five-donation milestone certificate">
            <div className="dn-cert-badges" aria-label="Donation milestones">
              <div className="dn-cert-badge"><strong>{donationMilestone.count >= 1 ? "✓ First donation" : "First donation"}</strong><span>{donationMilestone.count >= 1 ? "Earned · 1 donation recorded" : "Record your first donation to earn this badge"}</span></div>
              <div className="dn-cert-badge"><strong>{donationMilestone.count >= 5 ? "✓ Five donation milestone" : "Five donation milestone"}</strong><span>{donationMilestone.count >= 5 ? "Earned · certificate available" : `${donationMilestone.count} of 5 donations recorded`}</span></div>
              <div className="dn-cert-badge"><strong>{donationMilestone.count >= 10 ? "✓ Ten donation milestone" : "Ten donation milestone"}</strong><span>{donationMilestone.count >= 10 ? "Earned · 10+ donations recorded" : `${donationMilestone.count} of 10 donations recorded`}</span></div>
            </div>
            {donationMilestone.earned ? (
              <>
                <div className="dn-cert-progress">
                  <div className="dn-cert-progress-title">Milestone achieved</div>
                  <div className="dn-cert-progress-copy">
                    Your first milestone certificate celebrates five completed donations recorded with BloodLink.
                    You have {donationMilestone.count} donation{donationMilestone.count === 1 ? "" : "s"} on record.
                  </div>
                </div>
                <article className="dn-certificate-print" aria-label="BloodLink five-donation milestone certificate">
                  <div className="dn-cert-kicker">BloodLink · Donor Recognition</div>
                  <div className="dn-cert-award">Five-Donation Milestone</div>
                  <div className="dn-cert-presented">This certificate is presented to</div>
                  <div className="dn-cert-recipient">{displayName || "BloodLink Donor"}</div>
                  <p className="dn-cert-reason">
                    In recognition of completing five blood donations recorded with BloodLink.
                    Thank you for your continued generosity.
                  </p>
                  <div className="dn-cert-date">
                    Milestone reached on <time dateTime={donationMilestone.earnedOn}>{formatFullDate(donationMilestone.earnedOn)}</time>
                  </div>
                </article>
                <div className="dn-cert-progress-copy">
                  This is a BloodLink milestone recognition, not an official certificate issued by a blood bank.
                </div>
                <div className="dn-certificate-actions">
                  <button type="button" onClick={() => window.print()}>Print / Save as PDF</button>
                </div>
              </>
            ) : (
              <div className="dn-cert-progress">
                <div className="dn-cert-progress-title">Your first certificate is earned after five donations</div>
                <div className="dn-cert-progress-copy">
                  Only donations recorded by a blood bank count—not bookings or accepted appeals.
                </div>
                <div
                  className="dn-cert-progress-track"
                  role="progressbar"
                  aria-label="Progress toward your five-donation milestone"
                  aria-valuemin={0}
                  aria-valuemax={5}
                  aria-valuenow={donationMilestone.progress}
                >
                  <div className="dn-cert-progress-fill" style={{ width: `${donationMilestone.progress * 20}%` }} />
                </div>
                <div className="dn-cert-progress-count">{donationMilestone.progress} of 5 donations</div>
              </div>
            )}
          </section>
        )}

        {view === "history" && loading && (
          <div className="dn-loading" role="status">
            <div className="dn-sub">Loading your donation history…</div>
          </div>
        )}

        {view === "history" && !loading && historyViewError && (
          <div className="dn-error" role="alert">
            <div className="dn-error-msg">
              {historyError ? "Could not load your donation history." : "Could not load your donor totals."} {historyViewError}
            </div>
            <button type="button" className="dn-retry" onClick={() => setReloadCount((count) => count + 1)}>
              Try again
            </button>
          </div>
        )}

        {view === "history" && !loading && !error && profile && (
          <div className="dh-view">
            {/* ---- four cards: how much, where and when last ---- */}
            <div className="dn-stats dd-stats dh-stats">
              <Stat tone="navy" icon={<GiftIcon />} figure={profile.totalDonations.toLocaleString()} label="Donations"
                    note={historyCard.donationsNote} />
              <Stat tone="red" icon={<BagIcon />} figure={profile.totalUnitsDonated.toLocaleString()} label="Units Given"
                    note={unitsCard.note} />
              <Stat tone="wine" icon={<BankIcon />} figure={historyCard.banks}
                    label={historyCard.banks === 1 ? "Blood Bank" : "Blood Banks"} note={historyCard.banksNote} />
              <Stat tone="green" icon={<CalendarFillIcon />}
                    figure={historyCard.lastDate ? formatDay(historyCard.lastDate) : "None yet"}
                    figureClassName="dd-stat-figure--text" label="Last Donation" note={historyCard.lastNote} />
            </div>

            <div className="dh-body">
              {/* ---- the timeline: every donation, newest first, grouped by year ---- */}
              <section className="dh-panel dh-records" aria-labelledby="dh-records-title">
                <header className="dh-head">
                  <div className="dh-heading">
                    <h2 id="dh-records-title" className="dh-title">Your donations</h2>
                    <p className="dh-sub">
                      {historyFiltered
                        ? `${shownHistory.length} of ${numberedHistory.length} shown`
                        : numberedHistory.length === 0 ? "Nothing recorded yet"
                        : `${numberedHistory.length === 1 ? "1 donation" : `All ${numberedHistory.length} donations`}, newest first`}
                    </p>
                  </div>
                  {numberedHistory.length > 0 && (
                    <div className="dh-filters" role="group" aria-label="Filter donation history">
                      <div className="dh-years" role="group" aria-label="Year">
                        <button type="button" aria-pressed={!historyYear} onClick={() => setHistoryYear("")}>All years</button>
                        {historyYears.map((year) => (
                          <button type="button" key={year} aria-pressed={historyYear === year} onClick={() => setHistoryYear(year)}>{year}</button>
                        ))}
                      </div>
                      <label className="dh-select">
                        <span className="dh-sr">Month</span>
                        <select value={historyMonth} onChange={(event) => setHistoryMonth(event.target.value)}>
                          <option value="">All months</option>
                          {MONTH_NAMES.map((month, index) => <option value={String(index + 1).padStart(2, "0")} key={month}>{month}</option>)}
                        </select>
                      </label>
                    </div>
                  )}
                </header>
                {historyBank && (
                  <div className="dh-active" role="status">
                    <span><i style={{ background: historyBanks.colourOf.get(historyBank) }} />Showing donations at <strong>{historyBank}</strong></span>
                    <button type="button" onClick={() => setHistoryBank("")}>Show every bank</button>
                  </div>
                )}
                <div className="dh-scroll">
                  {numberedHistory.length === 0 ? (
                    <div className="dh-empty" role="status">
                      <span className="dh-empty-icon" aria-hidden="true"><GiftIcon /></span>
                      <strong>No donations yet</strong>
                      <span>When a blood bank records a donation from you, it appears here with the date and the bank.</span>
                    </div>
                  ) : shownHistory.length === 0 ? (
                    <div className="dh-empty" role="status">
                      <span className="dh-empty-icon" aria-hidden="true"><CalendarFillIcon /></span>
                      <strong>No donations match</strong>
                      <span>Try another year or month, or show every donation.</span>
                      <button type="button" className="dh-clear" onClick={clearHistoryFilters}>Show every donation</button>
                    </div>
                  ) : historyGroups.map((group) => (
                    <section className="dh-year" key={group.year} aria-label={`${group.year}: ${describeYear(group)}`}>
                      <h3 className="dh-year-head"><span>{group.year}</span><small>{describeYear(group)}</small></h3>
                      <ol className="dh-list">
                        {group.donations.map((donation) => {
                          const tile = dateTile(donation.donationDate);
                          return (
                            <li className="dh-item" key={`${donation.number}-${donation.donationDate}`}>
                              <div className="dh-date" aria-hidden="true">
                                <span className="dh-date-month">{tile.month}</span>
                                <span className="dh-date-day">{tile.day}</span>
                              </div>
                              <div className="dh-item-main">
                                <div className="dh-item-bank">
                                  <i style={{ background: historyBanks.colourOf.get(donation.bloodBankName) }} aria-hidden="true" />
                                  <span>{donation.bloodBankName}</span>
                                </div>
                                <div className="dh-item-when">
                                  <time dateTime={donation.donationDate}>{tile.weekday}, {formatFullDate(donation.donationDate)}</time>
                                  <span className="dh-item-gap">{describeGap(donation.daysSincePrevious)}</span>
                                </div>
                              </div>
                              <div className="dh-item-tags">
                                <span className="dh-tag dh-tag--group" title="Blood group tested at this donation">{donation.bloodType}</span>
                                <span className="dh-tag">{donation.unitsDonated} unit{donation.unitsDonated === 1 ? "" : "s"}</span>
                                <span className="dh-num" title={`Donation number ${donation.number}`}>No. {donation.number}</span>
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    </section>
                  ))}
                </div>
              </section>

              <aside className="dh-side" aria-label="Your donations in summary">
                {/* ---- donations per year: one bar each, the count beside it ---- */}
                <section className="dh-panel dh-mini" aria-labelledby="dh-years-title">
                  <h2 id="dh-years-title" className="dh-mini-title"><span className="dh-mini-icon dh-mini-icon--navy" aria-hidden="true"><ChartIcon /></span>By year</h2>
                  {historyPerYear.length === 0 ? (
                    <p className="dh-mini-empty">Your yearly totals will appear here.</p>
                  ) : (
                    <ul className="dh-bars">
                      {historyPerYear.slice().reverse().map((row) => (
                        <li key={row.year} title={`${row.year}: ${row.count === 1 ? "1 donation" : `${row.count} donations`}, ${row.units === 1 ? "1 unit" : `${row.units} units`}`}>
                          <span className="dh-bar-label">{row.year}</span>
                          <span className="dh-bar-track"><span className="dh-bar-fill" style={{ width: `${(row.count / historyPerYearMax) * 100}%` }} /></span>
                          <span className="dh-bar-value">{row.count}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                {/* ---- the banks given at; choosing one shows only its donations ---- */}
                <section className="dh-panel dh-mini" aria-labelledby="dh-banks-title">
                  <h2 id="dh-banks-title" className="dh-mini-title"><span className="dh-mini-icon dh-mini-icon--wine" aria-hidden="true"><BankIcon /></span>Where you gave</h2>
                  {historyBanks.slices.length === 0 ? (
                    <p className="dh-mini-empty">The blood banks you give at will be listed here.</p>
                  ) : (
                    <ul className="dh-banks">
                      {historyBanks.slices.map((bank) => (
                        <li key={bank.name}>
                          <button type="button" aria-pressed={historyBank === bank.name}
                                  onClick={() => setHistoryBank(historyBank === bank.name ? "" : bank.name)}
                                  title={historyBank === bank.name ? "Show every bank" : `Show only donations at ${bank.name}`}>
                            <span className="dh-bank-row">
                              <i style={{ background: bank.colour }} aria-hidden="true" />
                              <span className="dh-bank-name">{bank.name}</span>
                              <span className="dh-bank-count">{bank.count} · {bank.pct}%</span>
                            </span>
                            <span className="dh-bank-track" aria-hidden="true"><span style={{ width: `${bank.pct}%`, background: bank.colour }} /></span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {historyBanks.slices.length > 1 && <p className="dh-mini-hint">Choose a bank to see only its donations.</p>}
                </section>
                {/* ---- three facts: where it began, how often, the busiest year ---- */}
                {historyFacts && (
                  <section className="dh-panel dh-mini" aria-labelledby="dh-facts-title">
                    <h2 id="dh-facts-title" className="dh-mini-title"><span className="dh-mini-icon dh-mini-icon--red" aria-hidden="true"><AwardIcon /></span>Highlights</h2>
                    <dl className="dh-facts">
                      <div><dt>First donation</dt><dd>{formatDay(historyFacts.firstDate)}</dd></div>
                      <div><dt>How often</dt><dd>{describeAverageGap(historyFacts.averageGapDays)}</dd></div>
                      <div><dt>Busiest year</dt><dd>{historyFacts.busiestYear} · {historyFacts.busiestCount === 1 ? "1 donation" : `${historyFacts.busiestCount} donations`}</dd></div>
                    </dl>
                  </section>
                )}
              </aside>
            </div>
          </div>
        )}

        {view === "settings" && <ProfileSettings onUserUpdated={onUserUpdated} />}

        {view === "dashboard" && loading && (
          <div className="dn-loading">
            <div className="dn-sub">Loading your dashboard…</div>
          </div>
        )}

        {view === "dashboard" && !loading && error && (
          <div className="dn-error">
            <div className="dn-error-msg">{error}</div>
            <button type="button" className="dn-retry" onClick={() => setReloadCount((count) => count + 1)}>
              Try again
            </button>
          </div>
        )}

        {view === "dashboard" && !loading && !error && profile && (
          <div className="dd-view">
            {/* ---- five summary cards, as on the Admin Dashboard, each with a small picture along its foot ---- */}
            <div className="dn-stats dd-stats">
              <Stat tone="red" icon={<DropletIcon />} figure={bloodGroupCard.figure} label="Blood Group"
                    note={profile.bloodType ? (bloodGroupTag(profile.bloodType) ?? "Confirmed by test") : "Tested when you give"}
                    figureClassName={profile.bloodType ? "" : "dd-stat-figure--text"} />
              {/* One segment per month of the last 12, lit where they gave. */}
              <Stat tone="navy" icon={<GiftIcon />} figure={profile.totalDonations.toLocaleString()} label="Donations"
                    note={profile.firstDonationDate ? `Since ${formatMonthYear(profile.firstDonationDate)}` : "No donations yet"}
                    foot={(
                      <div className="dd-meter" role="img" aria-label={describeTrend(trendSeries)}>
                        {trendSeries.map((month) => (
                          <i key={month.key} className={month.count > 0 ? "is-on" : ""}
                             title={`${month.label} ${month.year}: ${month.count === 1 ? "1 donation" : `${month.count} donations`}`} />
                        ))}
                      </div>
                    )} />
              {/* The five-donation certificate (Business Rule 40): amber on the way, green once earned; opens Certificate. */}
              <Stat tone={donationMilestone.earned ? "green" : "amber"} icon={<AwardFillIcon />} figure={milestone.figure}
                    label="Certificate" note={milestone.note}
                    onOpen={() => navigateToView("certificate")} openLabel="Open your certificate"
                    foot={(
                      <div className="dd-meter dd-meter--steps" role="img" aria-label={`${milestone.percent}% of the way to your certificate`}>
                        {milestoneSegments(donationMilestone).map((lit, index) => <i key={index} className={lit ? "is-on" : ""} />)}
                      </div>
                    )} />
              {/* About how much blood that is, and this year's units. */}
              <Stat tone="wine" icon={<BagIcon />} figure={profile.totalUnitsDonated.toLocaleString()} label="Units Given"
                    note={unitsCard.note}
                    foot={<span className="dd-stat-caption">{unitsCard.caption}</span>} />
              {/* The 90-day recovery filling up; full once they can give. */}
              <Stat tone={nextDonation.tone} icon={<CalendarFillIcon />} figure={nextDonation.figure} label="Next Donation"
                    note={nextDonation.note}
                    foot={(
                      <div className="dd-meter-bar" role="img"
                           aria-label={recovery.state === "recovering" ? `Recovery ${Math.round(recovery.progress * 100)}% complete` : "Recovery complete"}>
                        <span style={{ width: `${Math.round(recovery.progress * 100)}%` }} />
                      </div>
                    )} />
            </div>

            {/* ---- recovery and eligibility, with the next visit and appeals cards beside it ---- */}
            <section className="dd-overview" aria-label="Your recovery and next steps">
              <div className={`dd-recovery dd-recovery--${recovery.state}`}>
                <div className="dd-recovery-head">
                  <h2 className="dd-panel-title">Recovery &amp; Eligibility</h2>
                  <span className={`dd-pill dd-pill--${recovery.state === "recovering" ? "amber" : "green"}`}>
                    <i aria-hidden="true" />
                    {recovery.state === "recovering" ? `Recovering · day ${recovery.day} of 90` : "Eligible to donate"}
                  </span>
                </div>
                <div className="dd-recovery-body">
                  <RecoveryRing recovery={recovery} />
                  <div className="dd-recovery-copy">
                    <div className="dd-recovery-title">{recoveryText.title}</div>
                    <div className="dd-recovery-detail">{recoveryText.detail}</div>
                    {recovery.state === "first" ? (
                      <ol className="dd-steps" aria-label="How your first donation works">
                        <li><b>1</b>Book a visit</li>
                        <li><b>2</b>Your blood group is tested</li>
                        <li><b>3</b>You give one unit</li>
                      </ol>
                    ) : (
                      <RecoveryTimeline recovery={recovery} />
                    )}
                    <div className="dd-tip"><BulbIcon />{recoveryText.tip}</div>
                  </div>
                  {/* Eligible donors only, and only one open visit at a time (Business Rule 29); the server checks both. */}
                  {recovery.state !== "recovering" && (
                    <div className="dd-recovery-action">
                      {booking ? (
                        <span className="dd-booked"><CheckSmallIcon />Visit booked</span>
                      ) : (
                        <button type="button" className="dd-donate" onClick={() => setBookingFormOpen(true)}>
                          <DropletIcon />Donate
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <aside className="dd-side-cards" aria-label="Your next visit and appeals">
                {/* Next visit (Business Rule 29): the booking with Cancel, or Donate while eligible. */}
                <article className={`dd-side-card bl-summary bl-summary--navy${booking || isEligible ? " dd-side-card--action" : ""}`}
                         aria-labelledby="dd-card-visit">
                  <div className="dd-side-copy">
                    {/* While asking to cancel, the question takes the card's whole space; the heading stays for screen readers. */}
                    <div className={`dd-side-top${cancelStep.confirming && booking ? " is-hidden" : ""}`}>
                      {booking && <span className="dd-side-value">{formatDay(booking.bookingDate).slice(0, -5)}</span>}
                      <h3 id="dd-card-visit">Next Visit</h3>
                    </div>
                    {cancelStep.confirming && booking ? (
                      <div className="dd-side-confirm" role="alert" aria-label={describeCancelQuestion(booking)}>
                        <span>Cancel your {formatDay(booking.bookingDate).slice(0, -5)} visit?</span>
                        <div>
                          <button type="button" disabled={cancelStep.busy}
                                  onClick={() => setCancelStep({ confirming: false, busy: false, error: null })}>Keep it</button>
                          <button type="button" className="is-danger" disabled={cancelStep.busy} onClick={confirmCancelBooking}>
                            {cancelStep.busy ? "Cancelling…" : "Yes, cancel"}
                          </button>
                        </div>
                      </div>
                    ) : booking ? (
                      <>
                        <div className="dd-side-sub">{timeOfDayLabel(booking.timeOfDay)} · {booking.bloodBankName}</div>
                        {cancelStep.error && <div className="dd-side-error" role="alert">{cancelStep.error}</div>}
                        {canCancelBooking(booking) && (
                          <button type="button" className="dd-side-button"
                                  onClick={() => setCancelStep({ confirming: true, busy: false, error: null })}>
                            Cancel visit
                          </button>
                        )}
                      </>
                    ) : isEligible ? (
                      <>
                        <div className="dd-side-sub">No visit booked yet</div>
                        <button type="button" className="dd-side-button" onClick={() => setBookingFormOpen(true)}>Donate</button>
                      </>
                    ) : (
                      <div className="dd-side-sub">You can book from {formatDay(recovery.eligibleFrom)}</div>
                    )}
                  </div>
                  <div className="dd-side-icon" aria-hidden="true"><CalendarFillIcon /></div>
                </article>

                {/* Appeals from blood banks (Business Rules 1 and 25); the page holds the answers. */}
                <article className={`dd-side-card dd-side-card--link bl-summary bl-summary--${appeals.unanswered > 0 ? "red" : "green"}`}
                         aria-labelledby="dd-card-appeals">
                  <div className="dd-side-copy">
                    <div className="dd-side-top">
                      <span className="dd-side-value">{appeals.unanswered}</span>
                      <h3 id="dd-card-appeals">{appeals.unanswered === 1 ? "Appeal Waiting" : "Appeals Waiting"}</h3>
                    </div>
                    <div className="dd-side-sub">
                      {newestAppeal
                        ? `Latest: ${newestAppeal.bloodType ?? "Blood"} · ${newestAppeal.bloodBankName ?? "a blood bank"} · ${formatAppealTime(newestAppeal.createdAt)}`
                        : "None so far"}
                    </div>
                  </div>
                  <div className="dd-side-icon" aria-hidden="true"><MegaphoneIcon /></div>
                  <button type="button" className="dd-side-link" aria-label="Open Donation Appeals" onClick={() => navigateToView("appeals")} />
                  <span className="dd-side-chevron" aria-hidden="true">›</span>
                </article>
              </aside>
            </section>

            {/* ---- four charts, two by two, each in a ChartPanel ---- */}
            <div className="dd-charts">
              <ChartPanel id="dd-chart-trend" tone="red" icon={<ChartIcon />} title="Donation Trend"
                          subtitle="Donations per month, last 12 months"
                          aside={trendTotal > 0 && trendBands.length > 0 && (
                            <span className="dd-chip"><i className="dd-key dd-key--recovery" aria-hidden="true" />Recovery period</span>
                          )}>
                {trendTotal > 0 ? (
                  <DonationTrendChart series={trendSeries} bands={trendBands} label={describeTrend(trendSeries)} />
                ) : (
                  <ChartEmpty icon={<ChartIcon />} title="No donations in the last 12 months"
                              text={history.length ? "Your earlier donations are on Donation History." : "Each donation you give will appear here, month by month."}
                              action={history.length ? <button type="button" className="dd-empty-action" onClick={() => navigateToView("history")}>View history</button> : null} />
                )}
              </ChartPanel>

              {/* The card takes the colour of the level it shows: green, amber or red (navy before a group is known). */}
              <ChartPanel id="dd-chart-need" tone={gauge.state === "ready" ? { critical: "red", low: "amber", healthy: "green" }[gauge.level] : "navy"}
                          icon={<DropletOutlineIcon />}
                          title={gauge.state === "ready" ? `${gauge.bloodType} Across Makeni` : "Your Blood Group in Makeni"}
                          subtitle="Usable units held by Makeni's blood banks"
                          aside={gauge.state === "ready" && !groupNeedError && (
                            <span className="dd-chip dd-chip--live" title="Read again every 30 seconds"><i className="dd-live-dot" aria-hidden="true" />Live</span>
                          )}>
                {groupNeedError ? (
                  <ChartEmpty icon={<DropletOutlineIcon />} title="Couldn't load city stock" text={groupNeedError}
                              action={<button type="button" className="dd-empty-action" onClick={refreshGroupNeed}>Try again</button>} />
                ) : !groupNeed ? (
                  <div className="dd-chart-loading" aria-label="Loading city stock"><span /></div>
                ) : gauge.state === "unknown" ? (
                  <ChartEmpty icon={<DropletOutlineIcon />} title="Blood group not recorded yet"
                              text="A blood bank tests it at your first donation. Then you'll see how much of your group Makeni holds." />
                ) : (
                  <div className="dd-gauge-row">
                    <GroupNeedGauge gauge={gauge} />
                    <div className="dd-gauge-copy">
                      <span className={`dd-level dd-level--${gauge.level}`}>{gauge.label}</span>
                      <div className="dd-gauge-headline">{gauge.headline}</div>
                      <div className="dd-gauge-scale" aria-hidden="true">
                        <span><i className="dd-key dd-key--critical" />Critical &lt;{gauge.criticalBelow}</span>
                        <span><i className="dd-key dd-key--low" />Low &lt;{gauge.lowBelow}</span>
                        <span><i className="dd-key dd-key--healthy" />Healthy</span>
                      </div>
                    </div>
                  </div>
                )}
              </ChartPanel>

              <ChartPanel id="dd-chart-banks" tone="navy" icon={<BankIcon />} title="Where You Gave"
                          subtitle="Your donations by blood bank"
                          aside={<PanelLink onClick={() => navigateToView("history")}>View history</PanelLink>}>
                {shares.total > 0 ? (
                  <div className="dd-donut-row">
                    <BankDonut shares={shares} />
                    <div className="dd-legend">
                      {shares.slices.map((slice) => (
                        <div key={slice.name}>
                          <i style={{ background: slice.colour }} aria-hidden="true" />
                          <span className="dd-legend-name">{slice.name}</span>
                          <em>{slice.count} · {slice.pct}%</em>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <ChartEmpty icon={<BankIcon />} title="No donations yet"
                              text="The blood banks you give at will be shown here." />
                )}
              </ChartPanel>

              <ChartPanel id="dd-chart-appeals" tone="wine" icon={<MegaphoneOutlineIcon />} title="Your Answers to Appeals"
                          subtitle="How you answered blood banks' appeals"
                          aside={<PanelLink onClick={() => navigateToView("appeals")}>View appeals</PanelLink>}>
                {appeals.received > 0 ? (
                  <AppealAnswersChart columns={appealColumns(appeals)} />
                ) : (
                  <ChartEmpty icon={<MegaphoneOutlineIcon />} title="No appeals yet"
                              text={profile.bloodType
                                ? `When a blood bank is short of ${profile.bloodType} and you can donate, its appeal arrives here.`
                                : "Once your blood group is recorded, blood banks short of it can appeal to you."} />
                )}
              </ChartPanel>
            </div>
          </div>
        )}
      </main>

      {bookingFormOpen && (
        <BookingDialog
          onClose={() => setBookingFormOpen(false)}
          onBooked={(created) => { setBooking(created); setBookingFormOpen(false); }}
          onRefused={refreshProfileAndBooking}
        />
      )}
    </div>
  );
}

/**
 * "Book a Donation" (Business Rule 29): blood bank, date (today to today + 30, UTC), morning or afternoon, then a
 * confirmation step. Checks in lib/donationBooking.js; a 409 re-reads the profile and booking behind it.
 */
function BookingDialog({ onClose, onBooked, onRefused }) {
  const [banks, setBanks] = useState(null);
  const [banksError, setBanksError] = useState(null);
  const [form, setForm] = useState({ bloodBankId: "", bookingDate: "", timeOfDay: "" });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [range] = useState(() => bookingDateRange());

  useEffect(() => {
    getBloodBanks().then(setBanks).catch((err) => setBanksError(err.message));
  }, []);

  const bankName = banks?.find((bank) => bank.id === form.bloodBankId)?.name ?? "";

  function update(changes) {
    setForm((current) => ({ ...current, ...changes }));
  }

  function handleContinue(event) {
    event.preventDefault();
    const problems = bookingFormProblems(form);
    setFieldErrors(problems);
    setError(null);
    if (Object.keys(problems).length === 0) setConfirming(true);
  }

  async function handleConfirm() {
    setSaving(true);
    setError(null);
    try {
      onBooked(await createBooking(form));
    } catch (err) {
      setError(err.message);
      setFieldErrors(err.fieldErrors ?? {});
      setConfirming(false);
      setSaving(false);
      if (err.status === 409) onRefused();
    }
  }

  return (
    <div className="dn-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="dn-modal" onSubmit={handleContinue} noValidate>
        <div className="dn-modal-title">Donate</div>
        <div className="dn-modal-sub">Choose a blood bank, a day within the next 30 days, and morning or afternoon.</div>

        {error && <div className="dn-modal-alert" role="alert">{error}</div>}
        {banksError && <div className="dn-modal-alert" role="alert">{banksError}</div>}

        <div className="dn-field">
          <label htmlFor="booking-bank">Blood bank</label>
          <select id="booking-bank" value={form.bloodBankId} disabled={confirming || !banks}
                  onChange={(e) => update({ bloodBankId: e.target.value })}>
            <option value="">{banks ? "Select a blood bank…" : "Loading blood banks…"}</option>
            {(banks ?? []).map((bank) => <option key={bank.id} value={bank.id}>{bank.name}</option>)}
          </select>
          {fieldErrors.bloodBankId && <span className="dn-field-err">{fieldErrors.bloodBankId}</span>}
        </div>

        <div className="dn-field">
          <label htmlFor="booking-date">Date</label>
          <input id="booking-date" type="date" min={range.min} max={range.max} value={form.bookingDate}
                 disabled={confirming} onChange={(e) => update({ bookingDate: e.target.value })} />
          {fieldErrors.bookingDate && <span className="dn-field-err">{fieldErrors.bookingDate}</span>}
        </div>

        <fieldset className="dn-field dn-field--choice" disabled={confirming}>
          <legend>Time of day</legend>
          {["MORNING", "AFTERNOON"].map((value) => (
            <label key={value} className="dn-choice">
              <input type="radio" name="booking-time" value={value} checked={form.timeOfDay === value}
                     onChange={() => update({ timeOfDay: value })} />
              {value === "MORNING" ? "Morning" : "Afternoon"}
            </label>
          ))}
          {fieldErrors.timeOfDay && <span className="dn-field-err">{fieldErrors.timeOfDay}</span>}
        </fieldset>

        {confirming ? (
          <div className="dn-modal-confirm" role="alert">
            <strong>{describeBookingQuestion(bankName, form.bookingDate, form.timeOfDay)}</strong>
            <div className="dn-modal-actions">
              <button type="button" className="dn-modal-secondary" onClick={() => setConfirming(false)}>Go back</button>
              <button type="button" className="dn-modal-primary" disabled={saving} onClick={handleConfirm}>
                {saving ? "Booking…" : "Donate"}
              </button>
            </div>
          </div>
        ) : (
          <div className="dn-modal-actions">
            <button type="button" className="dn-modal-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="dn-modal-primary">Continue</button>
          </div>
        )}
      </form>
    </div>
  );
}

/* ================= PIECES ================= */
/**
 * The one blood-group fact worth a badge: O- is the universal donor, AB+ the universal recipient.
 */
function bloodGroupTag(bloodType) {
  if (bloodType === "O-") return "Universal Donor";
  if (bloodType === "AB+") return "Universal Recipient";
  return null;
}

/**
 * A summary card, as on the Admin Dashboard: figure, label and note on the card's own colour, the icon on the right.
 * With onOpen the whole card is a button (a chevron in its corner says so), as the Milestone card opens Certificate.
 * With foot, a small picture runs along the card's bottom edge, under the words and the icon (the dashboard's cards).
 */
function Stat({ tone, icon, figure, label, note, figureClassName = "", onOpen, openLabel, foot }) {
  return (
    <div className={`dn-stat bl-summary bl-summary--${tone}${onOpen ? " dd-stat--link" : ""}${foot ? " dd-stat--foot" : ""}`}>
      <div className="dn-stat-copy">
        <div className={`dn-stat-figure ${figureClassName}`.trim()}>{figure}</div>
        <div className="dn-stat-label">{label}</div>
        <div className="dn-stat-note">{note}</div>
      </div>
      <div className={`dn-stat-icon dn-i-${tone}`}>{icon}</div>
      {foot && <div className="dd-stat-foot">{foot}</div>}
      {onOpen && (
        <>
          <button type="button" className="dd-side-link" aria-label={openLabel} onClick={onOpen} />
          <span className="dd-side-chevron" aria-hidden="true">›</span>
        </>
      )}
    </div>
  );
}

/**
 * One of the dashboard's four chart cards: a tinted icon tile, the title with a one-line explanation under it, an
 * optional chip or link on the right, then the chart. The tone (red, green, amber, navy, wine) colours the icon, the
 * small accent on the top edge and the soft wash in the corner.
 */
function ChartPanel({ id, tone, icon, title, subtitle, aside, children }) {
  return (
    <section className={`dd-panel dd-panel--${tone}`} aria-labelledby={id}>
      <header className="dd-panel-head">
        <span className="dd-panel-icon" aria-hidden="true">{icon}</span>
        <div className="dd-panel-heading">
          <h2 className="dd-panel-title" id={id}>{title}</h2>
          {subtitle && <p className="dd-panel-sub">{subtitle}</p>}
        </div>
        {aside && <div className="dd-panel-aside">{aside}</div>}
      </header>
      <div className="dd-chart-wrap">{children}</div>
    </section>
  );
}

/** A chart card's link to its page ("View history ›"), drawn as a small pill. */
function PanelLink({ onClick, children }) {
  return (
    <button type="button" className="dd-panel-link" onClick={onClick}>
      {children}<span aria-hidden="true">›</span>
    </button>
  );
}

/**
 * The recovery panel's timeline: last donation on the left, the day recovery ends on the right, and today's marker
 * between them while recovering (or on the right once recovery is over).
 */
function RecoveryTimeline({ recovery }) {
  const recovering = recovery.state === "recovering";
  const todayAt = recovering ? Math.min(100, Math.max(0, recovery.progress * 100)) : 100;
  return (
    <div className={`dd-timeline${recovering ? "" : " is-done"}`}>
      <div className="dd-timeline-track" aria-hidden="true">
        <i style={{ width: `${todayAt}%` }} />
        <b style={{ left: `${todayAt}%` }} />
      </div>
      <div className="dd-timeline-labels">
        <span><small>Last donation</small>{formatDay(recovery.lastDonationDate)}</span>
        {recovering && <span className="is-today"><small>Today</small>Day {recovery.day}</span>}
        <span className="is-end">
          <small>{recovering ? "Eligible from" : "Eligible since"}</small>{formatDay(recovery.eligibleFrom)}
        </span>
      </div>
    </div>
  );
}

/* ================= ICONS ================= */
function GridIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>); }
function ClockIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>); }
function DropletOutlineIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M12 2S5 10 5 14.5a7 7 0 0 0 14 0C19 10 12 2 12 2z"/></svg>); }
function HeartIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M20.8 6.6a5 5 0 0 0-7.1 0L12 8.3l-1.7-1.7a5 5 0 0 0-7.1 7.1l8.8 8.8 8.8-8.8a5 5 0 0 0 0-7.1z"/></svg>); }
function AwardIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><circle cx="12" cy="9" r="6"/><path d="M8.2 14.3 7 22l5-2.6L17 22l-1.2-7.7"/></svg>); }
function GearIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><circle cx="12" cy="12" r="3.4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/></svg>); }
function LogoutIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>); }
function CalendarIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>); }
function DropletIcon() { return (<svg viewBox="0 0 24 24" fill="#FFF"><path d="M12 2S5 10 5 14.5a7 7 0 0 0 14 0C19 10 12 2 12 2z"/></svg>); }
function GiftIcon() { return (<svg viewBox="0 0 24 24" {...ICON_W}><rect x="3" y="9" width="18" height="12" rx="2"/><path d="M3 13h18M12 9v12M12 9S9.5 3 7 5.5 12 9 12 9zM12 9s2.5-6 5-3.5S12 9 12 9z"/></svg>); }

function CalendarFillIcon() { return (<svg viewBox="0 0 24 24" {...ICON_W}><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>); }
function BagIcon() { return (<svg viewBox="0 0 24 24" {...ICON_W}><path d="M7 3h10v4a5 5 0 0 1 2 4v7a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-7a5 5 0 0 1 2-4z"/><path d="M7 7h10M12 11v6M9 14h6"/></svg>); }
function BulbIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>); }
function CheckSmallIcon() { return (<svg viewBox="0 0 24 24" {...ICON} strokeWidth="2.6" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>); }
function MegaphoneIcon() { return (<svg viewBox="0 0 24 24" {...ICON_W}><path d="M3 11v2a1 1 0 0 0 1 1h3l6 4V6L7 10H4a1 1 0 0 0-1 1z"/><path d="M17 9a4 4 0 0 1 0 6M7 14l1 6h3l-1-5"/></svg>); }
function MegaphoneOutlineIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M3 11v2a1 1 0 0 0 1 1h3l6 4V6L7 10H4a1 1 0 0 0-1 1z"/><path d="M17 9a4 4 0 0 1 0 6M7 14l1 6h3l-1-5"/></svg>); }
function ChartIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>); }
function BankIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M3 21h18M4 21V9l8-5 8 5v12M9 21v-6h6v6"/></svg>); }
function AwardFillIcon() { return (<svg viewBox="0 0 24 24" {...ICON_W} strokeWidth="1.9"><circle cx="12" cy="9" r="6"/><path d="M8.2 14.3 7 22l5-2.6L17 22l-1.2-7.7"/></svg>); }
