import React, { useEffect, useState } from "react";
import { fetchLandingStats } from "../api/landing.js";
import { landingFigures } from "../lib/landingStats.js";

/* BloodLink — Public Landing Page: fits the screen without scrolling, all artwork inline SVG.
   The root route, where every fresh visit starts (lib/startRoute.js); Login/Register are links to #login and
   #register, for everyone: someone still signed in who follows either goes straight to their dashboard (App.jsx). */

export default function BloodLinkLanding() {
  // The stat cards' figures, read from the database (Business Rule 48); dashes until they arrive, or if they never do.
  const [stats, setStats] = useState(null);
  useEffect(() => {
    let current = true;
    fetchLandingStats().then((answer) => { if (current) setStats(answer); }).catch(() => {});
    return () => { current = false; };
  }, []);
  const figures = landingFigures(stats);

  return (
    <div className="bl-root">
      <style>{`
        /* ===== THEME TOKENS — edit here to restyle everything ===== */
        .bl-root {
          --navy:      #1C3A5E;
          --red:       #C8102E;
          --red-dark:  #A50E26;
          --green:     #1E7F45;
          --hero-bg:   #F1F2F4;
          --card-bg:   #FFFFFF;
          --ink:       #111111;
          --ink-muted: #7A7A7A;
          --radius:    10px;
          --shadow:    0 2px 10px rgba(0,0,0,0.08);

          font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
          color: var(--ink);

          /* ---- viewport lock: no scrollbars ---- */
          height: 100vh;
          min-height: 680px;
          overflow: hidden;
          display: flex;
          flex-direction: column;
        }
        .bl-root *, .bl-root *::before, .bl-root *::after { box-sizing: border-box; }

        /* ===== HEADER ===== */
        .bl-header {
          flex: 0 0 auto;
          background: var(--navy);
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 24px;
          padding: clamp(8px, 1.6vh, 15px) clamp(18px, 2.4vw, 34px);
        }
        .bl-nav { display: flex; align-items: center; gap: clamp(18px, 2.4vw, 34px); }
        /* Covers both a real <a> and the inert <span>s About/Contact are for now,
           so the header keeps the mockup's look whichever one is rendered. */
        .bl-nav a, .bl-nav span {
          color: #FFF;
          font-size: clamp(14px, 2.1vh, 19px);
          font-weight: 700;
          text-decoration: none;
          letter-spacing: -0.01em;
        }
        .bl-nav a:hover { opacity: 0.82; }
        /* No hover fade and the ordinary arrow cursor: the hover cue belongs to
           things that do something when clicked, and these two do not yet. */
        .bl-nav span { cursor: default; }
        .bl-nav a:focus-visible, .bl-btn:focus-visible, .bl-cta:focus-visible {
          outline: 2px solid #FFF; outline-offset: 3px;
        }

        .bl-actions { display: flex; align-items: center; gap: 12px; }
        /* Real <a> elements now (routed to #login / #register), not the mockup's
           inert <button>s — text-decoration and color are reset since an anchor
           carries browser link styling a button never did. */
        .bl-btn {
          display: inline-flex; align-items: center; gap: 8px;
          font-family: inherit;
          font-size: clamp(12px, 1.7vh, 15px);
          font-weight: 600;
          padding: clamp(7px, 1.2vh, 10px) clamp(13px, 1.5vw, 20px);
          border-radius: 6px; cursor: pointer;
          text-decoration: none;
          transition: background .15s ease, border-color .15s ease;
        }
        .bl-btn--ghost { background: transparent; color: #FFF; border: 1.5px solid rgba(255,255,255,.85); }
        .bl-btn--ghost:hover { background: rgba(255,255,255,.1); }
        .bl-btn--solid { background: var(--red); color: #FFF; border: 1.5px solid var(--red); }
        .bl-btn--solid:hover { background: var(--red-dark); border-color: var(--red-dark); }

        /* ===== HERO ===== */
        .bl-hero {
          flex: 1 1 auto;
          min-height: 0;                 /* lets the grid shrink instead of overflowing */
          background: var(--hero-bg);
          padding: clamp(14px, 2.6vh, 34px) clamp(18px, 2.4vw, 34px) clamp(12px, 2vh, 26px);
          display: flex;
          flex-direction: column;
          gap: clamp(10px, 2vh, 22px);
        }
        .bl-hero-grid {
          flex: 1 1 auto;
          min-height: 0;
          display: grid;
          grid-template-columns: 1fr 1fr;
          align-items: center;
          gap: 20px;
        }
        .bl-headline {
          margin: 0 0 clamp(14px, 3.4vh, 34px);
          font-size: clamp(30px, 6.4vh, 64px);
          line-height: 1.06;
          font-weight: 800;
          letter-spacing: -0.035em;
        }
        .bl-headline span { display: block; }
        .bl-headline .accent { color: var(--red); }

        /* Also now an <a href="#register">, not a button — same reset as .bl-btn. */
        .bl-cta {
          display: inline-flex; align-items: center; gap: 10px;
          background: var(--red); color: #FFF; border: none; border-radius: 7px;
          font-family: inherit;
          font-size: clamp(17px, 2.8vh, 25px);
          font-weight: 700; letter-spacing: -0.02em;
          padding: clamp(10px, 1.8vh, 15px) clamp(20px, 2.2vw, 30px);
          cursor: pointer; box-shadow: var(--shadow);
          text-decoration: none;
          transition: background .15s ease, transform .15s ease;
        }
        .bl-cta:hover { background: var(--red-dark); }
        .bl-cta:active { transform: translateY(1px); }

        /* ===== HERO ARTWORK ===== */
        .bl-art {
          position: relative;
          height: 100%;
          min-height: 0;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        /* the red arc sweep */
        .bl-art-arc { position: absolute; inset: 0; width: 100%; height: 100%; }
        /* the bag itself */
        .bl-art-bag {
          position: relative;
          height: 100%;
          max-height: 100%;
          width: auto;
          object-fit: contain;
          display: block;
        }
        .bl-art svg.bl-art-bag { height: 100%; width: 100%; }

        /* ===== STAT CARDS ===== */
        .bl-stats {
          flex: 0 0 auto;
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: clamp(10px, 1.4vw, 22px);
        }
        .bl-card {
          background: var(--card-bg); border-radius: var(--radius); box-shadow: var(--shadow);
          padding: clamp(10px, 1.7vh, 18px) clamp(12px, 1.3vw, 20px);
          display: flex; align-items: center; gap: clamp(9px, .9vw, 15px);
        }
        .bl-card-icon {
          flex: 0 0 auto;
          width: clamp(34px, 5.2vh, 52px);
          height: clamp(34px, 5.2vh, 52px);
          border-radius: 50%; display: grid; place-items: center;
        }
        .bl-card-icon svg { width: 55%; height: 55%; }
        .bl-card-icon--red { background: var(--red); }
        .bl-card-icon--green { background: var(--green); }

        .bl-card-figure { font-size: clamp(18px, 3vh, 27px); font-weight: 800; line-height: 1.1; letter-spacing: -.02em; }
        .bl-card-label  { font-size: clamp(11px, 1.7vh, 15px); font-weight: 700; line-height: 1.25; margin-top: 1px; }
        .bl-card-note   { font-size: clamp(8.5px, 1.25vh, 11px); color: var(--ink-muted); line-height: 1.35; margin-top: 3px; }

        /* ===== FOOTER ===== */
        .bl-footer {
          flex: 0 0 auto;
          background: var(--navy);
          padding: clamp(11px, 2.2vh, 22px) clamp(18px, 2.4vw, 34px);
          display: flex; align-items: center; gap: 13px;
        }
        .bl-footer svg { width: clamp(22px, 3.4vh, 34px); height: clamp(22px, 3.4vh, 34px); }
        .bl-footer-text { color: #FFF; font-size: clamp(14px, 2.1vh, 19px); font-weight: 700; letter-spacing: -.01em; }
        .bl-footer-text .accent { color: var(--red); }

        /* ===== NARROW SCREENS =====
           Below 760px the hero stacks; we allow scrolling there because
           four stacked cards genuinely cannot fit one phone screen. */
        @media (max-width: 760px) {
          .bl-root { height: auto; max-height: none; overflow: visible; }
          .bl-header { flex-wrap: wrap; gap: 12px; }
          .bl-nav { order: 3; width: 100%; justify-content: center; }
          .bl-hero-grid { grid-template-columns: 1fr; }
          .bl-art { min-height: 240px; }
          .bl-stats { grid-template-columns: 1fr 1fr; }
        }

        @media (prefers-reduced-motion: reduce) { .bl-root * { transition: none !important; } }
      `}</style>

      {/* ================= HEADER ================= */}
      <header className="bl-header">
        <Logo />
        {/* About and Contact are plain <span>s: as links they fell through to the Login screen.
            Give each an href, and add the hash to readRoute, once a real page exists. */}
        <nav className="bl-nav">
          <span>About</span>
          <span>Contact</span>
        </nav>
        <div className="bl-actions">
          <a href="#login" className="bl-btn bl-btn--ghost">
            <UserIcon /> Login
          </a>
          <a href="#register" className="bl-btn bl-btn--solid">
            <UserIcon /> Register
          </a>
        </div>
      </header>

      {/* ================= HERO ================= */}
      <section className="bl-hero">
        <div className="bl-hero-grid">
          <div>
            <h1 className="bl-headline">
              <span>Your Blood.</span>
              <span className="accent">Someone&rsquo;s Hope.</span>
            </h1>
            <a href="#register" className="bl-cta">
              <DropletIcon color="#FFFFFF" /> Register
            </a>
          </div>

          <div className="bl-art">
            {/* red arc + ECG heart watermark */}
            <svg className="bl-art-arc" viewBox="0 0 470 470" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
              <g opacity="0.55">
                <path d="M105 168c0-22 32-30 44-10 12-20 44-12 44 10 0 26-44 50-44 50s-44-24-44-50z"
                      fill="none" stroke="#FFF" strokeWidth="4" />
                <path d="M62 196h34l11-26 15 52 13-34 9 8h44"
                      fill="none" stroke="#FFF" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
              </g>
              <path d="M300 34C150 44 96 168 128 268c22 68 96 112 172 116"
                    fill="none" stroke="#C8102E" strokeWidth="15" strokeLinecap="round" />
            </svg>

            {/* the bag */}
            <BloodBagArt />
          </div>
        </div>

        <div className="bl-stats">
          <StatCard tone="red" icon={<DonorsIcon />} figure={figures.registeredDonors}
                    label="Registered Donors" note="voluntary donors in Makeni" />
          <StatCard tone="green" icon={<PulseIcon />} figure={figures.usableUnits}
                    label="Units in Stock" note="Usable blood across Makeni right now" />
          <StatCard tone="red" icon={<DropletIcon color="#FFFFFF" />} figure={figures.requestsFulfilled}
                    label="Blood Requests" note="Successfully fulfilled" />
          <StatCard tone="green" icon={<CheckIcon />}
                    label="Secure & Reliable System"
                    note="Your data is safe with us — we ensure privacy, security and accuracy in every process" />
        </div>
      </section>

      {/* ================= FOOTER ================= */}
      <footer className="bl-footer">
        <DropletIcon color="#C8102E" />
        <div className="bl-footer-text">
          Donate Blood. <span className="accent">Give Hope.</span>
        </div>
      </footer>
    </div>
  );
}

/* ================= SMALL PIECES ================= */

function StatCard({ tone, icon, figure, label, note }) {
  return (
    <div className="bl-card">
      <div className={`bl-card-icon bl-card-icon--${tone}`}>{icon}</div>
      <div>
        {figure && <div className="bl-card-figure">{figure}</div>}
        <div className="bl-card-label">{label}</div>
        <div className="bl-card-note">{note}</div>
      </div>
    </div>
  );
}

function Logo() {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
      <svg width="30" height="34" viewBox="0 0 34 38" aria-hidden="true">
        <path d="M17 2s13 14 13 22a13 13 0 0 1-26 0C4 16 17 2 17 2z" fill="#C8102E" />
        <path d="M7 24h5l2.5-6 3.5 12 3-8 2 2h5" fill="none" stroke="#FFF"
              strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div style={{ lineHeight: 1 }}>
        <div style={{ fontSize: 15, fontWeight: 800, letterSpacing: "-0.02em" }}>
          <span style={{ color: "#C8102E" }}>Blood</span>
          <span style={{ color: "#FFFFFF" }}>Link</span>
        </div>
        <div style={{ fontSize: 5.6, letterSpacing: "0.14em", color: "rgba(255,255,255,.72)", marginTop: 3, fontWeight: 600 }}>
          GIVE BLOOD · SAVE LIVES
        </div>
      </div>
    </div>
  );
}

/* Hero artwork — a whole blood unit, drawn as vector so it stays sharp at any size. Redrawn in December 2026 (the project
   owner's request) to look like a real bag: translucent PVC film with a welded seam, two outlet ports with twist-off caps,
   the donor tubing with its segment seals, a hanger slot, printing on the film, and an ISBT 128-style label (donation
   number, blood group, product and expiry, each with its barcode). Only the bag: no background and no shadow around it. */
const BAG_LABEL_FONT = "Arial, Helvetica, sans-serif";

/** One barcode as a single path: bars and gaps of fixed widths from a seed, so the picture never changes between loads. */
function barcodePath(x, y, width, height, seed) {
  let state = seed;
  const next = () => { state = (state * 9301 + 49297) % 233280; return state / 233280; };
  let cursor = x;
  let d = "";
  while (cursor < x + width) {
    const bar = 0.5 + Math.floor(next() * 4) * 0.45;
    if (cursor + bar > x + width) break;
    d += `M${cursor.toFixed(2)} ${y}h${bar.toFixed(2)}v${height}h-${bar.toFixed(2)}z`;
    cursor += bar + 0.5 + Math.floor(next() * 3) * 0.45;
  }
  return d;
}

const BAG_BARCODES = {
  donation: barcodePath(200, 171, 61, 16, 11),
  bloodGroup: barcodePath(269, 171, 61, 14, 37),
  product: barcodePath(200, 257, 61, 14, 59),
  expiry: barcodePath(269, 257, 61, 14, 83),
};

// The bag's outline (with its hanger slot cut out), the blood chamber inside it, and the welded seam around the chamber.
const BAG_FILM = "M192 108H338Q352 108 352 122C356 200 356 330 352 410Q352 424 338 424H192Q178 424 178 410"
  + "C174 330 174 200 178 122Q178 108 192 108Z M252 407H278A4 4 0 0 1 278 415H252A4 4 0 0 1 252 407Z";
const BAG_CHAMBER = "M210 138H320Q340 138 341 158C345 220 345 320 341 376Q340 396 320 396H210Q190 396 189 376"
  + "C185 320 185 220 189 158Q190 138 210 138Z";
const BAG_SEAM = "M210 135H320Q343 135 344 157C348 220 348 320 344 377Q343 399 320 399H210Q187 399 186 377"
  + "C182 320 182 220 186 157Q187 135 210 135Z";
const BAG_TUBE = "M304 132V100C304 70 292 52 290 6";

/** An outlet port: the tube welded into the top seal, its flange, and a twist-off cap with a pull tab. */
function BagPort({ cx }) {
  return (
    <g>
      <rect x={cx - 4} y="52" width="8" height="13" rx="2" fill="url(#bbCap)" stroke="#9DADBF" strokeWidth=".6" />
      <rect x={cx - 7} y="62" width="14" height="24" rx="3" fill="url(#bbCap)" stroke="#9DADBF" strokeWidth=".7" />
      <path d={`M${cx - 6} 68h12M${cx - 6} 72h12M${cx - 6} 76h12`} stroke="#A5B4C5" strokeWidth=".6" />
      <rect x={cx - 5.5} y="84" width="11" height="48" rx="2" fill="url(#bbPort)" stroke="#AAB5C2" strokeWidth=".6" />
      <rect x={cx - 8} y="103" width="16" height="6" rx="2" fill="url(#bbPort)" stroke="#AAB5C2" strokeWidth=".6" />
      <rect x={cx - 3.6} y="86" width="1.6" height="44" rx=".8" fill="#FFF" opacity=".75" />
    </g>
  );
}

function BloodBagArt() {
  const text = { fontFamily: BAG_LABEL_FONT, fill: "#141414" };
  return (
    <svg className="bl-art-bag" viewBox="0 0 470 470" preserveAspectRatio="xMidYMid meet"
         role="img" aria-label="Whole blood donation bag, blood group B positive">
      <defs>
        <radialGradient id="bbBlood" cx=".42" cy=".38" r=".78">
          <stop offset="0%" stopColor="#B8142D" />
          <stop offset="45%" stopColor="#8F0B21" />
          <stop offset="85%" stopColor="#620615" />
          <stop offset="100%" stopColor="#47040F" />
        </radialGradient>
        <linearGradient id="bbSettle" x1="0" y1="0" x2="0" y2="1">
          <stop offset="55%" stopColor="#2A0006" stopOpacity="0" />
          <stop offset="100%" stopColor="#2A0006" stopOpacity=".38" />
        </linearGradient>
        <linearGradient id="bbFilm" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity=".85" />
          <stop offset="45%" stopColor="#E2E8EF" stopOpacity=".55" />
          <stop offset="100%" stopColor="#C4CED9" stopOpacity=".8" />
        </linearGradient>
        <linearGradient id="bbSheen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFF" stopOpacity="0" />
          <stop offset="30%" stopColor="#FFF" stopOpacity=".2" />
          <stop offset="42%" stopColor="#FFF" stopOpacity="0" />
          <stop offset="74%" stopColor="#FFF" stopOpacity=".08" />
          <stop offset="100%" stopColor="#FFF" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="bbPort" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#C3CBD5" />
          <stop offset="35%" stopColor="#F7F9FB" />
          <stop offset="70%" stopColor="#E4E9EF" />
          <stop offset="100%" stopColor="#B3BDC9" />
        </linearGradient>
        <linearGradient id="bbCap" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#B4C3D4" />
          <stop offset="40%" stopColor="#EEF3F8" />
          <stop offset="100%" stopColor="#A5B6C9" />
        </linearGradient>
        <linearGradient id="bbLabelSheen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFF" stopOpacity=".6" />
          <stop offset="38%" stopColor="#FFF" stopOpacity="0" />
          <stop offset="75%" stopColor="#FFF" stopOpacity="0" />
          <stop offset="100%" stopColor="#FFF" stopOpacity=".2" />
        </linearGradient>
        {/* the label follows the bag's curve: a little darker towards both sides */}
        <linearGradient id="bbLabelCurve" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#000" stopOpacity=".1" />
          <stop offset="14%" stopColor="#000" stopOpacity="0" />
          <stop offset="86%" stopColor="#000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000" stopOpacity=".12" />
        </linearGradient>
        <clipPath id="bbFilmClip"><path d={BAG_FILM} clipRule="evenodd" /></clipPath>
        <clipPath id="bbChamberClip"><path d={BAG_CHAMBER} /></clipPath>
        <filter id="bbBlur6" filterUnits="userSpaceOnUse" x="0" y="0" width="470" height="470"><feGaussianBlur stdDeviation="6" /></filter>
        <filter id="bbBlur3" filterUnits="userSpaceOnUse" x="0" y="0" width="470" height="470"><feGaussianBlur stdDeviation="3" /></filter>
        <filter id="bbBlur2" filterUnits="userSpaceOnUse" x="0" y="0" width="470" height="470"><feGaussianBlur stdDeviation="1.8" /></filter>
        <filter id="bbBlur1" filterUnits="userSpaceOnUse" x="0" y="0" width="470" height="470"><feGaussianBlur stdDeviation=".7" /></filter>
        {/* a faint grain, so the film reads as plastic rather than flat colour */}
        <filter id="bbGrain" filterUnits="userSpaceOnUse" x="0" y="0" width="470" height="470">
          <feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="4" />
          <feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .6 0" />
        </filter>
      </defs>

      {/* donor tubing: clear PVC filled with blood, with two segment seals */}
      <path d={BAG_TUBE} fill="none" stroke="#CDD5DE" strokeWidth="10" />
      <path d={BAG_TUBE} fill="none" stroke="#7A0819" strokeWidth="6.4" />
      <path d={BAG_TUBE} fill="none" stroke="#FFF" strokeWidth="1.4" opacity=".55" transform="translate(-2.2 0)" />
      <rect x="294.4" y="73.2" width="14" height="4" rx="1.5" fill="#E8EDF2" stroke="#A9B4C0" strokeWidth=".6"
            transform="rotate(-11 301.4 75.2)" />
      <rect x="287.8" y="44.3" width="14" height="4" rx="1.5" fill="#E8EDF2" stroke="#A9B4C0" strokeWidth=".6"
            transform="rotate(-12 294.8 46.3)" />
      <rect x="296" y="103" width="16" height="6" rx="2" fill="url(#bbPort)" stroke="#AAB5C2" strokeWidth=".6" />

      {/* outlet ports */}
      <BagPort cx={226} />
      <BagPort cx={252} />

      {/* the film */}
      <path d={BAG_FILM} fill="url(#bbFilm)" fillRule="evenodd" stroke="#97A3B1" strokeWidth="1.3" />

      {/* the blood, with its depth, highlights and the creases of the film */}
      <g clipPath="url(#bbChamberClip)">
        <path d={BAG_CHAMBER} fill="url(#bbBlood)" />
        <rect x="180" y="130" width="170" height="270" fill="url(#bbSettle)" />
        {/* darker towards the edges, where the filled bag curves away */}
        <path d={BAG_CHAMBER} fill="none" stroke="#2A0006" strokeWidth="16" opacity=".5" filter="url(#bbBlur6)" />
        <rect x="186" y="140" width="12" height="254" fill="#FFF" opacity=".16" filter="url(#bbBlur3)" />
        <ellipse cx="238" cy="160" rx="48" ry="18" fill="#FFF" opacity=".2" filter="url(#bbBlur6)" />
        <path d="M200 168C197 230 197 310 202 368L208 368C204 310 204 230 207 168Z" fill="#FFF" opacity=".72" filter="url(#bbBlur2)" />
        <path d="M332 172C335 240 335 300 331 360L334 360C338 300 338 240 335 172Z" fill="#FFF" opacity=".32" filter="url(#bbBlur1)" />
        <g fill="none" strokeLinecap="round" filter="url(#bbBlur1)">
          <path d="M196 382Q214 372 228 394M320 394Q330 378 342 373M196 152Q210 147 216 139M322 139Q330 150 342 153"
                stroke="#FFF" strokeWidth="1" opacity=".3" />
          <path d="M197 385Q214 376 226 396M322 396Q331 381 342 377" stroke="#2A0006" strokeWidth="1.2" opacity=".45" />
        </g>
      </g>
      <path d={BAG_CHAMBER} fill="none" stroke="#3A0009" strokeWidth="1.2" opacity=".55" />

      {/* the welded seam around the chamber */}
      <path d={BAG_SEAM} fill="none" stroke="#B3BDC8" strokeWidth="2.6" strokeDasharray="1.1 1.1" opacity=".85" />
      <path d={BAG_SEAM} fill="none" stroke="#FFF" strokeWidth=".7" opacity=".7" transform="translate(0 -1.6)" />

      {/* grain and sheen over the whole film */}
      <g clipPath="url(#bbFilmClip)">
        <rect x="170" y="100" width="190" height="330" filter="url(#bbGrain)" opacity=".3" />
        <rect x="170" y="100" width="190" height="330" fill="url(#bbSheen)" />
      </g>

      {/* printing on the film */}
      <g fontFamily={BAG_LABEL_FONT} fill="#FFF" textAnchor="middle">
        <text x="265" y="156" fontSize="5.2" fontWeight="700" letterSpacing=".9" opacity=".62">SINGLE BLOOD BAG · 450 mL</text>
        <text x="265" y="352" fontSize="4.4" opacity=".5">CPDA-1 anticoagulant 63 mL for 450 mL of blood</text>
        <text x="265" y="359.5" fontSize="4.4" opacity=".5">Sterile fluid path · Non-pyrogenic · Single use only</text>
        <text x="265" y="367" fontSize="4.4" opacity=".5">Do not vent · Do not use if leaking or cloudy</text>
      </g>
      <g fontFamily={BAG_LABEL_FONT} fill="#5B6878" fontSize="3.7" fontWeight="700">
        <text x="190" y="413">LOT 26L1508</text>
        <text x="340" y="413" textAnchor="end">REF BL-450S</text>
      </g>

      {/* the label, ISBT 128 layout: donation number, blood group, product, expiry */}
      <rect x="196" y="167.5" width="138" height="172" rx="2.5" fill="#2A0006" opacity=".45" filter="url(#bbBlur2)" />
      <rect x="196" y="166" width="138" height="172" rx="2.5" fill="#FBFAF6" />
      <path d="M265 166H331.5Q334 166 334 168.5V252H265Z" fill="#F5CCD6" />
      <g fill="#141414">
        <path d={BAG_BARCODES.donation} />
        <path d={BAG_BARCODES.bloodGroup} />
        <path d={BAG_BARCODES.product} />
        <path d={BAG_BARCODES.expiry} />
      </g>

      {/* donation number and collection */}
      <text {...text} x="200" y="195" fontSize="5.6" fontWeight="700" letterSpacing=".25">W0726 26 004518</text>
      <rect x="255" y="189.6" width="7" height="7" fill="none" stroke="#141414" strokeWidth=".55" />
      <text {...text} x="258.5" y="195" fontSize="5" fontWeight="700" textAnchor="middle">J</text>
      <text {...text} x="200" y="205" fontSize="4.2">Volunteer donor</text>
      <text {...text} x="200" y="212" fontSize="4.2">Collected 15 DEC 2026</text>
      <path d="M205 225s5 6 5 9a5 5 0 0 1-10 0c0-3 5-9 5-9z" fill="#C8102E" />
      <path d="M201.8 234h1.6l.8-1.8 1.1 3.6.9-2.4.6.6h1.6" fill="none" stroke="#FFF" strokeWidth=".55"
            strokeLinecap="round" strokeLinejoin="round" />
      <text {...text} x="213" y="234" fontSize="6" fontWeight="800"><tspan fill="#C8102E">Blood</tspan>Link</text>
      <text {...text} x="213" y="240" fontSize="3.6" fill="#555">Makeni City · Sierra Leone</text>

      {/* blood group */}
      <text {...text} x="299.5" y="191" fontSize="4" textAnchor="middle">=%7300</text>
      <text {...text} x="299.5" y="235" fontSize="44" fontWeight="800" textAnchor="middle">B</text>
      <text {...text} x="299.5" y="246" fontSize="7" fontWeight="800" textAnchor="middle" letterSpacing=".3">Rh POSITIVE</text>

      {/* product */}
      <text {...text} x="200" y="276" fontSize="4">=&lt;E0006V00</text>
      <text {...text} x="200" y="289" fontSize="7.2" fontWeight="800">WHOLE BLOOD</text>
      <text {...text} x="200" y="298" fontSize="5.5" fontWeight="700">CPDA-1</text>
      <text {...text} x="200" y="306" fontSize="4.6">Approx. 450 mL</text>
      <text {...text} x="200" y="314" fontSize="4.2">Store at 2 °C to 6 °C</text>
      <text {...text} x="200" y="322" fontSize="4.2" fontWeight="700">Rx only · Do not freeze</text>

      {/* expiry */}
      <text {...text} x="269" y="276" fontSize="4">=&gt;0270192359</text>
      <text {...text} x="269" y="288" fontSize="4.6" fontWeight="700" letterSpacing=".6" fill="#555">EXPIRES</text>
      <text {...text} x="269" y="300" fontSize="8" fontWeight="800">19 JAN 2027</text>
      <text {...text} x="269" y="309" fontSize="5" fontWeight="700">23:59</text>
      <text {...text} x="269" y="320" fontSize="3.6">Tested: HIV · HBV · HCV · Syphilis</text>
      <text {...text} x="269" y="326" fontSize="3.6">All non-reactive</text>

      <path d="M265 166V338M196 252H334" stroke="#141414" strokeWidth=".6" opacity=".35" />
      <rect x="196" y="166" width="138" height="172" rx="2.5" fill="url(#bbLabelCurve)" />
      <rect x="196" y="166" width="138" height="172" rx="2.5" fill="url(#bbLabelSheen)" opacity=".7" />

      {/* the film's edges catching the light */}
      <path d="M181 128C177 200 177 330 181 404" fill="none" stroke="#FFF" strokeWidth="1.5" opacity=".85" filter="url(#bbBlur1)" />
      <path d="M349 128C353 200 353 330 349 404" fill="none" stroke="#6F7C8B" strokeWidth="1" opacity=".5" />
      <path d="M194 111H300" stroke="#FFF" strokeWidth="1.2" opacity=".7" filter="url(#bbBlur1)" />
    </svg>
  );
}

/* ================= ICONS ================= */
function UserIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7z" />
    </svg>
  );
}
function DropletIcon({ color = "#FFFFFF" }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill={color} aria-hidden="true">
      <path d="M12 2S5 10 5 14.5a7 7 0 0 0 14 0C19 10 12 2 12 2z" />
    </svg>
  );
}
function DonorsIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="#FFFFFF" aria-hidden="true">
      <circle cx="9" cy="8" r="3.4" />
      <circle cx="17" cy="9" r="2.7" />
      <path d="M2 20c0-3.6 3.1-5.8 7-5.8s7 2.2 7 5.8z" />
      <path d="M16.5 14.4c3 .3 5.5 2.3 5.5 5.6h-5.2c0-2-.4-3.9-.3-5.6z" />
    </svg>
  );
}
function PulseIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.1"
         strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12h4l2.5-6 4 13 3-8 2 1h4.5" />
    </svg>
  );
}
function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.6"
         strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12.5 9.5 18 20 7" />
    </svg>
  );
}
