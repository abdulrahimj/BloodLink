import { useEffect, useRef } from "react";

import { renewMySession } from "../api/account.js";
import { isSignedIn, readSessionTimes, recordActivity } from "../auth/session.js";
import {
  ACTIVITY_EVENTS, IDLE_CHECK_EVERY_MS, isIdle, shouldRecordActivity, shouldRenew,
} from "./idleSession.js";

/**
 * Signs out after 10 minutes without activity (Business Rule 47) while someone is signed in, on every screen.
 * Activity (lib/idleSession.js ACTIVITY_EVENTS) is written down, shared by every tab of the session, and keeps the
 * token fresh (POST /api/users/me/session at most once a minute). A check every 5 seconds, and whenever the tab comes
 * back into view or another tab writes, calls `onIdle` once when the limit has passed or another tab signed out.
 * Activity after the limit never revives a session: the check comes first.
 */
export function useIdleSession({ signedIn, onIdle }) {
  const onIdleRef = useRef(onIdle);
  onIdleRef.current = onIdle;

  useEffect(() => {
    if (!signedIn) return undefined;
    let ended = false;
    let lastHandled = 0;
    let lastWritten = null;
    let renewing = false;
    let lastRenewAttempt = null;

    const end = () => {
      if (ended) return;
      ended = true;
      onIdleRef.current?.();
    };

    /** Signed out elsewhere, or 10 minutes since the last activity in any tab: sign out here. */
    const check = () => {
      if (ended) return;
      if (!isSignedIn() || isIdle(readSessionTimes().lastActivity, Date.now())) end();
    };

    const onActivity = () => {
      const now = Date.now();
      // The mouse moving fires many times a second; once a second is plenty.
      if (ended || now - lastHandled < 1000) return;
      lastHandled = now;
      check();
      if (ended) return;
      if (shouldRecordActivity(lastWritten, now)) {
        recordActivity(now);
        lastWritten = now;
      }
      const { lastActivity, tokenReceivedAt } = readSessionTimes();
      if (shouldRenew({ lastActivity, tokenReceivedAt, lastRenewAttempt, now, renewing })) {
        renewing = true;
        lastRenewAttempt = now;
        // A refused renewal (the token already ran out) ends the session through api/client.js; no connection is
        // simply tried again later.
        renewMySession()
          .then(() => { lastRenewAttempt = null; })
          .catch(() => {})
          .finally(() => { renewing = false; });
      }
    };

    const options = { capture: true, passive: true };
    ACTIVITY_EVENTS.forEach((type) => window.addEventListener(type, onActivity, options));
    window.addEventListener("focus", check);
    window.addEventListener("storage", check);
    document.addEventListener("visibilitychange", check);
    const timer = window.setInterval(check, IDLE_CHECK_EVERY_MS);
    check();

    return () => {
      ACTIVITY_EVENTS.forEach((type) => window.removeEventListener(type, onActivity, options));
      window.removeEventListener("focus", check);
      window.removeEventListener("storage", check);
      document.removeEventListener("visibilitychange", check);
      window.clearInterval(timer);
    };
  }, [signedIn]);
}
