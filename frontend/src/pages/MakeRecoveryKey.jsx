import React, { useEffect, useRef, useState } from "react";

import { draftMyRecoveryKey, saveMyRecoveryKey } from "../api/account.js";
import RecoveryKeyCard from "../components/RecoveryKeyCard.jsx";
import { MAKE_KEY_TEXT, makeKeyPasswordProblem } from "../lib/recoveryKeyGate.js";
import { useBlankUntilTouched } from "../lib/useBlankUntilTouched.js";
import "../recoveryKey.css";

/**
 * BloodLink — "Make your recovery key" (Business Rule 46): the only screen an account with no recovery key reaches after
 * signing in, until it saves one; the server refuses everything else anyway (RECOVERY_KEY_REQUIRED).
 *
 * Two steps: the account's password (asked again because the key can set a new one), then the new key in
 * RecoveryKeyCard's requireCopy mode, where Save unlocks only once it is copied or downloaded. Saved, the portal opens.
 * Straight after "Set your own password" the password just chosen is passed in (memory only), so the first step is
 * skipped. The key lives only in this component's state.
 */
export default function MakeRecoveryKey({ user, chosenPassword, onKeySaved, onSignOut }) {
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState(null);
  const [draft, setDraft] = useState(null);
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const blank = useBlankUntilTouched();
  const askedWithChosen = useRef(false);

  /** Asks the server for a new key with this password; a wrong one is a 401 on currentPassword (the session stays). */
  async function askForKey(currentPassword) {
    setAsking(true);
    setError(null);
    setPasswordError(null);
    try {
      setDraft(await draftMyRecoveryKey({ currentPassword }));
      setPassword("");
    } catch (err) {
      if (err.fieldErrors?.currentPassword) {
        setPasswordError(err.fieldErrors.currentPassword);
        setPassword("");
      } else {
        setError(err.message || MAKE_KEY_TEXT.draftFailed);
      }
    } finally {
      setAsking(false);
    }
  }

  // Straight after choosing a password the key is asked for at once (once, even under React's double effects).
  useEffect(() => {
    if (chosenPassword && !askedWithChosen.current) {
      askedWithChosen.current = true;
      askForKey(chosenPassword);
    }
  }, [chosenPassword]);

  function handleSubmit(event) {
    event.preventDefault();
    if (asking) return;
    const problem = makeKeyPasswordProblem(password);
    if (problem) {
      setPasswordError(problem);
      return;
    }
    askForKey(password);
  }

  /** Saves the key once it was copied or downloaded; the portal opens after. */
  async function handleSave() {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await saveMyRecoveryKey(draft);
      onKeySaved();
    } catch (err) {
      setSaveError(err.fieldErrors?.recoveryKey ?? err.message);
      setSaving(false);
    }
  }

  /** A key not saved in time (or refused) is thrown away and the password asked for again. */
  function startAgain() {
    setDraft(null);
    setSaveError(null);
    setSaving(false);
  }

  return (
    <div className="rk-page">
      <div className="rk-page-card">
        <div className="rk-brand">
          <svg width="28" height="32" viewBox="0 0 34 38" aria-hidden="true">
            <path d="M17 2s13 14 13 22a13 13 0 0 1-26 0C4 16 17 2 17 2z" fill="#C8102E" />
            <path d="M7 24h5l2.5-6 3.5 12 3-8 2 2h5" fill="none" stroke="#FFF"
                  strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span><span style={{ color: "#C8102E" }}>Blood</span><span style={{ color: "#1C3A5E" }}>Link</span></span>
        </div>

        {draft ? (
          <div className="rk-form">
            <RecoveryKeyCard
              recoveryKey={draft.recoveryKey}
              createdAt={new Date().toISOString()}
              title={MAKE_KEY_TEXT.keyTitle}
              intro={MAKE_KEY_TEXT.keyIntro}
              requireCopy
              continueLabel={MAKE_KEY_TEXT.saveLabel}
              busy={saving}
              error={saveError}
              onContinue={handleSave}
            />
            {saveError && (
              <button type="button" className="rk-again" onClick={startAgain}>{MAKE_KEY_TEXT.startAgain}</button>
            )}
          </div>
        ) : (
          <form className="rk-form" onSubmit={handleSubmit} noValidate>
            <div className="rk-head">
              <h1 className="rk-title">{MAKE_KEY_TEXT.title}</h1>
            </div>
            <p className="rk-intro">
              {user?.fullName ? `Welcome, ${user.fullName}. ` : ""}{MAKE_KEY_TEXT.intro}
            </p>
            {error && <p className="rk-error" role="alert">{error}</p>}
            <div className="rk-field">
              <label className="rk-label" htmlFor="mk-password">{MAKE_KEY_TEXT.passwordLabel}</label>
              <input
                {...blank}
                id="mk-password" type="password" autoComplete="current-password"
                className={`rk-input${passwordError ? " rk-input--bad" : ""}`}
                value={password}
                onChange={(e) => { setPassword(e.target.value); setPasswordError(null); }}
                aria-invalid={Boolean(passwordError)}
                aria-describedby={passwordError ? "mk-password-error" : undefined}
              />
              {passwordError && <span id="mk-password-error" className="rk-error">{passwordError}</span>}
            </div>
            <button type="submit" className="rk-continue" disabled={asking}>
              {asking ? "Making your key…" : "Make my recovery key"}
            </button>
          </form>
        )}

        <div className="rk-page-foot">
          Finishing later?{" "}
          <button type="button" className="rk-signout" onClick={onSignOut}>Sign out</button>
        </div>
      </div>
    </div>
  );
}
