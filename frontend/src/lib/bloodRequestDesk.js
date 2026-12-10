/*
 * The Hospital Portal's Blood Requests page (Business Rule 43): the request form's checks and wording, and the open
 * requests' figures. Plain functions so `npm test` covers them; the page (pages/HospitalBloodRequests.jsx) only draws.
 * The server still decides every request (CreateRequestPayload: 1 to 500 whole units, a reference of 255 at most).
 */

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];

/** The three urgency levels, in the order a clerk reads them, each with the tone it is drawn in. */
export const URGENCY_OPTIONS = [
  { value: "ROUTINE", label: "Routine", tone: "routine" },
  { value: "URGENT", label: "Urgent", tone: "urgent" },
  { value: "EMERGENCY", label: "Emergency", tone: "emergency" },
];

export const MIN_UNITS = 1;
export const MAX_UNITS = 500;
export const MAX_REFERENCE_LENGTH = 255;

/** One urgency level's label and tone; an unknown value is drawn as routine rather than breaking the row. */
export function urgencyMeta(level) {
  return URGENCY_OPTIONS.find((option) => option.value === level) ?? URGENCY_OPTIONS[0];
}

/** What is wrong with the units typed, in the form's words, or null when they can be sent. */
export function unitsProblem(value) {
  const text = String(value ?? "").trim();
  if (text === "") return "Enter how many units you need.";
  if (!/^\d+$/.test(text)) return "Units must be a whole number.";
  const units = Number(text);
  if (units < MIN_UNITS) return "Ask for at least 1 unit.";
  if (units > MAX_UNITS) return `One request can carry at most ${MAX_UNITS} units.`;
  return null;
}

/** The stepper's next value: one more or one fewer, kept between 1 and 500; anything unreadable starts again at 1. */
export function stepUnits(value, delta) {
  const units = Number(String(value ?? "").trim());
  if (!Number.isInteger(units) || units < MIN_UNITS) return MIN_UNITS;
  return Math.min(MAX_UNITS, Math.max(MIN_UNITS, units + delta));
}

/** What is wrong with the ward or patient reference, or null. Blank is fine: it is optional. */
export function referenceProblem(value) {
  return String(value ?? "").length > MAX_REFERENCE_LENGTH
    ? `Keep the reference to ${MAX_REFERENCE_LENGTH} characters or fewer.`
    : null;
}

/** "2 units of O- · Emergency": the request as it will be sent, shown beside the button. */
export function requestSummary(group, units, urgency) {
  const count = Number(units);
  const amount = unitsProblem(units) ? "? units" : `${count} unit${count === 1 ? "" : "s"}`;
  return `${amount} of ${group} · ${urgencyMeta(urgency).label}`;
}

/** "Raised 3 hrs ago", "Raised yesterday", "Raised on 12 May 2026", from lib/dates.js formatRelativeTime's wording. */
export function raisedLabel(relative) {
  if (relative === "Just now" || relative === "Yesterday") return `Raised ${relative.toLowerCase()}`;
  return /ago$/.test(relative) ? `Raised ${relative}` : `Raised on ${relative}`;
}

/** The line shown once the server has accepted a request. */
export function sentNotice(created) {
  const units = created.unitsRequested;
  return `Request #${created.reference} sent: ${units} unit${units === 1 ? "" : "s"} of ${created.bloodType}. Every blood bank can see it now.`;
}

/** The strip above the open requests: how many, how many emergencies, units still needed and units received. */
export function openRequestTotals(requests) {
  return (requests ?? []).reduce(
    (totals, request) => ({
      open: totals.open + 1,
      emergencies: totals.emergencies + (request.urgencyLevel === "EMERGENCY" ? 1 : 0),
      outstanding: totals.outstanding + (request.unitsOutstanding ?? 0),
      received: totals.received + (request.unitsContributed ?? 0),
    }),
    { open: 0, emergencies: 0, outstanding: 0, received: 0 },
  );
}

/** An open request's status as a pill: Pending, or Partly filled once a bank has sent units (Business Rule 20). */
export function statusPill(status) {
  if (status === "PARTIALLY_FULFILLED") return { label: "Partly filled", tone: "partial" };
  if (status === "PENDING") return { label: "Pending", tone: "pending" };
  const word = String(status ?? "").replace(/_/g, " ").toLowerCase();
  return { label: word.charAt(0).toUpperCase() + word.slice(1), tone: "other" };
}

/**
 * How far a request has got: units received of units asked for, its share, and where the units came from, one line per
 * bank with its units added up (a bank may give more than once as stock arrives, Business Rule 20).
 */
export function requestProgress(request) {
  const requested = request.unitsRequested ?? 0;
  const received = request.unitsContributed ?? 0;
  const outstanding = request.unitsOutstanding ?? Math.max(0, requested - received);
  const byBank = new Map();
  for (const contribution of request.contributions ?? []) {
    byBank.set(contribution.bloodBankName, (byBank.get(contribution.bloodBankName) ?? 0) + contribution.unitsContributed);
  }
  const sources = [...byBank].map(([name, units]) => `${units} from ${name}`);
  return {
    requested,
    received,
    outstanding,
    share: requested > 0 ? Math.min(1, received / requested) : 0,
    label: received > 0
      ? `${received} of ${requested} received${outstanding > 0 ? ` · ${outstanding} to come` : ""}`
      : "Waiting for a blood bank to respond",
    sources,
  };
}
