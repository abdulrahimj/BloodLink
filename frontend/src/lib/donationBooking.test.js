import { test } from "node:test";
import assert from "node:assert/strict";

import {
  BOOKING_MAX_DAYS_AHEAD, addDays, bookingDateRange, bookingFormProblems, canCancelBooking, describeBookingQuestion,
  describeBookingWhen, describeCancelQuestion, formatBookingDate, noTimesLeft, refreshesBookings, upcomingBloodGroupLabel,
  utcToday, VISIT_TIMES, visitTimeChoices, visitTimeLabel,
} from "./donationBooking.js";

// 28 Oct 2026 at 23:30 UTC: late enough that a clock east of UTC would already read the 29th.
const NOW = new Date("2026-10-28T23:30:00Z");
const VALID = { bloodBankId: "bank-1", bookingDate: "2026-11-02", visitTime: "09:30" };
// 28 Oct 2026 at 10:05 UTC: a visit today must be at 10:30 or later.
const MORNING_NOW = new Date("2026-10-28T10:05:00Z");

// ---------- date limits ----------

test("today is the UTC date, and the picker allows today to today + 30", () => {
  assert.equal(utcToday(NOW), "2026-10-28");
  assert.deepEqual(bookingDateRange(NOW), { min: "2026-10-28", max: "2026-11-27" });
  assert.equal(BOOKING_MAX_DAYS_AHEAD, 30);
});

test("adding days crosses month and year ends without drifting", () => {
  assert.equal(addDays("2026-12-20", 30), "2027-01-19");
  assert.equal(addDays("2027-02-27", 2), "2027-03-01");
});

// ---------- the form's checks ----------

test("a complete booking inside the window has no problems, at both limits too", () => {
  assert.deepEqual(bookingFormProblems(VALID, NOW), {});
  assert.deepEqual(bookingFormProblems({ ...VALID, bookingDate: "2026-10-28", visitTime: "10:30" }, MORNING_NOW), {});
  assert.deepEqual(bookingFormProblems({ ...VALID, bookingDate: "2026-11-27", visitTime: "16:00" }, NOW), {});
});

test("an empty form names every field", () => {
  assert.deepEqual(bookingFormProblems({ bloodBankId: "", bookingDate: "", visitTime: "" }, NOW), {
    bloodBankId: "Choose a blood bank",
    bookingDate: "Choose a date",
    visitTime: "Choose a time",
  });
});

test("yesterday and day 31 are refused with the server's wording", () => {
  assert.deepEqual(bookingFormProblems({ ...VALID, bookingDate: "2026-10-27" }, NOW), {
    bookingDate: "The date cannot be in the past",
  });
  assert.deepEqual(bookingFormProblems({ ...VALID, bookingDate: "2026-11-28" }, NOW), {
    bookingDate: "Choose a date within the next 30 days",
  });
});

test("only the half-hour slots from 8:00 am to 4:00 pm are times, and today's must be still to come", () => {
  assert.equal(VISIT_TIMES.length, 17);
  assert.equal(VISIT_TIMES[0], "08:00");
  assert.equal(VISIT_TIMES[16], "16:00");
  for (const visitTime of ["07:30", "16:30", "10:15"]) {
    assert.deepEqual(bookingFormProblems({ ...VALID, visitTime }, NOW), {
      visitTime: "Choose a time between 8:00 am and 4:00 pm",
    });
  }
  assert.deepEqual(bookingFormProblems({ ...VALID, bookingDate: "2026-10-28", visitTime: "10:00" }, MORNING_NOW), {
    visitTime: "That time has already passed today. Choose a later time or another day",
  });
});

test("the time menu groups morning and afternoon and marks today's past slots", () => {
  const [morning, afternoon] = visitTimeChoices("2026-10-28", MORNING_NOW);
  assert.equal(morning.label, "Morning");
  assert.deepEqual(morning.times.map((t) => t.value), ["08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00", "11:30"]);
  assert.deepEqual(morning.times.filter((t) => t.past).map((t) => t.value), ["08:00", "08:30", "09:00", "09:30", "10:00"]);
  assert.equal(afternoon.times[0].label, "12:00 pm");
  assert.equal(afternoon.times.some((t) => t.past), false);
  assert.equal(visitTimeChoices("2026-10-29", MORNING_NOW).every((g) => g.times.every((t) => !t.past)), true);
  assert.equal(noTimesLeft("2026-10-28", NOW), true, "23:30 UTC: nothing is left today");
  assert.equal(noTimesLeft("2026-10-29", NOW), false);
});

// ---------- wording ----------

test("dates read as plain days and times as words", () => {
  assert.equal(formatBookingDate("2026-10-31"), "31 Oct 2026");
  assert.equal(visitTimeLabel("08:00"), "8:00 am");
  assert.equal(visitTimeLabel("09:30"), "9:30 am");
  assert.equal(visitTimeLabel("12:00"), "12:00 pm");
  assert.equal(visitTimeLabel("16:00"), "4:00 pm");
  assert.equal(describeBookingWhen({ bookingDate: "2026-11-02", visitTime: "14:30" }), "2 Nov 2026 · 2:30 pm");
});

test("the booking and cancel questions name the bank, the date and the time", () => {
  assert.equal(describeBookingQuestion("Holy Spirit Blood Bank", "2026-11-02", "09:30"),
    "Donate at Holy Spirit Blood Bank on 2 Nov 2026 at 9:30 am?");
  assert.equal(describeCancelQuestion({ bloodBankName: "Holy Spirit Blood Bank", bookingDate: "2026-11-02",
    visitTime: "14:00" }), "Cancel your donation visit to Holy Spirit Blood Bank on 2 Nov 2026 at 2:00 pm?");
});

test("cancel is offered while booked and dated today or later, never after", () => {
  assert.equal(canCancelBooking({ status: "BOOKED", bookingDate: "2026-10-28" }, NOW), true);
  assert.equal(canCancelBooking({ status: "BOOKED", bookingDate: "2026-10-27" }, NOW), false);
  assert.equal(canCancelBooking({ status: "CANCELLED", bookingDate: "2026-11-02" }, NOW), false);
  assert.equal(canCancelBooking(null, NOW), false);
});

test("the dashboard shows a missing blood group as Not recorded and reloads on booking news only", () => {
  assert.equal(upcomingBloodGroupLabel(null), "Not recorded");
  assert.equal(upcomingBloodGroupLabel("AB-"), "AB-");
  assert.equal(refreshesBookings("DONATION_BOOKED"), true);
  assert.equal(refreshesBookings("DONATION_BOOKING_CANCELLED"), true);
  assert.equal(refreshesBookings("DONATION_BOOKING_REMINDER"), false);
  assert.equal(refreshesBookings("LOW_STOCK_ALERT"), false);
});
