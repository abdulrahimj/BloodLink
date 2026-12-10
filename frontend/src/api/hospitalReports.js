import { apiRequest } from './client.js';

/** Aggregate report for requests raised by the signed-in hospital staff member's hospital. */
export function getHospitalRequestReport({ from, to }) {
  const query = new URLSearchParams({ from, to });
  return apiRequest(`/api/hospital/reports/requests?${query.toString()}`);
}
/** GET /api/hospital/dashboard: every figure on the Hospital Dashboard for the signed-in staff member's own hospital. */
export function getHospitalDashboard() {
  return apiRequest('/api/hospital/dashboard');
}
/** GET /api/hospital/stock-trend: usable units day by day, per blood bank and citywide (Blood Availability's chart). */
export function getHospitalStockTrend({ days, bloodType }) {
  const query = new URLSearchParams({ days: String(days) });
  if (bloodType) query.set('bloodType', bloodType);
  return apiRequest(`/api/hospital/stock-trend?${query.toString()}`);
}
