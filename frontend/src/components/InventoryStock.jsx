import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import FilterMenu from "./FilterMenu.jsx";
import { getBankStockTrend } from "../api/bloodBanks.js";
import { STOCK_LINES, healthHeadline, stockHealth, stockTrendHeadline, stockTrendLowest } from "../lib/inventoryStock.js";
import { BLOOD_GROUPS, dateTickIndexes, trendDate, trendScale, trendTitle, unitsText } from "../lib/bloodAvailability.js";
import { trendPoints } from "../lib/bankDashboard.js";

/* BloodLink — the Blood Inventory page's two chart cards (Business Rules 24, 44), styled in
   inventory.css. Figures and wording come from lib/inventoryStock.js; every figure is the server's. Each chart also
   says its figures in words (titles and labels), so nothing depends on colour alone. */

const FONT = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";

/** A card: a tinted icon tile, the title over a one-line explanation, an optional chip on the right, then the body. */
function Card({ id, tone, icon, title, subtitle, aside, className = "", children }) {
  return (
    <section className={`iv-card iv-card--${tone} ${className}`} aria-labelledby={id}>
      <header className="iv-card-head">
        <span className="iv-card-icon" aria-hidden="true">{icon}</span>
        <div className="iv-card-heading">
          <h2 className="iv-card-title" id={id}>{title}</h2>
          {subtitle && <p className="iv-card-sub">{subtitle}</p>}
        </div>
        {aside && <div className="iv-card-aside">{aside}</div>}
      </header>
      {children}
    </section>
  );
}

/**
 * This bank's usable units at the end of each of the last 30 days (Business Rule 44), as a navy line with a light area,
 * for all blood groups or one chosen from the menu. With one group, dashed Low (40) and Critical (15) lines show how
 * close it came. Drawn in real pixels from the box's measured size; pointing at it, or focusing it and using Left /
 * Right / Home / End, shows a day's figure; the text alternative gives every day. It reads its own figures, again
 * whenever the page re-reads the inventory ({@code refreshKey}), so a new batch or a write-off shows at once.
 */
export function StockTrendCard({ bloodBankId, refreshKey }) {
  const [group, setGroup] = useState("");
  const [trend, setTrend] = useState(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let live = true;
    setFailed(false);
    getBankStockTrend(bloodBankId, group)
      .then((data) => { if (live) setTrend(data); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [bloodBankId, group, refreshKey, retry]);

  // Figures for another group than the one chosen are still on screen while the new ones load: shown dimmed.
  const current = trend && (trend.bloodType ?? "") === group ? trend : null;
  const lowest = stockTrendLowest(current);
  return (
    <Card id="iv-trend-title" tone="navy" className="iv-card--trend" icon={<TrendIcon />} title={trendTitle(group)}
          subtitle={current ? stockTrendHeadline(current) : "Last 30 days"}
          aside={
            <FilterMenu className="iv-menu" ariaLabel="Blood group shown" allLabel="All blood groups"
                        groups={[{ options: BLOOD_GROUPS.map((g) => ({ value: g, label: g })) }]}
                        value={group} onChange={setGroup} />
          }>
      {failed && !trend ? (
        <div className="iv-trend-state" role="alert">
          <span>The stock trend could not be loaded.</span>
          <button type="button" className="iv-retry" onClick={() => setRetry((n) => n + 1)}>Try again</button>
        </div>
      ) : !trend ? (
        <div className="iv-trend-state" aria-busy="true"><span className="iv-skeleton" /></div>
      ) : (
        <TrendChart trend={trend} dimmed={!current} />
      )}
      {lowest && (
        <p className="iv-trend-foot">
          Usable units at the end of each day · lowest {unitsText(lowest.units)} on {trendDate(lowest.date)}
        </p>
      )}
    </Card>
  );
}

const PAD = { top: 14, right: 12, bottom: 22, left: 34 };

/**
 * The line itself, at the box's real size. Takes any stock trend with `dates`, `total` and `bloodType`: this bank's
 * (Business Rule 44) or, on the Hospital Dashboard, Makeni's citywide figure (Business Rule 43).
 */
export function TrendChart({ trend, dimmed }) {
  const boxRef = useRef(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [active, setActive] = useState(null);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    const measure = () => setSize({ width: box.clientWidth, height: box.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const values = trend.total;
  const oneGroup = Boolean(trend.bloodType);
  const { max, ticks } = trendScale(Math.max(0, ...values), oneGroup);
  const { step, baseY, points } = trendPoints(values, size.width, size.height, max, PAD);
  const yOf = (units) => baseY - (units / max) * (baseY - PAD.top);
  // Fewer y-axis numbers when the chart is short, so they never touch.
  const shownTicks = baseY - PAD.top < 90 ? ticks.filter((_, i) => i % 2 === 0 || i === ticks.length - 1) : ticks;
  const dateTicks = dateTickIndexes(values.length, size.width < 420 ? 4 : 6);
  const line = points.map((p) => `${p.x},${p.y}`).join(" ");
  const area = points.length > 1 ? `${points[0].x},${baseY} ${line} ${points[points.length - 1].x},${baseY}` : "";
  const shown = Number.isInteger(active) && active >= 0 && active < points.length ? points[active] : null;
  const last = points[points.length - 1];

  function pick(event) {
    const rect = boxRef.current.getBoundingClientRect();
    const index = step > 0 ? Math.round((event.clientX - rect.left - PAD.left) / step) : 0;
    setActive(Math.min(points.length - 1, Math.max(0, index)));
  }
  function onKeyDown(event) {
    const lastIndex = points.length - 1;
    const from = shown ? active : lastIndex;
    const next = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: lastIndex }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(Math.min(lastIndex, Math.max(0, next)));
  }

  return (
    <div ref={boxRef} className={`iv-trend${dimmed ? " is-dimmed" : ""}`} tabIndex={0} role="img"
         aria-label={`${trendTitle(trend.bloodType ?? "")}, usable units at the end of each day: ${
           trend.dates.map((d, i) => `${trendDate(d)} ${values[i]}`).join(", ")}`}
         onPointerMove={pick} onPointerLeave={() => setActive(null)} onBlur={() => setActive(null)} onKeyDown={onKeyDown}>
      {size.width > 0 && (
        <svg width={size.width} height={size.height} aria-hidden="true">
          <defs>
            <linearGradient id="iv-trend-area" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#1C3A5E" stopOpacity=".22" />
              <stop offset="1" stopColor="#1C3A5E" stopOpacity=".015" />
            </linearGradient>
          </defs>
          {shownTicks.map((tick) => (
            <g key={tick}>
              <line x1={PAD.left} x2={size.width - PAD.right} y1={yOf(tick)} y2={yOf(tick)} className="iv-trend-grid" />
              <text x={PAD.left - 7} y={yOf(tick) + 3.5} textAnchor="end" className="iv-trend-tick">{tick}</text>
            </g>
          ))}
          {oneGroup && [
            { units: STOCK_LINES.lowBelow, cls: "low", text: `Low < ${STOCK_LINES.lowBelow}` },
            { units: STOCK_LINES.criticalBelow, cls: "critical", text: `Critical < ${STOCK_LINES.criticalBelow}` },
          ].map((guide) => (
            <g key={guide.cls} className={`iv-trend-guide iv-trend-guide--${guide.cls}`}>
              <line x1={PAD.left} x2={size.width - PAD.right} y1={yOf(guide.units)} y2={yOf(guide.units)} />
              <text x={size.width - PAD.right - 2} y={yOf(guide.units) + (guide.cls === "low" ? -4 : 11)} textAnchor="end">
                {guide.text}
              </text>
            </g>
          ))}
          {shown && <line x1={shown.x} x2={shown.x} y1={PAD.top} y2={baseY} className="iv-trend-cursor" />}
          {points.length > 1 && (
            <>
              <polygon points={area} fill="url(#iv-trend-area)" />
              <polyline points={line} className="iv-trend-path" />
            </>
          )}
          {shown && <circle cx={shown.x} cy={shown.y} r="5" className="iv-trend-dot is-active" />}
          {!shown && last && <circle cx={last.x} cy={last.y} r="4" className="iv-trend-dot" />}
          {dateTicks.map((index) => (
            <text key={index} x={points[index]?.x ?? 0} y={size.height - 6} className="iv-trend-date"
                  textAnchor={index === 0 ? "start" : index === values.length - 1 ? "end" : "middle"}>
              {index === values.length - 1 ? "Today" : trendDate(trend.dates[index])}
            </text>
          ))}
          <line x1={PAD.left} x2={size.width - PAD.right} y1={baseY} y2={baseY} className="iv-trend-base" />
        </svg>
      )}
      {shown && (
        <div className="iv-trend-tip"
             style={{ left: Math.min(Math.max(shown.x, 70), size.width - 70), top: Math.max(0, shown.y - 48) }}>
          <b>{unitsText(shown.value)}</b><span>{trendDate(trend.dates[shown.index], true)}</span>
        </div>
      )}
    </div>
  );
}

/** How the bank's usable units split by level: a donut, then each level with its groups, units and share. */
export function StockHealthCard({ stock, composition, total }) {
  const rows = stockHealth(stock, composition, total);
  const R = 46, C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <Card id="iv-health-title" tone="green" icon={<PulseIcon />} title="Stock health" subtitle={healthHeadline(stock)}>
      <div className="iv-health">
        <svg className="iv-donut" viewBox="0 0 120 120" role="img"
             aria-label={`Usable units by level: ${rows.map((r) => `${r.label} ${r.units} units, ${r.share}%`).join("; ")}`}>
          <g transform="translate(60 60) rotate(-90)">
            <circle r={R} fill="none" stroke="#EEF1F4" strokeWidth="14" />
            {total > 0 && rows.map((row) => {
              const length = (row.units / total) * C;
              // A 2px gap between slices, so neighbouring levels never run together.
              const drawn = Math.max(0, length - (row.units < total ? 2 : 0));
              const slice = row.units > 0 && (
                <circle key={row.status} r={R} fill="none" stroke={row.colour} strokeWidth="14"
                        strokeDasharray={`${drawn} ${C - drawn}`} strokeDashoffset={-offset} />
              );
              offset += length;
              return slice;
            })}
          </g>
          <text x="60" y="58" textAnchor="middle" fontSize="22" fontWeight="800" fill="#101828" fontFamily={FONT}>
            {total.toLocaleString("en-GB")}
          </text>
          <text x="60" y="74" textAnchor="middle" fontSize="10" fontWeight="600" fill="#667085" fontFamily={FONT}>usable units</text>
        </svg>
        <ul className="iv-levels">
          {rows.map((row) => (
            <li key={row.status} className={row.units > 0 || row.groups.length ? "" : "is-none"}>
              <i style={{ background: row.colour }} aria-hidden="true" />
              <b className="iv-level-name">{row.label}</b>
              <small className="iv-level-groups" title={row.groupsText}>{row.groupsText}</small>
              <b className="iv-level-units">{row.units.toLocaleString("en-GB")}</b>
              <small className="iv-level-share">{row.share}%</small>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

const ICON = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };
function TrendIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M3 17l6-6 4 4 8-8M15 7h6v6" /></svg>); }
function PulseIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M3 12h4l2.5-6 4 12L16 12h5" /></svg>); }
