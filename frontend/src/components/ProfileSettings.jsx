import React, { useEffect, useState } from "react";
import { changeMyPassword, changeMyPhone, getMyAccount, updateMyDetails } from "../api/account.js";
import { initials } from "../lib/dates.js";
import { formatPhoneForDisplay } from "../lib/phoneDisplay.js";
import { meetsPasswordRule, passwordProblem } from "../lib/passwordRules.js";
import { canChangeOwnPhone, phoneChangeProblems, phoneChangedMessage } from "../lib/phoneChange.js";
import PasswordChecklist from "./PasswordChecklist.jsx";

/* BloodLink — Profile Settings (Business Rule 16), one screen for all four roles: editable name and email,
   read-only phone/role/facility, and password change; an administrator may also change their own sign-in phone,
   with their current password. Styles scoped under .ps-root. */

const ROLE_LABEL = {
  DONOR: "Donor",
  HOSPITAL_STAFF: "Hospital Staff",
  BLOOD_BANK_STAFF: "Blood Bank Staff",
  ADMIN: "Administrator",
};

/**
 * The banner text for a failed request, or null when it would only repeat a message under one of this form's inputs;
 * errors for fields not on this form still show here.
 */
function bannerFor(err, visibleFields) {
  const fieldErrors = err.fieldErrors ?? {};
  const alreadyShown = visibleFields.some((field) => fieldErrors[field] === err.message);
  return alreadyShown ? null : err.message;
}

/**
 * onUserUpdated is called with { fullName, email } after a save, so the header and session update without sign-out.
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

  return (
    <div className="ps-root">
      <style>{STYLES}</style>

      {loadError && (
        <div className="ps-card ps-load-error" role="alert">{loadError}</div>
      )}

      {!loadError && !account && (
        <div className="ps-loading">Loading your account…</div>
      )}

      {account && (
        <div className="ps-grid">
          <div className="ps-col">
            <DetailsCard
              account={account}
              onSaved={(saved) => {
                setAccount(saved);
                onUserUpdated?.({ fullName: saved.fullName, email: saved.email });
              }}
            />
            <ManagedFactsCard account={account} />
            {/* Under the facts card, where the administrator's phone row would otherwise be (and the shorter column). */}
            {canChangeOwnPhone(account) && (
              <PhoneCard
                account={account}
                onSaved={(saved) => {
                  setAccount(saved);
                  onUserUpdated?.({ phone: saved.phone });
                }}
              />
            )}
          </div>
          <div className="ps-col">
            <PasswordCard />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Full name and email, editable by every role without a current password; Save enables only after a change.
 */
function DetailsCard({ account, onSaved }) {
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
    <form className="ps-card" onSubmit={handleSubmit} noValidate>
      <div className="ps-card-head">
        {/* The app's shared initials() — the same one every portal's header avatar
            uses, so the two circles on this screen always show the same letters. */}
        <div className="ps-avatar" aria-hidden="true">{initials(account.fullName)}</div>
        <div>
          <div className="ps-card-title">Your details</div>
          <div className="ps-card-sub">How you appear across BloodLink.</div>
        </div>
      </div>

      <div className="ps-card-body">
      {error && <div className="ps-alert" role="alert">{error}</div>}
      {saved && !error && <div className="ps-ok" role="status"><CheckIcon /> Your details were saved.</div>}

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

      <div className="ps-actions">
        <span className="ps-actions-note">{changed ? "You have unsaved changes." : ""}</span>
        <button type="submit" className="ps-btn" disabled={saving || !changed}>
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </form>
  );
}

/**
 * Phone, role and facility, shown read-only with who can change them; facility only for staff roles.
 */
function ManagedFactsCard({ account }) {
  const facility = account.hospitalName ?? account.bloodBankName;
  const facilityLabel = account.hospitalName ? "Hospital" : "Blood bank";
  // An administrator's phone has its own card (PhoneCard), so it is not listed here as unchangeable.
  const phoneIsManaged = !canChangeOwnPhone(account);

  return (
    <div className="ps-card">
      <div className="ps-card-head">
        <div className="ps-icon" aria-hidden="true"><LockIcon /></div>
        <div>
          {/* Worded as "set up for you", since no screen anywhere edits a phone, role or facility after creation. */}
          <div className="ps-card-title">Managed by your administrator</div>
          <div className="ps-card-sub">
            Set when your account was created. Contact your system administrator if any of these need to change.
          </div>
        </div>
      </div>

      <dl className="ps-facts ps-card-body">
        {phoneIsManaged && (
          <div className="ps-fact">
            <dt><LockIcon /> Phone number</dt>
            <dd>
              <span className="ps-phone">{formatPhoneForDisplay(account.phone)}</span>
              <span className="ps-fact-note">This is how you sign in, so it cannot be changed here.</span>
            </dd>
          </div>
        )}
        <div className="ps-fact">
          <dt><LockIcon /> Role</dt>
          <dd><span className={`ps-role ps-role--${(account.role ?? "").toLowerCase()}`}>{ROLE_LABEL[account.role] ?? account.role}</span></dd>
        </div>
        {facility && (
          <div className="ps-fact">
            <dt><LockIcon /> {facilityLabel}</dt>
            <dd>{facility}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}

/**
 * Change password: current password first (so an open session can't lock the owner out), then the new one twice.
 * A wrong current password is a field 401 that keeps the session; the confirm field is checked only here.
 */
function PasswordCard() {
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
    <form className="ps-card" onSubmit={handleSubmit} noValidate>
      <div className="ps-card-head">
        <div className="ps-icon" aria-hidden="true"><KeyIcon /></div>
        <div>
          <div className="ps-card-title">Change password</div>
          <div className="ps-card-sub">
            For your security, enter your current password before choosing a new one.
          </div>
        </div>
      </div>

      <div className="ps-card-body">
      {error && <div className="ps-alert" role="alert">{error}</div>}
      {changed && (
        <div className="ps-ok" role="status">
          <CheckIcon />
          <span>
            Your password was changed. You stay signed in here; anywhere else you were signed in, you will need
            to sign in again with the new one.
          </span>
        </div>
      )}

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
          value={newPassword} onChange={(e) => setNewPassword(e.target.value)}
        />
        <PasswordChecklist id="ps-new-rules" password={newPassword} />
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
        <span className="ps-actions-note" />
        <button type="submit" className="ps-btn" disabled={saving || !meetsPasswordRule(newPassword)}>
          {saving ? "Updating…" : "Update password"}
        </button>
      </div>
    </form>
  );
}

/**
 * An administrator's own sign-in phone number: the number now, then the new one and the current password (the phone
 * is a credential, so an open session alone is not enough). A wrong password is a field 401 that keeps the session and
 * clears only that box; a malformed number, the same number or one in use is the server's answer under the phone box.
 * Every session keeps working afterwards, so only the next sign-in uses the new number.
 */
function PhoneCard({ account, onSaved }) {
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
    <form className="ps-card" onSubmit={handleSubmit} noValidate>
      <div className="ps-card-head">
        <div className="ps-icon" aria-hidden="true"><PhoneIcon /></div>
        <div>
          <div className="ps-card-title">Sign-in phone number</div>
          <div className="ps-card-sub">The number you sign in with. Enter your current password to change it.</div>
        </div>
      </div>

      <div className="ps-card-body">
        {error && <div className="ps-alert" role="alert">{error}</div>}
        {savedMessage && <div className="ps-ok" role="status"><CheckIcon /><span>{savedMessage}</span></div>}

        <div className="ps-current-phone">
          <span className="ps-current-label">Current number</span>
          <span className="ps-phone ps-current-value">{formatPhoneForDisplay(account.phone)}</span>
        </div>

        <Field
          label="New phone number" htmlFor="ps-new-phone" error={fieldErrors.phone}
          hint={<>Either way: <span className="ps-nowrap">076 900 005</span> or <span className="ps-nowrap">+232 76 900 005</span>.</>}
        >
          <input
            id="ps-new-phone" className={inputClass(fieldErrors.phone)} type="tel" autoComplete="tel"
            placeholder="076 900 005"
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
        <span className="ps-actions-note">Recorded in the Audit Log.</span>
        <button type="submit" className="ps-btn" disabled={saving || !phone.trim() || !currentPassword}>
          {saving ? "Changing…" : "Change number"}
        </button>
      </div>
    </form>
  );
}

/** A labelled input with its error (or hint) underneath. */
function Field({ label, htmlFor, error, hint, children }) {
  return (
    <div className="ps-field">
      <label className="ps-label" htmlFor={htmlFor}>{label}</label>
      {children}
      {error ? <span className="ps-err">{error}</span> : hint && <span className="ps-hint">{hint}</span>}
    </div>
  );
}

function inputClass(error) {
  return `ps-input${error ? " ps-input--bad" : ""}`;
}

function KeyIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
         strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="8" cy="15" r="4" />
      <path d="M11 12l9-9M17 6l3 3M14 9l2 2" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
         strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12 3 3 5-6" />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
         strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
      <path d="M10.5 18h3" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor"
         strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
    --line: #E6E8EB; --radius: 10px; --shadow: 0 2px 10px rgba(0,0,0,0.07);

    flex: 1 1 auto; min-height: 0; overflow-y: auto;
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
    color: var(--ink);
  }
  .ps-root *, .ps-root *::before, .ps-root *::after { box-sizing: border-box; }

  /* Two columns where there is room, one where there is not. */
  .ps-grid { display: grid; grid-template-columns: 1.1fr 1fr; gap: clamp(10px, 1.2vw, 18px); align-items: start; }
  .ps-col { display: flex; flex-direction: column; gap: clamp(10px, 1.2vw, 18px); min-width: 0; }
  @media (max-width: 900px) { .ps-grid { grid-template-columns: 1fr; } }

  /* Each card: a header band (icon, title, one line under it), the body, then a grey footer band holding its
     button, so where to look and where to act are always in the same places. Quiet borders and inputs, as the
     Admin Console's tables have. */
  .ps-card {
    background: var(--card-bg); border: 1px solid #E4E7EC; border-radius: 12px;
    box-shadow: 0 1px 3px rgba(16,24,40,.06), 0 1px 2px rgba(16,24,40,.04);
    display: flex; flex-direction: column; overflow: hidden;
  }
  .ps-card-head {
    display: flex; align-items: center; gap: 12px;
    padding: clamp(12px, 1.8vh, 18px) clamp(14px, 1.4vw, 22px); border-bottom: 1px solid #EAECF0;
  }
  .ps-card-body {
    display: flex; flex-direction: column; gap: clamp(9px, 1.3vh, 14px);
    padding: clamp(12px, 1.8vh, 18px) clamp(14px, 1.4vw, 22px);
  }
  .ps-avatar {
    flex: 0 0 auto; width: 42px; height: 42px; border-radius: 50%;
    background: var(--navy); color: #FFF; display: grid; place-items: center;
    font-weight: 700; font-size: 14px;
  }
  .ps-icon {
    flex: 0 0 auto; width: 40px; height: 40px; border-radius: 10px; display: grid; place-items: center;
    background: #E8EDF3; color: var(--navy);
  }
  .ps-icon svg { width: 18px; height: 18px; }
  .ps-card-title { font-size: 16px; font-weight: 750; letter-spacing: -.01em; color: #101828; }
  .ps-card-sub { font-size: 13.5px; color: #667085; margin-top: 2px; line-height: 1.45; }

  .ps-field { display: flex; flex-direction: column; gap: 5px; }
  .ps-label { font-size: 13px; font-weight: 650; color: #344054; }
  .ps-input {
    font-family: inherit; font-size: 16px;
    padding: clamp(7px, 1.1vh, 10px) 11px;
    border: 1px solid #D0D5DD; border-radius: 8px; background: #FFF; color: var(--ink); width: 100%;
    box-shadow: 0 1px 2px rgba(16,24,40,.05); transition: border-color .15s ease, box-shadow .15s ease;
  }
  .ps-input:focus { outline: none; border-color: var(--navy); box-shadow: 0 0 0 3px rgba(28,58,94,.12); }
  .ps-input--bad { border-color: var(--red); }
  .ps-input--bad:focus { border-color: var(--red); box-shadow: 0 0 0 3px rgba(200,16,46,.12); }
  .ps-err { font-size: 12px; color: var(--red); font-weight: 600; }
  .ps-hint { font-size: 12px; color: var(--ink-muted); }

  .ps-alert, .ps-ok {
    display: flex; align-items: flex-start; gap: 8px; font-weight: 600; line-height: 1.45;
    font-size: 14px; padding: clamp(7px, 1.1vh, 10px) 12px; border-radius: 8px; border: 1px solid transparent;
  }
  .ps-alert { background: #FDF3F5; border-color: #F5C9D1; color: #A50E26; }
  .ps-ok { background: #EEF7F1; border-color: #CBE5D5; color: #17663A; }
  .ps-ok svg { flex: 0 0 auto; margin-top: 2px; }

  .ps-actions {
    display: flex; align-items: center; justify-content: flex-end; gap: 12px; margin-top: auto;
    padding: clamp(10px, 1.4vh, 14px) clamp(14px, 1.4vw, 22px); border-top: 1px solid #EAECF0; background: #F9FAFB;
  }
  .ps-actions-note { margin-right: auto; font-size: 12.5px; color: #667085; }
  .ps-btn {
    background: var(--navy); color: #FFF; border: 1px solid var(--navy); border-radius: 8px; cursor: pointer;
    font-family: inherit; font-weight: 700; font-size: 14px; box-shadow: 0 1px 2px rgba(16,24,40,.05);
    padding: clamp(8px, 1.15vh, 10px) clamp(14px, 1.4vw, 20px);
  }
  .ps-btn:hover:not(:disabled) { background: var(--navy-soft); border-color: var(--navy-soft); }
  .ps-btn:disabled { opacity: .45; cursor: not-allowed; box-shadow: none; }
  .ps-btn:focus-visible, .ps-input:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }

  /* Read-only facts: a lock beside each label, so they read as information rather than as inputs that failed to
     load. */
  .ps-facts { margin: 0; gap: 0; }
  .ps-fact {
    display: grid; grid-template-columns: minmax(110px, 38%) 1fr; gap: 10px; align-items: baseline;
    padding: clamp(8px, 1.2vh, 11px) 0; border-top: 1px solid #EAECF0;
  }
  .ps-fact:first-child { border-top: none; padding-top: 0; }
  .ps-fact:last-child { padding-bottom: 0; }
  .ps-fact dt {
    display: flex; align-items: center; gap: 6px;
    font-size: 12.5px; font-weight: 650; color: #667085;
  }
  .ps-fact dd { margin: 0; font-size: 14px; font-weight: 600; color: #101828; display: flex; flex-direction: column; align-items: flex-start; gap: 3px; min-width: 0; }
  .ps-fact-note { font-size: 12px; color: #667085; font-weight: 500; line-height: 1.4; }
  .ps-phone { font-variant-numeric: tabular-nums; letter-spacing: .01em; }
  /* The administrator's number now, above the boxes to change it: a quiet grey panel, read before typing. */
  .ps-current-phone {
    display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    background: #F6F7F9; border: 1px solid #EAECF0; border-radius: 8px; padding: 9px 12px;
  }
  .ps-nowrap { white-space: nowrap; }
  .ps-btn { white-space: nowrap; }
  .ps-current-label { font-size: 12.5px; font-weight: 650; color: #667085; }
  .ps-current-value { font-size: 15px; font-weight: 700; color: #101828; }
  /* The role as the same tinted pill, with a dot, the Admin Console's account list uses. */
  .ps-role {
    display: inline-flex; align-items: center; gap: 6px; padding: 2px 10px; border-radius: 20px;
    font-size: 12.5px; font-weight: 700; background: #E8EDF3; color: var(--navy);
  }
  .ps-role::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .ps-role--donor { background: #FBE9EC; color: #A50E26; }
  .ps-role--blood_bank_staff { background: #E7F2EB; color: #17663A; }
  .ps-role--admin { background: #FBF1E3; color: #8A5410; }

  .ps-loading { color: var(--ink-muted); font-size: 14px; padding: 20px 2px; }
  .ps-load-error { color: var(--red); font-weight: 600; }

  @media (prefers-reduced-motion: reduce) { .ps-root * { transition: none !important; } }
`;
