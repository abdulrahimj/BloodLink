import React, { useEffect, useRef, useState } from "react";

import { saveMyRecoveryKey } from "../api/account.js";
import { endSession } from "../auth/session.js";
import RecoveryKeyCard from "./RecoveryKeyCard.jsx";

/**
 * The box that opens in Profile Settings once a password is changed, for every role (Business Rule 46): the new
 * recovery key, shown but not yet saved, so the earlier key still works. Save unlocks only once the key is copied or
 * downloaded (RecoveryKeyCard's requireCopy) and stores it, replacing the earlier key. Then the box says the password has been
 * changed and every device signed out, and its OK signs this device out too, to the landing page, so the next sign-in
 * uses the new password (the project owner's choice). There is no Cancel, and Escape or the backdrop does not close
 * it. Tab stays inside.
 */
export default function RecoveryKeyDialog({ draft, hadKey }) {
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  // The key is saved: the box now shows the "password changed" message and its OK.
  const [saved, setSaved] = useState(false);
  const boxRef = useRef(null);

  // The box takes the focus as it opens, and again when the message replaces the key, so the keyboard starts inside it.
  useEffect(() => { boxRef.current?.querySelector("button")?.focus(); }, [saved]);

  /** Tab and Shift+Tab wrap around inside the box. */
  function handleKeyDown(event) {
    if (event.key !== "Tab") return;
    const focusable = boxRef.current?.querySelectorAll("button:not([disabled])");
    if (!focusable || focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  /** Saves the key the donor copied or downloaded; the earlier key stops working now. */
  async function handleSave() {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await saveMyRecoveryKey(draft);
      setSaved(true);
    } catch (err) {
      setSaveError(err.fieldErrors?.recoveryKey ?? err.message);
      setSaving(false);
    }
  }

  return (
    <div className="rk-scrim">
      <div
        className="rk-dialog" role="dialog" aria-modal="true"
        aria-label={saved ? "Your password has been changed" : "Your new recovery key"}
        ref={boxRef} onKeyDown={handleKeyDown}
      >
        {saved ? (
          <div className="rk-card">
            <div className="rk-head">
              <span className="rk-icon rk-icon--done" aria-hidden="true"><DoneIcon /></span>
              <h2 className="rk-title">Your password has been changed</h2>
            </div>
            <p className="rk-intro">
              You will now be signed out on all your devices. Use your new password the next time you sign in.
            </p>
            {/* No message on the sign-in side: endSession(null) opens the landing page, as an idle sign-out does. */}
            <button type="button" className="rk-continue" onClick={() => endSession(null)}>OK</button>
          </div>
        ) : (
          <RecoveryKeyCard
            recoveryKey={draft.recoveryKey}
            createdAt={new Date().toISOString()}
            title="Your new recovery key"
            intro={"Your password is changed. Copy or download this new recovery key, then save it. "
              + (hadKey ? "Your old key keeps working until you save this one. " : "")
              + "If you ever forget your password, it lets you set a new one yourself from the Sign in page."}
            requireCopy
            continueLabel="Save recovery key"
            busy={saving}
            error={saveError}
            onContinue={handleSave}
          />
        )}
      </div>
    </div>
  );
}

function DoneIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12.5 10 17.5 19 7" />
    </svg>
  );
}
