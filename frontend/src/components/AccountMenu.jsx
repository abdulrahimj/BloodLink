import React, { useEffect, useId, useRef, useState } from "react";
import { ROLE_LABELS, photoActionLabel } from "../lib/avatar.js";
import { formatPhoneForDisplay } from "../lib/phoneDisplay.js";
import Avatar from "./Avatar.jsx";
import PhotoEditorDialog from "./PhotoEditorDialog.jsx";

/* BloodLink — the account menu at the top right of every portal (Business Rule 41): the signed-in person's avatar,
   opening a small card with their photo, name and role, then Add a photo / Change photo, Profile settings and Sign out.
   It behaves like a native menu: Enter, Space or Down opens it on the first item; Up and Down move, Home and End jump,
   Escape closes it and returns to the avatar, Tab or a click outside closes it. Styles in avatars.css (bl-acct-*). */

export default function AccountMenu({ user, onOpenSettings, onSignOut, onUserUpdated }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const menuId = useId();

  const items = () => Array.from(menuRef.current?.querySelectorAll('[role="menuitem"]') ?? []);

  // A click or tap anywhere outside closes the menu.
  useEffect(() => {
    if (!open) return undefined;
    function onPointerDown(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  // Opening moves focus to the first item, as a native menu does.
  useEffect(() => {
    if (open) items()[0]?.focus();
  }, [open]);

  function closeAndReturn() {
    setOpen(false);
    buttonRef.current?.focus();
  }

  function onButtonKeyDown(event) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
    }
  }

  function onMenuKeyDown(event) {
    const list = items();
    const index = list.indexOf(document.activeElement);
    if (event.key === "ArrowDown") { event.preventDefault(); list[(index + 1) % list.length]?.focus(); }
    else if (event.key === "ArrowUp") { event.preventDefault(); list[(index - 1 + list.length) % list.length]?.focus(); }
    else if (event.key === "Home") { event.preventDefault(); list[0]?.focus(); }
    else if (event.key === "End") { event.preventDefault(); list[list.length - 1]?.focus(); }
    else if (event.key === "Escape") { event.preventDefault(); closeAndReturn(); }
    else if (event.key === "Tab") setOpen(false);
  }

  function choose(action) {
    setOpen(false);
    action();
  }

  const role = ROLE_LABELS[user.role] ?? user.role;
  const contact = user.email || (user.phone ? formatPhoneForDisplay(user.phone) : "");

  return (
    <div className="bl-acct" ref={rootRef}>
      <button
        type="button" ref={buttonRef} className={`bl-acct-button${open ? " is-open" : ""}`}
        aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
        aria-label={`Account menu for ${user.fullName}`}
        onClick={() => setOpen((current) => !current)} onKeyDown={onButtonKeyDown}
      >
        <Avatar userId={user.id} version={user.avatarVersion} name={user.fullName} className="bl-acct-avatar" />
        <span className="bl-acct-chevron" aria-hidden="true"><ChevronIcon /></span>
      </button>

      {open && (
        <div className="bl-acct-menu" id={menuId} ref={menuRef} role="menu" aria-label="Account" onKeyDown={onMenuKeyDown}>
          <div className="bl-acct-card">
            {/* A mouse shortcut to the photo item below, so it is left out of the keyboard order and screen readers. */}
            <button
              type="button" className="bl-acct-photo" tabIndex={-1} aria-hidden="true"
              title={photoActionLabel(user)} onClick={() => choose(() => setEditing(true))}
            >
              <Avatar userId={user.id} version={user.avatarVersion} name={user.fullName} className="bl-acct-card-avatar" />
              <span className="bl-acct-photo-badge" aria-hidden="true"><CameraIcon size={13} /></span>
            </button>
            <div className="bl-acct-who">
              <div className="bl-acct-name" title={user.fullName}>{user.fullName}</div>
              <span className={`bl-acct-role bl-acct-role--${(user.role ?? "").toLowerCase()}`}>{role}</span>
              {contact && <div className="bl-acct-contact" title={contact}>{contact}</div>}
            </div>
          </div>
          <div className="bl-acct-items">
            <button type="button" role="menuitem" tabIndex={-1} className="bl-acct-item" onClick={() => choose(() => setEditing(true))}>
              <CameraIcon />{photoActionLabel(user)}
            </button>
            <button type="button" role="menuitem" tabIndex={-1} className="bl-acct-item" onClick={() => choose(onOpenSettings)}>
              <SettingsIcon />Profile settings
            </button>
          </div>
          <div className="bl-acct-items bl-acct-items--last">
            <button type="button" role="menuitem" tabIndex={-1} className="bl-acct-item bl-acct-item--out" onClick={() => choose(onSignOut)}>
              <SignOutIcon />Sign out
            </button>
          </div>
        </div>
      )}

      {editing && (
        <PhotoEditorDialog
          user={user}
          onClose={() => { setEditing(false); buttonRef.current?.focus(); }}
          onSaved={(account) => onUserUpdated?.({ avatarVersion: account.avatarVersion })}
        />
      )}
    </div>
  );
}

function Svg({ children, size = 17 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
  );
}
function ChevronIcon() { return <Svg size={14}><path d="m6 9 6 6 6-6" /></Svg>; }
function CameraIcon({ size }) {
  return <Svg size={size}><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" /><circle cx="12" cy="13" r="3.5" /></Svg>;
}
function SettingsIcon() {
  return <Svg><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></Svg>;
}
function SignOutIcon() { return <Svg><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></Svg>; }
