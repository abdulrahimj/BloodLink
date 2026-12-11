/* BloodLink — donation visits (Business Rule 29): the booking form's date limits and checks, and the wording on the
   Donor Portal and the Blood Bank Dashboard, as plain tested functions. The server still decides everything. */

/** The furthest ahead a visit may be booked, matching DonationBookingService.MAX_DAYS_AHEAD. */
export const BOOKING_MAX_DAYS_AHEAD = 30;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * The times a visit may start: every half hour from 08:00 to 16:00, Sierra Leone time (UTC), matching the server's
 * VisitTimes and V40's CHECK. "HH:mm", 24-hour, as the API sends and takes them.
 */
export const VISIT_TIMES = Array.from({ length: 17 }, (_, i) => {
  const minutes = 8 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
});

/** The current UTC time of day as "HH:mm" (the server judges "already passed today" in UTC). */
function utcClock(now) {
  return now.toISOString().slice(11, 16);
}

/** Today's date in UTC as "YYYY-MM-DD": the server judges dates in UTC (Sierra Leone's own time). */
export function utcToday(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" plus a number of days, computed in UTC so no local offset can shift it. */
export function addDays(isoDate, days) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** The date picker's limits: today to today + 30, both included. */
export function bookingDateRange(now = new Date()) {
  const min = utcToday(now);
  return { min, max: addDays(min, BOOKING_MAX_DAYS_AHEAD) };
}

/**
 * The time menu's choices for a date: every slot, worded, with the ones already gone today marked `past` (a later day
 * has none). Grouped Morning (before 12:00) and Afternoon, so the long list is easy to scan.
 */
export function visitTimeChoices(bookingDate, now = new Date()) {
  const isToday = bookingDate === utcToday(now);
  const clock = utcClock(now);
  const choices = VISIT_TIMES.map((value) => ({ value, label: visitTimeLabel(value), past: isToday && value <= clock }));
  return [
    { label: "Morning", times: choices.filter((choice) => choice.value < "12:00") },
    { label: "Afternoon", times: choices.filter((choice) => choice.value >= "12:00") },
  ];
}

/** True when no time is left on that date (today, after 4:00 pm UTC): the form then asks for another day. */
export function noTimesLeft(bookingDate, now = new Date()) {
  return visitTimeChoices(bookingDate, now).every((group) => group.times.every((choice) => choice.past));
}

/** The form's checks, mirroring the server's: returns { field: message }, empty when the booking can be sent. */
export function bookingFormProblems({ bloodBankId, bookingDate, visitTime }, now = new Date()) {
  const problems = {};
  const { min, max } = bookingDateRange(now);
  if (!bloodBankId) problems.bloodBankId = "Choose a blood bank";
  if (!bookingDate) {
    problems.bookingDate = "Choose a date";
  } else if (bookingDate < min) {
    problems.bookingDate = "The date cannot be in the past";
  } else if (bookingDate > max) {
    problems.bookingDate = `Choose a date within the next ${BOOKING_MAX_DAYS_AHEAD} days`;
  }
  if (!visitTime) {
    problems.visitTime = "Choose a time";
  } else if (!VISIT_TIMES.includes(visitTime)) {
    problems.visitTime = "Choose a time between 8:00 am and 4:00 pm";
  } else if (bookingDate && bookingDate === min && visitTime <= utcClock(now)) {
    problems.visitTime = "That time has already passed today. Choose a later time or another day";
  }
  return problems;
}

/** "31 Oct 2026" from "2026-10-31", read as a plain date (never shifted by a time zone). */
export function formatBookingDate(isoDate) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

/** "9:30 am", "12:00 pm", "4:00 pm" from "09:30": the server's notices word times the same way. */
export function visitTimeLabel(visitTime) {
  if (!visitTime) return "";
  const [hour, minute] = visitTime.split(":").map(Number);
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
}

/** "31 Oct 2026 · 9:30 am": when a visit is. */
export function describeBookingWhen({ bookingDate, visitTime }) {
  return `${formatBookingDate(bookingDate)} · ${visitTimeLabel(visitTime)}`;
}

/** The booking form's confirmation question. */
export function describeBookingQuestion(bankName, bookingDate, visitTime) {
  return `Donate at ${bankName} on ${formatBookingDate(bookingDate)} at ${visitTimeLabel(visitTime)}?`;
}

/** The cancel step's question on the booking card. */
export function describeCancelQuestion(booking) {
  return `Cancel your donation visit to ${booking.bloodBankName} on ${formatBookingDate(booking.bookingDate)} `
    + `at ${visitTimeLabel(booking.visitTime)}?`;
}

/** Cancel is offered only while the visit is booked and its date is today or later, as the server allows. */
export function canCancelBooking(booking, now = new Date()) {
  return Boolean(booking) && booking.status === "BOOKED" && booking.bookingDate >= utcToday(now);
}

/** The dashboard list's blood group: the donor's recorded group, or "Not recorded". */
export function upcomingBloodGroupLabel(bloodType) {
  return bloodType ?? "Not recorded";
}

/** Notifications that change the dashboard's visit list, so it is re-read when one arrives. */
export function refreshesBookings(notificationType) {
  return notificationType === "DONATION_BOOKED" || notificationType === "DONATION_BOOKING_CANCELLED";
}
