import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getHospitalStockTrend } from "../api/hospitalReports.js";
import { formatDateTime } from "../lib/dates.js";
import {
  BLOOD_GROUPS, CRITICAL_BELOW, DEFAULT_TREND_DAYS, EXPIRING_SOON_DAYS, LOW_BELOW, expiringSoonCell, todayUtcIso, TREND_PERIODS, availabilityTotals, changeAmount,
  dateTickIndexes, largestTotal, statusLabel, trendDate, trendLines, trendScale, trendSummary, trendTitle, unitsText,
} from "../lib/bloodAvailability.js";
import FilterMenu from "../components/FilterMenu.jsx";
import "../bloodAvailability.css";

/* BloodLink — Hospital Portal › Blood Availability (Business Rule 43). Top: a line chart of usable stock day by day
   over the last 7, 30 or 90 days, citywide and per blood bank, for every group or one (GET /api/hospital/stock-trend).
   Below: the current usable units of each group at each bank with Business Rule 3's status, the citywide total, and
   the units expiring within 28 days (Business Rule 24); choosing a row shows that group's trend. One of the two is shown
   at a time, chosen with the Admin Reports' Chart / Table switch at the top right of the card. Read-only. Figures from the server; arranging and wording in
   lib/bloodAvailability.js (tested). Styles in bloodAvailability.css. */

const STATUS_TONES = { CRITICAL: "critical", LOW: "low", SUFFICIENT: "sufficient" };

/**
 * The page. rows / stockUpdatedAt come from the portal's own quiet re-read (the 30-second poll and request notices);
 * the chart re-reads its trend whenever the latest stock change moves, or the period or group changes.
 */
export default function HospitalBloodAvailability({ loading, error, rows, stockUpdatedAt }) {
  const [days, setDays] = useState(DEFAULT_TREND_DAYS);
  const [group, setGroup] = useState("");
  const [trend, setTrend] = useState(null);
  const [trendLoading, setTrendLoading] = useState(true);
  const [trendError, setTrendError] = useState(null);
  const [retryKey, setRetryKey] = useState(0);
  // Chart (the stock trend) or Table (stock by blood group): one at a time, as on Admin Reports.
  const [view, setView] = useState("chart");
  const pageRef = useRef(null);

  // A new view starts at the top of the page, so its card's head and switch are in sight.
  useEffect(() => { if (pageRef.current) pageRef.current.scrollTop = 0; }, [view]);

  useEffect(() => {
    let cancelled = false;
    setTrendLoading(true);
    setTrendError(null);
    getHospitalStockTrend({ days, bloodType: group })
      .then((data) => { if (!cancelled) setTrend(data); })
      .catch((err) => { if (!cancelled) setTrendError(err?.message ?? "The stock trend could not be loaded."); })
      .finally(() => { if (!cancelled) setTrendLoading(false); });
    return () => { cancelled = true; };
  }, [days, group, stockUpdatedAt, retryKey]);

  const totals = useMemo(() => availabilityTotals(rows), [rows]);
  const widest = useMemo(() => largestTotal(rows), [rows]);
  const bankNames = rows[0]?.banks.map((bank) => bank.bankName) ?? [];
  // The expiry figures are judged on the server's UTC date; read once per render, which the 30-second re-read refreshes.
  const todayIso = todayUtcIso();
  const summary = useMemo(() => trendSummary(trend), [trend]);
  // The figures under the title describe the trend on screen, so they follow the chosen group; until the first
  // trend arrives they show nothing rather than numbers for a different group.
  const shownFor = trend && (trend.bloodType ?? "") === group && trend.days === days;

  /** A row's trend button: show that group's trend in the Chart view. */
  function showGroup(next) {
    setGroup(next);
    setView("chart");
  }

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
      {/* ===== TREND (Chart) ===== */}
      {view === "chart" && (
      <section className="ba-card ba-trend" aria-labelledby="ba-trend-title">
        <header className="ba-card-head">
          <div className="ba-head-icon" aria-hidden="true"><TrendIcon /></div>
          <div className="ba-head-text">
            <h2 id="ba-trend-title">{trendTitle(group)}</h2>
            <p>Units in date at Makeni's blood banks at the end of each day. Expired units are never counted.</p>
          </div>
          <div className="ba-controls">
            <FilterMenu
              className="ba-menu" ariaLabel="Blood group shown" allLabel="All blood groups"
              groups={[{ options: BLOOD_GROUPS.map((g) => ({ value: g, label: g })) }]}
              value={group} onChange={setGroup}
            />
            <div className="ba-seg" role="group" aria-label="Period">
              {TREND_PERIODS.map((p) => (
                <button key={p.value} type="button" className={days === p.value ? "is-on" : ""}
                        aria-pressed={days === p.value} onClick={() => setDays(p.value)}>
                  {p.label}
                </button>
              ))}
            </div>
            <ViewSwitch view={view} onChange={setView} />
          </div>
        </header>

        <div className="ba-figures" aria-live="polite">
          <Figure label="Today, citywide" value={shownFor && summary ? unitsText(summary.today) : "—"} />
          <Figure
            label={`Change over ${days} days`}
            value={shownFor && summary ? changeAmount(summary) : "—"}
            tone={shownFor && summary ? summary.direction : null}
          />
          <Figure
            label="Lowest in the period"
            value={shownFor && summary ? `${unitsText(summary.lowest)} · ${trendDate(summary.lowestDate)}` : "—"}
          />
          {group && (
            <Figure
              label="Citywide level"
              value={(() => {
                const row = rows.find((r) => r.group === group);
                return row ? <StatusBadge status={row.totalStatus} /> : "—";
              })()}
            />
          )}
        </div>

        <div className={`ba-chart-area${trendLoading && trend ? " is-updating" : ""}`}>
          {trendError ? (
            <div className="ba-chart-state" role="alert">
              <span>{trendError}</span>
              <button type="button" className="ba-btn" onClick={() => setRetryKey((k) => k + 1)}>Try again</button>
            </div>
          ) : !trend ? (
            <div className="ba-chart-skeleton" aria-label="Loading the stock trend" role="status" />
          ) : trend.banks.length === 0 ? (
            <div className="ba-chart-state"><span>No blood banks are registered yet.</span></div>
          ) : (
            <StockTrendChart trend={trend} showThresholds={Boolean(trend.bloodType)} />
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
                  <th scope="col" className="ba-col-action"><span className="ba-sr">Trend</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const chosen = row.group === group;
                  return (
                    <tr key={row.group} className={chosen ? "is-chosen" : ""}>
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
                      <td className="ba-col-action">
                        <button type="button" className={`ba-trend-btn${chosen ? " is-on" : ""}`}
                                onClick={() => showGroup(row.group)}
                                aria-label={`Show the ${row.group} trend`} title={`Show the ${row.group} trend`}>
                          <TrendIcon />
                        </button>
                      </td>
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

/* ===== THE LINE CHART ===== */

const PAD = { top: 14, right: 16, bottom: 28, left: 46 };

/**
 * Usable units per day: the citywide line (navy, with a light area under it) and one line per bank, on one y-axis.
 * A legend with today's value names every line, and a click hides or shows a bank's. Hover or the arrow keys move a
 * crosshair with a tooltip of that day's figures; a hidden table gives the same numbers to screen readers. With one
 * blood group chosen, dashed lines mark Business Rule 3's Low and Critical levels, which apply to each bank.
 */
function StockTrendChart({ trend, showThresholds }) {
  const boxRef = useRef(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hidden, setHidden] = useState(() => new Set());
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

  const lines = useMemo(() => trendLines(trend), [trend]);
  const shown = lines.filter((line) => !hidden.has(line.key));
  const count = trend.dates.length;
  // The highlighted day; a day kept from a longer period that no longer exists is dropped.
  const active = Number.isInteger(hover) && hover >= 0 && hover < count ? hover : null;
  const { max, ticks } = trendScale(Math.max(0, ...shown.flatMap((line) => line.values)), showThresholds);
  const plotW = Math.max(10, size.width - PAD.left - PAD.right);
  const plotH = Math.max(10, size.height - PAD.top - PAD.bottom);
  const x = (i) => PAD.left + (count === 1 ? plotW / 2 : (i / (count - 1)) * plotW);
  const y = (v) => PAD.top + plotH - (v / max) * plotH;
  const path = (values) => values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const labelled = dateTickIndexes(count, size.width < 520 ? 4 : 6);
  const total = lines[0];

  function toggle(key) {
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else if (lines.length - next.size > 1) next.add(key); // never hide the last line
      return next;
    });
  }

  function pointAt(event) {
    const rect = boxRef.current.getBoundingClientRect();
    const px = event.clientX - rect.left - PAD.left;
    if (!Number.isFinite(px)) return;
    setActive(Math.min(count - 1, Math.max(0, Math.round((px / plotW) * (count - 1)))));
  }

  function onKey(event) {
    const moves = { ArrowLeft: -1, ArrowRight: 1 };
    if (event.key in moves) {
      event.preventDefault();
      setActive((i) => Math.min(count - 1, Math.max(0, (i ?? count - 1) + moves[event.key])));
    } else if (event.key === "Home") { event.preventDefault(); setActive(0); }
    else if (event.key === "End") { event.preventDefault(); setActive(count - 1); }
    else if (event.key === "Escape") setActive(null);
  }

  const tipLeft = active == null ? 0 : x(active);
  const tipOnLeft = active != null && tipLeft > size.width * 0.6;

  return (
    <div className="ba-chart">
      <ul className="ba-chart-legend" aria-label="Lines in the chart">
        {lines.map((line) => {
          const off = hidden.has(line.key);
          return (
            <li key={line.key}>
              <button type="button" className={`ba-key${off ? " is-off" : ""}${line.total ? " ba-key--total" : ""}`}
                      aria-pressed={!off} onClick={() => toggle(line.key)}
                      title={off ? `Show ${line.label}` : `Hide ${line.label}`}>
                <i style={{ background: line.colour }} aria-hidden="true" />
                <span className="ba-key-name">{line.label}</span>
                <span className="ba-key-value">{line.values[count - 1].toLocaleString("en-GB")}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="ba-plot" ref={boxRef}
           onPointerMove={pointAt} onPointerLeave={() => setActive(null)}>
        {size.width > 0 && (
          <svg width={size.width} height={size.height} role="img" tabIndex={0} onKeyDown={onKey}
               onFocus={() => setActive((i) => i ?? count - 1)} onBlur={() => setActive(null)}
               aria-label={`${trendTitle(trend.bloodType)} from ${trendDate(trend.from, true)} to ${trendDate(trend.to, true)}. `
                 + `Today ${unitsText(total.values[count - 1])} citywide. Use the arrow keys to read each day.`}>
            <defs>
              <linearGradient id="ba-area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={total.colour} stopOpacity="0.14" />
                <stop offset="100%" stopColor={total.colour} stopOpacity="0" />
              </linearGradient>
            </defs>

            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={PAD.left + plotW} y1={y(t)} y2={y(t)} className={t === 0 ? "ba-axis" : "ba-grid"} />
                <text x={PAD.left - 8} y={y(t)} className="ba-tick" textAnchor="end" dominantBaseline="middle">
                  {t.toLocaleString("en-GB")}
                </text>
              </g>
            ))}
            {labelled.map((i) => (
              <text key={i} x={x(i)} y={PAD.top + plotH + 18} className="ba-tick"
                    textAnchor={i === 0 ? "start" : i === count - 1 ? "end" : "middle"}>
                {i === count - 1 ? "Today" : trendDate(trend.dates[i])}
              </text>
            ))}

            {showThresholds && [[LOW_BELOW, "Low", "ba-threshold--low"], [CRITICAL_BELOW, "Critical", "ba-threshold--critical"]]
              .filter(([level]) => level <= max)
              .map(([level, label, cls]) => (
                <g key={label} className={`ba-threshold ${cls}`}>
                  <line x1={PAD.left} x2={PAD.left + plotW} y1={y(level)} y2={y(level)} />
                  <text x={PAD.left + plotW - 4} y={y(level) - 5} textAnchor="end">{label} below {level} at a bank</text>
                </g>
              ))}

            {!hidden.has("total") && (
              <path d={`${path(total.values)}L${x(count - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill="url(#ba-area)" />
            )}
            {/* Banks first, so the citywide line is drawn over them. */}
            {[...shown].reverse().map((line) => (
              <path key={line.key} d={path(line.values)} fill="none" stroke={line.colour}
                    strokeWidth={line.total ? 2.5 : 2} strokeLinejoin="round" strokeLinecap="round" />
            ))}

            {active != null && (
              <g>
                <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={PAD.top + plotH} className="ba-crosshair" />
                {shown.map((line) => (
                  <circle key={line.key} cx={x(active)} cy={y(line.values[active])} r={4.5}
                          fill={line.colour} stroke="#FFF" strokeWidth={2} />
                ))}
              </g>
            )}
          </svg>
        )}

        {active != null && (
          <div className={`ba-tip${tipOnLeft ? " is-left" : ""}`} style={{ left: tipLeft }} aria-hidden="true">
            <div className="ba-tip-date">{trendDate(trend.dates[active], true)}</div>
            {shown.map((line) => (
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
        <caption>{trendTitle(trend.bloodType)}, usable units at the end of each day</caption>
        <thead>
          <tr><th scope="col">Date</th>{lines.map((line) => <th scope="col" key={line.key}>{line.label}</th>)}</tr>
        </thead>
        <tbody>
          {trend.dates.map((date, i) => (
            <tr key={date}>
              <th scope="row">{trendDate(date, true)}</th>
              {lines.map((line) => <td key={line.key}>{line.values[i]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}

function TrendIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2"
         strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></svg>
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
