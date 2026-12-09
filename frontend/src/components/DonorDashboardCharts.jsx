import ExtrudedBar from "./ExtrudedBar.jsx";

/* BloodLink — the Donor Dashboard's four charts and its recovery ring (Business Rule 42), drawn by hand in SVG in the
   Admin Dashboard's style: the same 430 × 180 canvas, hairline grid, 3D columns (ExtrudedBar) and donut. Figures and
   wording come from lib/donorDashboard.js; each chart names its figures for screen readers and in hover titles, so
   nothing depends on colour alone. Styles in donorDashboard.css. */

const FONT = "Inter, Arial, sans-serif";
const PALETTES = {
  red: { front: "url(#ddTrendBar)", top: "#F06B7D", side: "#85091F" },
  navy: { front: "#1C3A5E", top: "#52759A", side: "#102944" },
  green: { front: "#1E7F45", top: "#5FB383", side: "#145A30" },
  slate: { front: "#7B91A8", top: "#A8B6C5", side: "#566A7F" },
  amber: { front: "#D98A1F", top: "#F2B865", side: "#9C5F0F" },
};
const LEVEL_COLOURS = { critical: "#C8102E", low: "#D98A1F", healthy: "#1E7F45" };

/** The vertical scale: rounded up to a multiple of 4, at least 4, so small real numbers are not drawn as slivers. */
function niceMax(values) {
  const highest = Math.max(0, ...values);
  return Math.max(4, Math.ceil(highest / 4) * 4);
}

function Grid({ max, plotH, padL, padT, right }) {
  const ticks = [0, max / 4, max / 2, (max * 3) / 4, max];
  return ticks.map((tick) => {
    const y = padT + plotH - (tick / max) * plotH;
    return (
      <g key={tick}>
        <line x1={padL} y1={y} x2={right} y2={y} stroke="#E9EDF2" strokeWidth="1" />
        <text x={padL - 7} y={y + 3.5} textAnchor="end" fontSize="11" fill="#8792A0" fontFamily={FONT}>
          {Math.round(tick)}
        </text>
      </g>
    );
  });
}

/**
 * Donations per month over the last twelve months, as red 3D columns, with each 90-day recovery shaded behind them
 * so an empty month after a donation reads as rest, not absence.
 */
export function DonationTrendChart({ series, bands, label }) {
  // Wider than the other charts' 430: twelve columns need the room, and the panel is wider than it is tall.
  const CW = 520, CH = 180, PAD_L = 34, PAD_B = 26, PAD_T = 23, PAD_R = 15, DEPTH = 5;
  const max = niceMax(series.map((month) => month.count));
  const plotH = CH - PAD_B - PAD_T;
  const plotW = CW - PAD_L - PAD_R;
  const slot = plotW / Math.max(series.length, 1);
  const barW = Math.min(22, slot * 0.52);
  const baseY = PAD_T + plotH;

  return (
    <svg viewBox={`0 0 ${CW} ${CH}`} role="img" aria-label={label}>
      <defs>
        <linearGradient id="ddTrendBar" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#A50E26" />
          <stop offset="1" stopColor="#D92C49" />
        </linearGradient>
        <pattern id="ddRecoveryHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="6" height="6" fill="#FBF1E3" />
          <line x1="0" y1="0" x2="0" y2="6" stroke="#F1D9B5" strokeWidth="2" />
        </pattern>
      </defs>
      {bands.map((band) => (
        <rect key={band.start} x={PAD_L + band.start * slot} y={PAD_T - 6} width={(band.end - band.start) * slot}
              height={plotH + 6} fill="url(#ddRecoveryHatch)" rx="3">
          <title>Recovery period: 90 days after a donation</title>
        </rect>
      ))}
      <Grid max={max} plotH={plotH} padL={PAD_L} padT={PAD_T} right={CW - 10} />
      {series.map((month, index) => {
        const height = (month.count / max) * plotH;
        const x = PAD_L + slot * index + (slot - barW) / 2;
        const y = baseY - height;
        const title = `${month.label} ${month.year}: ${month.count} donation${month.count === 1 ? "" : "s"}`
          + (month.units ? `, ${month.units} unit${month.units === 1 ? "" : "s"}` : "");
        return (
          <g key={month.key} className="dd-bar">
            <title>{title}</title>
            <rect x={PAD_L + slot * index} y={PAD_T - 6} width={slot} height={plotH + 6} fill="transparent" />
            <ExtrudedBar x={x} y={y} baseY={baseY} width={barW} depth={DEPTH} {...PALETTES.red} />
            {month.count > 0 && (
              <text x={x + barW / 2 + DEPTH / 2} y={Math.max(11, y - DEPTH - 5)} textAnchor="middle"
                    fontSize="11" fontWeight="700" fill="#344054" fontFamily={FONT}>{month.count}</text>
            )}
            <text x={x + barW / 2} y={CH - 9} textAnchor="middle" fontSize="10.5"
                  fill={month.label === "Jan" ? "#344054" : "#667085"} fontWeight={month.label === "Jan" ? 700 : 400}
                  fontFamily={FONT}>
              {month.label === "Jan" ? `Jan ’${String(month.year).slice(2)}` : month.label}
            </text>
          </g>
        );
      })}
      <line x1={PAD_L} y1={baseY} x2={CW - 10} y2={baseY} stroke="#C9D1DB" strokeWidth="1.2" />
    </svg>
  );
}

/** The appeals the donor received, said yes to, said no to and has not answered, as four 3D columns. */
export function AppealAnswersChart({ columns }) {
  const CW = 430, CH = 180, PAD_L = 34, PAD_B = 26, PAD_T = 23, PAD_R = 15, DEPTH = 6;
  const max = niceMax(columns.map((column) => column.value));
  const plotH = CH - PAD_B - PAD_T;
  const slot = (CW - PAD_L - PAD_R) / columns.length;
  const barW = Math.min(46, slot * 0.46);
  const baseY = PAD_T + plotH;
  const label = `Your answers to donation appeals: ${columns.map((c) => `${c.label} ${c.value}`).join(", ")}`;

  return (
    <svg viewBox={`0 0 ${CW} ${CH}`} role="img" aria-label={label}>
      <Grid max={max} plotH={plotH} padL={PAD_L} padT={PAD_T} right={CW - 10} />
      {columns.map((column, index) => {
        const height = (column.value / max) * plotH;
        const x = PAD_L + slot * index + (slot - barW) / 2;
        const y = baseY - height;
        return (
          <g key={column.key} className="dd-bar">
            <title>{`${column.label}: ${column.value}`}</title>
            <rect x={PAD_L + slot * index} y={PAD_T - 6} width={slot} height={plotH + 6} fill="transparent" />
            <ExtrudedBar x={x} y={y} baseY={baseY} width={barW} depth={DEPTH} {...PALETTES[column.palette]} />
            <text x={x + barW / 2 + DEPTH / 2} y={Math.max(11, y - DEPTH - 5)} textAnchor="middle"
                  fontSize="12" fontWeight="700" fill="#344054" fontFamily={FONT}>{column.value}</text>
            <text x={x + barW / 2} y={CH - 9} textAnchor="middle" fontSize="11" fontWeight="600"
                  fill="#667085" fontFamily={FONT}>{column.label}</text>
          </g>
        );
      })}
      <line x1={PAD_L} y1={baseY} x2={CW - 10} y2={baseY} stroke="#C9D1DB" strokeWidth="1.2" />
    </svg>
  );
}

/** Where the donor gave, as the Admin Dashboard's donut: one ring segment per bank, the total in the middle. */
export function BankDonut({ shares }) {
  const R = 52, C = 2 * Math.PI * R, GAP = shares.slices.length > 1 ? 1.6 : 0;
  let offset = 0;
  const segments = shares.slices.map((slice) => {
    const length = (slice.count / shares.total) * C;
    const segment = { ...slice, length, offset };
    offset += length;
    return segment;
  });

  return (
    <svg viewBox="0 0 140 140" role="img"
         aria-label={`Donations by blood bank: ${shares.slices.map((s) => `${s.name} ${s.count}`).join(", ")}`}>
      <g transform="translate(70 70) rotate(-90)">
        <circle r={R} fill="none" stroke="#F0F1F3" strokeWidth="20" />
        {segments.map((segment) => (
          <circle key={segment.name} r={R} fill="none" stroke={segment.colour} strokeWidth="20"
                  strokeDasharray={`${Math.max(0.5, segment.length - GAP)} ${C - Math.max(0.5, segment.length - GAP)}`}
                  strokeDashoffset={-segment.offset}>
            <title>{`${segment.name}: ${segment.count} donation${segment.count === 1 ? "" : "s"} (${segment.pct}%)`}</title>
          </circle>
        ))}
      </g>
      <text x="70" y="68" textAnchor="middle" fontSize="22" fontWeight="800" fill="#111" fontFamily={FONT}>
        {shares.total}
      </text>
      <text x="70" y="84" textAnchor="middle" fontSize="11" fill="#8A8A8A" fontFamily={FONT}>
        {shares.total === 1 ? "Donation" : "Donations"}
      </text>
    </svg>
  );
}

/** A point on the gauge's half circle: fraction 0 is the left end, 1 the right. */
function gaugePoint(fraction, radius, cx, cy) {
  const angle = Math.PI * (1 - fraction);
  return { x: cx + radius * Math.cos(angle), y: cy - radius * Math.sin(angle) };
}

function gaugeArc(from, to, radius, cx, cy) {
  const start = gaugePoint(from, radius, cx, cy);
  const end = gaugePoint(to, radius, cx, cy);
  return `M ${start.x} ${start.y} A ${radius} ${radius} 0 0 1 ${end.x} ${end.y}`;
}

/**
 * The donor's blood group across Makeni: a half-circle dial with Business Rule 3's Critical, Low and Healthy zones,
 * the current zone in full colour, and a marker at the city's usable units.
 */
export function GroupNeedGauge({ gauge }) {
  const CX = 120, CY = 118, R = 90, STROKE = 18;
  const marker = gaugePoint(gauge.marker, R, CX, CY);
  const tick = (value) => {
    const inner = gaugePoint(value / gauge.scaleMax, R - STROKE / 2 - 3, CX, CY);
    const label = gaugePoint(value / gauge.scaleMax, R - STROKE / 2 - 13, CX, CY);
    return { inner, label };
  };
  const ticks = [gauge.criticalBelow, gauge.lowBelow].map((value) => ({ value, ...tick(value) }));

  return (
    <svg viewBox="0 0 240 140" role="img"
         aria-label={`${gauge.bloodType} across Makeni: ${gauge.units} usable units, ${gauge.label}. `
           + `Critical under ${gauge.criticalBelow}, low under ${gauge.lowBelow}.`}>
      {gauge.zones.map((zone) => (
        <path key={zone.level} d={gaugeArc(zone.from + 0.006, zone.to - 0.006, R, CX, CY)} fill="none"
              stroke={LEVEL_COLOURS[zone.level]} strokeWidth={STROKE}
              strokeOpacity={zone.level === gauge.level ? 1 : 0.22}>
          <title>{{ critical: "Critical", low: "Low", healthy: "Healthy" }[zone.level]}</title>
        </path>
      ))}
      {ticks.map((t) => (
        <text key={t.value} x={t.label.x} y={t.label.y + 3.5} textAnchor="middle" fontSize="9.5" fill="#8792A0"
              fontFamily={FONT}>{t.value}</text>
      ))}
      <text x={CX - R} y={CY + 16} textAnchor="middle" fontSize="10" fill="#8792A0" fontFamily={FONT}>0</text>
      <text x={CX + R} y={CY + 16} textAnchor="middle" fontSize="10" fill="#8792A0" fontFamily={FONT}>
        {gauge.scaleMax}
      </text>
      <circle cx={marker.x} cy={marker.y + 2} r="10" fill="#10243A" fillOpacity=".18" />
      <circle cx={marker.x} cy={marker.y} r="9.5" fill="#FFF" stroke={LEVEL_COLOURS[gauge.level]} strokeWidth="3" />
      <circle cx={marker.x} cy={marker.y} r="3.4" fill={LEVEL_COLOURS[gauge.level]} />
      <text x={CX} y={CY - 26} textAnchor="middle" fontSize="34" fontWeight="800" fill="#111" fontFamily={FONT}
            letterSpacing="-.02em">{gauge.units}</text>
      <text x={CX} y={CY - 8} textAnchor="middle" fontSize="11" fill="#667085" fontFamily={FONT}>
        usable {gauge.bloodType} units
      </text>
    </svg>
  );
}

/**
 * The recovery ring: a full green ring with a tick once the donor can give, otherwise an amber arc for the share of
 * the 90 days already passed, with the days left in the middle.
 */
export function RecoveryRing({ recovery }) {
  const R = 50, STROKE = 11, C = 2 * Math.PI * R;
  const recovering = recovery.state === "recovering";
  const length = Math.max(0.001, recovery.progress) * C;
  const label = recovering
    ? `Day ${recovery.day} of 90 of your recovery; ${recovery.daysLeft} days left`
    : "Recovery complete: you can donate";

  return (
    <svg viewBox="0 0 128 128" role="img" aria-label={label} className="dd-ring">
      <defs>
        <linearGradient id="ddRingAmber" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#F2B865" />
          <stop offset="1" stopColor="#BD7714" />
        </linearGradient>
        <linearGradient id="ddRingGreen" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#5FB383" />
          <stop offset="1" stopColor="#17643A" />
        </linearGradient>
      </defs>
      <g transform="translate(64 64) rotate(-90)">
        <circle r={R} fill="none" stroke={recovering ? "#F6E8D3" : "#DCEFE3"} strokeWidth={STROKE} />
        <circle r={R} fill="none" stroke={recovering ? "url(#ddRingAmber)" : "url(#ddRingGreen)"} strokeWidth={STROKE}
                strokeLinecap="round" strokeDasharray={`${length} ${C}`} />
      </g>
      {recovering ? (
        <>
          <text x="64" y="66" textAnchor="middle" fontSize="30" fontWeight="800" fill="#111" fontFamily={FONT}
                letterSpacing="-.02em">{recovery.daysLeft}</text>
          <text x="64" y="83" textAnchor="middle" fontSize="11" fill="#667085" fontFamily={FONT}>
            {recovery.daysLeft === 1 ? "day left" : "days left"}
          </text>
        </>
      ) : (
        <>
          <circle cx="64" cy="58" r="17" fill="#1E7F45" />
          <path d="m56 58 6 6 10-12" fill="none" stroke="#FFF" strokeWidth="3.4" strokeLinecap="round"
                strokeLinejoin="round" />
          <text x="64" y="91" textAnchor="middle" fontSize="12" fontWeight="700" fill="#17643A" fontFamily={FONT}>
            Ready
          </text>
        </>
      )}
    </svg>
  );
}

/** A chart's designed empty state: an icon in a soft circle, a title, a line, and an optional action. */
export function ChartEmpty({ icon, title, text, action }) {
  return (
    <div className="dd-empty">
      <div className="dd-empty-icon" aria-hidden="true">{icon}</div>
      <div className="dd-empty-title">{title}</div>
      <div className="dd-empty-text">{text}</div>
      {action}
    </div>
  );
}
