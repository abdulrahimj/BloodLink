/* BloodLink — Admin Console User Accounts: search, filters, sort and paging as plain functions tested by npm test,
   shaped like donorRoster.js. Paging arithmetic is in lib/pagination.js. */

/** Page sizes that fit a 768px-tall screen without scrolling the table (the server allows up to 100). */
export const USER_ACCOUNT_PAGE_SIZES = [10, 13];

/** The sort choices, in the order the dropdown shows them. Values are exactly the
 *  server's whitelist (anything else is refused with a 400). */
export const USER_ACCOUNT_SORTS = [
  { value: "name", label: "Name" },
  { value: "role", label: "Role" },
  { value: "createdAt", label: "Joined" },
  { value: "status", label: "Status" },
];

/** The Role filter's choices after "All roles", in the order the menu lists them. */
export const USER_ACCOUNT_ROLE_FILTERS = ["ADMIN", "BLOOD_BANK_STAFF", "HOSPITAL_STAFF", "DONOR"];

/**
 * The Facility filter holds one value naming its kind and id, "bank:<id>" or "hospital:<id>" ("" for all), because a
 * blood bank and a hospital are separate lists and the server takes them as separate parameters.
 */
export function facilityFilterValue(kind, id) {
  return id ? `${kind}:${id}` : "";
}

/** The query parameter a Facility filter value stands for: { bloodBankId } or { hospitalId }, or nothing. */
export function facilityFilterParams(value) {
  const [kind, id] = (value ?? "").split(":");
  if (!id) return {};
  if (kind === "bank") return { bloodBankId: id };
  if (kind === "hospital") return { hospitalId: id };
  return {};
}

/** The Facility filter value that shows this account: its blood bank or hospital, or "" when it has neither. */
export function accountFacilityFilterValue(account) {
  if (account?.bloodBankId) return facilityFilterValue("bank", account.bloodBankId);
  if (account?.hospitalId) return facilityFilterValue("hospital", account.hospitalId);
  return "";
}

/** Status filter values — the account status enum's own names. "Suspended" is what
 *  the rest of the console calls a disabled account. */
export const USER_ACCOUNT_STATUSES = [
  { value: "ACTIVE", label: "Active" },
  { value: "SUSPENDED", label: "Suspended" },
];

/** Page 0, 13 rows, name A-Z, no search and no filters. "" means "All". */
export function initialUserAccountsState() {
  return { page: 0, size: 13, q: "", role: "", facility: "", status: "", sort: "name", direction: "asc" };
}

/**
 * User Accounts opened from a facility's "View staff" (Facilities page): the usual starting state with only the
 * Facility filter set to that blood bank ("bank") or hospital ("hospital"), so the list shows the people assigned to it.
 */
export function initialUserAccountsStateForFacility(kind, id) {
  return { ...initialUserAccountsState(), facility: facilityFilterValue(kind, id) };
}

/**
 * Applies a change to search, filter, sort, direction or page size and returns to page 0, keeping everything else.
 */
export function applyUserAccountsChange(state, changes) {
  return { ...state, ...changes, page: 0 };
}

/** Moves to another page and changes nothing else — Previous, Next, and the clamp. */
export function goToUserAccountsPage(state, page) {
  return { ...state, page };
}

/** Flips A-Z / Z-A (newest / oldest for Joined), back on page 0. */
export function toggleUserAccountsDirection(state) {
  return applyUserAccountsChange(state, { direction: state.direction === "asc" ? "desc" : "asc" });
}

/**
 * The query parameters for GET /api/admin/users. Paging and sort are always sent;
 * search and filters only when set, so "All" and an empty search box are simply absent.
 */
export function buildUserAccountsParams(state) {
  const params = { page: state.page, size: state.size, sort: state.sort, direction: state.direction };
  const q = state.q?.trim();
  if (q) params.q = q;
  if (state.role) params.role = state.role;
  if (state.status) params.status = state.status;
  Object.assign(params, facilityFilterParams(state.facility));
  return params;
}

/** Whether search text or a filter is narrowing the list — what decides whether
 *  "Clear filters" shows. Sort and page size narrow nothing, so they do not count. */
export function hasActiveUserAccountFilters(state) {
  return Boolean(state.q?.trim()) || Boolean(state.role) || Boolean(state.facility) || Boolean(state.status);
}

/** "Clear filters": drops the search and the three filters, keeps the sort and page size. */
export function clearUserAccountFilters(state) {
  return applyUserAccountsChange(state, { q: "", role: "", facility: "", status: "" });
}

/**
 * The empty-table message or null; says "No users match your search or filters" whenever something narrows the list.
 */
export function describeUserAccountsEmptyState(totalElements, state) {
  if (totalElements > 0) return null;
  return hasActiveUserAccountFilters(state)
    ? "No users match your search or filters."
    : "No accounts on record.";
}

/**
 * The state to fetch after creating an account: unchanged, unless a filter would hide the new account,
 * in which case that filter switches to show it.
 */
export function stateAfterAccountCreated(state, account) {
  const changes = {};
  if (state.role && state.role !== account.role) changes.role = account.role;
  if (state.status && state.status !== account.status) changes.status = account.status;
  const facility = accountFacilityFilterValue(account);
  if (state.facility && state.facility !== facility) changes.facility = facility;
  return Object.keys(changes).length === 0 ? state : applyUserAccountsChange(state, changes);
}

/** The count shown on a role button, from GET /api/admin/reports/users. "" is All. */
export function roleCount(counts, role) {
  if (!counts) return 0;
  switch (role) {
    case "": return counts.total;
    case "DONOR": return counts.donors;
    case "HOSPITAL_STAFF": return counts.hospitalStaff;
    case "BLOOD_BANK_STAFF": return counts.bloodBankStaff;
    case "ADMIN": return counts.admins;
    default: return 0;
  }
}


/** Columns sorted from their header, and the direction each starts in when first clicked: A-Z for words,
 *  newest first for Joined, because a newly created account is the one most often looked for. */
export const USER_ACCOUNT_SORT_START = { name: "asc", role: "asc", status: "asc", createdAt: "desc" };

/**
 * A click on a sortable column header: the column already sorted flips its direction, another one is sorted
 * in its starting direction. Back on page 0 either way, like every other change.
 */
export function sortUserAccountsByColumn(state, sort) {
  if (!(sort in USER_ACCOUNT_SORT_START)) return state;
  if (state.sort === sort) return toggleUserAccountsDirection(state);
  return applyUserAccountsChange(state, { sort, direction: USER_ACCOUNT_SORT_START[sort] });
}

/** The header's aria-sort value, so a screen reader announces which column is sorted and which way. */
export function ariaSortForColumn(state, sort) {
  if (state.sort !== sort) return "none";
  return state.direction === "asc" ? "ascending" : "descending";
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "8 Dec 2026" from an instant, by its UTC date (all timestamps are UTC, and so is Sierra Leone). Short enough
 *  that the Joined column never cuts a date off; "" for a missing or unreadable value. */
export function formatJoinedDate(instantIso) {
  const date = new Date(instantIso ?? "");
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getUTCDate()} ${SHORT_MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}
