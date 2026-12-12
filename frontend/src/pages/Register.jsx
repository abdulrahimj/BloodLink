import React, { useState } from "react";
import { registerDonor } from "../api/auth.js";
import FilterMenu from "../components/FilterMenu.jsx";
import PasswordChecklist from "../components/PasswordChecklist.jsx";
import PasswordVisibilityToggle from "../components/PasswordVisibilityToggle.jsx";
import RateLimitNotice from "../components/RateLimitNotice.jsx";
import RecoveryKeyCard from "../components/RecoveryKeyCard.jsx";
import { dateOfBirthBounds, todayUtc } from "../lib/donorAge.js";
import { livePhoneState } from "../lib/phoneNumber.js";
import { formatPhoneForDisplay } from "../lib/phoneDisplay.js";
import { REGISTER_FORM, countdownKey } from "../lib/rateLimitCountdown.js";
import { hasStarted, registrationProblems, stillNeededLine, visibleProblem } from "../lib/registration.js";
import { tidyTypedText } from "../lib/typedText.js";
import { useRateLimitCountdown } from "../lib/useRateLimitCountdown.js";

/* BloodLink — Register (voluntary donor sign-up), fields from the ERD's User and Donor; wired to
   POST /api/auth/register with an error banner and busy button. The form side (December 2026, the project owner's
   request) is in two titled sections, About you and Create a password; Gender and Blood group are the Admin
   Console's designed menus (components/FilterMenu.jsx) in place of the browser's own, carrying the backend enum values.
   Every field is checked as it is filled in (Business Rule 45, lib/registration.js): a field's problem shows once the
   donor leaves it, the phone number as it is typed, and Create account stays disabled, with a line naming what is still
   needed, until the whole form would be accepted. The server checks everything again. */

const ICON = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };
const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];

/** The Gender enum's values with the words shown for them. */
const GENDERS = [
  { value: "FEMALE", label: "Female" },
  { value: "MALE", label: "Male" },
  { value: "PREFER_NOT_TO_SAY", label: "Prefer not to say" },
];

/**
 * Sentinel for "I don't know yet", distinct from the empty placeholder; sent to the API as null.
 */
const BLOOD_GROUP_UNKNOWN = "UNKNOWN";

/** Blank fields the form starts from. The date of birth starts empty (Business Rule 45), so nobody registers with a
 *  date they never chose. */
const EMPTY_FORM = {
  fullName: "",
  phone: "",
  email: "",
  dateOfBirth: "",
  gender: "",
  bloodType: "",
  address: "",
  password: "",
  confirmPassword: "",
};

export default function Register({ onSignedIn }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);
  const [agreed, setAgreed] = useState(false);

  const [error, setError] = useState(null);
  // The server's own refusals, by field, shown until that field changes.
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  // Once the account exists: the session and the donor's first recovery key (Business Rule 46), shown before the
  // dashboard opens. Only in this state, never stored, so it is gone once they continue.
  const [created, setCreated] = useState(null);
  // Fields the donor has left at least once, and whether Create was pressed: a problem shows only after either.
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);

  // This limit is per internet address, so it holds for the whole form.
  const countdown = useRateLimitCountdown(countdownKey(REGISTER_FORM));

  /** One change handler for every input, keyed by the field name; a change clears the server's answer for it. */
  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  }

  /** Marks a field as left, so its problem (if any) is shown from now on. */
  function touch(field) {
    setTouched((current) => (current[field] ? current : { ...current, [field]: true }));
  }

  // Judged afresh on every render, by the twins of the server's rules (Business Rule 45). "Today" is the UTC date.
  const today = todayUtc();
  const dobBounds = dateOfBirthBounds(today);
  const problems = registrationProblems(form, agreed, today);
  const formReady = Object.keys(problems).length === 0;
  const shown = (field) => visibleProblem(field, { form, problems, touched, submitted, serverErrors: fieldErrors });
  const phoneState = livePhoneState(form.phone, { finished: Boolean(touched.phone || submitted), newNumber: true });
  const stillNeeded = stillNeededLine(problems, { started: hasStarted(form, agreed, touched) });

  /** False for both the unchosen placeholder and the explicit "I don't know yet". */
  function isBloodGroupKnown(value) {
    return value !== "" && value !== BLOOD_GROUP_UNKNOWN;
  }

  /**
   * Creates the donor account and hands the session to the app shell;
   * maps the form's names to the API's here.
   */
  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting || countdown.waiting) return;
    countdown.dismiss();

    // The button is disabled until the form is ready, so this only catches Enter pressed early: show every problem.
    setSubmitted(true);
    if (!formReady) return;

    setError(null);
    setFieldErrors({});
    setSubmitting(true);

    try {
      const { auth, recoveryKey } = await registerDonor({
        // Tidied as the server tidies (spaces collapsed); the server judges and tidies again.
        fullName: tidyTypedText(form.fullName),
        phone: form.phone.trim(),
        // Optional (Business Rule 18): blank is sent as null, meaning "no email".
        // The server checks the format of anything else and lower-cases it.
        email: form.email.trim() || null,
        dateOfBirth: form.dateOfBirth,
        gender: form.gender,
        // "I don't know yet", or nothing chosen at all, is sent as null — the group
        // is established from the first tested donation (Business Rule 4).
        bloodType: isBloodGroupKnown(form.bloodType) ? form.bloodType : null,
        address: tidyTypedText(form.address),
        password: form.password,
        // Only ever true here (the button needs the box ticked); the server records today's date as when.
        acceptedTerms: agreed,
      });
      // The key first: the dashboard opens when they say they have saved it. With no key in the answer (an older
      // server), straight on as before.
      if (recoveryKey) setCreated({ auth, recoveryKey, createdAt: new Date().toISOString() });
      else onSignedIn?.(auth);
    } catch (err) {
      // Too many accounts (429) becomes the countdown. Anything else (409, 400) is shown verbatim, once:
      // the banner is skipped when a field already shows the same sentence.
      if (countdown.startFrom(err)) return;
      const fieldMessages = Object.values(err.fieldErrors ?? {});
      setError(fieldMessages.includes(err.message) ? null : err.message);
      setFieldErrors(err.fieldErrors ?? {});
    } finally {
      setSubmitting(false);
    }
  }

  /** Adds the invalid-input outline when the field has a problem to show (the server's or the browser's). */
  const inputClass = (field) => `au-input${shown(field) ? " au-input--bad" : ""}`;

  return (
    <div className="au-root">
      <style>{`
        .au-root {
          --navy:      #1C3A5E;
          --red:       #C8102E;
          --red-dark:  #A50E26;
          --ink:       #111111;
          --ink-muted: #7A7A7A;
          --line:      #E1E4E8;

          font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
          color: var(--ink);
          background: #FFFFFF;
          height: 100vh;
          min-height: 680px;
          overflow: hidden;
          display: grid;
          grid-template-columns: .95fr 1fr;
          -webkit-font-smoothing: antialiased;
        }
        .au-root *, .au-root *::before, .au-root *::after { box-sizing: border-box; }

        .au-brandside {
          position: relative; background: var(--navy); overflow: hidden;
          display: flex; flex-direction: column;
          padding: clamp(24px, 4.4vh, 48px) clamp(24px, 3.2vw, 54px);
        }
        .au-watermark { position: absolute; inset: 0; width: 100%; height: 100%; opacity: .13; }
        .au-brand { position: relative; display: flex; align-items: center; gap: 11px; }
        .au-brand-name { font-size: clamp(17px, 2.5vh, 22px); font-weight: 800; letter-spacing: -.02em; line-height: 1; }
        .au-brand-tag { font-size: clamp(5.4px, .86vh, 7px); letter-spacing: .14em; color: rgba(255,255,255,.7); margin-top: 4px; font-weight: 600; }

        .au-pitch { position: relative; margin: auto 0; }
        .au-pitch h1 { margin: 0; font-size: clamp(26px, 5vh, 46px); line-height: 1.08; font-weight: 800; letter-spacing: -.035em; color: #FFF; }
        .au-pitch h1 span { display: block; color: #FF6B7F; }
        .au-pitch p { margin: clamp(12px, 2vh, 20px) 0 0; font-size: clamp(11.5px, 1.8vh, 15px); line-height: 1.55; color: rgba(255,255,255,.78); max-width: 38ch; }

        .au-points { position: relative; display: flex; flex-direction: column; gap: clamp(7px, 1.3vh, 13px); }
        .au-point { display: flex; align-items: center; gap: 10px; font-size: clamp(10.5px, 1.55vh, 13.5px); color: rgba(255,255,255,.86); font-weight: 500; }
        .au-point svg { width: clamp(15px, 2.1vh, 18px); height: clamp(15px, 2.1vh, 18px); flex: 0 0 auto; color: #6FD79A; }

        /* ===== The form side =====
           A white page with the form centred in a column up to 480px wide; when the window is too short for it, the
           column scrolls on its own (the brand side never moves). Fields are the Admin Console's: a 1px grey border,
           8px corners, a faint shadow and a navy ring on focus. */
        .au-formside {
          display: flex; flex-direction: column; overflow-y: auto; background: #FFF;
          padding: clamp(14px, 2.6vh, 36px) clamp(20px, 3vw, 56px);
        }
        .au-form { width: 100%; max-width: 500px; margin: auto; }

        .au-h { margin: 0; font-size: clamp(22px, 3.4vh, 28px); font-weight: 800; letter-spacing: -.025em; line-height: 1.15; color: #101828; }
        .au-p { margin: 4px 0 0; font-size: 14px; line-height: 1.5; color: #667085; }

        .au-section { margin-top: clamp(12px, 2.2vh, 22px); }
        .au-section-title {
          display: flex; align-items: center; gap: 10px; margin: 0 0 clamp(6px, 1.2vh, 12px);
          font-size: 11.5px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase; color: #667085;
        }
        .au-section-title::after { content: ""; flex: 1 1 auto; height: 1px; background: #EAECF0; }

        .au-grid { display: grid; grid-template-columns: 1fr 1fr; gap: clamp(8px, 1.3vh, 14px) 14px; }
        .au-field { display: flex; flex-direction: column; gap: clamp(4px, .7vh, 6px); min-width: 0; }
        .au-field--full { grid-column: 1 / -1; }
        .au-label-row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
        .au-label { font-size: 13.5px; font-weight: 600; color: #344054; }
        .au-note { font-size: 12px; font-weight: 500; color: #98A2B3; white-space: nowrap; }

        .au-inwrap { position: relative; display: flex; align-items: center; }
        .au-input, .au-select {
          width: 100%; height: clamp(36px, 5.2vh, 44px); margin: 0; padding: 0 12px;
          font-family: inherit; font-size: 15px; font-weight: 500; color: #101828;
          background: #FFF; border: 1px solid #D0D5DD; border-radius: 8px; box-shadow: 0 1px 2px rgba(16,24,40,.05);
          transition: border-color .15s ease, box-shadow .15s ease;
        }
        .au-input::placeholder { color: #98A2B3; font-weight: 400; }
        .au-input[type="date"] { color-scheme: light; }
        .au-input:hover, .au-select:hover { border-color: #98A2B3; }
        .au-input:focus, .au-select:focus-visible, .au-select[aria-expanded="true"] {
          outline: none; border-color: var(--navy); box-shadow: 0 0 0 3px rgba(28,58,94,.12);
        }
        .au-input.au-input--password { padding-right: 42px; }
        .au-password-toggle {
          position: absolute; right: 6px; z-index: 1; display: grid; place-items: center;
          padding: 6px; border: 0; border-radius: 6px; background: transparent; color: #667085; cursor: pointer;
          touch-action: none; line-height: 0;
        }
        .au-password-toggle:hover { background: #F2F4F7; color: #344054; }
        .au-password-toggle svg { width: 17px; height: 17px; }
        .au-password-toggle:focus-visible { outline: 2px solid var(--navy); outline-offset: 1px; }

        /* Gender and Blood group: the Admin Console's menus (FilterMenu), dressed as the other fields. */
        .au-menu { display: flex; width: 100%; }
        .au-select { padding-right: 10px; text-align: left; cursor: pointer; line-height: normal; }
        .au-select.is-placeholder .fm-trigger-text { color: #98A2B3; font-weight: 400; }

        .au-input--bad, .au-select[aria-invalid="true"] { border-color: var(--red); }
        .au-input--bad:focus, .au-select[aria-invalid="true"]:focus-visible { border-color: var(--red); box-shadow: 0 0 0 3px rgba(200,16,46,.12); }
        .au-err { font-size: 12.5px; font-weight: 500; line-height: 1.35; color: #B42318; }
        /* A phone number the server will accept, shown as it will be stored (Business Rule 45). */
        .au-ok { display: flex; align-items: center; gap: 5px; font-size: 12.5px; font-weight: 500; line-height: 1.35; color: #067647; }
        .au-ok svg { width: 13px; height: 13px; flex: 0 0 auto; }
        /* Under the disabled Create account button: what is still needed before it can be pressed. */
        .au-needed { margin: 6px 0 0; font-size: 12.5px; line-height: 1.4; color: #667085; text-align: center; }
        .au-optional { font-weight: 500; color: #98A2B3; }

        .au-alert {
          margin-top: 14px; padding: 10px 12px; border-radius: 8px;
          background: #FEF3F2; border: 1px solid #FECDCA; color: #912018;
          font-size: 13px; font-weight: 500; line-height: 1.45; font-variant-numeric: tabular-nums;
        }
        .au-alert--ok { background: #ECFDF3; border-color: #ABEFC6; color: #085D3A; }
        .au-checklist { grid-column: 1 / -1; margin-top: -2px; }

        .au-terms {
          display: flex; align-items: flex-start; gap: 10px; margin: clamp(10px, 1.8vh, 18px) 0 clamp(10px, 1.6vh, 16px);
          font-size: 13px; line-height: 1.5; color: #475467; cursor: pointer;
        }
        .au-terms input { width: 16px; height: 16px; margin: 2px 0 0; accent-color: var(--navy); flex: 0 0 auto; cursor: pointer; }
        .au-terms a { color: var(--red); font-weight: 600; text-decoration: none; }
        .au-terms a:hover { text-decoration: underline; }
        .au-terms.is-bad { color: #B42318; }

        .au-submit {
          width: 100%; height: clamp(38px, 5.4vh, 46px); border: none; border-radius: 8px; cursor: pointer;
          background: var(--red); color: #FFF; font-family: inherit; font-size: 15px; font-weight: 700;
          box-shadow: 0 1px 2px rgba(16,24,40,.08), inset 0 -1px 0 rgba(0,0,0,.12);
          transition: background .15s ease, box-shadow .15s ease;
        }
        .au-submit:hover:not(:disabled) { background: var(--red-dark); }
        .au-submit:disabled { background: #E8A3AE; box-shadow: none; cursor: not-allowed; }
        .au-submit[aria-busy="true"] { cursor: progress; }
        .au-submit:focus-visible, .au-google:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }

        .au-or { display: flex; align-items: center; gap: 12px; margin: clamp(7px, 1.3vh, 14px) 0; }
        .au-or::before, .au-or::after { content: ""; flex: 1; height: 1px; background: #EAECF0; }
        .au-or span { font-size: 12.5px; color: #98A2B3; font-weight: 500; }

        .au-google {
          width: 100%; height: clamp(36px, 5.2vh, 44px); display: flex; align-items: center; justify-content: center; gap: 10px;
          background: #FFF; border: 1px solid #D0D5DD; border-radius: 8px; cursor: pointer; box-shadow: 0 1px 2px rgba(16,24,40,.05);
          font-family: inherit; font-size: 14.5px; font-weight: 600; color: #344054; transition: background .15s ease;
        }
        .au-google:hover { background: #F9FAFB; }
        .au-google svg { width: 18px; height: 18px; }

        .au-foot { margin-top: clamp(9px, 1.6vh, 16px); text-align: center; font-size: 13.5px; color: #667085; }
        .au-foot a { color: var(--red); font-weight: 700; text-decoration: none; }
        .au-foot a:hover { text-decoration: underline; }
        .au-link { font-size: 13px; }

        @media (max-width: 900px) {
          .au-root { grid-template-columns: 1fr; }
          .au-brandside { display: none; }
        }
        /* The brand side's readable type scale. */
        .au-pitch p { font-size: 15px; }
        .au-point { font-size: 13px; }
        .au-brand-tag { font-size: 9px; }

        /* A phone: one field per line. */
        @media (max-width: 560px) {
          .au-grid { grid-template-columns: 1fr; }
          .au-input, .au-select { font-size: 16px; }
        }
        @media (prefers-reduced-motion: reduce) { .au-root * { transition: none !important; } }
      `}</style>

      <div className="au-brandside">
        <Watermark />
        <div className="au-brand">
          <svg width="32" height="36" viewBox="0 0 34 38" aria-hidden="true">
            <path d="M17 2s13 14 13 22a13 13 0 0 1-26 0C4 16 17 2 17 2z" fill="#C8102E" />
            <path d="M7 24h5l2.5-6 3.5 12 3-8 2 2h5" fill="none" stroke="#FFF"
                  strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div>
            <div className="au-brand-name">
              <span style={{ color: "#FF6B7F" }}>Blood</span>
              <span style={{ color: "#FFFFFF" }}>Link</span>
            </div>
            <div className="au-brand-tag">GIVE BLOOD · SAVE LIVES</div>
          </div>
        </div>

        <div className="au-pitch">
          <h1>Become a<span>voluntary donor.</span></h1>
          <p>
            One donation can support up to three patients. Join the donor
            register for Makeni City and be notified when your blood group
            is urgently needed.
          </p>
        </div>

        <div className="au-points">
          <div className="au-point"><TickIcon /> Track your donation history and eligibility</div>
          <div className="au-point"><TickIcon /> Get alerts when your blood group runs low</div>
          <div className="au-point"><TickIcon /> Earn a recognised donor certificate</div>
        </div>
      </div>

      <div className="au-formside">
        {created ? (
          <div className="au-form">
            <RecoveryKeyCard
              recoveryKey={created.recoveryKey}
              createdAt={created.createdAt}
              title="Your account is ready"
              intro={"Save this recovery key before you continue. If you ever forget your password, it lets you set a new "
                + "one yourself from the Sign in page, without waiting for anyone. This is the only time it is shown."}
              continueLabel="Continue to my dashboard"
              onContinue={() => onSignedIn?.(created.auth)}
            />
          </div>
        ) : (
        <form className="au-form" onSubmit={handleSubmit} noValidate>
          <h2 className="au-h">Create your account</h2>
          <p className="au-p">Join Makeni City's voluntary blood donor register.</p>

          <RateLimitNotice countdown={countdown} />
          {!countdown.waiting && error && <div className="au-alert" role="alert">{error}</div>}

          <section className="au-section" aria-labelledby="rg-about">
            <h3 className="au-section-title" id="rg-about">About you</h3>
            <div className="au-grid">
              <div className="au-field">
                <label className="au-label" htmlFor="rg-name">Full name</label>
                <input
                  id="rg-name" className={inputClass("fullName")} type="text"
                  placeholder="e.g. Aminata Kamara" autoComplete="name" maxLength={120}
                  value={form.fullName} onChange={(e) => update("fullName", e.target.value)} onBlur={() => touch("fullName")}
                  aria-invalid={Boolean(shown("fullName"))} aria-describedby={shown("fullName") ? "rg-name-err" : undefined}
                />
                {shown("fullName") && <span className="au-err" id="rg-name-err">{shown("fullName")}</span>}
              </div>
              <div className="au-field">
                <div className="au-label-row">
                  <label className="au-label" htmlFor="rg-phone">Phone number</label>
                  <span className="au-note">For signing in</span>
                </div>
                {/* Checked as it is typed (the project owner's request): a wrong character or too many digits shows at
                    once, a number still too short only once the donor leaves the box. */}
                <input
                  id="rg-phone" className={inputClass("phone")} type="tel" inputMode="tel"
                  placeholder="076 000 000" autoComplete="tel" maxLength={20}
                  value={form.phone} onChange={(e) => update("phone", e.target.value)} onBlur={() => touch("phone")}
                  aria-invalid={Boolean(shown("phone"))} aria-describedby="rg-phone-state"
                />
                {shown("phone")
                  ? <span className="au-err" id="rg-phone-state">{shown("phone")}</span>
                  : phoneState.status === "valid" && (
                    <span className="au-ok" id="rg-phone-state"><CheckIcon /> You'll sign in with {formatPhoneForDisplay(phoneState.normalized)}</span>
                  )}
              </div>

              <div className="au-field">
                {/* Optional: many donors have a phone but no email, and phone is the sign-in (Business Rule 18). */}
                <div className="au-label-row">
                  <label className="au-label" htmlFor="rg-email">Email</label>
                  <span className="au-note">Optional</span>
                </div>
                <input
                  id="rg-email" className={inputClass("email")} type="email"
                  placeholder="you@example.com" autoComplete="email" maxLength={254}
                  value={form.email} onChange={(e) => update("email", e.target.value)} onBlur={() => touch("email")}
                  aria-invalid={Boolean(shown("email"))} aria-describedby={shown("email") ? "rg-email-err" : undefined}
                />
                {shown("email") && <span className="au-err" id="rg-email-err">{shown("email")}</span>}
              </div>
              <div className="au-field">
                <label className="au-label" htmlFor="rg-dob">Date of birth</label>
                {/* Starts empty; the picker offers only ages 18 to 65 (Business Rule 45), and the rule decides. */}
                <input
                  id="rg-dob" className={inputClass("dateOfBirth")} type="date" autoComplete="bday"
                  min={dobBounds.min} max={dobBounds.max}
                  value={form.dateOfBirth} onChange={(e) => update("dateOfBirth", e.target.value)} onBlur={() => touch("dateOfBirth")}
                  aria-invalid={Boolean(shown("dateOfBirth"))} aria-describedby={shown("dateOfBirth") ? "rg-dob-err" : undefined}
                />
                {shown("dateOfBirth") && <span className="au-err" id="rg-dob-err">{shown("dateOfBirth")}</span>}
              </div>

              <div className="au-field">
                <label className="au-label" htmlFor="rg-gender">Gender</label>
                <FilterMenu
                  id="rg-gender" className="au-menu" buttonClassName="au-select" ariaLabel="Gender" placeholder="Select gender"
                  groups={[{ options: GENDERS }]}
                  value={form.gender} onChange={(value) => { update("gender", value); touch("gender"); }}
                  invalid={Boolean(shown("gender"))}
                />
                {shown("gender") && <span className="au-err">{shown("gender")}</span>}
              </div>
              <div className="au-field">
                {/* The group labels are already the API's wire format; "I don't know yet" is sent as null. */}
                <label className="au-label" htmlFor="rg-group">Blood group</label>
                <FilterMenu
                  id="rg-group" className="au-menu" buttonClassName="au-select" ariaLabel="Blood group" placeholder="Select blood group"
                  groups={[
                    { options: BLOOD_GROUPS.map((g) => ({ value: g, label: g, tone: "red" })) },
                    { options: [{ value: BLOOD_GROUP_UNKNOWN, label: "I don't know yet", tone: "grey" }] },
                  ]}
                  value={form.bloodType} onChange={(value) => update("bloodType", value)} invalid={Boolean(fieldErrors.bloodType)}
                />
                {fieldErrors.bloodType && <span className="au-err">{fieldErrors.bloodType}</span>}
              </div>

              <div className="au-field au-field--full">
                <label className="au-label" htmlFor="rg-area">Area or community</label>
                <input
                  id="rg-area" className={inputClass("address")} type="text"
                  placeholder="e.g. Wusum, Makeni" autoComplete="address-level2" maxLength={120}
                  value={form.address} onChange={(e) => update("address", e.target.value)} onBlur={() => touch("address")}
                  aria-invalid={Boolean(shown("address"))} aria-describedby={shown("address") ? "rg-area-err" : undefined}
                />
                {shown("address") && <span className="au-err" id="rg-area-err">{shown("address")}</span>}
              </div>
            </div>
          </section>

          <section className="au-section" aria-labelledby="rg-security">
            <h3 className="au-section-title" id="rg-security">Create a password</h3>
            <div className="au-grid">
              <div className="au-field">
                <label className="au-label" htmlFor="rg-pass">Password</label>
                <div className="au-inwrap">
                  <input
                    id="rg-pass" className={`${inputClass("password")} au-input--password`}
                    type={passwordVisible ? "text" : "password"}
                    placeholder="Create a password" autoComplete="new-password"
                    value={form.password} onChange={(e) => update("password", e.target.value)} onBlur={() => touch("password")}
                    aria-describedby="rg-pass-rules" aria-invalid={Boolean(shown("password"))}
                  />
                  <PasswordVisibilityToggle visible={passwordVisible} onVisibilityChange={setPasswordVisible} />
                </div>
                {shown("password") && <span className="au-err">{shown("password")}</span>}
              </div>
              <div className="au-field">
                <label className="au-label" htmlFor="rg-pass2">Confirm password</label>
                <div className="au-inwrap">
                  <input
                    id="rg-pass2" className={`${inputClass("confirmPassword")} au-input--password`}
                    type={confirmPasswordVisible ? "text" : "password"}
                    placeholder="Type it again" autoComplete="new-password"
                    value={form.confirmPassword} onChange={(e) => update("confirmPassword", e.target.value)}
                    onBlur={() => touch("confirmPassword")} aria-invalid={Boolean(shown("confirmPassword"))}
                  />
                  <PasswordVisibilityToggle visible={confirmPasswordVisible} onVisibilityChange={setConfirmPasswordVisible} />
                </div>
                {shown("confirmPassword") && <span className="au-err">{shown("confirmPassword")}</span>}
              </div>
              {/* Across both columns, side by side, so the five rules take two lines. */}
              <PasswordChecklist id="rg-pass-rules" password={form.password} className="au-checklist pwc-root--inline" />
            </div>
          </section>

          {/* Required by the server too (Business Rule 45), which records the date the donor agreed. */}
          <label className={`au-terms${shown("acceptedTerms") ? " is-bad" : ""}`}>
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => {
                setAgreed(e.target.checked);
                touch("acceptedTerms");
                setFieldErrors((current) => ({ ...current, acceptedTerms: undefined }));
              }}
            />
            <span>
              I agree to the <a href="#terms">terms and conditions</a> and to BloodLink storing my details.
            </span>
          </label>

          <button
            type="submit" className="au-submit" aria-busy={submitting}
            disabled={submitting || countdown.waiting || !formReady}
            aria-describedby={stillNeeded ? "rg-still-needed" : undefined}
          >
            {submitting ? "Creating account…" : "Create account"}
          </button>
          {!submitting && !countdown.waiting && stillNeeded && (
            <p className="au-needed" id="rg-still-needed">{stillNeeded}</p>
          )}

          <div className="au-or"><span>or</span></div>

          {/* Social sign-up is not part of this phase — the button is intentionally inert. */}
          <button type="button" className="au-google"><GoogleIcon /> Continue with Google</button>

          <div className="au-foot">
            Already have an account? <a href="#login">Sign in</a>
          </div>
        </form>
        )}
      </div>
    </div>
  );
}

function Watermark() {
  return (
    <svg className="au-watermark" viewBox="0 0 600 700" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <path d="M300 250c0-60 88-82 121-27 33-55 121-33 121 27 0 71-121 137-121 137s-121-66-121-137z"
            fill="none" stroke="#FFF" strokeWidth="7" />
      <path d="M-40 400h150l48-114 66 228 57-149 40 35h190"
            fill="none" stroke="#FFF" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="120" cy="150" r="70" fill="none" stroke="#FFF" strokeWidth="6" />
      <circle cx="500" cy="580" r="110" fill="none" stroke="#FFF" strokeWidth="6" />
    </svg>
  );
}

function CheckIcon() { return (<svg viewBox="0 0 24 24" {...ICON} strokeWidth="2.6" aria-hidden="true"><path d="M5 12.5 10 17l9-10"/></svg>); }
function TickIcon() { return (<svg viewBox="0 0 24 24" {...ICON} strokeWidth="2.4"><circle cx="12" cy="12" r="9.5" strokeWidth="1.6"/><path d="M7.8 12.4 11 15.6l5.4-6.4"/></svg>); }
function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.2a5.3 5.3 0 0 1-2.3 3.5v2.9h3.7c2.2-2 3.4-5 3.4-8.6z"/>
      <path fill="#34A853" d="M12 23.5c3.1 0 5.7-1 7.6-2.8l-3.7-2.9a7 7 0 0 1-10.4-3.6H1.7v3A11.5 11.5 0 0 0 12 23.5z"/>
      <path fill="#FBBC05" d="M5.5 14.2a6.9 6.9 0 0 1 0-4.4v-3H1.7a11.5 11.5 0 0 0 0 10.4l3.8-3z"/>
      <path fill="#EA4335" d="M12 5.4c1.7 0 3.2.6 4.4 1.7l3.3-3.3A11.5 11.5 0 0 0 1.7 6.8l3.8 3A6.9 6.9 0 0 1 12 5.4z"/>
    </svg>
  );
}
