import { apiRequest } from './client.js';

/** GET /api/public/stats, no token (Business Rule 48): { registeredDonors, requestsFulfilled, usableUnits }. */
export function fetchLandingStats() {
  return apiRequest('/api/public/stats', { auth: false });
}
