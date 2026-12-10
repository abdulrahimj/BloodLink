/* BloodLink — the Donor Dashboard's figures (Business Rule 42): the monthly trend, the recovery countdown, where the donor
   gave, how they answered appeals and how much of their blood group Makeni holds, as plain tested functions. Every date
   is a "YYYY-MM-DD" string judged in UTC, as the server judges them; nothing here decides eligibility, it only shows the
   server's answer (Business Rule 2). */

/** Business Rule 2's recovery window: eligible again on day 91 after a donation. */
export const RECOVERY_DAYS = 90;
/** The trend chart's period: a rolling twelve months, this one included. */
export const TREND_MONTHS = 12;
/** The bank donut keeps this many banks; any more are folded into "Other". */
export const MAX_BANK_SLICES = 4;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
  "November", "December"];
const DAY_MS = 86_400_000;
/* The donut's colours, given to banks in name order so a bank keeps its colour whatever its rank: navy, red, green,
   amber (the app's palette), then slate for "Other". */
const BANK_COLOURS = ["#1C3A5E", "#C8102E", "#1E7F45", "#D98A1F"];
const OTHER_COLOUR = "#98A2B3";

function isIsoDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function utcTime(isoDate) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

/** Whole days from one date to another (negative when the second is earlier). */
export function daysBetween(fromIso, toIso) {
  return Math.round((utcTime(toIso) - utcTime(fromIso)) / DAY_MS);
}

/** "12 Jan 2027". */
export function formatDay(isoDate) {
  if (!isIsoDate(isoDate)) return "";
  const [year, month, day] = isoDate.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

/** "February 2025", for "Since …". */
export function formatMonthYear(isoDate) {
  if (!isIsoDate(isoDate)) return "";
  const [year, month] = isoDate.split("-").map(Number);
  return `${MONTHS_LONG[month - 1]} ${year}`;
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** The first day of the month `offset` months from the given month, as { year, month } (month 0-11). */
function shiftMonth(year, month, offset) {
  const total = year * 12 + month + offset;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
}

/**
 * The trend chart's bars: one per month for the last `months` months ending with today's, oldest first, each with
 * its donations and units. Months with none are zero, so the axis never skips a month.
 */
export function monthlyDonationSeries(history, todayIso, months = TREND_MONTHS) {
  const [year, month] = todayIso.split("-").map(Number);
  const series = [];
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const at = shiftMonth(year, month - 1, -offset);
    const key = `${at.year}-${String(at.month + 1).padStart(2, "0")}`;
    series.push({ key, label: MONTHS[at.month], year: at.year, count: 0, units: 0 });
  }
  const byKey = new Map(series.map((item) => [item.key, item]));
  (Array.isArray(history) ? history : []).forEach((donation) => {
    if (!isIsoDate(donation?.donationDate)) return;
    const item = byKey.get(donation.donationDate.slice(0, 7));
    if (!item) return;
    item.count += 1;
    item.units += Number(donation.unitsDonated) || 0;
  });
  return series;
}

/** Where a date falls on the trend's axis, in months from the start of the first bar (the 1st is .0, mid-month .5). */
function monthPosition(isoDate, firstKey) {
  const [year, month, day] = isoDate.split("-").map(Number);
  const [firstYear, firstMonth] = firstKey.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return (year - firstYear) * 12 + (month - firstMonth) + (day - 1) / daysInMonth;
}

/**
 * The recovery periods to shade behind the trend's bars: from each donation to the day it ends (eligible again on
 * day 91), on the chart's month axis, clipped to it and merged where they overlap. Shows at a glance why months
 * after a donation are empty.
 */
export function recoveryBands(history, series) {
  if (!series.length) return [];
  const firstKey = series[0].key;
  const end = series.length;
  const bands = (Array.isArray(history) ? history : [])
    .map((donation) => donation?.donationDate)
    .filter(isIsoDate)
    .map((date) => {
      const until = new Date(utcTime(date) + (RECOVERY_DAYS + 1) * DAY_MS).toISOString().slice(0, 10);
      return { start: monthPosition(date, firstKey), end: monthPosition(until, firstKey) };
    })
    .filter((band) => band.end > 0 && band.start < end)
    .map((band) => ({ start: Math.max(0, band.start), end: Math.min(end, band.end) }))
    .sort((a, b) => a.start - b.start);

  const merged = [];
  bands.forEach((band) => {
    const last = merged[merged.length - 1];
    if (last && band.start <= last.end) last.end = Math.max(last.end, band.end);
    else merged.push({ ...band });
  });
  return merged;
}

/**
 * The recovery panel: "first" (never donated, so eligible now), "eligible" (donated before, recovery over) or
 * "recovering", read from the server's eligibilityStatus, with the day count and the countdown for the ring.
 */
export function describeRecovery(profile, todayIso) {
  const lastDonationDate = isIsoDate(profile?.lastDonationDate) ? profile.lastDonationDate : null;
  const eligibleFrom = isIsoDate(profile?.eligibleSince) ? profile.eligibleSince : null;
  if (profile?.eligibilityStatus === "ELIGIBLE") {
    return {
      state: lastDonationDate ? "eligible" : "first",
      lastDonationDate,
      eligibleFrom,
      daysSince: lastDonationDate ? Math.max(0, daysBetween(lastDonationDate, todayIso)) : null,
      day: RECOVERY_DAYS,
      daysLeft: 0,
      progress: 1,
    };
  }
  const daysSince = lastDonationDate ? Math.max(0, daysBetween(lastDonationDate, todayIso)) : 0;
  const daysLeft = eligibleFrom ? Math.max(1, daysBetween(todayIso, eligibleFrom)) : RECOVERY_DAYS + 1 - daysSince;
  return {
    state: "recovering",
    lastDonationDate,
    eligibleFrom,
    daysSince,
    day: Math.min(RECOVERY_DAYS, daysSince),
    daysLeft,
    progress: Math.min(1, daysSince / (RECOVERY_DAYS + 1)),
  };
}

/** The recovery panel's words for each state. */
export function describeRecoveryText(recovery) {
  if (recovery.state === "first") {
    return {
      title: "You can donate now",
      detail: "You haven't donated yet. Book your first visit and a blood bank will test your blood group.",
      tip: "Before you go: eat a good meal, drink plenty of water and bring an ID.",
    };
  }
  if (recovery.state === "eligible") {
    return {
      title: "You can donate again",
      detail: `Your 90-day recovery ended on ${formatDay(recovery.eligibleFrom)}. `
        + `It has been ${plural(recovery.daysSince, "day")} since your last donation.`,
      tip: "Before you go: eat a good meal, drink plenty of water and bring an ID.",
    };
  }
  return {
    title: "Your body is recovering",
    detail: `You can donate again on ${formatDay(recovery.eligibleFrom)}, in ${plural(recovery.daysLeft, "day")}.`,
    tip: "Eat iron-rich food such as beans, leafy greens and fish, and drink plenty of water.",
  };
}

/** The fifth summary card, "Next donation": a countdown while recovering, otherwise "Now". */
export function nextDonationCard(recovery) {
  if (recovery.state === "recovering") {
    return { tone: "amber", figure: plural(recovery.daysLeft, "day"), note: `From ${formatDay(recovery.eligibleFrom)}` };
  }
  return { tone: "green", figure: "Now", note: "Ready today" };
}

/** How the donor answered an appeal: "ACCEPTED", "DECLINED" or null when they have not answered. */
export function appealAnswer(appeal) {
  if (appeal?.response === "ACCEPTED" || appeal?.response === "DECLINED") return appeal.response;
  return appeal?.accepted ? "ACCEPTED" : null;
}

/** The appeals chart: how many the donor received, said yes to, said no to and has not answered. */
export function appealTally(appeals) {
  const list = (Array.isArray(appeals) ? appeals : []).filter((item) => item?.type === undefined
    || item.type === "DONATION_APPEAL");
  const tally = { received: list.length, accepted: 0, declined: 0, unanswered: 0 };
  list.forEach((appeal) => {
    const answer = appealAnswer(appeal);
    if (answer === "ACCEPTED") tally.accepted += 1;
    else if (answer === "DECLINED") tally.declined += 1;
    else tally.unanswered += 1;
  });
  return tally;
}

/** The appeals chart's four columns, in reading order, with the app's colours. */
export function appealColumns(tally) {
  return [
    { key: "received", label: "Received", value: tally.received, palette: "navy" },
    { key: "accepted", label: "Said yes", value: tally.accepted, palette: "green" },
    { key: "declined", label: "Said no", value: tally.declined, palette: "slate" },
    { key: "unanswered", label: "Not answered", value: tally.unanswered, palette: "amber" },
  ];
}

/** The newest appeal, for the dashboard's appeal card, or null. */
export function latestAppeal(appeals) {
  const list = (Array.isArray(appeals) ? appeals : []).filter((item) => item?.createdAt);
  if (!list.length) return null;
  return list.reduce((newest, item) => (item.createdAt > newest.createdAt ? item : newest));
}

/**
 * The "Where you gave" donut: donations per blood bank, most first, any beyond MAX_BANK_SLICES folded into "Other".
 * Colours follow the bank (name order), not its rank, so a bank keeps its colour as the counts change.
 */
export function bankShares(history, maxSlices = MAX_BANK_SLICES) {
  const counts = new Map();
  (Array.isArray(history) ? history : []).forEach((donation) => {
    const name = donation?.bloodBankName || "Unknown blood bank";
    counts.set(name, (counts.get(name) || 0) + 1);
  });
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  const colourOf = new Map([...counts.keys()].sort((a, b) => a.localeCompare(b))
    .map((name, index) => [name, BANK_COLOURS[index] ?? OTHER_COLOUR]));
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const kept = ranked.length > maxSlices ? ranked.slice(0, maxSlices - 1) : ranked;
  const rest = ranked.slice(kept.length);
  const slices = kept.map(([name, count]) => ({ name, count, colour: colourOf.get(name) }));
  if (rest.length) {
    slices.push({ name: `Other (${plural(rest.length, "bank")})`, count: rest.reduce((sum, [, n]) => sum + n, 0),
      colour: OTHER_COLOUR });
  }
  // Every colour is used once: a bank past the fourth by name keeps slate only when it is folded into "Other".
  const used = new Set();
  slices.forEach((slice) => {
    if (used.has(slice.colour)) slice.colour = BANK_COLOURS.find((colour) => !used.has(colour)) ?? OTHER_COLOUR;
    used.add(slice.colour);
  });
  return {
    total,
    slices: slices.map((slice) => ({ ...slice, pct: total ? Math.round((slice.count / total) * 100) : 0 })),
  };
}

/**
 * The "your blood group across Makeni" gauge, from GET /api/donors/me/group-need. The scale runs from 0 to twice the
 * Low threshold, or further when the city holds more, so the marker never leaves the dial; the zones are Business
 * Rule 3's Critical / Low / Healthy, judged on the server. One citywide figure only: nothing is said about any one bank.
 */
export function describeGroupNeed(need) {
  if (!need || !need.bloodType || need.usableUnits === null || need.usableUnits === undefined) {
    return { state: "unknown" };
  }
  const units = Math.max(0, Number(need.usableUnits) || 0);
  const criticalBelow = need.criticalBelow ?? 15;
  const lowBelow = need.lowBelow ?? 40;
  const scaleMax = Math.max(lowBelow * 2, Math.ceil((units * 1.25) / 20) * 20);
  const level = need.status === "CRITICAL" ? "critical" : need.status === "LOW" ? "low" : "healthy";
  const headline = {
    critical: `Makeni urgently needs ${need.bloodType} donors`,
    low: `${need.bloodType} stock is running low`,
    healthy: `${need.bloodType} stock is healthy right now`,
  }[level];
  return {
    state: "ready",
    bloodType: need.bloodType,
    units,
    level,
    label: { critical: "Critical", low: "Low", healthy: "Healthy" }[level],
    headline,
    scaleMax,
    marker: Math.min(1, units / scaleMax),
    zones: [
      { level: "critical", from: 0, to: criticalBelow / scaleMax },
      { level: "low", from: criticalBelow / scaleMax, to: lowBelow / scaleMax },
      { level: "healthy", from: lowBelow / scaleMax, to: 1 },
    ],
    criticalBelow,
    lowBelow,
  };
}

/** The Certificate summary card: progress towards the five-donation certificate (Business Rule 40), e.g. "3 of 5" and "2 more donations". */
export function milestoneSummary(milestone, goal = 5) {
  if (milestone?.earned) {
    return { percent: 100, figure: "Earned", note: "View and print it" };
  }
  const progress = Math.max(0, Math.min(goal, milestone?.progress ?? 0));
  const left = goal - progress;
  return {
    percent: Math.round((progress / goal) * 100),
    figure: `${progress} of ${goal}`,
    note: plural(left, "more donation"),
  };
}

/**
 * Whose blood a donor's red cells can be given to, by ABO and RhD group: O- to everyone, AB+ to AB+ alone. The
 * standard red-cell compatibility table, shown on the Blood Group card so the donor sees who their group can help.
 */
export const RED_CELL_RECIPIENTS = {
  "O-": ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"],
  "O+": ["O+", "A+", "B+", "AB+"],
  "A-": ["A-", "A+", "AB-", "AB+"],
  "A+": ["A+", "AB+"],
  "B-": ["B-", "B+", "AB-", "AB+"],
  "B+": ["B+", "AB+"],
  "AB-": ["AB-", "AB+"],
  "AB+": ["AB+"],
};

/** About how much one unit of whole blood is, in millilitres (a standard 450 ml bag). */
export const WHOLE_BLOOD_UNIT_ML = 450;

/**
 * The Blood Group card's note and chips: "Gives to 4 groups" with a chip per group (their own first, so it can be
 * highlighted). O- reads "Universal donor" with one "All 8 groups" chip, since eight chips would not fit; a donor
 * with no tested group gets one dashed "Not tested yet" chip.
 */
export function bloodGroupGiving(bloodType) {
  const recipients = RED_CELL_RECIPIENTS[bloodType];
  if (!recipients) {
    return { note: "Tested when you give", chips: [{ label: "Not tested yet", kind: "pending" }] };
  }
  if (bloodType === "O-") {
    return { note: "Universal donor", chips: [{ label: "All 8 groups", kind: "self" }] };
  }
  const note = recipients.length === 1 ? `Gives to ${bloodType} only` : `Gives to ${recipients.length} groups`;
  return { note, chips: recipients.map((group) => ({ label: group, kind: group === bloodType ? "self" : "other" })) };
}

/**
 * The Units Given card: about how much blood that is ("About 1.4 litres in all"; under a litre in ml) and the
 * units given this calendar year (UTC), counted from the donation history.
 */
export function unitsSummary(history, totalUnits, todayIso) {
  const units = Math.max(0, Number(totalUnits) || 0);
  const ml = units * WHOLE_BLOOD_UNIT_ML;
  let note = "Units of whole blood";
  if (ml > 0 && ml < 1000) note = `About ${ml} ml in all`;
  else if (ml >= 1000) note = `About ${String(Math.round(ml / 100) / 10)} litres in all`;
  const year = String(todayIso).slice(0, 4);
  const thisYear = (Array.isArray(history) ? history : [])
    .filter((donation) => isIsoDate(donation?.donationDate) && donation.donationDate.slice(0, 4) === year)
    .reduce((sum, donation) => sum + (Number(donation.unitsDonated) || 0), 0);
  return { note, thisYear, caption: `${thisYear} this year` };
}

/**
 * The Certificate card's five segments: one lit per donation towards the certificate, all five once it is earned.
 */
export function milestoneSegments(milestone, goal = 5) {
  const lit = milestone?.earned ? goal : Math.max(0, Math.min(goal, milestone?.progress ?? 0));
  return Array.from({ length: goal }, (_, index) => index < lit);
}

/** A short spoken summary of the trend for screen readers and the chart's title. */
export function describeTrend(series) {
  const count = series.reduce((sum, item) => sum + item.count, 0);
  if (!count) return "No donations in the last 12 months.";
  const months = series.filter((item) => item.count > 0).map((item) => `${item.label} ${item.year}: ${item.count}`);
  return `${plural(count, "donation")} in the last 12 months. ${months.join(", ")}.`;
}
