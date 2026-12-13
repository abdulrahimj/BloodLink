/* BloodLink — where a visit starts. Opening BloodLink afresh (typing localhost:5173, a bookmark or a link) always shows
   the landing page, signed in or not (the project owner's request, December 2026): the address bar often fills in the
   last address visited, such as localhost:5173/#login, so the screen in the hash is dropped. A refresh or the back and
   forward buttons keep the screen the person was on, so refreshing a dashboard never leaves it. */

/**
 * How the page was opened, from the browser's navigation record: "navigate" (typed, bookmark, link), "reload" or
 * "back_forward"; null when the browser does not say.
 */
export function navigationTypeOf(perf = globalThis.performance) {
  try {
    return perf?.getEntriesByType?.("navigation")?.[0]?.type ?? null;
  } catch {
    return null;
  }
}

/** True when this visit should start on the landing page: anything but a refresh or a back / forward step. */
export function opensOnLanding(navigationType) {
  return navigationType !== "reload" && navigationType !== "back_forward";
}

/**
 * The address to show instead, without its screen ("/#login" → "/"), when the visit starts on the landing page and
 * the address names a screen; otherwise null (nothing to change).
 */
export function landingAddress({ navigationType, pathname, search, hash }) {
  if (!hash || hash === "#" || !opensOnLanding(navigationType)) return null;
  return `${pathname}${search}`;
}
