import React, { useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { getMyDonorProfile, getMyDonationHistory } from "../api/donors.js";
import { respondToDonationAppeal } from "../api/appeals.js";
import { getMyDonationAppeals, getUnreadDonationAppealCount } from "../api/notifications.js";
import { getBloodBanks } from "../api/bloodBanks.js";
import { cancelMyBooking, createBooking, getMyBooking } from "../api/bookings.js";
import MobileMenuToggle from "../components/MobileMenuToggle.jsx";
import NotificationBell from "../components/NotificationBell.jsx";
import ProfileSettings from "../components/ProfileSettings.jsx";
import { useNotifications } from "../realtime/useNotifications.js";
import { describeDonorPortalBloodGroup } from "../lib/bloodGroup.js";
import { getDonationMilestone } from "../lib/donorCertificate.js";
import { DEVELOPMENT_DONATION_HISTORY_PREVIEW } from "../lib/donorHistoryPreview.js";
import { mergeDonationAppeals, sortDonationAppeals } from "../lib/donationAppeals.js";
import {
  bookingDateRange, bookingFormProblems, canCancelBooking, describeBookingQuestion, describeBookingWhen,
  describeCancelQuestion,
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

/** "12 May 2026" — used for the eligibility banner and Certificate panel. */
function formatFullDate(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate || "")) return "Date unavailable";
  const d = parseIsoDate(isoDate);
  if (Number.isNaN(d.getTime())) return "Date unavailable";
  return `${d.getDate()} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
}

/** "12 May" — compact form for the Last Donation stat card. */
function formatShortDate(isoDate) {
  const d = parseIsoDate(isoDate);
  return `${d.getDate()} ${MONTH_NAMES[d.getMonth()]}`;
}

/** "February 2025" — for "Since {month year}" framing. */
function formatMonthYear(isoDate) {
  const d = parseIsoDate(isoDate);
  return `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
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

/** "RB" from "Rahim Barrie" — first letter of up to the first two words. */
function initials(fullName) {
  return fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * The one blood-group fact worth a badge: O- is the universal donor, AB+ the universal recipient.
 */
function bloodGroupTag(bloodType) {
  if (bloodType === "O-") return "Universal Donor";
  if (bloodType === "AB+") return "Universal Recipient";
  return null;
}

export default function DonorPortal({ user, onSignOut, onUserUpdated }) {
  // The selected donor view; settings uses shared Profile Settings (Business Rule 16).
  const [view, setView] = useState("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  function navigateToView(nextView) {
    if (nextView === view) return;

    const prefersReducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    if (typeof document.startViewTransition === "function" && !prefersReducedMotion) {
      const transition = document.startViewTransition(() => {
        flushSync(() => setView(nextView));
      });
      transition.finished.catch(() => {});
      return;
    }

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
  const { notifications, unreadCount, connected, markAllRead, updateNotification } = useNotifications({
    onNotification: (notification) => {
      if (notification.type === "DONATION_APPEAL") refreshUnreadAppealCount();
    },
    onPoll: refreshUnreadAppealCount,
  });
  const [acceptingAppealId, setAcceptingAppealId] = useState(null);
  const [appealFeedback, setAppealFeedback] = useState({});
  const [appealReasons, setAppealReasons] = useState({});
  const [appealChoices, setAppealChoices] = useState({});
  const [donationAppeals, setDonationAppeals] = useState([]);
  const [appealsLoading, setAppealsLoading] = useState(false);
  const [appealsError, setAppealsError] = useState(null);
  const [appealsReloadCount, setAppealsReloadCount] = useState(0);

  // The dashboard keeps a compact preview; the dedicated view loads the complete donor-scoped inbox.
  const dashboardAppeals = notifications.filter((item) => item.type === "DONATION_APPEAL").slice(0, 4);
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
    if (view !== "appeals") return undefined;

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

  const lastDonation = history[0] ?? null;
  const bloodGroupCard = describeDonorPortalBloodGroup(profile?.bloodType);
  // The panel's CSS clips overflow rather than scrolling it, so it is capped here at
  // the same five rows the mockup's fixture happened to have.
  const usesDonationPreview = import.meta.env.DEV && history.length === 0;
  const donationHistoryForDisplay = usesDonationPreview ? DEVELOPMENT_DONATION_HISTORY_PREVIEW : history;
  const sortedHistory = [...donationHistoryForDisplay].sort((a, b) => (b.donationDate || "").localeCompare(a.donationDate || ""));
  const visibleHistory = sortedHistory.slice(0, 5);
  const [historyMonth, setHistoryMonth] = useState("");
  const [historyYear, setHistoryYear] = useState("");
  const filteredHistory = sortedHistory.filter((item) => {
    const [year, month] = (item.donationDate || "").split("-");
    return (!historyYear || year === historyYear) && (!historyMonth || month === historyMonth);
  });
  const historyYears = [...new Set(sortedHistory.map((item) => item.donationDate?.slice(0, 4)).filter(Boolean))].sort().reverse();
  const donationTrends = (() => {
    const buckets = new Map();
    sortedHistory.forEach(({ donationDate }) => {
      const key = /^\d{4}-\d{2}-\d{2}$/.test(donationDate || "") ? donationDate.slice(0, 7) : null;
      if (key) buckets.set(key, (buckets.get(key) || 0) + 1);
    });
    return [...buckets.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-8);
  })();
  const donationMilestone = getDonationMilestone(history);
  const historyViewError = historyError || profileError;

  return (
    <div className={`dn-root${mobileMenuOpen ? " is-menu-open" : ""}`}>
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
        .dn-avatar {
          width: clamp(28px, 4.2vh, 38px); height: clamp(28px, 4.2vh, 38px);
          border-radius: 50%; background: var(--navy);
          display: grid; place-items: center; color: #FFF;
          font-weight: 700; font-size: clamp(12px, 1.5vh, 13px);
          border: 2px solid #FFF; box-shadow: var(--shadow);
        }

        /* ===== STAT CARDS ===== */
        .dn-stats { flex: 0 0 auto; display: grid; grid-template-columns: repeat(4, 1fr); gap: clamp(9px, 1.1vw, 18px); }
        .dn-stat {
          background: var(--card-bg); border-radius: var(--radius); box-shadow: var(--shadow);
          padding: clamp(9px, 1.5vh, 16px) clamp(11px, 1.1vw, 18px);
          display: flex; align-items: center; justify-content: space-between; gap: 10px;
        }
        .dn-stat-figure { font-size: clamp(22px, 2.3vw, 30px); font-weight: 800; line-height: 1.05; letter-spacing: -.02em; }
        .dn-stat-label { font-size: clamp(13px, 1vw, 15px); font-weight: 700; margin-top: 1px; }
        .dn-stat-note { font-size: 12px; color: var(--ink-muted); margin-top: 2px; }
        .dn-history-summary {
          flex: 0 0 auto; display: grid;
          grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
          gap: clamp(9px, 1.1vw, 18px); width: 100%; max-width: 760px;
        }
        .dn-group-notice {
          flex: 0 0 auto; font-size: clamp(12px, 1.45vh, 13px); font-weight: 600; line-height: 1.45;
          color: #8A5510; background: #FBF1E3; border-left: 3px solid var(--amber); border-radius: 6px;
          padding: clamp(7px, 1.1vh, 10px) clamp(10px, 1vw, 14px);
        }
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
        .dn-tag {
          display: inline-block; margin-top: 4px;
          font-size: 12px; font-weight: 700;
          padding: 2px 8px; border-radius: 20px;
          background: #FBE9EC; color: var(--red);
        }

        /* ===== ELIGIBILITY BANNER ===== */
        .dn-elig {
          flex: 0 0 auto;
          background: var(--green); color: #FFF;
          border-radius: var(--radius); box-shadow: var(--shadow);
          padding: clamp(9px, 1.5vh, 15px) clamp(12px, 1.2vw, 20px);
          display: flex; align-items: center; gap: clamp(10px, 1vw, 15px);
        }
        .dn-elig { background: transparent; color: var(--green); border: 1px solid rgba(30,127,69,.25); }
        /* Additive variant, same tokens as the rest of the design system (CLAUDE.md:
           amber = low/pending) — used only while a real donor is inside the 90-day
           window, which the static mockup never had to represent. */
        .dn-elig--ineligible { background: var(--amber); color: #FFF; border-color: transparent; }
        .dn-elig svg { width: clamp(20px, 3vh, 27px); height: clamp(20px, 3vh, 27px); flex: 0 0 auto; }
        .dn-elig-main { font-size: clamp(12px, 1.85vh, 16px); font-weight: 700; }
        .dn-elig-sub { font-size: clamp(12px, 1.35vh, 12px); opacity: .9; margin-top: 1px; }
        .dn-elig-btn {
          margin-left: auto; flex: 0 0 auto;
          background: #FFF; color: var(--green);
          border: none; border-radius: 7px; cursor: pointer;
          font-family: inherit; font-weight: 700;
          font-size: clamp(12px, 1.5vh, 13px);
          padding: clamp(7px, 1.15vh, 11px) clamp(12px, 1.2vw, 20px);
        }

        /* ===== DONATION VISIT (Business Rule 29) ===== */
        .dn-booking {
          flex: 0 0 auto; background: var(--card-bg); border-radius: var(--radius); box-shadow: var(--shadow);
          border-left: 4px solid var(--navy);
          padding: clamp(8px, 1.3vh, 13px) clamp(12px, 1.2vw, 20px);
          display: flex; align-items: center; flex-wrap: wrap; gap: clamp(10px, 1vw, 15px);
        }
        .dn-booking-icon {
          flex: 0 0 auto; width: clamp(28px, 4.2vh, 38px); height: clamp(28px, 4.2vh, 38px);
          border-radius: 50%; background: var(--navy); color: #FFF; display: grid; place-items: center;
        }
        .dn-booking-icon svg { width: 55%; height: 55%; }
        .dn-booking-body { flex: 1 1 200px; min-width: 0; }
        .dn-booking-main { font-size: clamp(12px, 1.7vh, 15px); font-weight: 700; }
        .dn-booking-sub { font-size: clamp(12px, 1.35vh, 12px); color: var(--ink-muted); margin-top: 1px; }
        .dn-booking-err { font-size: 12px; color: var(--red); font-weight: 600; margin-top: 2px; }
        .dn-booking-confirm {
          display: flex; align-items: center; flex-wrap: wrap; gap: 8px;
          font-size: clamp(12px, 1.45vh, 12.5px); font-weight: 600; color: #8A5510;
        }
        .dn-booking-cancel, .dn-booking-keep {
          flex: 0 0 auto; border-radius: 6px; cursor: pointer; font-family: inherit; font-weight: 700;
          font-size: clamp(12px, 1.35vh, 12px); padding: clamp(5px, .85vh, 8px) clamp(10px, .9vw, 14px);
        }
        .dn-booking-cancel { background: transparent; color: var(--red); border: 1.5px solid rgba(200,16,46,.4); }
        .dn-booking-cancel:hover { background: #FBE9EC; }
        .dn-booking-keep { background: var(--navy); color: #FFF; border: 1.5px solid var(--navy); }
        .dn-booking-cancel:disabled, .dn-booking-keep:disabled { opacity: .6; cursor: progress; }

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
        .dn-panels { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: 1fr 1fr; gap: clamp(9px, 1.1vw, 18px); }
        .dn-col { min-height: 0; display: flex; flex-direction: column; gap: clamp(9px, 1.1vh, 16px); }
        .dn-panel {
          background: var(--card-bg); border-radius: var(--radius); box-shadow: var(--shadow);
          padding: clamp(11px, 1.7vh, 18px) clamp(12px, 1.2vw, 20px);
          display: flex; flex-direction: column; min-height: 0;
        }
        .dn-panel-head { flex: 0 0 auto; display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-bottom: clamp(7px, 1.2vh, 13px); }
        .dn-panel-title { font-size: clamp(15px, 1.2vw, 17px); font-weight: 700; letter-spacing: -.01em; }
        .dn-panel-link { font-size: 13px; font-weight: 600; color: var(--red); cursor: pointer; }

        .dn-history-panel { flex: 1 1 0; min-height: 0; min-width: 0; width: 100%; overflow-x: hidden; overflow-y: auto; }
        .dn-history-layout { display: grid; grid-template-columns: minmax(0, 1fr); grid-template-areas: "filters" "records"; align-items: start; gap: 14px; min-width: 0; width: 100%; }
        .dn-history-records { grid-area: records; min-width: 0; width: 100%; }
        .dn-history-table-wrap { width: 100%; max-width: 100%; overflow-x: auto; overscroll-behavior-x: contain; }
        .dn-history-table { width: 100%; min-width: 520px; table-layout: fixed; border-collapse: collapse; text-align: left; }
        .dn-history-table th:nth-child(1), .dn-history-table td:nth-child(1) { width: 27%; }
        .dn-history-table th:nth-child(2), .dn-history-table td:nth-child(2) { width: 18%; }
        .dn-history-table th:nth-child(3), .dn-history-table td:nth-child(3) { width: 20%; }
        .dn-history-table th:nth-child(4), .dn-history-table td:nth-child(4) { width: 35%; }
        .dn-history-table th {
          color: var(--ink-muted); font-size: 12px; font-weight: 700; padding: 10px;
          border-bottom: 1px solid var(--line); white-space: nowrap;
        }
        .dn-history-table td { font-size: 13px; padding: 12px 10px; border-bottom: 1px solid var(--line); }
        .dn-history-table tbody tr:last-child td { border-bottom: 0; }
        .dn-history-mobile-list { display: none; }
        .dn-history-empty { color: var(--ink-muted); padding: clamp(20px, 4vh, 40px) 12px; text-align: center; }
        .dn-history-mobile-row { border: 1px solid var(--line); border-radius: 8px; padding: 12px; }
        .dn-history-mobile-date { display: block; font-size: 14px; font-weight: 700; margin-bottom: 10px; }
        .dn-history-mobile-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin: 0; }
        .dn-history-mobile-fields dt { color: var(--ink-muted); font-size: 11px; font-weight: 600; }
        .dn-history-mobile-fields dd { font-size: 13px; font-weight: 600; margin: 2px 0 0; overflow-wrap: anywhere; }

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
        .dn-appeal-reason:focus-visible, .dn-filter:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }
        .dn-appeal-action--decline { background: #FFF; color: var(--red); border: 1px solid rgba(200,16,46,.45); }
        .dn-appeal-action--decline:hover { background: #FBE9EC; }
        .dn-history-filters { grid-area: filters; display: flex; flex-direction: row; align-items: center; justify-content: flex-end; gap: 8px; min-width: 0; padding: 4px 0 0; }
        .dn-history-filters .dn-filter { flex: 0 1 145px; }
        .dn-history-filters .dn-filter-clear { flex: 0 0 auto; }
        .dn-filter { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #3D3D3D; }
        .dn-filter-label { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
        .dn-filter select { width: 100%; min-width: 0; padding: 8px 10px; border: 1px solid var(--line); border-radius: 7px; background: #FFF; font: inherit; color: var(--ink); }
        .dn-filter-clear { min-height: 38px; white-space: nowrap; padding: 8px 12px; border: 1px solid var(--line); border-radius: 7px; color: var(--navy); background: #FFF; font: inherit; font-weight: 700; cursor: pointer; }
        .dn-preview-note { margin: 0 0 10px; border-left: 3px solid var(--amber); border-radius: 5px; background: #FBF1E3; color: #80510B; padding: 8px 10px; font-size: 11px; line-height: 1.4; }
        .dn-chart { margin: 0 0 12px; padding: 12px; border: 1px solid var(--line); border-radius: 8px; background: #FBFBFC; }
        .dn-chart-title { font-size: 14px; font-weight: 800; margin-bottom: 8px; }
        .dn-chart-bars { min-height: 100px; display: flex; align-items: end; gap: 12px; overflow-x: auto; padding: 8px 2px 0; }
        .dn-chart-bar { min-width: 40px; flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: end; gap: 5px; height: 88px; }
        .dn-chart-bar i { display: block; width: min(30px, 80%); min-height: 3px; border-radius: 5px 5px 0 0; background: var(--green); }
        .dn-chart-bar b { font-size: 11px; color: var(--navy); }
        .dn-chart-bar span { font-size: 10px; color: var(--ink-muted); white-space: nowrap; }
        .dn-cert-badges { display: flex; flex-wrap: wrap; gap: 10px; width: 100%; max-width: 860px; }
        .dn-cert-badge { flex: 1 1 180px; padding: 13px; border: 1px solid var(--line); border-radius: 9px; background: #FFF; }
        .dn-cert-badge strong { display: block; color: var(--navy); font-size: 14px; }
        .dn-cert-badge span { display: block; color: var(--ink-muted); font-size: 12px; margin-top: 4px; }

        .dn-list { flex: 1 1 auto; min-height: 0; overflow: hidden; display: flex; flex-direction: column; gap: clamp(4px, .8vh, 9px); }
        .dn-item {
          display: flex; align-items: center; gap: clamp(8px, .8vw, 12px);
          padding: clamp(5px, 1vh, 10px) clamp(7px, .7vw, 11px);
          border: 1px solid var(--line); border-radius: 8px;
        }
        .dn-item-badge {
          flex: 0 0 auto;
          width: clamp(28px, 4.2vh, 38px); height: clamp(28px, 4.2vh, 38px);
          border-radius: 50%; display: grid; place-items: center;
          font-weight: 800; font-size: clamp(12px, 1.4vh, 12.5px); letter-spacing: -.02em;
          background: #FBE9EC; color: var(--red);
        }
        .dn-item-badge--navy { background: #E8EDF3; color: var(--navy); }
        .dn-item-body { flex: 1 1 auto; min-width: 0; }
        .dn-item-main { font-size: clamp(12px, 1.55vh, 13.5px); font-weight: 700; }
        .dn-item-sub { font-size: 12px; color: var(--ink-muted); margin-top: 1px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .dn-pill { flex: 0 0 auto; font-size: 12px; font-weight: 700; padding: 4px clamp(7px, .7vw, 11px); border-radius: 20px; color: #FFF; }
        .dn-p-urgent { background: var(--red); }
        .dn-p-planned { background: var(--green); }
        .dn-help {
          flex: 0 0 auto; margin-left: 6px;
          background: var(--red); color: #FFF; border: none; border-radius: 6px;
          cursor: pointer; font-family: inherit; font-weight: 700;
          font-size: 12px;
          padding: clamp(5px, .85vh, 8px) clamp(8px, .8vw, 13px);
        }
        .dn-help:hover { background: var(--red-dark); }

        /* ===== CERTIFICATE ===== */
        .dn-cert {
          flex: 0 0 auto;
          background: var(--navy); color: #FFF;
          border-radius: var(--radius); box-shadow: var(--shadow);
          padding: clamp(11px, 1.7vh, 18px) clamp(12px, 1.2vw, 20px);
          display: flex; align-items: center; gap: clamp(10px, 1vw, 15px);
        }
        .dn-cert-icon {
          flex: 0 0 auto;
          width: clamp(32px, 4.8vh, 46px); height: clamp(32px, 4.8vh, 46px);
          border-radius: 10px; background: rgba(255,255,255,.12);
          display: grid; place-items: center;
        }
        .dn-cert-icon svg { width: 55%; height: 55%; }
        .dn-cert-main { font-size: clamp(12px, 1.7vh, 15px); font-weight: 700; }
        .dn-cert-sub { font-size: 12px; color: rgba(255,255,255,.72); margin-top: 2px; }
        .dn-cert-btn {
          margin-left: auto; flex: 0 0 auto;
          background: var(--red); color: #FFF; border: none; border-radius: 7px; cursor: pointer;
          font-family: inherit; font-weight: 700;
          font-size: clamp(12px, 1.42vh, 12.5px);
          padding: clamp(7px, 1.1vh, 11px) clamp(11px, 1.1vw, 17px);
        }
        .dn-cert-btn:hover { background: var(--red-dark); }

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
          .dn-panels { grid-template-columns: minmax(0, 1fr); flex: 0 0 auto; }
          .dn-history-layout { grid-template-columns: minmax(0, 1fr); grid-template-areas: "filters" "records"; gap: 14px; }
          .dn-history-filters { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; padding-top: 0; }
          .dn-filter-clear { min-height: 36px; }
        }
        @media (max-width: 640px) {
          .dn-history-panel { flex: 0 0 auto; overflow: visible; }
          .dn-history-table-wrap { display: none; }
          .dn-history-mobile-list { display: flex; flex-direction: column; gap: 8px; }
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
            <div className="dn-avatar">{displayName ? initials(displayName) : ""}</div>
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
          <>
            <div className="dn-history-summary">
              <Stat tone="navy" icon={<GiftIcon />} figure={profile.totalDonations}
                    label="Total Donations" note="Donations recorded for your account" />
              <Stat tone="red" icon={<DropletIcon />} figure={profile.totalUnitsDonated}
                    label="Total Units Donated" note="Units recorded across all donations" />
            </div>

            <section className="dn-panel dn-history-panel" aria-label="Donation records">
              <div className="dn-history-layout">
              <div className="dn-history-records">
              {/* {usesDonationPreview && <div className="dn-preview-note" role="status">Development preview records are shown for layout review only. They are not real donations and do not affect donor totals or certificates.</div>} */}
              {sortedHistory.length === 0 ? (
                <div className="dn-history-empty" role="status">No donations on record yet.</div>
              ) : filteredHistory.length === 0 ? (
                <div className="dn-history-empty" role="status">No donations match these filters. Clear filters or choose another month or year.</div>
              ) : (
                <>
                  <div className="dn-history-table-wrap">
                    <table className="dn-history-table">
                      <thead>
                        <tr>
                          <th scope="col">Donation date</th>
                          <th scope="col">Blood group</th>
                          <th scope="col">Units donated</th>
                          <th scope="col">Blood bank</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredHistory.map((donation, index) => (
                          <tr key={`${donation.donationDate}-${donation.bloodBankName}-${index}`}>
                            <td><time dateTime={donation.donationDate}>{formatFullDate(donation.donationDate)}</time></td>
                            <td>{donation.bloodType}</td>
                            <td>{donation.unitsDonated} unit{donation.unitsDonated === 1 ? "" : "s"}</td>
                            <td>{donation.bloodBankName}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="dn-history-mobile-list">
                    {filteredHistory.map((donation, index) => (
                      <article className="dn-history-mobile-row" key={`${donation.donationDate}-${donation.bloodBankName}-${index}`}>
                        <time className="dn-history-mobile-date" dateTime={donation.donationDate}>
                          {formatFullDate(donation.donationDate)}
                        </time>
                        <dl className="dn-history-mobile-fields">
                          <div><dt>Blood group</dt><dd>{donation.bloodType}</dd></div>
                          <div><dt>Units donated</dt><dd>{donation.unitsDonated} unit{donation.unitsDonated === 1 ? "" : "s"}</dd></div>
                          <div><dt>Blood bank</dt><dd>{donation.bloodBankName}</dd></div>
                        </dl>
                      </article>
                    ))}
                  </div>
                </>
              )}
              </div>
              <div className="dn-history-filters" aria-label="Filter donation history">
                <label className="dn-filter"><span className="dn-filter-label">Month</span><select aria-label="Filter by month" value={historyMonth} onChange={(event) => setHistoryMonth(event.target.value)}><option value="">All months</option>{MONTH_NAMES.map((month, index) => <option value={String(index + 1).padStart(2, "0")} key={month}>{month}</option>)}</select></label>
                <label className="dn-filter"><span className="dn-filter-label">Year</span><select aria-label="Filter by year" value={historyYear} onChange={(event) => setHistoryYear(event.target.value)}><option value="">All years</option>{historyYears.map((year) => <option value={year} key={year}>{year}</option>)}</select></label>
                <button type="button" className="dn-filter-clear" onClick={() => { setHistoryMonth(""); setHistoryYear(""); }} disabled={!historyMonth && !historyYear}>Clear filters</button>
              </div>
              </div>
            </section>
          </>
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
          <>
            {/* ---- stat cards ---- */}
            <div className="dn-stats">
              <div className="dn-stat bl-summary bl-summary--red">
                <div>
                  <div className="dn-stat-figure">{bloodGroupCard.figure}</div>
                  <div className="dn-stat-label">Blood Group</div>
                  {bloodGroupTag(profile.bloodType) && (
                    <span className="dn-tag">{bloodGroupTag(profile.bloodType)}</span>
                  )}
                </div>
                <div className="dn-stat-icon dn-i-red"><DropletIcon /></div>
              </div>

              <Stat tone="navy" icon={<GiftIcon />} figure={profile.totalDonations}
                    label="Total Donations"
                    note={profile.firstDonationDate ? `Since ${formatMonthYear(profile.firstDonationDate)}` : "No donations yet"} />
              <Stat tone="green" icon={<HeartFillIcon />} figure={profile.livesImpacted}
                    label="Lives Impacted" note="Up to 3 per donation" />
              <Stat tone="amber" icon={<CalendarFillIcon />}
                    figure={profile.lastDonationDate ? formatShortDate(profile.lastDonationDate) : "—"}
                    label="Last Donation"
                    note={lastDonation ? lastDonation.bloodBankName : "Not yet donated"} />
            </div>

            {/* No group on file yet: how it gets added (Business Rule 28). */}
            {bloodGroupCard.notice && <div className="dn-group-notice" role="note">{bloodGroupCard.notice}</div>}

            {/* ---- eligibility ---- */}
            <div className={`dn-elig${isEligible ? "" : " dn-elig--ineligible"}`}>
              {/* ClockIcon's stroke is currentColor, which inherits the white text
                  color set on .dn-elig / .dn-elig--ineligible — no override needed. */}
              {isEligible ? <CheckCircleIcon /> : <ClockIcon />}
              <div>
                <div className="dn-elig-main">
                  {isEligible ? "You are eligible to donate" : "You are not yet eligible to donate"}
                </div>
                <div className="dn-elig-sub">
                  {isEligible
                    ? `Eligible since ${formatFullDate(profile.eligibleSince)}${profile.lastDonationDate ? " · 90 days have passed since your last donation" : ""}`
                    : `Eligible again from ${formatFullDate(profile.eligibleSince)} · 90 days must pass since your last donation`}
                </div>
              </div>
              {/* Eligible donors only, and only one open visit at a time (Business Rule 29); the server checks both. */}
              {isEligible && !booking && (
                  <button type="button" className="dn-elig-btn" onClick={() => setBookingFormOpen(true)}>
                  Donate
                </button>
              )}
            </div>

            {booking && (
              <div className="dn-booking">
                <div className="dn-booking-icon"><CalendarIcon /></div>
                <div className="dn-booking-body">
                  <div className="dn-booking-main">Your donation visit · {booking.bloodBankName}</div>
                  <div className="dn-booking-sub">{describeBookingWhen(booking)}</div>
                  {cancelStep.error && <div className="dn-booking-err" role="alert">{cancelStep.error}</div>}
                </div>
                {cancelStep.confirming ? (
                  <div className="dn-booking-confirm" role="alert">
                    <span>{describeCancelQuestion(booking)}</span>
                    <button type="button" className="dn-booking-keep" disabled={cancelStep.busy}
                            onClick={() => setCancelStep({ confirming: false, busy: false, error: null })}>
                      Keep it
                    </button>
                    <button type="button" className="dn-booking-cancel" disabled={cancelStep.busy}
                            onClick={confirmCancelBooking}>
                      {cancelStep.busy ? "Cancelling…" : "Yes, cancel"}
                    </button>
                  </div>
                ) : canCancelBooking(booking) && (
                  <button type="button" className="dn-booking-cancel"
                          onClick={() => setCancelStep({ confirming: true, busy: false, error: null })}>
                    Cancel
                  </button>
                )}
              </div>
            )}

            {/* ---- panels ---- */}
            <div className="dn-panels">
              <div className="dn-col">
                <div className="dn-panel" style={{ flex: "1 1 auto" }}>
                  <div className="dn-panel-head">
                    <div className="dn-panel-title">Donation History</div>
                    <div className="dn-panel-link">View All</div>
                  </div>
                  <div className="dn-chart" aria-label="Donation trend by month">
                    <div className="dn-chart-title">Donation history by month</div>
                    {usesDonationPreview && <div className="dn-preview-note" role="status">Development preview data · not saved or included in donor totals.</div>}
                    {donationTrends.length ? (
                      <div className="dn-chart-bars" role="img" aria-label={donationTrends.map(([month, count]) => `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}: ${count} donation${count === 1 ? "" : "s"}`).join(", ")}>
                        {donationTrends.map(([month, count]) => <div className="dn-chart-bar" key={month} title={`${count} donation${count === 1 ? "" : "s"}`}><b>{count}</b><i style={{ height: `${Math.max(5, count / Math.max(...donationTrends.map(([, value]) => value)) * 52)}px` }} /><span>{MONTH_NAMES[Number(month.slice(5, 7)) - 1].slice(0, 3)} ’{month.slice(2, 4)}</span></div>)}
                      </div>
                    ) : <div className="dn-empty">Your donation chart will appear after your first recorded donation.</div>}
                  </div>
                  <div className="dn-list">
                    {visibleHistory.length === 0 && (
                      <div className="dn-empty">No donations on record yet.</div>
                    )}
                    {visibleHistory.map((h, i) => (
                      <div className="dn-item" key={i}>
                        {/* The group tested at this donation (Business Rule 4), not the profile value. */}
                        <div className="dn-item-badge dn-item-badge--navy">{h.bloodType}</div>
                        <div className="dn-item-body">
                          <div className="dn-item-main">{formatFullDate(h.donationDate)}</div>
                          <div className="dn-item-sub">
                            {/* "Whole Blood" is the only donation type the schema
                                records — there is no per-donation type field. */}
                            Whole Blood · {h.unitsDonated} unit{h.unitsDonated === 1 ? "" : "s"} · {h.bloodBankName}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="dn-col">
                <div className="dn-panel" style={{ flex: "1 1 auto" }}>
                  <div className="dn-panel-head">
                    <div className="dn-panel-title">Donation Appeals</div>
                    <div className="dn-panel-link">Recent requests</div>
                  </div>
                  {/* Real appeals from blood banks (Business Rule 1); the badge shows the donor's own group,
                      not one parsed from the message. */}
                  <div className="dn-list">
                    {dashboardAppeals.length === 0 && (
                      <div className="dn-empty">
                        No appeals right now. Blood banks will appeal here when
                        your group is needed.
                      </div>
                    )}
                    {dashboardAppeals.map((appeal) => (
                      <div className="dn-item" key={appeal.id}>
                        <div className="dn-item-badge">{appeal.bloodType || profile.bloodType || "?"}</div>
                        <div className="dn-item-body">
                          <div className="dn-item-main">{appeal.message}</div>
                          <div className="dn-item-sub">{formatAppealTime(appeal.createdAt)}</div>
                        </div>
                        {/* Appeals no longer reach donors in recovery (Business Rule 2); this hides Respond
                            if the donor has donated since an appeal arrived. Accepted appeals show a pill (Rule 25). */}
                        {appeal.accepted || appeal.response ? (
                          <div className="dn-item-sub"><strong>{appeal.response || "ACCEPTED"}</strong>{appeal.responseReason ? ` · ${appeal.responseReason}` : ""}</div>
                        ) : (
                          <div className="dn-appeal-actions" style={{ flex: "1 1 100%" }}>
                            {!isEligible && <span className="dn-appeal-note">You are not currently eligible to accept this appeal. You can still decline it.</span>}
                            {!appealChoices[appeal.id] ? (
                              <>
                                <button type="button" className="dn-appeal-action" disabled={acceptingAppealId !== null || !isEligible} onClick={() => setAppealChoices((current) => ({ ...current, [appeal.id]: "ACCEPTED" }))}>Accept</button>
                                <button type="button" className="dn-appeal-action dn-appeal-action--decline" disabled={acceptingAppealId !== null} onClick={() => setAppealChoices((current) => ({ ...current, [appeal.id]: "DECLINED" }))}>Decline</button>
                              </>
                            ) : (
                              <>
                                <label className="dn-appeal-note" htmlFor={`dash-appeal-reason-${appeal.id}`}>Reason for {appealChoices[appeal.id] === "ACCEPTED" ? "accepting" : "declining"} (5–500 characters)</label>
                                <textarea id={`dash-appeal-reason-${appeal.id}`} className="dn-appeal-reason" minLength={5} maxLength={500}
                                  value={appealReasons[appeal.id] || ""} onChange={(event) => setAppealReasons((current) => ({ ...current, [appeal.id]: event.target.value }))} autoFocus />
                                <button type="button" className="dn-appeal-action" disabled={acceptingAppealId !== null || (appealChoices[appeal.id] === "ACCEPTED" && !isEligible)} onClick={() => respondToAppeal(appeal, appealChoices[appeal.id])}>{acceptingAppealId === appeal.id ? "Sending…" : "Submit response"}</button>
                                <button type="button" className="dn-appeal-action dn-appeal-action--decline" disabled={acceptingAppealId !== null} onClick={() => setAppealChoices((current) => ({ ...current, [appeal.id]: null }))}>Cancel</button>
                              </>
                            )}
                          </div>
                        )}
                        {appealFeedback[appeal.id] && (
                          <div role="status" className="dn-item-sub" style={{ color: appeal.accepted ? "var(--green)" : "var(--red)" }}>
                            {appealFeedback[appeal.id]}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="dn-cert">
                  <div className="dn-cert-icon"><AwardFillIcon /></div>
                  <div>
                    <div className="dn-cert-main">Five-Donation Milestone</div>
                    <div className="dn-cert-sub">
                      {donationMilestone.earned ? "Milestone certificate earned" : `${donationMilestone.progress} of 5 donations`}
                    </div>
                  </div>
                  <button type="button" className="dn-cert-btn" onClick={() => navigateToView("certificate")}>
                    {donationMilestone.earned ? "View certificate" : "View progress"}
                  </button>
                </div>
              </div>
            </div>
          </>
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
function Stat({ tone, icon, figure, label, note }) {
  return (
    <div className={`dn-stat bl-summary bl-summary--${tone}`}>
      <div>
        <div className="dn-stat-figure">{figure}</div>
        <div className="dn-stat-label">{label}</div>
        <div className="dn-stat-note">{note}</div>
      </div>
      <div className={`dn-stat-icon dn-i-${tone}`}>{icon}</div>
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
function HeartFillIcon() { return (<svg viewBox="0 0 24 24" fill="#FFF"><path d="M20.8 6.6a5 5 0 0 0-7.1 0L12 8.3l-1.7-1.7a5 5 0 0 0-7.1 7.1l8.8 8.8 8.8-8.8a5 5 0 0 0 0-7.1z"/></svg>); }
function CalendarFillIcon() { return (<svg viewBox="0 0 24 24" {...ICON_W}><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>); }
function CheckCircleIcon() { return (<svg viewBox="0 0 24 24" {...ICON_W} strokeWidth="2.2"><circle cx="12" cy="12" r="9.5"/><path d="M7.5 12.5 11 16l6-7"/></svg>); }
function AwardFillIcon() { return (<svg viewBox="0 0 24 24" {...ICON_W} strokeWidth="1.9"><circle cx="12" cy="9" r="6"/><path d="M8.2 14.3 7 22l5-2.6L17 22l-1.2-7.7"/></svg>); }
