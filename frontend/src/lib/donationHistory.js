/*
 * The Donor Portal's Donation History page (Business Rule 40): the donor's own donations, read from
 * GET /api/donors/me/donations, grouped by year as a timeline, with filters and two small summaries beside it.
 * Everything here is worked out from that list; a donation has a date but no time, so every date is a calendar
 * day (UTC). Bank colours come from bankShares, so a bank keeps the colour it has on the dashboard's donut.
 */
import { bankShares, daysBetween, WHOLE_BLOOD_UNIT_ML } from "./donorDashboard.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function isIsoDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/**
 * Every donation with a valid date, newest first, each numbered in the order given (1 = the first ever) and with
 * the days since the one before (null for the first). Two on one date keep their order from the server.
 */
export function numberedDonations(history) {
  const valid = (Array.isArray(history) ? history : []).filter((donation) => isIsoDate(donation?.donationDate));
  const oldestFirst = valid
    .map((donation, index) => ({ donation, index }))
    .sort((a, b) => a.donation.donationDate.localeCompare(b.donation.donationDate) || b.index - a.index)
    .map(({ donation }) => donation);
  return oldestFirst
    .map((donation, index) => ({
      ...donation,
      number: index + 1,
      daysSincePrevious: index === 0 ? null : daysBetween(oldestFirst[index - 1].donationDate, donation.donationDate),
    }))
    .reverse();
}

/** The line under a donation: "Your first donation", "Same day as the one before" or "121 days later". */
export function describeGap(daysSincePrevious) {
  if (daysSincePrevious === null || daysSincePrevious === undefined) return "Your first donation";
  if (daysSincePrevious === 0) return "Same day as the one before";
  return `${plural(daysSincePrevious, "day")} later`;
}

/** The date tile beside a donation: { day: "10", month: "Sep", weekday: "Thursday" } (UTC calendar day). */
export function dateTile(isoDate) {
  if (!isIsoDate(isoDate)) return { day: "", month: "", weekday: "" };
  const [year, month, day] = isoDate.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return { day: String(day), month: MONTHS[month - 1], weekday };
}

/** The years with a donation, newest first, as strings: the year filter's choices. */
export function donationYears(history) {
  return [...new Set(numberedDonations(history).map((donation) => donation.donationDate.slice(0, 4)))]
    .sort((a, b) => b.localeCompare(a));
}

/** The donations matching the filters: year "2026", month "01".."12" and a bank's name; an empty value means any. */
export function filterDonations(donations, { year = "", month = "", bank = "" } = {}) {
  return (Array.isArray(donations) ? donations : []).filter((donation) => {
    const [donationYear, donationMonth] = donation.donationDate.split("-");
    return (!year || donationYear === year) && (!month || donationMonth === month)
      && (!bank || donation.bloodBankName === bank);
  });
}

/** Donations grouped by year, newest year first, each with its count and units: the timeline's sections. */
export function groupByYear(donations) {
  const groups = [];
  (Array.isArray(donations) ? donations : []).forEach((donation) => {
    const year = donation.donationDate.slice(0, 4);
    let group = groups.find((item) => item.year === year);
    if (!group) {
      group = { year, donations: [], count: 0, units: 0 };
      groups.push(group);
    }
    group.donations.push(donation);
    group.count += 1;
    group.units += Number(donation.unitsDonated) || 0;
  });
  return groups.sort((a, b) => b.year.localeCompare(a.year));
}

/** "2 donations · 2 units" for a year's heading. */
export function describeYear(group) {
  return `${plural(group.count, "donation")} · ${plural(group.units, "unit")}`;
}

/**
 * Donations per year from the first year to this one, years with none included, oldest first: the "By year" bars.
 * Empty when there are no donations.
 */
export function donationsPerYear(history, todayIso) {
  const donations = numberedDonations(history);
  if (donations.length === 0) return [];
  const first = Number(donations[donations.length - 1].donationDate.slice(0, 4));
  const last = Math.max(Number(String(todayIso).slice(0, 4)) || first, Number(donations[0].donationDate.slice(0, 4)));
  const rows = [];
  for (let year = first; year <= last; year += 1) {
    const inYear = donations.filter((donation) => donation.donationDate.startsWith(String(year)));
    rows.push({ year: String(year), count: inYear.length,
      units: inYear.reduce((sum, donation) => sum + (Number(donation.unitsDonated) || 0), 0) });
  }
  return rows;
}

/** Each bank's colour by name, as bankShares gives it on the dashboard (no bank folded into "Other" here). */
export function bankColours(history) {
  const shares = bankShares(history, Number.POSITIVE_INFINITY);
  return { slices: shares.slices, colourOf: new Map(shares.slices.map((slice) => [slice.name, slice.colour])) };
}

/**
 * The four cards at the top: donations, units (with about how much blood, 450 ml a unit), banks given at and the
 * last donation with how long ago it was.
 */
export function historyCards(history, todayIso) {
  const donations = numberedDonations(history);
  const units = donations.reduce((sum, donation) => sum + (Number(donation.unitsDonated) || 0), 0);
  const ml = units * WHOLE_BLOOD_UNIT_ML;
  const banks = bankColours(history).slices;
  const last = donations[0] ?? null;
  const first = donations[donations.length - 1] ?? null;
  const daysAgo = last ? daysBetween(last.donationDate, todayIso) : null;
  let lastNote = "Book a visit on the Dashboard";
  if (daysAgo !== null) lastNote = daysAgo <= 0 ? "Today" : daysAgo === 1 ? "Yesterday" : `${plural(daysAgo, "day")} ago`;
  return {
    donations: donations.length,
    donationsNote: first ? `Since ${MONTHS[Number(first.donationDate.slice(5, 7)) - 1]} ${first.donationDate.slice(0, 4)}` : "No donations yet",
    units,
    unitsNote: ml === 0 ? "Units of whole blood" : ml < 1000 ? `About ${ml} ml in all` : `About ${Math.round(ml / 100) / 10} litres in all`,
    banks: banks.length,
    banksNote: banks.length === 0 ? "None visited yet" : banks.length === 1 ? banks[0].name : `Most at ${banks[0].name}`,
    lastDate: last?.donationDate ?? null,
    lastNote,
  };
}

/**
 * The Highlights panel: the first donation's date, the usual time between donations (the average gap, in whole
 * days; null until there are two) and the busiest year (the latest one on a tie). Null when there are none.
 */
export function historyHighlights(history) {
  const donations = numberedDonations(history);
  if (donations.length === 0) return null;
  const gaps = donations.map((donation) => donation.daysSincePrevious).filter((days) => days !== null);
  const perYear = new Map();
  donations.forEach((donation) => {
    const year = donation.donationDate.slice(0, 4);
    perYear.set(year, (perYear.get(year) || 0) + 1);
  });
  const [busiestYear, busiestCount] = [...perYear.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0];
  return {
    firstDate: donations[donations.length - 1].donationDate,
    averageGapDays: gaps.length ? Math.round(gaps.reduce((sum, days) => sum + days, 0) / gaps.length) : null,
    busiestYear,
    busiestCount,
  };
}

/** "About every 129 days", or a note that it needs a second donation. */
export function describeAverageGap(days) {
  if (days === null || days === undefined) return "After your second donation";
  return `About every ${plural(days, "day")}`;
}
