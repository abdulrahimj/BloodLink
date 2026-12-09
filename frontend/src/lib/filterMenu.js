/* BloodLink — the filter menu's rules (components/FilterMenu.jsx) as plain functions tested by npm test: the options in
   order, the text on the closed menu, where the arrow keys and typed letters move, and where the open list is placed. */

/** The tallest the open list grows before it scrolls, in pixels. */
export const MENU_MAX_HEIGHT = 320;
/** The shortest the list is ever made, however little room there is: three options and a bit, so it stays usable. */
export const MENU_MIN_HEIGHT = 140;
/** Gap between the button and the list, and the space always kept clear at the window's edges, in pixels. */
export const MENU_GAP = 6;
export const MENU_EDGE_MARGIN = 8;

/**
 * Every option in the order it is shown: the "All" option (value "") first, then each group's options. A menu with
 * no "All" (allLabel null or undefined — a page size, say) is just its groups' options.
 * The arrow keys, typed letters and the list's ids all count positions in this one list.
 */
export function flattenMenuOptions(allLabel, groups) {
  const options = groups.flatMap((group) => group.options);
  return allLabel == null ? options : [{ value: "", label: allLabel }, ...options];
}

/** Where the chosen value sits in the list; the first option (0) when nothing, or a value no longer offered, is chosen. */
export function selectedMenuIndex(options, value) {
  const index = options.findIndex((option) => option.value === value);
  return index === -1 ? 0 : index;
}

/** Where the chosen value sits in the list, or -1 when no option holds it (a form field nobody has filled in yet). */
export function chosenMenuIndex(options, value) {
  return options.findIndex((option) => option.value === value);
}

/**
 * The text on the closed menu: the chosen option's name. When none is chosen, the placeholder if the menu has one
 * ("Select a hospital…", a form field still to fill in), otherwise the first option's ("All …").
 */
export function menuTriggerLabel(options, value, placeholder = null) {
  const chosen = chosenMenuIndex(options, value);
  if (chosen !== -1) return options[chosen].label;
  if (placeholder != null) return placeholder;
  return options.length ? options[0].label : "";
}

/**
 * The option a navigation key moves to: down and up one at a time, stopping at the ends rather than jumping round
 * (so holding a key never loops past what the user was looking for); Home/PageUp the first, End/PageDown the last.
 * null for any other key, so the caller knows the key was not one of these.
 */
export function nextMenuIndex(key, index, count) {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowDown": return Math.min(index + 1, count - 1);
    case "ArrowUp": return Math.max(index - 1, 0);
    case "Home":
    case "PageUp": return 0;
    case "End":
    case "PageDown": return count - 1;
    default: return null;
  }
}

/**
 * Type to jump, as in a native menu: the option whose name starts with what was typed (ignoring case).
 * A single letter, or the same letter pressed again and again, moves to the NEXT match after the current option,
 * wrapping round, so "h h" steps through Holy Spirit Blood Bank, Holy Spirit Hospital, Hospital Staff…
 * Several different letters ("holy spirit h") narrow it down and may keep the current option if it still matches.
 * -1 when nothing matches, so the active option stays where it was.
 */
export function typeaheadIndex(options, typed, fromIndex) {
  const text = typed.toLocaleLowerCase();
  if (!text || options.length === 0) return -1;
  const repeatedLetter = [...text].every((character) => character === text[0]);
  const search = repeatedLetter ? text[0] : text;
  const start = repeatedLetter ? fromIndex + 1 : fromIndex;
  for (let step = 0; step < options.length; step += 1) {
    const index = (((start + step) % options.length) + options.length) % options.length;
    if (options[index].label.toLocaleLowerCase().startsWith(search)) return index;
  }
  return -1;
}

/**
 * Where the open list goes, in window coordinates (it is drawn above everything, so no panel edge can cut it off).
 * - Below the button, unless the list does not fit there, there is more room above, and so it opens upwards.
 * - Its height is capped by the room on that side (never under MENU_MIN_HEIGHT, never over MENU_MAX_HEIGHT); past
 *   that it scrolls inside.
 * - At least as wide as the button, never wider than the window less its margins.
 * - Lined up with the button's left edge; if that would run off the right of the window, with its right edge
 *   instead; failing both, pushed in to keep the margin.
 * trigger: the button's box ({ top, bottom, left, right, width }); viewport: { width, height };
 * menu: the list's natural size ({ width, height }) before any of this is applied.
 */
export function menuPlacement({ trigger, viewport, menu }) {
  const roomBelow = viewport.height - trigger.bottom - MENU_GAP - MENU_EDGE_MARGIN;
  const roomAbove = trigger.top - MENU_GAP - MENU_EDGE_MARGIN;
  const wanted = Math.min(menu.height, MENU_MAX_HEIGHT);
  const openUp = wanted > roomBelow && roomAbove > roomBelow;
  const room = openUp ? roomAbove : roomBelow;
  const maxHeight = Math.max(MENU_MIN_HEIGHT, Math.min(MENU_MAX_HEIGHT, Math.floor(room)));

  const width = Math.min(Math.max(menu.width, trigger.width), viewport.width - 2 * MENU_EDGE_MARGIN);
  let left = trigger.left;
  if (left + width > viewport.width - MENU_EDGE_MARGIN) left = trigger.right - width;
  left = Math.min(Math.max(left, MENU_EDGE_MARGIN), viewport.width - MENU_EDGE_MARGIN - width);

  return openUp
    ? { openUp, maxHeight, width, left, top: null, bottom: viewport.height - trigger.top + MENU_GAP }
    : { openUp, maxHeight, width, left, top: trigger.bottom + MENU_GAP, bottom: null };
}
