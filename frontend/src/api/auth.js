/* BloodLink — authentication calls: both public endpoints return AuthResponse and store the session,
   so Login and Register share one success path. */

import { apiRequest } from './client.js';
import { saveSession } from '../auth/session.js';

/**
 * Registers a donor (User + Donor) without a token (public endpoint), storing the returned session so the caller can
 * go on to the dashboard. Answers { auth, recoveryKey }: the donor's first recovery key (Business Rule 46) is taken out
 * of the answer before the session is stored, so it is never kept in the browser; the page shows it once.
 */
export async function registerDonor(payload) {
  const { recoveryKey, ...auth } = await apiRequest('/api/auth/register', { method: 'POST', body: payload, auth: false });
  // A brand-new account persists: there is no "remember me" on the sign-up screen,
  // and bouncing someone to the login form straight after registering is pointless.
  saveSession(auth, true);
  return { auth, recoveryKey };
}

/**
 * POST /api/auth/recovery-key-reset (Business Rule 46), no token: sets a new password with the donor's recovery key.
 * Answers { recoveryKey, createdAt }, the NEW key (the used one stops working). Signs nobody in: they sign in next.
 */
export function resetWithRecoveryKey({ phone, recoveryKey, newPassword }) {
  return apiRequest('/api/auth/recovery-key-reset', {
    method: 'POST', body: { phone, recoveryKey, newPassword }, auth: false,
  });
}

/**
 * Exchanges phone and password for a JWT and stores the session; remember picks storage that survives the tab.
 */
export async function login(phone, password, remember = true) {
  const auth = await apiRequest('/api/auth/login', {
    method: 'POST',
    body: { phone, password },
    auth: false,
  });
  saveSession(auth, remember);
  return auth;
}

/**
 * POST /api/auth/password-reset-requests ("Forgot password?", Business Rule 33), no token: the answer is the same
 * whether or not the number is registered; a malformed number is a 400 on phone, as at sign-in.
 */
export function requestPasswordReset(phone) {
  return apiRequest('/api/auth/password-reset-requests', { method: 'POST', body: { phone }, auth: false });
}

/** GET /api/auth/support-contact, no token: { phone } to show under the answer, or null when none is set. */
export function getSupportContact() {
  return apiRequest('/api/auth/support-contact', { auth: false });
}
