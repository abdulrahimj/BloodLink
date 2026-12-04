/* BloodLink — reports for the signed-in blood bank's own staff. */
import { apiDownload, apiRequest } from './client.js';

function base(bankId, section) {
  return `/api/blood-banks/${encodeURIComponent(bankId)}/reports/summary/${section}`;
}

function rangeQuery({ from, to }) {
  return `?${new URLSearchParams({ from, to }).toString()}`;
}

export const getBankStockReport = (bankId) => apiRequest(base(bankId, 'stock'));
export const getBankRequestReport = (bankId, range) => apiRequest(`${base(bankId, 'requests')}${rangeQuery(range)}`);
export const getBankDonationReport = (bankId, range) => apiRequest(`${base(bankId, 'donations')}${rangeQuery(range)}`);
export const getBankDonorReport = (bankId) => apiRequest(base(bankId, 'donors'));

export function downloadBankReportCsv(bankId, section, range) {
  const query = section === 'requests' || section === 'donations' ? rangeQuery(range) : '';
  return apiDownload(`${base(bankId, section)}/export${query}`);
}
