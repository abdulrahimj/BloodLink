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
export const getBankWriteOffReport = (bankId, range) => apiRequest(`${base(bankId, 'write-offs')}${rangeQuery(range)}`);

/** The sections that cover a period, and so take the range; stock and donors are as of today. */
const RANGED = ['requests', 'donations', 'write-offs'];

export function downloadBankReportCsv(bankId, section, range) {
  const query = RANGED.includes(section) ? rangeQuery(range) : '';
  return apiDownload(`${base(bankId, section)}/export${query}`);
}
