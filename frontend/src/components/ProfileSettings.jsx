import React, { useEffect, useState } from "react";
import { changeMyPassword, changeMyPhone, getMyAccount, updateMyDetails } from "../api/account.js";
import { formatPhoneForDisplay } from "../lib/phoneDisplay.js";
import { meetsPasswordRule, passwordProblem } from "../lib/passwordRules.js";
import {
  canChangeOwnPhone, phoneSectionDescription, phoneChangeNote, phoneChangeProblems, phoneChangedMessage,
} from "../lib/phoneChange.js";
import PasswordChecklist from "./PasswordChecklist.jsx";
import Avatar from "./Avatar.jsx";
import PhotoEditorDialog from "./PhotoEditorDialog.jsx";
import { onPhotoChange } from "../api/avatars.js";

/* BloodLink — Profile Settings (Business Rule 16), one screen for all four roles: editable name and email, the
   sign-in phone (an administrator, a donor or a hospital staff member may change their own, with their current
   password; a blood bank staff member's is shown read-only with their bank), and password change; the profile photo (Business Rule 41) sits beside the name and
   email and opens the shared photo editor. Styles scoped under .ps-root (the photo button's in avatars.css).

   Layout: one row per section, the section's title and explanation on the left and its form on the right, the
   fields side by side and each form's outcome in its footer beside the button (not in a banner above the fields),
   so the whole screen fits a laptop window (1280×720 and up) without scrolling. The role is not repeated here: the
   sidebar shows it under the logo. Narrower screens stack the rows and scroll. */

/**
 * The footer text for a failed request, or null when it would only repeat a message under one of this form's inputs;
 * errors for fields not on this form still show.
 */
function bannerFor(err, visibleFields) {
  const fieldErrors = err.fieldErrors ?? {};
  const alreadyShown = visibleFields.some((field) => fieldErrors[field] === err.message);
  return alreadyShown ? null : err.message;
}

/**
 * onUserUpdated is called with the changed fields ({ fullName, email } or { phone }) after a save, so the header and
 * session update without sign-out.
 */
export default function ProfileSettings({ onUserUpdated }) {
  const [account, setAccount] = useState(null);
  const [loadError, setLoadError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getMyAccount()
      .then((data) => { if (!cancelled) setAccount(data); })
      .catch((err) => { if (!cancelled) setLoadError(err.message); });
    return () => { cancelled = true; };
  }, []);

  // A photo changed from the header's account menu while this page is open shows here too.
  useEffect(() => onPhotoChange((saved) => {
    setAccount((current) => (current ? { ...current, avatarVersion: saved.avatarVersion } : current));
  }), []);

  return (
    <div className="ps-root">
      <style>{STYLES}</style>

      {loadError && <div className="ps-card ps-load-error" role="alert">{loadError}</div>}

      {!loadError && !account && <div className="ps-loading">Loading your account…</div>}

      {account && (
        <div className="ps-sections">
          <DetailsSection
            account={account}
            onSaved={(saved) => {
              setAccount(saved);
              onUserUpdated?.({ fullName: saved.fullName, email: saved.email });
            }}
            onPhotoSaved={(saved) => onUserUpdated?.({ avatarVersion: saved.avatarVersion })}
          />
          {canChangeOwnPhone(account) ? (
            <PhoneSection
              account={account}
              onSaved={(saved) => {
                setAccount(saved);
                onUserUpdated?.({ phone: saved.phone });
              }}
            />
          ) : (
            <SignInFactsSection account={account} />
          )}
          <PasswordSection />
        </div>
      )}
    </div>
  );
}

/** One settings row: what it is on the left (icon, title, a line or two), the form card on the right. */
function Section({ icon, title, description, extra, children }) {
  return (
    <section className="ps-section">
      <div className="ps-section-intro">
        <div className="ps-section-title">
          <span className="ps-icon" aria-hidden="true">{icon}</span>
          <h2>{title}</h2>
        </div>
        <p className="ps-section-text">{description}</p>
        {extra}
      </div>
      {children}
    </section>
  );
}

/** The footer's left side: a saved message (green), an error (red) or a quiet note, announced as it changes. */
function FooterStatus({ ok, error, note }) {
  if (error) return <span className="ps-status ps-status--error" role="alert"><AlertIcon />{error}</span>;
  if (ok) return <span className="ps-status ps-status--ok" role="status"><CheckIcon />{ok}</span>;
  return <span className="ps-status">{note}</span>;
}

/**
 * Full name and email, editable by every role without a current password; Save enables only after a change.
 */
function DetailsSection({ account, onSaved, onPhotoSaved }) {
  // A donor may have no email (null); the input always holds a string, so "none" is "" here.
  const storedEmail = account.email ?? "";
  const emailOptional = account.role === "DONOR";

  const [fullName, setFullName] = useState(account.fullName);
  const [email, setEmail] = useState(storedEmail);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [saved, setSaved] = useState(false);

  const changed = fullName.trim() !== account.fullName || email.trim().toLowerCase() !== storedEmail;

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving || !changed) return;

    setSaving(true);
    setError(null);
    setFieldErrors({});
    setSaved(false);
    try {
      // Blank is sent as-is: for a donor the server stores it as "no email"; for
      // any other role it is refused with a message under the box.
      const updated = await updateMyDetails({ fullName: fullName.trim(), email: email.trim() });
      // Re-seed the inputs from what the server stored (e.g. the lower-cased
      // email), so "changed" goes back to false and Save disables again.
      setFullName(updated.fullName);
      setEmail(updated.email ?? "");
      setSaved(true);
      onSaved(updated);
    } catch (err) {
      setError(bannerFor(err, ["fullName", "email"]));
      setFieldErrors(err.fieldErrors ?? {});
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section
      icon={<UserIcon />} title="Your details"
      description="Your photo, name and email. Only you and BloodLink administrators can see your photo."
    >
      <form className="ps-card" onSubmit={handleSubmit} noValidate>
        <div className="ps-card-body ps-details">
          <PhotoButton account={account} onSaved={onPhotoSaved} />
          <div className="ps-fields">
          <Field label="Full name" htmlFor="ps-name" error={fieldErrors.fullName}>
            <input
              id="ps-name" className={inputClass(fieldErrors.fullName)} type="text" autoComplete="name"
              value={fullName} onChange={(e) => { setFullName(e.target.value); setSaved(false); }}
            />
          </Field>
          <Field
            label={emailOptional ? "Email address (optional)" : "Email address"}
            htmlFor="ps-email" error={fieldErrors.email}
          >
            <input
              id="ps-email" className={inputClass(fieldErrors.email)} type="email" autoComplete="email"
              value={email} onChange={(e) => { setEmail(e.target.value); setSaved(false); }}
            />
          </Field>
          </div>
        </div>
        <div className="ps-actions">
          <FooterStatus
            error={error}
            ok={saved && !changed ? "Your details were saved." : null}
            note={changed ? "You have unsaved changes." : ""}
          />
          <button type="submit" className="ps-btn" disabled={saving || !changed}>
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>
    </Section>
  );
}

/**
 * The profile photo (Business Rule 41): the avatar as a round button, a camera badge saying it can be changed and,
 * on hover or keyboard focus, "Change" over it. Opens the shared photo editor, which also removes a photo.
 */
function PhotoButton({ account, onSaved }) {
  const [open, setOpen] = useState(false);
  const hasPhoto = account.avatarVersion != null;
  return (
    <>
      <button
        type="button" className="bl-photo-btn" onClick={() => setOpen(true)}
        aria-label={hasPhoto ? "Change your profile photo" : "Add a profile photo"}
      >
        <Avatar userId={account.id} version={account.avatarVersion} name={account.fullName} className="bl-photo-btn-avatar" />
        <span className="bl-photo-btn-overlay" aria-hidden="true"><CameraIcon />{hasPhoto ? "Change" : "Add photo"}</span>
        <span className="bl-photo-btn-badge" aria-hidden="true"><CameraIcon size={13} /></span>
      </button>
      {open && <PhotoEditorDialog user={account} account={account} onClose={() => setOpen(false)} onSaved={onSaved} />}
    </>
  );
}

/**
 * An administrator's or a donor's own sign-in phone number (staff see it read-only): the number now under the title, then the new one and the current
 * password (the phone is a credential, so an open session alone is not enough). A wrong password is a field 401 that
 * keeps the session and clears only that box; a malformed number, the same number or one in use is the server's
 * answer. Every session keeps working afterwards, so only the next sign-in uses the new number.
 */
function PhoneSection({ account, onSaved }) {
  const [phone, setPhone] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [savedMessage, setSavedMessage] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;

    setSavedMessage(null);
    const problems = phoneChangeProblems({ phone, currentPassword });
    if (Object.keys(problems).length > 0) {
      setFieldErrors(problems);
      setError(null);
      return;
    }

    setSaving(true);
    setError(null);
    setFieldErrors({});
    try {
      // Sent as typed: the server normalises it (Business Rule 13).
      const updated = await changeMyPhone({ phone: phone.trim(), currentPassword });
      setPhone("");
      setCurrentPassword("");
      setSavedMessage(phoneChangedMessage(updated.phone));
      onSaved(updated);
    } catch (err) {
      setError(bannerFor(err, ["phone", "currentPassword"]));
      setFieldErrors(err.fieldErrors ?? {});
      if (err.fieldErrors?.currentPassword) setCurrentPassword("");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section
      icon={<PhoneIcon />} title="Sign-in phone number"
      description={phoneSectionDescription(account)}
      extra={(
        <div className="ps-current-list">
          <CurrentPhone phone={account.phone} />
          {/* Hospital staff still see their workplace, read-only: only an administrator moves them. */}
          {account.hospitalName && (
            <div className="ps-current">
              <span className="ps-current-label">Hospital</span>
              <span className="ps-current-value">{account.hospitalName}</span>
            </div>
          )}
        </div>
      )}
    >
      <form className="ps-card" onSubmit={handleSubmit} noValidate>
        <div className="ps-card-body ps-fields">
          <Field label="New phone number" htmlFor="ps-new-phone" error={fieldErrors.phone}>
            <input
              id="ps-new-phone" className={inputClass(fieldErrors.phone)} type="tel" autoComplete="tel"
              placeholder="076 900 005 or +232 76 900 005"
              value={phone} onChange={(e) => { setPhone(e.target.value); setSavedMessage(null); }}
            />
          </Field>
          <Field label="Current password" htmlFor="ps-phone-password" error={fieldErrors.currentPassword}>
            <input
              id="ps-phone-password" className={inputClass(fieldErrors.currentPassword)} type="password"
              autoComplete="current-password"
              value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </Field>
        </div>
        <div className="ps-actions">
          <FooterStatus error={error} ok={savedMessage} note={phoneChangeNote(account)} />
          <button type="submit" className="ps-btn" disabled={saving || !phone.trim() || !currentPassword}>
            {saving ? "Changing…" : "Change number"}
          </button>
        </div>
      </form>
    </Section>
  );
}

/** The sign-in number as it stands, under the phone section's text: a small chip, grouped for reading. */
function CurrentPhone({ phone }) {
  return (
    <div className="ps-current">
      <span className="ps-current-label">Current</span>
      <span className="ps-phone">{formatPhoneForDisplay(phone)}</span>
    </div>
  );
}

/**
 * Blood bank staff: the sign-in phone and the bank, read-only, since an administrator sets both (Business Rules 8,
 * 13). (Hospital staff change their own phone since December 2026, in the section above.) The role is not listed: the sidebar shows it.
 */
function SignInFactsSection({ account }) {
  const facility = account.hospitalName ?? account.bloodBankName;
  const facilityLabel = account.hospitalName ? "Hospital" : "Blood bank";

  return (
    <Section
      icon={<PhoneIcon />} title={facility ? "Sign-in and workplace" : "Sign-in phone number"}
      description={facility
        ? "Set by an administrator. Ask one if your phone number or workplace needs to change."
        : "The number you sign in with. Ask a BloodLink administrator if it needs to change."}
    >
      <div className="ps-card">
        <dl className="ps-card-body ps-facts">
          <div className="ps-fact">
            <dt><LockIcon /> Phone number</dt>
            <dd className="ps-phone">{formatPhoneForDisplay(account.phone)}</dd>
          </div>
          {facility && (
            <div className="ps-fact">
              <dt><LockIcon /> {facilityLabel}</dt>
              <dd>{facility}</dd>
            </div>
          )}
        </dl>
      </div>
    </Section>
  );
}

/**
 * Change password: current password first (so an open session can't lock the owner out), then the new one twice.
 * A wrong current password is a field 401 that keeps the session; the confirm field is checked only here.
 */
function PasswordSection() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [changed, setChanged] = useState(false);

  function localErrors() {
    const errors = {};
    if (!currentPassword) errors.currentPassword = "Enter your current password.";
    const newPasswordError = passwordProblem(newPassword);
    if (newPasswordError) errors.newPassword = newPasswordError;
    if (confirmPassword !== newPassword) errors.confirmPassword = "The new passwords do not match.";
    return errors;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;

    setChanged(false);
    const errors = localErrors();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setError(null);
      return;
    }

    setSaving(true);
    setError(null);
    setFieldErrors({});
    try {
      // Stores the fresh token it answers with, so this device stays signed in (Business Rule 32).
      await changeMyPassword({ currentPassword, newPassword });
      // Cleared on success: three passwords sitting in form state, or in the
      // browser's view of the page, serve nobody once the change is made.
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setChanged(true);
    } catch (err) {
      setError(bannerFor(err, ["currentPassword", "newPassword", "confirmPassword"]));
      setFieldErrors(err.fieldErrors ?? {});
      // The current password was wrong, or refused: clear only that box, so the
      // user retypes the one thing that failed and keeps the new one they chose.
      if (err.fieldErrors?.currentPassword) setCurrentPassword("");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section
      icon={<KeyIcon />} title="Password"
      description="Enter your current password, then choose a new one. Your other devices will be signed out."
      extra={(
        // Beside the boxes rather than under them, in the space the section's text leaves, ticking as the new
        // password is typed (Business Rule 30). The New password box points at it with aria-describedby.
        <div className="ps-rules">
          <div className="ps-rules-title">Your new password needs</div>
          <PasswordChecklist id="ps-new-rules" className="ps-checklist" password={newPassword} />
        </div>
      )}
    >
      <form className="ps-card" onSubmit={handleSubmit} noValidate>
        <div className="ps-card-body ps-fields ps-fields--three">
            <Field label="Current password" htmlFor="ps-current" error={fieldErrors.currentPassword}>
              <input
                id="ps-current" className={inputClass(fieldErrors.currentPassword)} type="password"
                autoComplete="current-password"
                value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </Field>
            <Field label="New password" htmlFor="ps-new" error={fieldErrors.newPassword}>
              <input
                id="ps-new" className={inputClass(fieldErrors.newPassword)} type="password"
                autoComplete="new-password" aria-describedby="ps-new-rules"
                value={newPassword} onChange={(e) => { setNewPassword(e.target.value); setChanged(false); }}
              />
            </Field>
            <Field label="Confirm new password" htmlFor="ps-confirm" error={fieldErrors.confirmPassword}>
              <input
                id="ps-confirm" className={inputClass(fieldErrors.confirmPassword)} type="password"
                autoComplete="new-password"
                value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </Field>
        </div>
        <div className="ps-actions">
          <FooterStatus
            error={error}
            ok={changed ? "Password changed. You stay signed in here; other devices must sign in again." : null}
            note=""
          />
          <button type="submit" className="ps-btn" disabled={saving || !meetsPasswordRule(newPassword)}>
            {saving ? "Updating…" : "Update password"}
          </button>
        </div>
      </form>
    </Section>
  );
}

/** A labelled input with its error underneath (only when there is one, so the rows stay compact). */
function Field({ label, htmlFor, error, children }) {
  return (
    <div className="ps-field">
      <label className="ps-label" htmlFor={htmlFor}>{label}</label>
      {children}
      {error && <span className="ps-err">{error}</span>}
    </div>
  );
}

function inputClass(error) {
  return `ps-input${error ? " ps-input--bad" : ""}`;
}

const SVG = {
  viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true",
};

function CameraIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}

function UserIcon() {
  return (
    <svg {...SVG} width="16" height="16" strokeWidth="2">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <svg {...SVG} width="16" height="16" strokeWidth="2">
      <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
      <path d="M10.5 18h3" />
    </svg>
  );
}

function KeyIcon() {
  return (
    <svg {...SVG} width="16" height="16" strokeWidth="2">
      <circle cx="8" cy="15" r="4" />
      <path d="M11 12l9-9M17 6l3 3M14 9l2 2" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg {...SVG} width="16" height="16" strokeWidth="2.2">
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12 3 3 5-6" />
    </svg>
  );
}

function AlertIcon() {
  return (
    <svg {...SVG} width="16" height="16" strokeWidth="2.2">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5.5M12 16.5h.01" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg {...SVG} width="13" height="13" strokeWidth="2.2">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

const STYLES = `
  .ps-root {
    --navy: #1C3A5E; --navy-soft: #2A4E77;
    --red: #C8102E; --green: #1E7F45; --amber: #D98A1F;
    --card-bg: #FFFFFF; --ink: #111111; --ink-muted: #7A7A7A;

    flex: 1 1 auto; min-height: 0; overflow-y: auto;
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
    color: var(--ink);
  }
  .ps-root *, .ps-root *::before, .ps-root *::after { box-sizing: border-box; }

  /* One row per section: the title and explanation on the left, the form on the right, a hairline between rows.
     Spacing shrinks with the window's height so the three rows fit a 720px-tall laptop screen without scrolling. */
  .ps-sections { display: flex; flex-direction: column; gap: clamp(10px, 1.8vh, 20px); max-width: 1180px; }
  .ps-section {
    display: grid; grid-template-columns: minmax(200px, 270px) minmax(0, 1fr); gap: clamp(16px, 2vw, 36px);
    align-items: start;
  }
  .ps-section + .ps-section { padding-top: clamp(10px, 1.8vh, 20px); border-top: 1px solid #E4E7EC; }
  .ps-section-intro { padding-top: 4px; min-width: 0; }
  .ps-section-title { display: flex; align-items: center; gap: 10px; }
  .ps-section-title h2 { margin: 0; font-size: 15.5px; font-weight: 750; letter-spacing: -.01em; color: #101828; }
  .ps-icon {
    flex: 0 0 auto; width: 32px; height: 32px; border-radius: 9px; display: grid; place-items: center;
    background: #E8EDF3; color: var(--navy);
  }
  .ps-section-text { margin: 8px 0 0; font-size: 13px; line-height: 1.5; color: #667085; }

  /* The current sign-in number, under the phone section's text. */
  .ps-current {
    display: inline-flex; align-items: center; gap: 8px; margin-top: 10px;
    padding: 4px 11px 4px 4px; border-radius: 999px; background: #FFFFFF; border: 1px solid #E4E7EC;
  }
  .ps-current-label {
    font-size: 10.5px; font-weight: 750; letter-spacing: .05em; text-transform: uppercase; color: #667085;
    padding: 3px 8px; border-radius: 999px; background: #F2F4F7;
  }
  .ps-current .ps-phone { font-size: 14px; font-weight: 700; color: #101828; }
  .ps-current-list { display: flex; flex-wrap: wrap; gap: 0 8px; }
  .ps-current-value { font-size: 13.5px; font-weight: 650; color: #101828; }
  .ps-phone { font-variant-numeric: tabular-nums; letter-spacing: .01em; white-space: nowrap; }

  /* Each form: the fields, then a grey footer with the outcome on the left and the button on the right. */
  .ps-card {
    background: var(--card-bg); border: 1px solid #E4E7EC; border-radius: 12px; min-width: 0;
    box-shadow: 0 1px 3px rgba(16,24,40,.06), 0 1px 2px rgba(16,24,40,.04);
    display: flex; flex-direction: column; overflow: hidden;
  }
  .ps-card-body {
    display: flex; flex-direction: column; gap: clamp(8px, 1.2vh, 12px);
    padding: clamp(12px, 1.9vh, 20px) clamp(14px, 1.5vw, 22px);
  }
  .ps-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: clamp(8px, 1.2vh, 12px) 16px; align-items: start; }
  .ps-fields--three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .ps-card-body.ps-fields { display: grid; }
  /* Your details: the photo on the left, the two fields beside it. */
  .ps-card-body.ps-details { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 12px clamp(18px, 2vw, 28px); align-items: center; }

  .ps-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .ps-label { font-size: 13px; font-weight: 650; color: #344054; }
  .ps-input {
    font-family: inherit; font-size: 15px; height: clamp(38px, 5.2vh, 42px);
    padding: 0 12px;
    border: 1px solid #D0D5DD; border-radius: 8px; background: #FFF; color: var(--ink); width: 100%;
    box-shadow: 0 1px 2px rgba(16,24,40,.05); transition: border-color .15s ease, box-shadow .15s ease;
  }
  .ps-input::placeholder { color: #98A2B3; }
  .ps-input:hover { border-color: #B4BBC6; }
  .ps-input:focus { outline: none; border-color: var(--navy); box-shadow: 0 0 0 3px rgba(28,58,94,.12); }
  .ps-input--bad, .ps-input--bad:hover { border-color: var(--red); }
  .ps-input--bad:focus { border-color: var(--red); box-shadow: 0 0 0 3px rgba(200,16,46,.12); }
  .ps-err { font-size: 12px; color: var(--red); font-weight: 600; line-height: 1.35; }

  /* The password checklist, under the Password section's text: a short list that ticks as the new one is typed. */
  .ps-rules { margin-top: 12px; }
  .ps-rules-title { font-size: 12px; font-weight: 700; color: #344054; margin-bottom: 6px; }
  .ps-checklist .pwc-list { grid-template-columns: 1fr; gap: 4px; margin: 0; }
  .ps-checklist .pwc-item { font-size: 12.5px; }

  .ps-actions {
    display: flex; align-items: center; justify-content: flex-end; gap: 14px;
    padding: clamp(8px, 1.3vh, 12px) clamp(14px, 1.5vw, 22px); border-top: 1px solid #EAECF0; background: #F9FAFB;
  }
  .ps-status {
    margin-right: auto; min-width: 0; display: flex; align-items: flex-start; gap: 7px;
    font-size: 13px; line-height: 1.4; color: #667085;
  }
  .ps-status svg { flex: 0 0 auto; margin-top: 1px; }
  .ps-status:empty { display: none; }
  .ps-status--ok { color: #17663A; font-weight: 600; }
  .ps-status--error { color: #A50E26; font-weight: 600; }
  .ps-btn {
    flex: 0 0 auto; white-space: nowrap;
    background: var(--navy); color: #FFF; border: 1px solid var(--navy); border-radius: 8px; cursor: pointer;
    font-family: inherit; font-weight: 700; font-size: 14px; box-shadow: 0 1px 2px rgba(16,24,40,.05);
    padding: clamp(7px, 1.1vh, 9px) 18px; transition: background-color .15s ease;
  }
  .ps-btn:hover:not(:disabled) { background: var(--navy-soft); border-color: var(--navy-soft); }
  .ps-btn:disabled { background: #FFFFFF; color: #98A2B3; border-color: #D0D5DD; cursor: not-allowed; box-shadow: none; }
  .ps-btn:focus-visible, .ps-input:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }

  /* Read-only facts (staff and donors): label over value, side by side, a lock beside each label. */
  .ps-facts { margin: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 16px; }
  .ps-fact { min-width: 0; }
  .ps-fact dt { display: flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 650; color: #667085; }
  .ps-fact dd { margin: 5px 0 0; font-size: 15px; font-weight: 650; color: #101828; }

  .ps-loading { color: var(--ink-muted); font-size: 14px; padding: 20px 2px; }
  .ps-load-error { color: var(--red); font-weight: 600; padding: 14px 18px; }

  /* Tablets: each section's title sits above its form. Phones: one field per line. These sizes scroll. */
  @media (max-width: 960px) {
    .ps-section { grid-template-columns: 1fr; gap: 10px; }
    .ps-section-text { margin-top: 6px; }
  }
  @media (max-width: 960px) {
    .ps-checklist .pwc-list { grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); }
  }
  @media (max-width: 620px) {
    .ps-fields, .ps-fields--three, .ps-facts { grid-template-columns: 1fr; }
    .ps-card-body.ps-details { grid-template-columns: 1fr; justify-items: start; }
    .ps-card-body.ps-details .bl-photo-btn { margin: 4px 0 6px 4px; }
    .ps-actions { flex-wrap: wrap; }
    .ps-status { flex: 1 1 100%; }
    .ps-btn { margin-left: auto; }
  }

  @media (prefers-reduced-motion: reduce) { .ps-root * { transition: none !important; } }
`;
