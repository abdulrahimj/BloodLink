import { useEffect, useState } from 'react';
import BloodLinkLanding from './pages/BloodLinkLanding.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import DonorPortal from './pages/DonorPortal.jsx';
import BloodBankPortal from './pages/BloodBankPortal.jsx';
import HospitalPortal from './pages/HospitalPortal.jsx';
import AdminConsole from './pages/AdminConsole.jsx';
import SetOwnPassword from './pages/SetOwnPassword.jsx';
import MakeRecoveryKey from './pages/MakeRecoveryKey.jsx';
import { SESSION_ENDED_EVENT, clearSession, getUser, isSignedIn, updateSessionUser } from './auth/session.js';
import { gateScreen } from './lib/recoveryKeyGate.js';
import { getMyAccount } from './api/account.js';
import { avatarCache } from './api/avatars.js';
import { useIdleSession } from './lib/useIdleSession.js';

/* BloodLink — app shell: hash-routed landing page, login/register, and each role's portal once signed in
   (ADMIN goes to the Admin Console). No router dependency for a handful of screens. The landing page shows whenever
   the address has no screen, signed in or not, and a fresh visit always starts there (main.jsx, lib/startRoute.js);
   it looks the same for everyone, and a signed-in person who clicks Login or Register goes on to their portal. */

/**
 * Reads the current screen from the hash: empty is the landing page, '#register' register, '#forgot' and '#recover'
 * "Forgot password?", the recovery key form (Business Rule 46), '#dashboard' the signed-in portal, anything else
 * login (a signed-in person sees their portal on any screen but the landing page).
 */
function readRoute() {
  if (window.location.hash === '#register') return 'register';
  if (window.location.hash === '#forgot') return 'forgot';
  // Business Rule 46: anyone setting a new password with their recovery key (the address an older link may use).
  if (window.location.hash === '#recover') return 'recover';
  if (window.location.hash === '' || window.location.hash === '#') return 'landing';
  if (window.location.hash === '#dashboard') return 'dashboard';
  return 'login';
}

export default function App() {
  const [route, setRoute] = useState(readRoute);
  // Seeded from storage so a refresh keeps the user signed in rather than
  // bouncing them back to the login screen.
  const [user, setUser] = useState(() => (isSignedIn() ? getUser() : null));

  // Why the server ended the last session, shown on Sign in until the next sign-in (Business Rule 32).
  const [signInNotice, setSignInNotice] = useState(null);

  // The password just chosen on "Set your own password", held in memory only and only until the recovery key screen
  // uses it, so that screen need not ask for it again (Business Rule 46). Never stored.
  const [chosenPassword, setChosenPassword] = useState(null);

  // Business Rule 47: 10 minutes without activity signs out, for every role, straight to the landing page with no
  // message (the project owner's choice: whoever comes back just signs in again).
  useIdleSession({ signedIn: Boolean(user), onIdle: () => signOutTo('') });

  // Keeps the view in step with the browser's back/forward buttons and with the
  // in-page "Create one" / "Sign in" links, which only change the hash.
  useEffect(() => {
    const onHashChange = () => setRoute(readRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // The session is already cleared when this fires (auth/session.js endSession); close the portal and, when there is
  // something to say (a password changed, Business Rule 32), open Sign in saying it. With nothing to say (a token that
  // ran out, Business Rule 47) it opens the landing page, as the idle sign-out does.
  useEffect(() => {
    const onSessionEnded = (event) => {
      const message = event.detail?.message ?? null;
      avatarCache.clear();
      setChosenPassword(null);
      setUser(null);
      setSignInNotice(message);
      window.location.hash = message ? '#login' : '';
    };
    window.addEventListener(SESSION_ENDED_EVENT, onSessionEnded);
    return () => window.removeEventListener(SESSION_ENDED_EVENT, onSessionEnded);
  }, []);

  /** Shared success path for both screens — the token is already stored by then. */
  function handleSignedIn(auth) {
    setSignInNotice(null);
    setUser(auth.user);
    // The address names the portal, so a refresh keeps it open (a refresh never returns to the landing page).
    window.location.hash = '#dashboard';
  }

  /**
   * Signs out, then shows Sign in, or the landing page when signing out from there. Takes no argument: the Logout
   * buttons pass their click event straight in, which must never become the address.
   */
  function handleSignOut() {
    signOutTo('#login');
  }

  /** The sign-out itself, then the screen `next` names ('' is the landing page). */
  function signOutTo(next) {
    clearSession();
    // Photos seen in this session are not kept for whoever signs in next on this browser (Business Rule 41).
    avatarCache.clear();
    setSignInNotice(null);
    setChosenPassword(null);
    setUser(null);
    window.location.hash = next;
  }

  /**
   * After Profile Settings saves a new name or email (Business Rule 16), updates this state and the stored session;
   * the token is untouched.
   */
  function handleUserUpdated(changes) {
    const stored = updateSessionUser(changes);
    setUser((current) => (current ? { ...current, ...(stored ?? changes) } : current));
  }

  // Once a portal opens, reads the account once so a photo, name or email changed elsewhere (another device, or an
  // administrator removing the photo, Business Rule 41) shows here; the stored session only has the sign-in copy.
  const screen = gateScreen(user);
  const portalOpen = Boolean(user) && screen === 'portal' && route !== 'landing';
  useEffect(() => {
    if (!portalOpen) return undefined;
    let live = true;
    getMyAccount()
      .then((account) => {
        if (live) handleUserUpdated({
          fullName: account.fullName, email: account.email, avatarVersion: account.avatarVersion,
          // A session stored before Business Rule 46 reached every role has no flag; the account brings it.
          recoveryKeyRequired: Boolean(account.recoveryKeyRequired),
        });
      })
      .catch(() => {});
    return () => { live = false; };
  }, [portalOpen, user?.id]);

  // The landing page first, the same for everyone (the project owner's choice): Login and Register, which open a
  // signed-in person's portal, since every screen but this one does.
  if (route === 'landing') {
    return <BloodLinkLanding />;
  }

  // Business Rule 27: a temporary password must be replaced before any portal opens (the server refuses the rest).
  if (user && screen === 'password') {
    return (
      <SetOwnPassword
        user={user}
        onPasswordChanged={(auth, newPassword) => {
          setChosenPassword(newPassword);
          handleUserUpdated({
            mustChangePassword: false,
            recoveryKeyRequired: Boolean(auth?.user?.recoveryKeyRequired ?? user.recoveryKeyRequired),
          });
        }}
        onSignOut={handleSignOut}
      />
    );
  }

  // Business Rule 46: an account with no recovery key makes one next, before any portal (the server refuses the rest).
  if (user && screen === 'recoveryKey') {
    return (
      <MakeRecoveryKey
        user={user}
        chosenPassword={chosenPassword}
        onKeySaved={() => {
          setChosenPassword(null);
          handleUserUpdated({ recoveryKeyRequired: false });
        }}
        onSignOut={handleSignOut}
      />
    );
  }

  if (user) {
    const portalProps = { user, onSignOut: handleSignOut, onUserUpdated: handleUserUpdated };
    if (user.role === 'DONOR') {
      return <DonorPortal {...portalProps} />;
    }
    if (user.role === 'BLOOD_BANK_STAFF') {
      return <BloodBankPortal {...portalProps} />;
    }
    if (user.role === 'HOSPITAL_STAFF') {
      return <HospitalPortal {...portalProps} />;
    }
    if (user.role === 'ADMIN') {
      return <AdminConsole {...portalProps} />;
    }
    return <SignedInPlaceholder user={user} onSignOut={handleSignOut} />;
  }

  return route === 'register'
    ? <Register onSignedIn={handleSignedIn} />
    // A fresh key per screen: coming back to Sign in (from "Forgot password?", for one) starts it empty again.
    : <Login key={route} onSignedIn={handleSignedIn} notice={signInNotice} mode={route === 'forgot' || route === 'recover' ? route : 'signin'} />;
}

/**
 * Fallback screen for a role with no portal yet; reaching it proves a token was issued and stored.
 */
function SignedInPlaceholder({ user, onSignOut }) {
  return (
    <main className="app">
      <h1>BloodLink</h1>
      <p className="subtitle">Real-time blood bank logistics — Makeni City</p>

      <section className="card">
        <h2>Signed in</h2>
        <p className="status status--ok">
          {user.fullName} · {user.role}
        </p>
        {/* A donor may have no email (Business Rule 18) — list only what exists. */}
        <p>{[user.email, user.phone].filter(Boolean).join(" · ")}</p>
        <button type="button" onClick={onSignOut}>Sign out</button>
      </section>
    </main>
  );
}
