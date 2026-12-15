/* BloodLink — the landing page's three figures (Business Rule 48), read from the server, never written into the page.
   While they load, or if the server cannot be reached (a hosted server asleep, say), each card shows a dash rather
   than a number nobody counted. */

export const FIGURE_PLACEHOLDER = '—';

/** One figure as the card shows it: the exact whole number with thousands separators ("1,208"), or the dash. */
export function formatLandingFigure(value) {
  return Number.isFinite(value) && value >= 0 ? Math.trunc(value).toLocaleString('en-GB') : FIGURE_PLACEHOLDER;
}

/** The three card figures from the server's answer, or dashes when there is none yet. */
export function landingFigures(stats) {
  return {
    registeredDonors: formatLandingFigure(stats?.registeredDonors),
    usableUnits: formatLandingFigure(stats?.usableUnits),
    requestsFulfilled: formatLandingFigure(stats?.requestsFulfilled),
  };
}
