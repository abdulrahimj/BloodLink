import React, { useEffect, useRef, useState } from "react";

import { saveMyRecoveryKey } from "../api/account.js";
import RecoveryKeyCard from "./RecoveryKeyCard.jsx";

/**
 * The box that opens in Profile Settings once a donor's password is changed (Business Rule 46): their new recovery key,
 * shown but not yet saved, so the earlier key still works. Save unlocks only once the key is copied or downloaded
 * (RecoveryKeyCard's requireCopy) and stores it, replacing the earlier key. There is no Cancel, and Escape or the
 * backdrop does not close it (the project owner's choice): the box closes only through Save. Tab stays inside.
 */
export default function RecoveryKeyDialog({ draft, hadKey, onSaved }) {
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const boxRef = useRef(null);

  // The box takes the focus as it opens, so the keyboard starts inside it.
  useEffect(() => { boxRef.current?.querySelector("button")?.focus(); }, []);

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
      const saved = await saveMyRecoveryKey(draft);
      onSaved?.(saved.createdAt);
    } catch (err) {
      setSaveError(err.fieldErrors?.recoveryKey ?? err.message);
      setSaving(false);
    }
  }

  return (
    <div className="rk-scrim">
      <div
        className="rk-dialog" role="dialog" aria-modal="true" aria-label="Your new recovery key"
        ref={boxRef} onKeyDown={handleKeyDown}
      >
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
      </div>
    </div>
  );
}
