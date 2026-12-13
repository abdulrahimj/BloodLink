/* BloodLink — API client: where the API lives, how the JWT is attached,
   and how a failed response becomes an error a form can show. */

import { endSession, getToken } from '../auth/session.js';
import { apiBaseUrlFrom } from '../lib/apiBaseUrl.js';
import { parseRetryAfter } from '../lib/rateLimitCountdown.js';
import { PASSWORD_CHANGED_MESSAGE, sessionEndFor } from '../lib/sessionEnd.js';

/** Exported so the WebSocket client can open its socket against the same origin
 *  the REST calls use — two base URLs would eventually disagree. */
export const API_BASE_URL = apiBaseUrlFrom(import.meta.env.VITE_API_BASE_URL);

/**
 * Error carrying the backend's ApiError: message is safe to show;
 * fieldErrors (400s) maps field names to messages for the form; code (rare) names a refusal the form acts on;
 * retryAfterSeconds (429s) is the server's Retry-After, null when it sent none.
 */
export class ApiError extends Error {
  constructor(message, status, fieldErrors, code, retryAfterSeconds) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fieldErrors = fieldErrors ?? {};
    this.code = code ?? null;
    this.retryAfterSeconds = retryAfterSeconds ?? null;
  }
}

/**
 * JSON request with the bearer token (unless auth: false). A 401 without field errors discards the session;
 * a 401 naming a field (e.g. wrong current password) is the user's input, so the session is kept.
 */
export async function apiRequest(path, { method = 'GET', body, auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };

  const token = auth ? getToken() : null;
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    // fetch only rejects on a network failure, so the user is told to check the connection
    // rather than shown a misleading error.
    throw new ApiError('Could not reach the BloodLink server. Check your connection and try again.', 0);
  }

  // 204 and other empty bodies would break response.json(), so read as text first.
  const text = await response.text();
  const payload = text ? safeParse(text) : null;

  throwIfFailed(response, payload, Boolean(auth && token));
  return payload;
}

/**
 * Downloads a file the API builds (a Reports CSV) as { blob, fileName }, fetched with the bearer token
 * a plain link can't send; the name comes from Content-Disposition. Errors as in apiRequest.
 */
export async function apiDownload(path) {
  const token = getToken();
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { headers });
  } catch {
    throw new ApiError('Could not reach the BloodLink server. Check your connection and try again.', 0);
  }

  if (!response.ok) {
    const text = await response.text();
    throwIfFailed(response, text ? safeParse(text) : null, Boolean(token));
  }

  const disposition = response.headers.get('Content-Disposition') ?? '';
  const fileName = /filename="?([^";]+)"?/i.exec(disposition)?.[1] ?? 'bloodlink-report.csv';
  return { blob: await response.blob(), fileName };
}

/**
 * Fetches binary data the API serves (a profile photo, Business Rule 41) as a Blob, with the bearer token a plain
 * <img> cannot send. Errors as in apiRequest.
 */
export async function apiBlob(path) {
  const token = getToken();
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  } catch {
    throw new ApiError('Could not reach the BloodLink server. Check your connection and try again.', 0);
  }
  if (!response.ok) {
    const text = await response.text();
    throwIfFailed(response, text ? safeParse(text) : null, Boolean(token));
  }
  return response.blob();
}

/**
 * Sends raw bytes (a cropped profile photo) as the request body with their own Content-Type, and reads the JSON
 * answer. Errors as in apiRequest.
 */
export async function apiSendBlob(path, blob, { method = 'PUT' } = {}) {
  const token = getToken();
  const headers = { 'Content-Type': blob.type || 'application/octet-stream' };
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { method, headers, body: blob });
  } catch {
    throw new ApiError('Could not reach the BloodLink server. Check your connection and try again.', 0);
  }
  const text = await response.text();
  const payload = text ? safeParse(text) : null;
  throwIfFailed(response, payload, Boolean(token));
  return payload;
}

/**
 * Shared failure handling: a 401 discards the session unless it names a typed field (lib/sessionEnd.js),
 * and any non-2xx becomes an ApiError with the server's message and field errors.
 */
function throwIfFailed(response, payload, sentToken) {
  const ending = sessionEndFor(response.status, payload, sentToken);
  if (ending === 'password-changed') {
    // Signed in before the password changed (Business Rule 32): back to Sign in, saying why.
    endSession(PASSWORD_CHANGED_MESSAGE);
  } else if (ending === 'expired') {
    // The token ran out or is no longer accepted, for instance after 10 minutes without activity (Business Rule 47):
    // signed out with nothing to say, so the app shell closes the portal and opens the landing page.
    endSession(null);
  }

  if (!response.ok) {
    throw new ApiError(
      payload?.message ?? `Request failed (${response.status}).`,
      response.status,
      payload?.fieldErrors,
      payload?.code,
      parseRetryAfter(response.headers.get('Retry-After')),
    );
  }
}

/** Tolerates a non-JSON error body (e.g. a proxy's HTML 502) instead of throwing. */
function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
