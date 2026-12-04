import { apiRequest } from './client.js';

/** Aggregate report for requests raised by the signed-in hospital staff member's hospital. */
export function getHospitalRequestReport({ from, to }) {
  const query = new URLSearchParams({ from, to });
  return apiRequest(`/api/hospital/reports/requests?${query.toString()}`);
}