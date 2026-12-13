import React, { useId, useState } from "react";

import { canSaveNewKey, keptKeyLine, recoveryKeyFileText } from "../lib/recoveryKey.js";
import "../recoveryKey.css";

/**
 * Shows a donor's recovery key once (Business Rule 46): the key large, with Copy and Download, and three plain rules
 * for keeping it. Two ways to go on:
 *  - after Create account and after a reset with a key (the key is already saved): a box to tick before Continue;
 *  - in Profile Settings (`requireCopy`, the key not saved yet): Save unlocks only once the key was copied with the
 *    Copy button or downloaded, a line under the key saying which, with `busy` / `error` from the caller's save and
 *    an optional Cancel.
 * The key lives only in the caller's state: nothing here stores it.
 */
export default function RecoveryKeyCard({
  recoveryKey, createdAt, title, intro, continueLabel = "Continue", onContinue,
  requireCopy = false, busy = false, error = null, cancelLabel = "Cancel", onCancel,
}) {
  const [ticked, setTicked] = useState(false);
  // How the key was kept: "copied" or "downloaded" (Profile Settings' Save waits for either).
  const [kept, setKept] = useState(null);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const checkboxId = useId();
  const ready = requireCopy ? canSaveNewKey(kept) : ticked;

  /** Copies the key; where the browser refuses, the key is still on screen and Download still works. */
  async function copyKey() {
    if (await copyText(recoveryKey)) {
      setKept("copied");
      setCopied(true);
      setCopyFailed(false);
      window.setTimeout(() => setCopied(false), 2500);
    } else {
      setCopyFailed(true);
    }
  }

  /** Saves a small text file with the key and how to use it (never the phone number). */
  function downloadKey() {
    const blob = new Blob([recoveryKeyFileText(recoveryKey, createdAt)], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "bloodlink-recovery-key.txt";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setKept((current) => current ?? "downloaded");
  }

  return (
    <div className="rk-card">
      <div className="rk-head">
        <span className="rk-icon" aria-hidden="true"><KeyIcon /></span>
        <h2 className="rk-title">{title}</h2>
      </div>
      <p className="rk-intro">{intro}</p>

      <div className="rk-keybox">
        <span className="rk-label" id={`${checkboxId}-label`}>Your recovery key</span>
        <code className="rk-key" aria-labelledby={`${checkboxId}-label`}>{recoveryKey}</code>
        <div className="rk-tools">
          <button type="button" className="rk-tool" onClick={copyKey}>{copied ? "Copied ✓" : "Copy"}</button>
          <button type="button" className="rk-tool" onClick={downloadKey}>Download</button>
        </div>
        <span className="rk-sr" role="status">{copied ? "Recovery key copied." : ""}</span>
      </div>

      <ul className="rk-tips">
        <li><strong>Write it down</strong> on paper, or take a photo of it, and keep it somewhere safe.</li>
        <li><strong>Keep it private.</strong> With this key and your phone number, anyone can set a new password.</li>
        <li><strong>It works once.</strong> After you use it, you will be given a new one.</li>
      </ul>

      {requireCopy ? (
        <p className={`rk-kept${kept ? " rk-kept--done" : ""}`} role="status">{keptKeyLine(kept, copyFailed)}</p>
      ) : (
        <label className="rk-check" htmlFor={checkboxId}>
          <input id={checkboxId} type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} />
          I have written down or saved my recovery key
        </label>
      )}

      {error && <p className="rk-error" role="alert">{error}</p>}

      <div className="rk-actions">
        {onCancel && (
          <button type="button" className="rk-tool rk-cancel" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
        )}
        <button type="button" className="rk-continue" disabled={!ready || busy} aria-busy={busy} onClick={onContinue}>
          {busy ? "Saving…" : continueLabel}
        </button>
      </div>
    </div>
  );
}

/**
 * Puts text on the clipboard: the Clipboard API where the browser allows it, otherwise the older copy command on a
 * hidden, selected text box. True when either worked.
 */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = document.createElement("textarea");
    box.value = text;
    box.setAttribute("readonly", "");
    box.style.position = "fixed";
    box.style.opacity = "0";
    document.body.appendChild(box);
    box.select();
    let done = false;
    try {
      done = document.execCommand("copy");
    } catch {
      done = false;
    }
    box.remove();
    return done;
  }
}

function KeyIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="7.5" cy="15.5" r="4.5" /><path d="m10.7 12.3 9.8-9.8M17 6l3 3M14.5 8.5l2 2" />
    </svg>
  );
}
