import React, { useLayoutEffect, useRef, useState } from "react";
import { barFaceStyle } from "../lib/barFaces.js";
import {
  labelledTrendPoints, namesTrendMonth, TREND_COMPACT_STEP, TREND_PAD, trendPoints, trendScale,
} from "../lib/bankDashboard.js";

/* BloodLink — the Blood Bank Dashboard's own chart (Business Rule 44): monthly columns for one or two series on one
   scale (lib/bankDashboard.js monthColumns), drawn with the Hospital Dashboard's parts and styles
   (hospitalDashboard.css), so the two dashboards' charts look alike. Every figure is also in a tooltip and in the
   chart's text alternative, never in colour alone. */

/**
 * Columns per month: one 3D column per series, side by side, with a legend of each series' total above. Each column's
 * faces are the Admin Dashboard's for its series colour (lib/barFaces.js).
 */
export function MonthBars({ view, unit, foot }) {
  const single = view.totals.length === 1;
  const describe = (month) => month.bars.map((bar) => `${bar.value} ${single ? unit : bar.label.toLowerCase()}`).join(", ");
  return (
    <div className="hd-cols hd-cols--trend" role="img"
         aria-label={`${view.totals.map((t) => t.label).join(" and ")} per month: ${view.months.map((m) => `${m.fullLabel} ${describe(m)}`).join("; ")}`}>
      <div className="hd-legend" aria-hidden="true">
        {view.totals.map((total) => (
          <span key={total.key}><i className="hd-key" style={{ background: total.colour }} />{total.label} <b>{total.total.toLocaleString("en-GB")}</b></span>
        ))}
      </div>
      <div className="hd-plot hd-plot--trend" style={{ gridTemplateColumns: `repeat(${view.months.length}, minmax(0, 1fr))` }}>
        <div className="hd-plot-layer" aria-hidden="true">
          <i className="hd-gridline" style={{ bottom: "50%" }} />
          <i className="hd-gridline" style={{ bottom: "100%" }}><span>{view.top.toLocaleString("en-GB")} {unit}</span></i>
        </div>
        {view.months.map((month) => (
          <div className={`hd-pair${single ? " bk-pair--single" : ""}`} key={month.key} title={`${month.fullLabel}: ${describe(month)}`}>
            {month.bars.map((bar) => (
              <i key={bar.key} className={`hd-pair-bar${bar.value > 0 ? "" : " is-empty"}`}
                 style={{ height: `${bar.height * 100}%`, ...barFaceStyle(bar.colour) }} />
            ))}
          </div>
        ))}
      </div>
      <div className="hd-axis hd-axis--months" style={{ gridTemplateColumns: `repeat(${view.months.length}, minmax(0, 1fr))` }}>
        {view.months.map((month) => <div key={month.key}><b>{month.label}</b></div>)}
      </div>
      {foot && <div className="hd-foot bk-foot">{foot}</div>}
    </div>
  );
}

/**
 * One series over twelve months as a navy line with a light area under it, in the Admin Dashboard's Donation Trend
 * style (used for Donation Trend and Units Supplied). Drawn in real pixels from the box's measured size, so text never
 * stretches with the card. With room every point carries its number; when the months are close together (a phone or a
 * narrow card) only the highest and the latest do, and every other month is named. Pointing at the chart, or focusing it
 * and using Left / Right / Home / End, picks a month and shows its figure; the whole series is also in the text
 * alternative, so nothing depends on hovering.
 */
export function TrendLine({ view, unit, id }) {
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

  const total = view.totals[0];
  const values = view.months.map((month) => month.bars[0].value);
  const { max, ticks } = trendScale(Math.max(0, ...values));
  const { step, baseY, points } = trendPoints(values, size.width, size.height, max);
  const compact = step < TREND_COMPACT_STEP;
  const labelled = new Set(labelledTrendPoints(values, compact));
  const line = points.map((p) => `${p.x},${p.y}`).join(" ");
  const area = points.length > 1 ? `${points[0].x},${baseY} ${line} ${points[points.length - 1].x},${baseY}` : "";
  const shown = Number.isInteger(active) && active >= 0 && active < points.length ? points[active] : null;
  const words = (month) => `${month.fullLabel}: ${month.bars[0].value.toLocaleString("en-GB")} ${unit}`;

  // The month nearest the pointer.
  function pick(event) {
    const rect = boxRef.current.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const index = step > 0 ? Math.round((x - TREND_PAD.left) / step) : 0;
    setActive(Math.min(points.length - 1, Math.max(0, index)));
  }
  function onKeyDown(event) {
    const last = points.length - 1;
    const from = shown ? active : last;
    const next = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(Math.min(last, Math.max(0, next)));
  }

  return (
    <div className="hd-cols bk-line-chart">
      <div className="hd-legend" aria-hidden="true">
        <span><i className="hd-key" style={{ background: total.colour }} />{total.label} <b>{total.total.toLocaleString("en-GB")}</b></span>
      </div>
      <div ref={boxRef} className="bk-line" tabIndex={0} role="img"
           aria-label={`${total.label} per month: ${view.months.map(words).join("; ")}`}
           onPointerMove={pick} onPointerLeave={() => setActive(null)} onBlur={() => setActive(null)} onKeyDown={onKeyDown}>
        {size.width > 0 && (
          <svg width={size.width} height={size.height} aria-hidden="true">
            <defs>
              <linearGradient id={`${id}-area`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="#1C3A5E" stopOpacity=".22" />
                <stop offset="1" stopColor="#1C3A5E" stopOpacity=".015" />
              </linearGradient>
            </defs>
            {ticks.map((tick) => {
              const y = baseY - (tick / max) * (baseY - TREND_PAD.top);
              return (
                <g key={tick}>
                  <line x1={TREND_PAD.left} x2={size.width - TREND_PAD.right} y1={y} y2={y} className="bk-line-grid" />
                  <text x={TREND_PAD.left - 7} y={y + 3.5} textAnchor="end" className="bk-line-tick">{Math.round(tick)}</text>
                </g>
              );
            })}
            {shown && <line x1={shown.x} x2={shown.x} y1={TREND_PAD.top} y2={baseY} className="bk-line-cursor" />}
            {points.length > 1 && (
              <>
                <polygon points={area} fill={`url(#${id}-area)`} />
                <polyline points={points.map((p) => `${p.x},${p.y + 3}`).join(" ")} className="bk-line-shadow" />
                <polyline points={line} className="bk-line-path" />
              </>
            )}
            {points.map((p, index) => (
              <g key={view.months[index].key}>
                <circle cx={p.x} cy={p.y} r={shown?.index === index ? 5.5 : compact ? 3.2 : 4}
                        className={`bk-line-dot${shown?.index === index ? " is-active" : ""}`} />
                {labelled.has(index) && !shown && (
                  <text x={p.x} y={Math.max(TREND_PAD.top - 6, p.y - 9)} textAnchor="middle" className="bk-line-value">
                    {p.value.toLocaleString("en-GB")}
                  </text>
                )}
                {namesTrendMonth(index, compact) && (
                  <text x={p.x} y={size.height - 7} textAnchor="middle" className="bk-line-month">{view.months[index].label}</text>
                )}
              </g>
            ))}
            <line x1={TREND_PAD.left} x2={size.width - TREND_PAD.right} y1={baseY} y2={baseY} className="bk-line-base" />
          </svg>
        )}
        {shown && (
          <div className="bk-line-tip" style={{ left: Math.min(Math.max(shown.x, 60), size.width - 60), top: Math.max(0, shown.y - 46) }}>
            <b>{shown.value.toLocaleString("en-GB")} {unit}</b><span>{view.months[shown.index].fullLabel}</span>
          </div>
        )}
      </div>
    </div>
  );
}
