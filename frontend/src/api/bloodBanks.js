/* BloodLink — blood bank calls: the reference listing and the staff dashboard summary;
   the bloodBankId always comes from the caller. */

import { apiRequest } from './client.js';

/** GET /api/blood-banks — the seeded banks, for pickers and read-only display. */
export function getBloodBanks() {
  return apiRequest('/api/blood-banks');
}

/** GET /api/blood-banks/{id}/dashboard — stat cards + requests panel data. */
export function getBankDashboard(bloodBankId) {
  return apiRequest(`/api/blood-banks/${bloodBankId}/dashboard`);
}

/** The Blood Bank Dashboard's figures for the caller's own bank (Business Rule 44): cards, stock, alerts, charts. */
export function getBankOverview(bloodBankId) {
  return apiRequest(`/api/blood-banks/${bloodBankId}/overview`);
}

/**
 * The Blood Inventory page's stock trend for the caller's own bank (Business Rule 44): usable units at the end of each
 * of the last 30 days, for one blood group or, with none, all eight.
 */
export function getBankStockTrend(bloodBankId, bloodType = "") {
  const query = bloodType ? `?bloodType=${encodeURIComponent(bloodType)}` : "";
  return apiRequest(`/api/blood-banks/${bloodBankId}/stock-trend${query}`);
}
