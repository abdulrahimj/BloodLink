import React, { useEffect, useRef, useState } from "react";

import { draftMyRecoveryKey, saveMyRecoveryKey } from "../api/account.js";
import RecoveryKeyCard from "./RecoveryKeyCard.jsx";
import { useBlankUntilTouched } from "../lib/useBlankUntilTouched.js";

/**
 * Profile Settings' "Make a new recovery key" box (Business Rule 46, donors only), in three steps:
 *  1. the current password, since a key can set the password;
 *  2. the new key, shown but NOT yet saved, so the earlier key still works: Save unlocks only once it is copied or
 *     downloaded (RecoveryKeyCard's requireCopy), and Cancel leaves everything as it was;
 *  3. Save stores it, replacing the earlier key, and the box closes.
 * Escape or the backdrop closes only the first step (a key on screen is never dismissed by accident). Tab stays inside.
 */
export default function RecoveryKeyDialog({ hadKey, onClose, onMade }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [error, setError] = useState(null);
  const [working, setWorking] = useState(false);
  // { recoveryKey, expiresAt, proof } once the server has made one; sent back unchanged with Save.
  const [draft, setDraft] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const boxRef = useRef(null);
  const passwordRef = useRef(null);
  // Empty when the box opens, never the browser's saved password; it unlocks as it takes the focus below.
  const blank = useBlankUntilTouched();

  useEffect(() => { passwordRef.current?.focus(); }, []);

  /** Escape closes the first step; Tab and Shift+Tab wrap around inside the box. */
  function handleKeyDown(event) {
    if (event.key === "Escape" && !draft) { event.stopPropagation(); onClose(); return; }
    if (event.key !== "Tab") return;
    const focusable = boxRef.current?.querySelectorAll("button:not([disabled]), input:not([disabled])");
    if (!focusable || focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  /** Step 1 → 2: the password checked, a new key made and shown; nothing saved yet. */
  async function handleSubmit(event) {
    event.preventDefault();
    if (working) return;
    if (!currentPassword) { setError("Enter your current password."); return; }
    setWorking(true);
    setError(null);
    try {
      const made = await draftMyRecoveryKey({ currentPassword });
      setCurrentPassword("");
      setDraft(made);
    } catch (err) {
      setError(err.fieldErrors?.currentPassword ?? err.message);
      if (err.fieldErrors?.currentPassword) setCurrentPassword("");
    } finally {
      setWorking(false);
    }
  }

  /** Step 2 → 3: saves the key the donor copied or downloaded; the earlier key stops working now. */
  async function handleSave() {
    if (working || !draft) return;
    setWorking(true);
    setSaveError(null);
    try {
      const saved = await saveMyRecoveryKey(draft);
      onMade?.(saved.createdAt);
      onClose();
    } catch (err) {
      setSaveError(err.fieldErrors?.recoveryKey ?? err.message);
      setWorking(false);
    }
  }

  return (
    <div className="rk-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && !draft) onClose(); }}>
      <div
        className="rk-dialog" role="dialog" aria-modal="true" aria-labelledby="rk-dialog-title"
        ref={boxRef} onKeyDown={handleKeyDown}
      >
        {draft ? (
          <RecoveryKeyCard
            recoveryKey={draft.recoveryKey}
            createdAt={new Date().toISOString()}
            title="Your new recovery key"
            intro={(hadKey ? "Your old key keeps working until you save this one. " : "")
              + "Copy or download this key, then save it. If you ever forget your password, it lets you set a new one "
              + "yourself from the Sign in page."}
            requireCopy
            continueLabel="Save recovery key"
            busy={working}
            error={saveError}
            onContinue={handleSave}
            onCancel={onClose}
          />
        ) : (
          <form onSubmit={handleSubmit} noValidate className="rk-dialog-form">
            <h2 className="rk-title" id="rk-dialog-title">{hadKey ? "Make a new recovery key" : "Make a recovery key"}</h2>
            <p className="rk-intro">
              {hadKey
                ? "Lost your key, or think someone else has seen it? Make a new one; your old key stops working once you save it."
                : "A recovery key lets you set a new password yourself if you ever forget yours."}
              {" "}Enter your current password to continue.
            </p>
            <label className="rk-field-label" htmlFor="rk-current">Current password</label>
            <input
              {...blank}
              id="rk-current" ref={passwordRef} type="password" autoComplete="current-password"
              className={`rk-input${error ? " rk-input--bad" : ""}`} value={currentPassword}
              aria-invalid={Boolean(error)} aria-describedby={error ? "rk-current-err" : undefined}
              onChange={(e) => { setCurrentPassword(e.target.value); setError(null); }}
            />
            {error && <span className="rk-error" id="rk-current-err" role="alert">{error}</span>}
            <div className="rk-dialog-actions">
              <button type="button" className="rk-tool" onClick={onClose}>Cancel</button>
              <button type="submit" className="rk-continue rk-continue--inline" disabled={working || !currentPassword}>
                {working ? "Checking…" : "Continue"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
