/* BloodLink — Donors page logic (Business Rule 21): query building, reset-to-page-0, badge text and empty states
   as plain functions tested by npm test. Paging arithmetic is in lib/pagination.js. */

/**
 * "Rows per page": 13 first, the most that fit the window without the table scrolling (checked down to 1100×720),
 * then 20 and 50, which scroll inside the table.
 */
export const DONOR_ROSTER_PAGE_SIZES = [13, 20, 50];

/** The filter/search/sort/paging state the Donors page keeps in one object,
 *  so a single "change one thing" function can reason about all of it. */
export function initialDonorRosterState() {
  return { page: 0, size: DONOR_ROSTER_PAGE_SIZES[0], q: "", bloodType: "", eligibility: "", sort: "lastDonation" };
}

/**
 * Applies a change to search, a filter, sort or page size and always returns to page 0,
 * since the old page no longer describes the results.
 */
export function applyDonorRosterFilterChange(state, changes) {
  return { ...state, ...changes, page: 0 };
}

/** Moves to a specific page without touching any filter — what Previous,
 *  Next and the clamp-on-load effect all actually do. */
export function goToDonorRosterPage(state, page) {
  return { ...state, page };
}

/**
 * The query parameters for GET /api/donors/roster; empty filters are left out rather than sent blank.
 */
export function buildDonorRosterParams(state) {
  const params = { page: state.page, size: state.size, sort: state.sort };
  const q = state.q?.trim();
  if (q) params.q = q;
  if (state.bloodType) params.bloodType = state.bloodType;
  if (state.eligibility) params.eligibility = state.eligibility;
  return params;
}

/**
 * Whether any search or filter narrows the roster, which decides the empty-state message.
 */
export function hasActiveDonorRosterFilters(state) {
  return Boolean(state.q?.trim()) || Boolean(state.bloodType) || Boolean(state.eligibility);
}

/**
 * "No donors have donated at this blood bank yet" versus "No donors match your filters",
 * so a filter that matches nobody never reads as an empty register.
 */
export function describeDonorRosterEmptyState(totalElements, state) {
  if (totalElements > 0) return null;
  return hasActiveDonorRosterFilters(state)
    ? "No donors match your filters."
    : "No donors have donated at this blood bank yet.";
}

/**
 * The eligibility badge: green "Eligible" or amber "Eligible from <date>"; the date arrives already formatted.
 */
export function describeDonorEligibility(eligibility, eligibleFromLabel) {
  if (eligibility === "ELIGIBLE") {
    return { text: "Eligible", tone: "green" };
  }
  return { text: `Eligible from ${eligibleFromLabel}`, tone: "amber" };
}

/* ---------- the table's look (Admin Console style): filter menus, sortable headers, clearing ---------- */

/** The eight blood groups, in the order the filter menu lists them. */
export const DONOR_ROSTER_BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];

/** The eligibility filter's options, each with the dot colour its badge in the table uses. */
export const DONOR_ROSTER_ELIGIBILITY_FILTERS = [
  { value: "ELIGIBLE", label: "Eligible", tone: "green" },
  { value: "IN_RECOVERY", label: "In recovery", tone: "amber" },
];

/**
 * The fixed direction of each sort the server offers (GET /api/donors/roster takes no direction): names A-Z, the
 * most recent donation first. A header shows its arrow only while its sort is the one applied.
 */
export const DONOR_ROSTER_SORT_DIRECTION = { name: "ascending", lastDonation: "descending" };

/** aria-sort for a sortable column header: its direction while that sort is applied, otherwise "none". */
export function ariaSortForDonorColumn(state, sort) {
  return state.sort === sort ? DONOR_ROSTER_SORT_DIRECTION[sort] ?? "none" : "none";
}

/**
 * Clicking a sortable header: applies that sort and returns to page 0. Clicking the header already applied changes
 * nothing (the same object back, so no request is made), since the server has no other direction to flip to.
 */
export function sortDonorRosterByColumn(state, sort) {
  if (state.sort === sort) return state;
  return applyDonorRosterFilterChange(state, { sort });
}

/** "Clear filters": search, blood group and eligibility emptied, page 0; the sort and page size are kept. */
export function clearDonorRosterFilters(state) {
  return { ...state, q: "", bloodType: "", eligibility: "", page: 0 };
}
