/* BloodLink — the signed-in user's own account (Business Rule 16), behind every role's Profile Settings.
   Every call acts on the caller's own account via the token; there is no user id to pass. */

import { apiRequest, apiSendBlob } from './client.js';
import { replaceSessionToken } from '../auth/session.js';

/** GET /api/users/me — name, email, and the admin-managed facts (phone, role,
 *  facility) the screen shows read-only. */
export function getMyAccount() {
  return apiRequest('/api/users/me');
}

/**
 * PATCH /api/users/me: saves full name and email, both always sent; any other field is refused by the server.
 */
export function updateMyDetails({ fullName, email }) {
  return apiRequest('/api/users/me', { method: 'PATCH', body: { fullName, email } });
}

/**
 * PATCH /api/users/me/phone, administrators, donors and hospital staff only: the new sign-in number and the current password (a wrong one is a
 * 401 on "currentPassword", which keeps the session). Answers with the account; every session keeps working.
 */
export function changeMyPhone({ phone, currentPassword }) {
  return apiRequest('/api/users/me/phone', { method: 'PATCH', body: { phone, currentPassword } });
}

/**
 * POST /api/users/me/session (Business Rule 47): trades the still-valid token for a fresh one, called only while the
 * person is active (lib/useIdleSession.js). The new token is stored at once; answers like sign-in.
 */
export async function renewMySession() {
  const auth = await apiRequest('/api/users/me/session', { method: 'POST' });
  replaceSessionToken(auth?.token);
  return auth;
}

/**
 * POST /api/users/me/recovery-key/draft (Business Rule 46, donors only): a new recovery key to show, NOT yet saved;
 * the current password is required (a wrong one is a 401 on currentPassword that keeps the session).
 * { recoveryKey, expiresAt, proof }: all three go back unchanged to saveMyRecoveryKey.
 */
export function draftMyRecoveryKey({ currentPassword }) {
  return apiRequest('/api/users/me/recovery-key/draft', { method: 'POST', body: { currentPassword } });
}

/**
 * POST /api/users/me/recovery-key: saves that draft, replacing the earlier key (which stops working only now).
 * A draft altered, made for someone else or older than 15 minutes is a 400 on recoveryKey. { createdAt }.
 */
export function saveMyRecoveryKey({ recoveryKey, expiresAt, proof }) {
  return apiRequest('/api/users/me/recovery-key', { method: 'POST', body: { recoveryKey, expiresAt, proof } });
}

/**
 * PATCH /api/users/me/password: a wrong current password is a 401 on "currentPassword", which keeps the session.
 * Answers like sign-in; the fresh token is stored at once, since older ones stop working (Business Rule 32).
 */
export async function changeMyPassword({ currentPassword, newPassword }) {
  const auth = await apiRequest('/api/users/me/password', {
    method: 'PATCH',
    body: { currentPassword, newPassword },
  });
  replaceSessionToken(auth?.token);
  return auth;
}

/** Sets or replaces the caller's profile photo (Business Rule 41) from a cropped JPEG; answers with the account. */
export function uploadMyPhoto(jpegBlob) {
  return apiSendBlob('/api/users/me/avatar', jpegBlob);
}

/** Removes the caller's profile photo; answers with the account (its avatarVersion now null). */
export function removeMyPhoto() {
  return apiRequest('/api/users/me/avatar', { method: 'DELETE' });
}
