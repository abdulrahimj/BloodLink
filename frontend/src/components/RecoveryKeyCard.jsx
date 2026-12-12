import React, { useId, useState } from "react";

import { recoveryKeyFileText } from "../lib/recoveryKey.js";
import "../recoveryKey.css";

/**
 * Shows a donor's recovery key once (Business Rule 46): the key large, with Copy and Download, three plain rules for
 * keeping it, and a box to tick before Continue. Used after Create account, after a reset with a key (the new one), and
 * in Profile Settings. The key lives only in the caller's state: nothing here stores it, so leaving the screen loses
 * it, and a new one can be made from Profile Settings.
 */
export default function RecoveryKeyCard({ recoveryKey, createdAt, title, intro, continueLabel = "Continue", onContinue }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const checkboxId = useId();

  /** Copies the key; where the browser refuses the clipboard, the key is still on screen to write down. */
  async function copyKey() {
    try {
      await navigator.clipboard.writeText(recoveryKey);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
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

      <label className="rk-check" htmlFor={checkboxId}>
        <input id={checkboxId} type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        I have written down or saved my recovery key
      </label>

      <button type="button" className="rk-continue" disabled={!saved} onClick={onContinue}>{continueLabel}</button>
    </div>
  );
}

function KeyIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="7.5" cy="15.5" r="4.5" /><path d="m10.7 12.3 9.8-9.8M17 6l3 3M14.5 8.5l2 2" />
    </svg>
  );
}
