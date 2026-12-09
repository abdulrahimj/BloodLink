import { test } from "node:test";
import assert from "node:assert/strict";
import {
  flattenMenuOptions, selectedMenuIndex, chosenMenuIndex, menuTriggerLabel, nextMenuIndex, typeaheadIndex, menuPlacement,
  MENU_MAX_HEIGHT, MENU_MIN_HEIGHT, MENU_GAP, MENU_EDGE_MARGIN,
} from "./filterMenu.js";

const GROUPS = [
  { heading: "Blood Banks", options: [
    { value: "bank:1", label: "Holy Spirit Blood Bank" },
    { value: "bank:2", label: "Makeni Regional Blood Bank" },
  ] },
  { heading: "Hospitals", options: [
    { value: "hospital:1", label: "Holy Spirit Hospital" },
    { value: "hospital:2", label: "Makeni Regional Hospital" },
  ] },
];
const OPTIONS = flattenMenuOptions("All facilities", GROUPS);

test("the All option comes first, then every group's options in order", () => {
  assert.deepEqual(OPTIONS.map((o) => o.value), ["", "bank:1", "bank:2", "hospital:1", "hospital:2"]);
  assert.equal(OPTIONS[0].label, "All facilities");
  assert.deepEqual(flattenMenuOptions("All roles", []), [{ value: "", label: "All roles" }]);
});

test("a menu with no All option is just its options, and its chosen value is matched exactly (numbers too)", () => {
  const sizes = flattenMenuOptions(null, [{ options: [10, 13].map((n) => ({ value: n, label: String(n) })) }]);
  assert.deepEqual(sizes.map((o) => o.value), [10, 13]);
  assert.equal(menuTriggerLabel(sizes, 13), "13");
  assert.equal(selectedMenuIndex(sizes, 13), 1);
  assert.equal(selectedMenuIndex(sizes, "13"), 0);
  assert.equal(menuTriggerLabel(sizes, 99), "10");
  assert.equal(menuTriggerLabel([], ""), "");
});

test("a form field with a placeholder shows it until an option is chosen, and nothing counts as chosen", () => {
  const hospitals = flattenMenuOptions(null, [{ options: [{ value: "h1", label: "Holy Spirit Hospital" }] }]);
  assert.equal(menuTriggerLabel(hospitals, "", "Select a hospital…"), "Select a hospital…");
  assert.equal(chosenMenuIndex(hospitals, ""), -1);
  assert.equal(menuTriggerLabel(hospitals, "h1", "Select a hospital…"), "Holy Spirit Hospital");
  assert.equal(chosenMenuIndex(hospitals, "h1"), 0);
  assert.equal(menuTriggerLabel([], "", "Select a hospital…"), "Select a hospital…");
});

test("the closed menu shows the chosen option, or All when nothing or an unknown value is chosen", () => {
  assert.equal(menuTriggerLabel(OPTIONS, "hospital:1"), "Holy Spirit Hospital");
  assert.equal(menuTriggerLabel(OPTIONS, ""), "All facilities");
  assert.equal(menuTriggerLabel(OPTIONS, "bank:deleted"), "All facilities");
  assert.equal(selectedMenuIndex(OPTIONS, "bank:2"), 2);
  assert.equal(selectedMenuIndex(OPTIONS, "nope"), 0);
});

test("the arrow keys move one option and stop at the ends; Home and End jump; other keys are not navigation", () => {
  assert.equal(nextMenuIndex("ArrowDown", 0, 5), 1);
  assert.equal(nextMenuIndex("ArrowDown", 4, 5), 4);
  assert.equal(nextMenuIndex("ArrowUp", 0, 5), 0);
  assert.equal(nextMenuIndex("ArrowUp", 3, 5), 2);
  assert.equal(nextMenuIndex("Home", 3, 5), 0);
  assert.equal(nextMenuIndex("PageUp", 3, 5), 0);
  assert.equal(nextMenuIndex("End", 1, 5), 4);
  assert.equal(nextMenuIndex("PageDown", 1, 5), 4);
  assert.equal(nextMenuIndex("Enter", 1, 5), null);
  assert.equal(nextMenuIndex("a", 1, 5), null);
  assert.equal(nextMenuIndex("ArrowDown", 0, 0), null);
});

test("typing one letter moves to the next option starting with it, wrapping round, ignoring case", () => {
  assert.equal(typeaheadIndex(OPTIONS, "h", 0), 1);
  assert.equal(typeaheadIndex(OPTIONS, "H", 1), 3);
  assert.equal(typeaheadIndex(OPTIONS, "h", 3), 1);
  assert.equal(typeaheadIndex(OPTIONS, "m", 0), 2);
  assert.equal(typeaheadIndex(OPTIONS, "hh", 1), 3);
});

test("typing several letters narrows to the first match, and may keep the current option", () => {
  assert.equal(typeaheadIndex(OPTIONS, "holy spirit h", 0), 3);
  assert.equal(typeaheadIndex(OPTIONS, "makeni regional h", 2), 4);
  assert.equal(typeaheadIndex(OPTIONS, "ho", 1), 1);
});

test("typing something nothing starts with leaves the active option where it is", () => {
  assert.equal(typeaheadIndex(OPTIONS, "z", 2), -1);
  assert.equal(typeaheadIndex(OPTIONS, "", 2), -1);
  assert.equal(typeaheadIndex([], "a", 0), -1);
});

const VIEWPORT = { width: 1366, height: 768 };
const box = (left, top, width = 200, height = 36) => ({ left, top, width, right: left + width, bottom: top + height });

test("the list opens below the button, lined up with its left edge, at least as wide as it", () => {
  const p = menuPlacement({ trigger: box(600, 140), viewport: VIEWPORT, menu: { width: 150, height: 220 } });
  assert.equal(p.openUp, false);
  assert.equal(p.top, 176 + MENU_GAP);
  assert.equal(p.bottom, null);
  assert.equal(p.left, 600);
  assert.equal(p.width, 200);
  assert.equal(p.maxHeight, MENU_MAX_HEIGHT);
});

test("a list wider than the button keeps its own width", () => {
  const p = menuPlacement({ trigger: box(600, 140), viewport: VIEWPORT, menu: { width: 280, height: 220 } });
  assert.equal(p.width, 280);
  assert.equal(p.left, 600);
});

test("near the right edge the list lines up with the button's right edge instead", () => {
  const p = menuPlacement({ trigger: box(1150, 140), viewport: VIEWPORT, menu: { width: 300, height: 220 } });
  assert.equal(p.left, 1350 - 300);
});

test("a list wider than the window is narrowed to it and kept inside the margins", () => {
  const p = menuPlacement({ trigger: box(20, 300, 170), viewport: { width: 360, height: 740 }, menu: { width: 500, height: 200 } });
  assert.equal(p.width, 360 - 2 * MENU_EDGE_MARGIN);
  assert.equal(p.left, MENU_EDGE_MARGIN);
});

test("with too little room below and more above, the list opens upwards", () => {
  const p = menuPlacement({ trigger: box(600, 650), viewport: VIEWPORT, menu: { width: 200, height: 300 } });
  assert.equal(p.openUp, true);
  assert.equal(p.top, null);
  assert.equal(p.bottom, 768 - 650 + MENU_GAP);
  assert.equal(p.maxHeight, MENU_MAX_HEIGHT);
});

test("a short list that fits below opens below even when there is more room above", () => {
  const p = menuPlacement({ trigger: box(600, 600), viewport: VIEWPORT, menu: { width: 200, height: 100 } });
  assert.equal(p.openUp, false);
});

test("the height is capped by the room on its side, but never made unusably short", () => {
  const roomy = menuPlacement({ trigger: box(600, 140), viewport: { width: 1366, height: 400 }, menu: { width: 200, height: 600 } });
  assert.equal(roomy.maxHeight, 400 - 176 - MENU_GAP - MENU_EDGE_MARGIN);
  const cramped = menuPlacement({ trigger: box(600, 100), viewport: { width: 1366, height: 220 }, menu: { width: 200, height: 600 } });
  assert.equal(cramped.maxHeight, MENU_MIN_HEIGHT);
});
