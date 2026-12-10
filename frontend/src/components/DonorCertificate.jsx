/**
 * The five-donation milestone certificate (Business Rule 40), drawn for the screen and for print: an A4 landscape sheet
 * of ivory paper with a fine texture, a faint guilloche rosette (the engraved pattern of banknotes) behind the words,
 * navy and red bands across two corners, a gold double frame, the BloodLink logo, and a gold seal.
 *
 * The artwork is one SVG drawn on a 1414 × 1000 sheet (A4's proportions); the words above it are HTML sized in units of
 * the sheet's width (cqi, styles in donorCertificate.css), so the whole certificate scales as one picture, from the
 * page's preview to a printed A4 page.
 *
 * Props: name (the donor's), dateText (the fifth donation's date, written out), number (the certificate number),
 * locked (before the fifth donation: greyed under a "Locked" card, and never printed).
 */
export default function DonorCertificate({ name, dateText, number, locked = false, progressText = "" }) {
  return (
    <article className={`dc-cert ${locked ? "is-locked" : "is-earned"}`}
      aria-label={locked ? "Five-donation certificate, locked" : "BloodLink five-donation milestone certificate"}>
      <div className="dc-sheet" aria-hidden={locked ? "true" : undefined}>
        <CertificateArtwork />
        <div className="dc-content">
          <div className="dc-logo">
            <svg className="dc-logo-mark" viewBox="0 0 34 38" aria-hidden="true">
              <path d="M17 2s13 14 13 22a13 13 0 0 1-26 0C4 16 17 2 17 2z" fill="#C8102E" />
              <path d="M7 24h5l2.5-6 3.5 12 3-8 2 2h5" fill="none" stroke="#FFF" strokeWidth="1.9"
                strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <div>
              <div className="dc-logo-name"><span>Blood</span>Link</div>
              <div className="dc-logo-tag">Give Blood · Save Lives</div>
            </div>
          </div>

          <h2 className="dc-title">Certificate</h2>
          <div className="dc-subtitle"><i aria-hidden="true" /><span>of Appreciation</span><i aria-hidden="true" /></div>

          <p className="dc-presented">This certificate is proudly presented to</p>
          <div className="dc-name">{name || "BloodLink Donor"}</div>
          <p className="dc-body">
            in grateful recognition of reaching the <strong>Five-Donation Milestone</strong>: five voluntary blood
            donations recorded with BloodLink in Makeni City. Your generosity keeps blood on the shelves for the
            patients who need it.
          </p>

          <div className="dc-foot">
            <div className="dc-field">
              <div className="dc-field-value">{dateText || "—"}</div>
              <div className="dc-field-label">Milestone reached</div>
            </div>
            <CertificateSeal />
            <div className="dc-field">
              <div className="dc-field-value dc-field-value--mono">{number || "—"}</div>
              <div className="dc-field-label">Certificate no.</div>
            </div>
          </div>

          <p className="dc-fine">A BloodLink milestone recognition, not an official certificate issued by a blood bank.</p>
        </div>
      </div>

      {locked && (
        <div className="dc-lock" role="status">
          <span className="dc-lock-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /><path d="M12 14.5v2.5" />
            </svg>
          </span>
          <strong>Locked</strong>
          <span>Your certificate unlocks at your fifth donation.</span>
          {progressText && <em>{progressText}</em>}
        </div>
      )}
    </article>
  );
}

/* ---- the artwork: worked out once, not on every render ---- */

const W = 1414;
const H = 1000;

/** The guilloche: rings of ellipses turned a few degrees apart around the centre, as on an engraved banknote. */
const ROSETTE = [
  { rx: 330, ry: 128, count: 36, opacity: 0.075 },
  { rx: 236, ry: 84, count: 30, opacity: 0.06 },
  { rx: 150, ry: 150 * 0.42, count: 24, opacity: 0.05 },
].flatMap((ring) => Array.from({ length: ring.count }, (_, index) => ({
  ...ring, angle: (180 / ring.count) * index,
})));

/** The seal's scalloped edge: 32 rounded points between radius 78 and 88, as one closed path. */
const SCALLOP = (() => {
  const points = 32;
  let path = "";
  for (let index = 0; index <= points * 2; index += 1) {
    const angle = (Math.PI * index) / points - Math.PI / 2;
    const radius = index % 2 === 0 ? 88 : 79;
    const x = (100 + radius * Math.cos(angle)).toFixed(2);
    const y = (100 + radius * Math.sin(angle)).toFixed(2);
    path += `${index === 0 ? "M" : "L"}${x} ${y}`;
  }
  return `${path}Z`;
})();

function CertificateArtwork() {
  return (
    <svg className="dc-art" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="dc-paper" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFFEFA" /><stop offset=".55" stopColor="#FCF8EF" /><stop offset="1" stopColor="#F6EFDF" />
        </linearGradient>
        <radialGradient id="dc-glow" cx=".5" cy=".45" r=".6">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity=".85" /><stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="dc-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#A87A22" /><stop offset=".35" stopColor="#E8CB7C" />
          <stop offset=".6" stopColor="#B98B30" /><stop offset="1" stopColor="#E3C471" />
        </linearGradient>
        <linearGradient id="dc-navy" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#14304F" /><stop offset="1" stopColor="#24497A" />
        </linearGradient>
        <linearGradient id="dc-red" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#A50E26" /><stop offset="1" stopColor="#D8344E" />
        </linearGradient>
        {/* Paper grain: fine noise, barely there. */}
        <filter id="dc-grain" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="7" result="noise" />
          <feColorMatrix in="noise" type="matrix" values="0 0 0 0 .45  0 0 0 0 .38  0 0 0 0 .25  0 0 0 .08 0" />
        </filter>
        <filter id="dc-soft" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="6" stdDeviation="8" floodColor="#0B1F36" floodOpacity=".28" />
        </filter>
      </defs>

      {/* paper, grain and a soft light in the middle */}
      <rect width={W} height={H} fill="url(#dc-paper)" />
      <rect className="dc-grain" width={W} height={H} filter="url(#dc-grain)" />
      <rect width={W} height={H} fill="url(#dc-glow)" />

      {/* the guilloche rosette behind the words */}
      <g transform={`translate(${W / 2} ${H * 0.53})`} fill="none" stroke="#9C7A2E" strokeWidth="1">
        {ROSETTE.map((ellipse, index) => (
          <ellipse key={index} rx={ellipse.rx} ry={ellipse.ry} opacity={ellipse.opacity}
            transform={`rotate(${ellipse.angle})`} />
        ))}
      </g>

      {/* the gold double frame, with small diamonds at its corners */}
      <rect x="46" y="46" width={W - 92} height={H - 92} fill="none" stroke="url(#dc-gold)" strokeWidth="3" />
      <rect x="58" y="58" width={W - 116} height={H - 116} fill="none" stroke="url(#dc-gold)" strokeWidth="1.1" opacity=".8" />
      {[[58, 58], [W - 58, 58], [58, H - 58], [W - 58, H - 58]].map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x - 7} y={y - 7} width="14" height="14" transform={`rotate(45 ${x} ${y})`}
          fill="url(#dc-gold)" />
      ))}

      {/* navy and red bands across the top left and bottom right corners, edged in gold */}
      <g filter="url(#dc-soft)">
        <polygon points="0,0 372,0 0,268" fill="url(#dc-navy)" />
        <polygon points={`${W},${H} ${W - 372},${H} ${W},${H - 268}`} fill="url(#dc-navy)" />
      </g>
      <polygon points="372,0 404,0 0,291 0,268" fill="url(#dc-red)" />
      <polygon points={`${W - 372},${H} ${W - 404},${H} ${W},${H - 291} ${W},${H - 268}`} fill="url(#dc-red)" />
      <line x1="426" y1="0" x2="0" y2="307" stroke="url(#dc-gold)" strokeWidth="3.5" />
      <line x1={W - 426} y1={H} x2={W} y2={H - 307} stroke="url(#dc-gold)" strokeWidth="3.5" />
      <line x1="300" y1="0" x2="0" y2="216" stroke="#FFFFFF" strokeOpacity=".12" strokeWidth="1.5" />
      <line x1={W - 300} y1={H} x2={W} y2={H - 216} stroke="#FFFFFF" strokeOpacity=".12" strokeWidth="1.5" />

      {/* small gold triangles in the two plain corners, so the four corners balance */}
      <polygon points={`${W},0 ${W - 120},0 ${W},86`} fill="url(#dc-gold)" opacity=".9" />
      <polygon points={`0,${H} 120,${H} 0,${H - 86}`} fill="url(#dc-gold)" opacity=".9" />
    </svg>
  );
}

/** The gold seal: red ribbon tails, a scalloped gold edge, a navy centre with "5 DONATIONS" and an engraved ring. */
function CertificateSeal() {
  return (
    <svg className="dc-seal" viewBox="0 0 200 230" aria-hidden="true">
      <defs>
        <linearGradient id="dc-seal-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#F3DD95" /><stop offset=".45" stopColor="#C99A3A" />
          <stop offset=".7" stopColor="#E9CD7E" /><stop offset="1" stopColor="#A77921" />
        </linearGradient>
        <radialGradient id="dc-seal-navy" cx=".4" cy=".35" r=".75">
          <stop offset="0" stopColor="#2C5687" /><stop offset="1" stopColor="#13304F" />
        </radialGradient>
        <path id="dc-seal-ring" d="M100 100 m-55 0 a55 55 0 1 1 110 0 a55 55 0 1 1 -110 0" />
        <filter id="dc-seal-shadow" x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="4" stdDeviation="4" floodColor="#3B2A06" floodOpacity=".35" />
        </filter>
      </defs>
      {/* ribbon tails */}
      <polygon points="74,150 52,226 74,212 88,228 102,160" fill="#A50E26" />
      <polygon points="126,150 148,226 126,212 112,228 98,160" fill="#C8102E" />
      <g filter="url(#dc-seal-shadow)">
        <path d={SCALLOP} fill="url(#dc-seal-gold)" />
      </g>
      <circle cx="100" cy="100" r="72" fill="none" stroke="#8C6418" strokeWidth="1" opacity=".6" />
      <circle cx="100" cy="100" r="68" fill="url(#dc-seal-navy)" />
      <circle cx="100" cy="100" r="63" fill="none" stroke="url(#dc-seal-gold)" strokeWidth="1.6" />
      <circle cx="100" cy="100" r="43" fill="none" stroke="url(#dc-seal-gold)" strokeWidth="1" opacity=".8" />
      <text className="dc-seal-ring" fill="#F3DD95">
        <textPath href="#dc-seal-ring" startOffset="0" textLength="338" lengthAdjust="spacing">BLOODLINK ★ DONOR MILESTONE ★ MAKENI CITY ★</textPath>
      </text>
      <text x="100" y="108" textAnchor="middle" className="dc-seal-number" fill="#FFFFFF">5</text>
      <text x="100" y="126" textAnchor="middle" className="dc-seal-word" fill="#F3DD95">DONATIONS</text>
    </svg>
  );
}
