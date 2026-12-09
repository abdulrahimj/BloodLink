import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  flattenMenuOptions, chosenMenuIndex, menuTriggerLabel, nextMenuIndex, typeaheadIndex, menuPlacement,
} from "../lib/filterMenu.js";

/**
 * A filter drop-down with a designed list, in place of the browser's own <select>, whose open list each operating
 * system draws itself (plain grey on Windows) and no page can restyle.
 *
 * Behaves like a native menu, following the WAI-ARIA "select-only combobox" pattern: the button opens a listbox;
 * Up/Down, Home/End and typed letters move through it; Enter or Space chooses; Escape closes and returns to the
 * button; Tab, a click elsewhere, scrolling the page or resizing the window closes it without changing anything.
 * A screen reader hears the menu's name and current value on the button, then each option and whether it is chosen.
 *
 * Props:
 * - ariaLabel: what the menu filters ("Filter by role"), read before its value.
 * - allLabel: the first option, value "" ("All roles"); leave it out for a menu with no "All" (a page size).
 * - groups: [{ heading?, options: [{ value, label, tone?, icon?, tag? }] }] — a heading is shown above its group; a
 *   tone draws a coloured dot before the label (fm-dot--<tone>), an icon a small picture, a tag a small grey label
 *   after it ("Current", the value a form field started from).
 * - value / onChange(value): the chosen value, "" for All. onChange is called only when it changes.
 * - className: on the outer element, so the page can size it as a flex item; buttonClassName: on the button, for the
 *   page's own look. A filter menu with "All" gets is-set on its button while something else is chosen (to tint it).
 * - compact: a narrow list, for short values such as page sizes.
 * - As a form field: id (on the button, so the field's <label htmlFor> opens it and a dialog can focus it),
 *   placeholder (shown, greyed, until an option is chosen; it is not itself an option), invalid (red border and
 *   aria-invalid, for a field the server refused).
 * Logic (placement, keys, typing) is in lib/filterMenu.js, tested.
 */
export default function FilterMenu({
  ariaLabel, allLabel = null, groups, value, onChange, className = "", buttonClassName = "", compact = false,
  id, placeholder = null, invalid = false,
}) {
  const baseId = useId();
  const options = flattenMenuOptions(allLabel, groups);
  // The chosen option (-1 when a form field is not filled in yet); the list opens on it, or on the first option.
  const chosen = chosenMenuIndex(options, value);
  const selected = chosen === -1 ? 0 : chosen;
  const hasMarkers = options.some((option) => option.tone || option.icon);
  const isSet = allLabel != null && value !== "";
  const showsPlaceholder = chosen === -1 && placeholder != null;

  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(selected);
  const [placement, setPlacement] = useState(null);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const listRef = useRef(null);
  const typed = useRef({ text: "", timer: 0 });

  const listId = `${baseId}-list`;
  const optionId = (index) => `${baseId}-option-${index}`;

  /** Opens the list with the given option highlighted (by default the chosen one). */
  function openMenu(index = selected) {
    setActive(index);
    setPlacement(null);
    setOpen(true);
  }

  /** Closes the list; back to the button only when the user closed it from the keyboard or by choosing. */
  function closeMenu(returnFocus) {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }

  /** Chooses an option: closes the list and reports the new value, if it is new. */
  function choose(index) {
    closeMenu(true);
    const next = options[index]?.value;
    if (next !== undefined && next !== value) onChange(next);
  }

  /** Type to jump: letters typed within half a second of each other are one search (as in a native menu). */
  function typeahead(character, from) {
    window.clearTimeout(typed.current.timer);
    typed.current.text += character;
    typed.current.timer = window.setTimeout(() => { typed.current.text = ""; }, 500);
    return typeaheadIndex(options, typed.current.text, from);
  }

  // Before the opened list is painted: measure its natural size (it is drawn hidden first) and place it beside the
  // button. It is positioned against the window (position: fixed), so no panel or table edge can cut it off.
  // Once placed, and so visible (a hidden element cannot take focus), the keyboard focus moves into it.
  useLayoutEffect(() => {
    if (!open || !listRef.current || !buttonRef.current) return;
    const list = listRef.current;
    if (!placement) {
      setPlacement(menuPlacement({
        trigger: buttonRef.current.getBoundingClientRect(),
        viewport: { width: document.documentElement.clientWidth, height: window.innerHeight },
        menu: { width: list.offsetWidth, height: list.scrollHeight },
      }));
    } else if (!list.contains(document.activeElement)) {
      list.focus({ preventScroll: true });
    }
  }, [open, placement]);

  // Keeps the highlighted option in view as the keys move it through a list that scrolls.
  useEffect(() => {
    if (open && placement) document.getElementById(optionId(active))?.scrollIntoView({ block: "nearest" });
  }, [open, placement, active]); // eslint-disable-line react-hooks/exhaustive-deps

  // While open: a press outside, the page scrolling (the list would be left floating) or the window resizing closes it.
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => { if (!rootRef.current?.contains(event.target)) closeMenu(false); };
    const onScroll = (event) => { if (!listRef.current?.contains(event.target)) closeMenu(false); };
    const onResize = () => closeMenu(false);
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  useEffect(() => () => window.clearTimeout(typed.current.timer), []);

  /** Keys on the button: the arrows open the list (as on a native menu); a letter opens it at its match; Escape closes. */
  function onButtonKeyDown(event) {
    if (event.key === "Escape" && open) {
      // Closes only the menu, not a dialog it sits in (which also listens for Escape).
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      openMenu();
    } else if (event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const match = typeahead(event.key, selected);
      openMenu(match === -1 ? selected : match);
    }
  }

  /** Keys inside the open list. */
  function onListKeyDown(event) {
    const moved = nextMenuIndex(event.key, active, options.length);
    if (moved !== null) {
      event.preventDefault();
      setActive(moved);
    } else if (event.key === "Enter" || (event.key === " " && !typed.current.text)) {
      event.preventDefault();
      choose(active);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
    } else if (event.key === "Tab") {
      // Focus goes back to the button first, so Tab then moves on from it to the next control, as from a native
      // drop-down — and a dialog that keeps Tab inside itself sees focus on one of its own controls, not the list.
      closeMenu(true);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const match = typeahead(event.key, active);
      if (match !== -1) setActive(match);
    }
  }

  /** One option row: a marker (dot or icon) when the menu has any, the name, and a tick on the chosen one. */
  function renderOption(option, index) {
    const isSelected = index === chosen;
    return (
      <div
        key={option.value === "" ? "all" : option.value} id={optionId(index)} role="option" aria-selected={isSelected}
        className={`fm-option${index === active ? " is-active" : ""}${isSelected ? " is-selected" : ""}`}
        onMouseMove={() => { if (active !== index) setActive(index); }}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => choose(index)}
      >
        {hasMarkers && (
          <span className="fm-lead" aria-hidden="true">
            {option.icon ?? (option.tone ? <span className={`fm-dot fm-dot--${option.tone}`} /> : null)}
          </span>
        )}
        <span className="fm-label" title={option.label}>{option.label}</span>
        {option.tag && <span className="fm-tag">{option.tag}</span>}
        {isSelected && <CheckIcon />}
      </div>
    );
  }

  const label = menuTriggerLabel(options, value, placeholder);
  const hasAll = allLabel != null;
  let index = hasAll ? 1 : 0;

  return (
    <div className={`fm ${className}`} ref={rootRef}>
      <style>{STYLES}</style>
      <button
        type="button" ref={buttonRef} id={id} aria-invalid={invalid || undefined}
        className={`${buttonClassName} fm-trigger${isSet ? " is-set" : ""}${showsPlaceholder ? " is-placeholder" : ""}`}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
        aria-label={`${ariaLabel}: ${label}`}
        onClick={() => (open ? closeMenu(true) : openMenu())}
        onKeyDown={onButtonKeyDown}
      >
        <span className="fm-trigger-text">{label}</span>
        <ChevronIcon />
      </button>
      {open && (
        <div
          id={listId} ref={listRef} role="listbox" tabIndex={-1} aria-label={ariaLabel}
          aria-activedescendant={optionId(active)}
          className={`fm-list${compact ? " fm-list--compact" : ""}${placement?.openUp ? " is-up" : ""}`}
          style={placement
            ? {
              left: placement.left, width: placement.width, maxWidth: "none", maxHeight: placement.maxHeight,
              top: placement.top ?? "auto", bottom: placement.bottom ?? "auto",
            }
            : { left: 0, top: 0, visibility: "hidden" }}
          onKeyDown={onListKeyDown}
        >
          {hasAll && renderOption(options[0], 0)}
          {groups.map((group, groupIndex) => {
            const headingId = `${baseId}-group-${groupIndex}`;
            const rows = group.options.map((option) => renderOption(option, index++));
            return (
              <div key={group.heading ?? groupIndex} role="group" aria-labelledby={group.heading ? headingId : undefined}>
                {(hasAll || groupIndex > 0) && <div className="fm-divider" role="presentation" />}
                {group.heading && <div id={headingId} className="fm-heading" role="presentation">{group.heading}</div>}
                {rows.length ? rows : <div className="fm-none" role="presentation">None yet</div>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ChevronIcon() {
  return (
    <svg className="fm-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg className="fm-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/* Self-contained, so any page can use the menu; a page may restyle the button (it carries ad-users-select). */
const STYLES = `
  .fm { position: relative; display: inline-flex; min-width: 0; }
  .fm-trigger {
    display: inline-flex; align-items: center; gap: 8px; width: 100%; min-width: 0; margin: 0;
    font: inherit; font-weight: 600; text-align: left; cursor: pointer;
  }
  .fm-trigger-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .fm-trigger.is-placeholder .fm-trigger-text { color: #98A2B3; font-weight: 400; }
  .fm-chevron { flex: 0 0 auto; width: 15px; height: 15px; color: #667085; transition: transform .15s ease; }
  .fm-trigger[aria-expanded="true"] .fm-chevron { transform: rotate(180deg); }

  /* The open list: a white card floating above the page, soft layered shadow, rounded rows. */
  .fm-list {
    position: fixed; z-index: 1000; box-sizing: border-box; width: max-content; min-width: 180px; max-width: 340px;
    max-height: 320px; overflow-y: auto; overscroll-behavior: contain; padding: 6px;
    background: #FFF; border: 1px solid #EAECF0; border-radius: 12px;
    box-shadow: 0 16px 24px -6px rgba(16,24,40,.14), 0 4px 8px -2px rgba(16,24,40,.06);
    outline: none; font-size: 14px; animation: fm-in .14s ease-out;
  }
  .fm-list.is-up { animation-name: fm-in-up; }
  @keyframes fm-in { from { opacity: 0; transform: translateY(-4px) scale(.98); } }
  @keyframes fm-in-up { from { opacity: 0; transform: translateY(4px) scale(.98); } }
  @media (prefers-reduced-motion: reduce) { .fm-list { animation: none; } .fm-chevron { transition: none; } }

  .fm-option {
    display: flex; align-items: center; gap: 10px; min-height: 36px; padding: 7px 10px; border-radius: 8px;
    color: #344054; font-weight: 500; line-height: 1.3; cursor: pointer; user-select: none;
  }
  .fm-list--compact { min-width: 84px; }
  .fm-list--compact .fm-option { min-height: 32px; padding: 6px 9px; font-variant-numeric: tabular-nums; }
  .fm-option.is-active { background: #F2F4F7; }
  .fm-option.is-selected { color: #1C3A5E; font-weight: 650; background: #EEF2F7; }
  .fm-option.is-selected.is-active { background: #E4EAF2; }
  .fm-label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .fm-check { flex: 0 0 auto; width: 16px; height: 16px; color: #1C3A5E; }
  .fm-tag {
    flex: 0 0 auto; font-size: 11px; font-weight: 700; letter-spacing: .02em; line-height: 1;
    padding: 4px 7px; border-radius: 999px; background: #EEF0F3; color: #475467;
  }
  .fm-lead { flex: 0 0 16px; display: inline-flex; align-items: center; justify-content: center; color: #667085; }
  .fm-lead svg { width: 15px; height: 15px; }
  .fm-option.is-selected .fm-lead { color: #1C3A5E; }
  .fm-dot { width: 8px; height: 8px; border-radius: 50%; background: #98A2B3; }
  .fm-dot--red { background: #C8102E; }
  .fm-dot--navy { background: #1C3A5E; }
  .fm-dot--green { background: #1E7F45; }
  .fm-dot--amber { background: #D98A1F; }
  .fm-dot--grey { background: #98A2B3; }
  .fm-divider { height: 1px; margin: 5px 4px; background: #F2F4F7; }
  .fm-heading {
    padding: 8px 10px 4px; color: #98A2B3; font-size: 11px; font-weight: 700; letter-spacing: .06em;
    text-transform: uppercase;
  }
  .fm-none { padding: 6px 10px 8px; color: #98A2B3; font-size: 13px; font-style: italic; }
`;
