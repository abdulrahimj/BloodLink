import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatDateTime } from "../lib/dates.js";
import {
  BLOOD_GROUPS, CRITICAL_BELOW, EXPIRING_SOON_DAYS, LOW_BELOW, expiringSoonCell, todayUtcIso, availabilityTotals,
  groupChartLines, largestTotal, lineShades, lowestGroup, statusLabel, trendScale, unitsText,
} from "../lib/bloodAvailability.js";
import "../bloodAvailability.css";

/* BloodLink — Hospital Portal › Blood Availability (Business Rule 43). Chart: the usable units of every blood group
   at each blood bank and across Makeni, the eight groups along the bottom (the Admin Dashboard's Current Blood Stock
   style). Table: the same units with Business Rule 3's status, the citywide total, and the units expiring within 28 days
   (Business Rule 24). One of the two is shown at a time, chosen with the Admin Reports' Chart / Table switch at the top
   right of the card. Read-only. Both read the portal's own rows, so they never disagree. Figures from the server;
   arranging and wording in lib/bloodAvailability.js (tested). Styles in bloodAvailability.css. */

const STATUS_TONES = { CRITICAL: "critical", LOW: "low", SUFFICIENT: "sufficient" };
const STATUS_COLOURS = { CRITICAL: "#C8102E", LOW: "#D98A1F", SUFFICIENT: "#1E7F45" };

/**
 * The page. rows / stockUpdatedAt come from the portal's own quiet re-read (the 30-second poll and request notices), so
 * the chart and the table follow every stock change without a reload.
 */
export default function HospitalBloodAvailability({ loading, error, rows, stockUpdatedAt }) {
  // Chart (stock by blood group) or Table (the same with expiry): one at a time, as on Admin Reports.
  const [view, setView] = useState("chart");
  const pageRef = useRef(null);

  // A new view starts at the top of the page, so its card's head and switch are in sight.
  useEffect(() => { if (pageRef.current) pageRef.current.scrollTop = 0; }, [view]);

  const totals = useMemo(() => availabilityTotals(rows), [rows]);
  const widest = useMemo(() => largestTotal(rows), [rows]);
  const lowest = useMemo(() => lowestGroup(rows), [rows]);
  const bankNames = rows[0]?.banks.map((bank) => bank.bankName) ?? [];
  // The expiry figures are judged on the server's UTC date; read once per render, which the 30-second re-read refreshes.
  const todayIso = todayUtcIso();
  const critical = rows.filter((row) => row.totalStatus === "CRITICAL").map((row) => row.group);
  const low = rows.filter((row) => row.totalStatus === "LOW").map((row) => row.group);

  if (loading) {
    return (
      <div className="ba-page ba-page--state"><div className="ba-state" role="status">Loading blood availability…</div></div>
    );
  }
  if (error) {
    return <div className="ba-page ba-page--state"><div className="ba-state ba-state--error" role="alert">{error}</div></div>;
  }

  return (
    <div className="ba-page" ref={pageRef}>
      {/* ===== STOCK BY BLOOD GROUP (Chart) ===== */}
      {view === "chart" && (
      <section className="ba-card ba-trend" aria-labelledby="ba-chart-title">
        <header className="ba-card-head">
          <div className="ba-head-icon" aria-hidden="true"><ChartIcon /></div>
          <div className="ba-head-text">
            <h2 id="ba-chart-title">Current blood stock</h2>
            <p>Usable units of each blood group at Makeni's blood banks. Expired units are never counted.</p>
          </div>
          <div className="ba-controls">
            <ViewSwitch view={view} onChange={setView} />
          </div>
        </header>

        <div className="ba-figures">
          <Figure label="Usable across Makeni" value={unitsText(totals.units)} />
          <Figure label="Critical groups" value={critical.length ? critical.join(", ") : "None"} tone={critical.length ? "down" : null} />
          <Figure label="Low groups" value={low.length ? low.join(", ") : "None"} tone={low.length ? "low" : null} />
          <Figure label="Lowest group" value={lowest ? `${lowest.group} · ${unitsText(lowest.totalUnits)}` : "—"} />
        </div>

        <div className="ba-chart-area">
          {bankNames.length === 0 ? (
            <div className="ba-chart-state"><span>No blood banks are registered yet.</span></div>
          ) : (
            <GroupStockChart rows={rows} />
          )}
        </div>
      </section>
      )}

      {/* ===== CURRENT STOCK (Table) ===== */}
      {view === "table" && (
      <section className="ba-card ba-stock" aria-labelledby="ba-stock-title">
        <header className="ba-card-head">
          <div className="ba-head-icon" aria-hidden="true"><DropIcon /></div>
          <div className="ba-head-text">
            <h2 id="ba-stock-title">Stock by blood group</h2>
            <p>
              {unitsText(totals.units)} usable across Makeni
              {totals.critical > 0 && <> · <b className="ba-text-critical">{totals.critical} critical</b></>}
              {totals.low > 0 && <> · <b className="ba-text-low">{totals.low} low</b></>}
              {totals.expiringSoon > 0 && <> · {unitsText(totals.expiringSoon)} expiring within {EXPIRING_SOON_DAYS} days</>}
              . Each bank's status is judged on its own stock.
            </p>
          </div>
          <div className="ba-updated">
            <span>Latest stock change</span>
            <strong>{stockUpdatedAt ? formatDateTime(stockUpdatedAt) : "None recorded"}</strong>
          </div>
          <ViewSwitch view={view} onChange={setView} />
        </header>

        {bankNames.length === 0 ? (
          <div className="ba-chart-state"><span>No blood banks are registered yet.</span></div>
        ) : (
          <div className="ba-table-scroll">
            <table className="ba-table">
              <thead>
                <tr>
                  <th scope="col" className="ba-col-group">Blood group</th>
                  {bankNames.map((name) => <th scope="col" key={name} className="ba-col-bank">{name}</th>)}
                  <th scope="col" className="ba-col-total">All blood banks</th>
                  <th scope="col" className="ba-col-expiring" title={`Usable units that expire within ${EXPIRING_SOON_DAYS} days`}>
                    Expiring soon
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  return (
                    <tr key={row.group}>
                      <th scope="row" className="ba-col-group"><span className="ba-chip">{row.group}</span></th>
                      {row.banks.map((cell) => (
                        <td key={cell.bankId} className="ba-col-bank">
                          <div className="ba-cell">
                            <span className="ba-units">{cell.units.toLocaleString("en-GB")}</span>
                            <StatusBadge status={cell.status} />
                          </div>
                        </td>
                      ))}
                      <td className="ba-col-total">
                        <div className="ba-total">
                          <span className="ba-units">{unitsText(row.totalUnits)}</span>
                          <span className="ba-bar" aria-hidden="true">
                            <i className={`ba-bar-fill ba-bar-fill--${STATUS_TONES[row.totalStatus]}`}
                               style={{ width: `${(row.totalUnits / widest) * 100}%` }} />
                          </span>
                        </div>
                      </td>
                      <ExpiringCell cell={expiringSoonCell(row, todayIso)} />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <footer className="ba-foot">
          <span className="ba-legend"><i className="ba-dot ba-dot--sufficient" /> Sufficient: {LOW_BELOW} units or more</span>
          <span className="ba-legend"><i className="ba-dot ba-dot--low" /> Low: under {LOW_BELOW}</span>
          <span className="ba-legend"><i className="ba-dot ba-dot--critical" /> Critical: under {CRITICAL_BELOW}</span>
          <span className="ba-legend ba-legend--note">Expiring soon: usable units that expire within {EXPIRING_SOON_DAYS} days</span>
        </footer>
      </section>
      )}
    </div>
  );
}

/** The Admin Reports' Chart / Table switch (ReportCharts.jsx ChartBlock), in the same look. */
function ViewSwitch({ view, onChange }) {
  return (
    <div className="ba-view-switch" role="group" aria-label="Blood availability: show as">
      <button type="button" aria-pressed={view === "chart"} onClick={() => onChange("chart")}>Chart</button>
      <button type="button" aria-pressed={view === "table"} onClick={() => onChange("table")}>Table</button>
    </div>
  );
}

function Figure({ label, value, tone = null }) {
  return (
    <div className="ba-figure">
      <span className="ba-figure-label">{label}</span>
      <span className={`ba-figure-value${tone ? ` ba-figure-value--${tone}` : ""}`}>{value}</span>
    </div>
  );
}

/**
 * The citywide units expiring within 28 days, and when the first goes; amber when any expire within 7 days, grey
 * "None" when nothing does. The tooltip and the screen reader text split it by bank.
 */
function ExpiringCell({ cell }) {
  if (!cell.units) {
    return <td className="ba-col-expiring"><span className="ba-expiring-none">None</span></td>;
  }
  return (
    <td className="ba-col-expiring" title={cell.breakdown}>
      <div className={`ba-expiring${cell.urgent ? " is-urgent" : ""}`}>
        <span className="ba-expiring-units"><ClockIcon />{cell.text}</span>
        {cell.when && <span className="ba-expiring-when">{cell.when}</span>}
        <span className="ba-sr">{cell.breakdown}</span>
      </div>
    </td>
  );
}

function StatusBadge({ status }) {
  return <span className={`ba-badge ba-badge--${STATUS_TONES[status] ?? "critical"}`}>{statusLabel(status)}</span>;
}

/* ===== THE CHART ===== */

const PAD = { top: 24, right: 78, bottom: 40, left: 46 };

/**
 * Usable units by blood group (groupChartLines): the eight groups along the bottom, a line for all blood banks (navy,
 * with a light area under it, each point in its citywide level's colour with its units above it) and a thinner line per
 * bank in its colour; under each group its name and, when Makeni is not Sufficient in it, its level; dashed Low and
 * Critical lines labelled on the right, which apply to each bank and to the city. Hover, or focus and the arrow keys,
 * show one group's figures in a tooltip; a hidden table gives the same numbers to screen readers.
 */
function GroupStockChart({ rows }) {
  const boxRef = useRef(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hover, setActive] = useState(null);

  // Drawn in real pixels from the box's measured size, so text never scales with the chart.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    const measure = () => setSize({ width: box.clientWidth, height: box.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const lines = useMemo(() => groupChartLines(rows), [rows]);
  const total = lines[0];
  const count = BLOOD_GROUPS.length;
  const active = Number.isInteger(hover) && hover >= 0 && hover < count ? hover : null;
  const { max, ticks } = trendScale(Math.max(0, ...lines.flatMap((line) => line.values)), true);
  const plotW = Math.max(10, size.width - PAD.left - PAD.right);
  const plotH = Math.max(10, size.height - PAD.top - PAD.bottom);
  const slot = plotW / count;
  const x = (i) => PAD.left + slot * (i + 0.5);
  const y = (v) => PAD.top + plotH - (v / max) * plotH;
  const path = (values) => values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");

  function pointAt(event) {
    const rect = boxRef.current.getBoundingClientRect();
    const px = event.clientX - rect.left - PAD.left;
    if (!Number.isFinite(px)) return;
    setActive(Math.min(count - 1, Math.max(0, Math.floor(px / slot))));
  }

  function onKey(event) {
    const moves = { ArrowLeft: -1, ArrowRight: 1 };
    if (event.key in moves) {
      event.preventDefault();
      setActive((i) => Math.min(count - 1, Math.max(0, (i ?? 0) + moves[event.key])));
    } else if (event.key === "Home") { event.preventDefault(); setActive(0); }
    else if (event.key === "End") { event.preventDefault(); setActive(count - 1); }
    else if (event.key === "Escape") setActive(null);
  }

  const tipLeft = active == null ? 0 : x(active);
  const tipOnLeft = active != null && tipLeft > size.width * 0.6;

  return (
    <div className="ba-chart">
      <ul className="ba-chart-legend" aria-label="Lines in the chart">
        {lines.map((line) => (
          <li key={line.key} className="ba-legend-item">
            <i style={{ background: line.colour }} aria-hidden="true" />
            {line.label}
          </li>
        ))}
      </ul>

      <div className="ba-plot" ref={boxRef} onPointerMove={pointAt} onPointerLeave={() => setActive(null)}>
        {size.width > 0 && (
          <svg width={size.width} height={size.height} role="img" tabIndex={0} onKeyDown={onKey}
               onFocus={() => setActive((i) => i ?? 0)} onBlur={() => setActive(null)}
               aria-label={`Usable units by blood group across Makeni: ${BLOOD_GROUPS.map((g, i) => `${g} ${total.values[i]}`).join(", ")}. `
                 + "Use the arrow keys to read each blood group at each blood bank."}>
            <defs>
              <linearGradient id="ba-area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={total.colour} stopOpacity="0.16" />
                <stop offset="100%" stopColor={total.colour} stopOpacity="0.01" />
              </linearGradient>
              {/* Each line shaded from a lighter start to its own colour, as the Admin Dashboard's Donation Trend. */}
              {lines.map((line) => {
                const shade = lineShades(line.colour);
                return (
                  <linearGradient key={line.key} id={`ba-line-${line.key}`} x1="0" x2="1" y1="0" y2="0">
                    <stop offset="0" style={{ stopColor: shade.light }} />
                    <stop offset="1" style={{ stopColor: shade.colour }} />
                  </linearGradient>
                );
              })}
            </defs>

            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={PAD.left + plotW} y1={y(t)} y2={y(t)} className={t === 0 ? "ba-axis" : "ba-grid"} />
                <text x={PAD.left - 8} y={y(t)} className="ba-tick" textAnchor="end" dominantBaseline="middle">
                  {t.toLocaleString("en-GB")}
                </text>
              </g>
            ))}

            {[[LOW_BELOW, "Low", "ba-threshold--low"], [CRITICAL_BELOW, "Critical", "ba-threshold--critical"]].map(([level, label, cls]) => (
              <g key={label} className={`ba-threshold ${cls}`}>
                <line x1={PAD.left} x2={PAD.left + plotW} y1={y(level)} y2={y(level)} />
                <text x={PAD.left + plotW + 8} y={y(level)} dominantBaseline="middle">{label} &lt; {level}</text>
              </g>
            ))}

            {active != null && (
              <rect x={x(active) - slot / 2} y={PAD.top} width={slot} height={plotH} className="ba-group-hover" />
            )}

            <path d={`${path(total.values)}L${x(count - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill="url(#ba-area)" />
            {/* Banks first, so the citywide line and its points are drawn over them. Each line is raised as the Admin
                Dashboard's Donation Trend is: a soft shadow just below it, the line shaded left to right, and a thin
                highlight along its top; each point has its own shadow and a small glint. */}
            {[...lines].reverse().map((line) => {
              const shade = lineShades(line.colour);
              const width = line.total ? 4 : 3;
              return (
                <g key={line.key}>
                  <path d={path(line.values)} transform="translate(0 3)" fill="none" style={{ stroke: shade.shadow }}
                        strokeWidth={width + 2} strokeOpacity=".16" strokeLinejoin="round" strokeLinecap="round" />
                  <path d={path(line.values)} fill="none" stroke={`url(#ba-line-${line.key})`}
                        strokeWidth={width} strokeLinejoin="round" strokeLinecap="round" />
                  <path d={path(line.values)} fill="none" style={{ stroke: shade.highlight }}
                        strokeWidth="1" strokeOpacity=".7" strokeLinejoin="round" strokeLinecap="round" />
                  {line.values.map((v, i) => {
                    const r = line.total ? (active === i ? 6 : 4.6) : (active === i ? 4.6 : 3.6);
                    return (
                      <g key={i}>
                        <circle cx={x(i)} cy={y(v) + 2.5} r={r + 0.8} style={{ fill: shade.shadow }} fillOpacity=".22" />
                        <circle cx={x(i)} cy={y(v)} r={r} fill={line.total ? STATUS_COLOURS[line.statuses[i]] : line.colour}
                                stroke="#FFF" strokeWidth={line.total ? 1.8 : 1.4} />
                        <circle cx={x(i) - r * 0.25} cy={y(v) - r * 0.25} r={r * 0.26} fill="#FFF" fillOpacity=".9" />
                      </g>
                    );
                  })}
                </g>
              );
            })}
            {total.values.map((v, i) => (
              <text key={i} x={x(i)} y={Math.max(PAD.top - 8, y(v) - 11)} textAnchor="middle" className="ba-point-value">
                {v.toLocaleString("en-GB")}
              </text>
            ))}

            {BLOOD_GROUPS.map((g, i) => (
              <g key={g}>
                <text x={x(i)} y={PAD.top + plotH + 17} textAnchor="middle" className="ba-group-label">{g}</text>
                {total.statuses[i] !== "SUFFICIENT" && (
                  <text x={x(i)} y={PAD.top + plotH + 31} textAnchor="middle"
                        className={`ba-group-level ba-group-level--${STATUS_TONES[total.statuses[i]]}`}>
                    {statusLabel(total.statuses[i])}
                  </text>
                )}
              </g>
            ))}
          </svg>
        )}

        {active != null && (
          <div className={`ba-tip${tipOnLeft ? " is-left" : ""}`} style={{ left: tipLeft }} aria-hidden="true">
            <div className="ba-tip-date">{BLOOD_GROUPS[active]} · {statusLabel(total.statuses[active])} across Makeni</div>
            {lines.map((line) => (
              <div key={line.key} className={`ba-tip-row${line.total ? " is-total" : ""}`}>
                <i style={{ background: line.colour }} />
                <span>{line.label}</span>
                <b>{unitsText(line.values[active])}</b>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Wrapped: a table cannot be shrunk to 1px itself, so the hidden box around it is. */}
      <div className="ba-sr">
        <table>
          <caption>Usable units by blood group</caption>
          <thead>
            <tr><th scope="col">Blood group</th>{lines.map((line) => <th scope="col" key={line.key}>{line.label}</th>)}</tr>
          </thead>
          <tbody>
            {BLOOD_GROUPS.map((g, i) => (
              <tr key={g}>
                <th scope="row">{g}</th>
                {lines.map((line) => <td key={line.key}>{line.values[i]} ({statusLabel(line.statuses[i])})</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ChartIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2"
         strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v18h18" /><path d="M7 15l4-5 3 3 5-6" /></svg>
  );
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.2"
         strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
  );
}

function DropIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2"
         strokeLinecap="round" strokeLinejoin="round"><path d="M12 2.7s6 6.4 6 11.3a6 6 0 0 1-12 0c0-4.9 6-11.3 6-11.3z" /></svg>
  );
}
