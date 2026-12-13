/* BloodLink — signing out after 10 minutes without activity (Business Rule 47), for every role, Remember me or not.
   "Activity" is the person using BloodLink: a click, a tap, a key, the mouse moving, a scroll. The pages' own
   30-second refreshes are not activity. While someone is active the page trades its token for a fresh one, and the
   server's token lasts 10 minutes, so the server enforces the same limit: a page left alone, or a copied token, stops
   working by itself. The timing rules live here (tested); auth/session.js stores the times, lib/useIdleSession.js
   listens. */

/** Ten minutes without activity signs out. Keep equal to the server's bloodlink.jwt.expiration-ms. */
export const IDLE_LIMIT_MS = 10 * 60 * 1000;
/** A token is renewed at most once a minute, and only after activity since it arrived. */
export const RENEW_AFTER_MS = 60 * 1000;
/** After a renewal that failed (no connection), the next try waits this long. */
export const RENEW_RETRY_MS = 30 * 1000;
/** The time of the last activity is written at most this often (it is shared by every open tab). */
export const ACTIVITY_WRITE_EVERY_MS = 5 * 1000;
/** How often an open page checks whether the limit has passed. */
export const IDLE_CHECK_EVERY_MS = 5 * 1000;

/** What counts as someone using the page. */
export const ACTIVITY_EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"];

/** True once 10 minutes have passed since the last activity, or when no activity was ever recorded. */
export function isIdle(lastActivity, now) {
  if (!Number.isFinite(lastActivity)) return true;
  return now - lastActivity >= IDLE_LIMIT_MS;
}

/** True when this activity should be written down (the first one, then every 5 seconds at most). */
export function shouldRecordActivity(lastWritten, now) {
  return !Number.isFinite(lastWritten) || now - lastWritten >= ACTIVITY_WRITE_EVERY_MS;
}

/**
 * True when the token should be traded for a fresh one: it arrived a minute ago or more, the person has been active
 * since, no renewal is running, and a failed one was not tried in the last 30 seconds. Times are this browser's own
 * (when the token arrived), never the token's, so a computer clock set wrong cannot stop the renewals.
 */
export function shouldRenew({ lastActivity, tokenReceivedAt, lastRenewAttempt = null, now, renewing = false }) {
  if (renewing || !Number.isFinite(lastActivity)) return false;
  if (Number.isFinite(lastRenewAttempt) && now - lastRenewAttempt < RENEW_RETRY_MS) return false;
  if (!Number.isFinite(tokenReceivedAt)) return true;
  return now - tokenReceivedAt >= RENEW_AFTER_MS && lastActivity > tokenReceivedAt;
}
