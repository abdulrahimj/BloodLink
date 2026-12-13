import React, { useEffect, useRef, useState } from "react";

import { createMyRecoveryKey } from "../api/account.js";
import RecoveryKeyCard from "./RecoveryKeyCard.jsx";
import { useBlankUntilTouched } from "../lib/useBlankUntilTouched.js";

/**
 * Profile Settings' "Make a new recovery key" box (Business Rule 46, donors only): the current password first, since
 * a key can set the password; then the new key, shown once with RecoveryKeyCard. Any earlier key stops working the
 * moment the new one is made. Escape or the backdrop closes the first step; the second closes only with Done, so the
 * key is not dismissed by accident. Tab stays inside the box.
 */
export default function RecoveryKeyDialog({ hadKey, onClose, onMade }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [made, setMade] = useState(null);
  const boxRef = useRef(null);
  const passwordRef = useRef(null);
  // Empty when the box opens, never the browser's saved password; it unlocks as it takes the focus below.
  const blank = useBlankUntilTouched();

  useEffect(() => { passwordRef.current?.focus(); }, []);

  /** Escape closes the first step; Tab and Shift+Tab wrap around inside the box. */
  function handleKeyDown(event) {
    if (event.key === "Escape" && !made) { event.stopPropagation(); onClose(); return; }
    if (event.key !== "Tab") return;
    const focusable = boxRef.current?.querySelectorAll("button:not([disabled]), input:not([disabled])");
    if (!focusable || focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;
    if (!currentPassword) { setError("Enter your current password."); return; }
    setSaving(true);
    setError(null);
    try {
      const answer = await createMyRecoveryKey({ currentPassword });
      setCurrentPassword("");
      setMade(answer);
      onMade?.(answer.createdAt);
    } catch (err) {
      setError(err.fieldErrors?.currentPassword ?? err.message);
      if (err.fieldErrors?.currentPassword) setCurrentPassword("");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rk-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && !made) onClose(); }}>
      <div
        className="rk-dialog" role="dialog" aria-modal="true" aria-labelledby="rk-dialog-title"
        ref={boxRef} onKeyDown={handleKeyDown}
      >
        {made ? (
          <RecoveryKeyCard
            recoveryKey={made.recoveryKey}
            createdAt={made.createdAt}
            title="Your new recovery key"
            intro={(hadKey ? "Your old key no longer works. " : "")
              + "If you ever forget your password, this key lets you set a new one yourself from the Sign in page. "
              + "This is the only time it is shown."}
            continueLabel="Done"
            onContinue={onClose}
          />
        ) : (
          <form onSubmit={handleSubmit} noValidate className="rk-dialog-form">
            <h2 className="rk-title" id="rk-dialog-title">{hadKey ? "Make a new recovery key" : "Make a recovery key"}</h2>
            <p className="rk-intro">
              {hadKey
                ? "Lost your key, or think someone else has seen it? A new one replaces it, and the old key stops working at once."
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
              <button type="submit" className="rk-continue rk-continue--inline" disabled={saving || !currentPassword}>
                {saving ? "Making…" : "Make new key"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
