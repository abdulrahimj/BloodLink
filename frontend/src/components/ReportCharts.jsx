import React, { useId, useLayoutEffect, useRef, useState } from "react";
import { describeStockStatus } from "../lib/reports.js";
import {
  REPORT_COLOURS, withShares, niceTicks, formatTick, inkOn, labelStep, monthOnly, stockGridRows, describeStockCell,
} from "../lib/reportCharts.js";

/* BloodLink — the Reports page's charts (Business Rules 23, 37). Drawn by hand in SVG and HTML: the project adds
   no chart library. One look throughout: thin marks with 4px rounded ends, hairline grids, values beside the
   marks rather than on every point, a tooltip on hover and keyboard focus, and a table view of every chart, so no
   figure is reachable by colour or hover alone. Styles: REPORT_CHART_STYLES (rc-*), included by the page. */

const fmt = (n) => n.toLocaleString("en-GB");
const plural = (n, noun) => `${fmt(n)} ${noun}${n === 1 ? "" : "s"}`;

/** The width of an element, kept current as it resizes (charts draw to their box, never a fixed size). */
function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setWidth(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/**
 * The floating readout, inside the chart's frame (which is position: relative). x and y are the point it refers
 * to, in the frame's pixels; it sits above that point and is kept inside the frame. Values lead, names follow.
 */
function Tooltip({ tip, frameWidth }) {
  if (!tip) return null;
  const half = 96;
  const left = Math.min(Math.max(tip.x, half), Math.max(half, frameWidth - half));
  return (
    <div className="rc-tip" style={{ left, top: tip.y }} role="presentation">
      {tip.title && <div className="rc-tip-title">{tip.title}</div>}
      {tip.rows.map((row) => (
        <div className="rc-tip-row" key={row.name}>
          {row.colour && <i className={row.line ? "rc-key-line" : "rc-key-box"} style={{ background: row.colour }} />}
          <b>{row.value}</b>
          <span>{row.name}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * One chart's frame: a title (and a line saying what it counts), an optional legend, a Chart / Table switch, then
 * the chart or its table. The table is the chart's exact twin: every value, readable without hover or colour.
 */
export function ChartBlock({ title, sub, legend, table, className = "", children }) {
  const [view, setView] = useState("chart");
  const id = useId();
  return (
    <div className={`rc-block ${className}`}>
      <div className="rc-block-head">
        <div className="rc-block-titles">
          <h3 className="rc-block-title" id={id}>{title}</h3>
          {sub && <div className="rc-block-sub">{sub}</div>}
        </div>
        {table && (
          <div className="rc-view-switch rc-noprint" role="group" aria-label={`${title}: show as`}>
            <button type="button" aria-pressed={view === "chart"} onClick={() => setView("chart")}>Chart</button>
            <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}>Table</button>
          </div>
        )}
      </div>
      {legend && view === "chart" && <div className="rc-legend">{legend}</div>}
      {view === "chart" ? children : <DataTable labelledBy={id} {...table} />}
    </div>
  );
}

/** A chart's table view: columns [{ key, label, numeric }], rows of plain values. */
function DataTable({ columns, rows, labelledBy }) {
  return (
    <div className="rc-table-wrap">
      <table className="rc-table" aria-labelledby={labelledBy}>
        <thead>
          <tr>{columns.map((c) => <th key={c.key} className={c.numeric ? "rc-num" : ""} scope="col">{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {columns.map((c) => (
                <td key={c.key} className={c.numeric ? "rc-num" : ""}>
                  {typeof row[c.key] === "number" ? fmt(row[c.key]) : row[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A legend entry: a short line for a line series, a rounded square for bars and parts. */
export function LegendItem({ colour, label, line = false, value }) {
  return (
    <span className="rc-legend-item">
      <i className={line ? "rc-key-line" : "rc-key-box"} style={{ background: colour }} />
      {label}
      {value != null && <b>{value}</b>}
    </span>
  );
}

/**
 * A monthly trend: an area wash under a 2px line, the latest value written at its end, and optionally the
 * previous period as a quiet grey line, month by month from its start, so the two periods can be compared month
 * for month. A crosshair finds the nearest month under the pointer; Left / Right step through months by keyboard.
 */
export function TrendChart({ points, previous = null, colour = REPORT_COLOURS.red, noun, height = 230, label }) {
  const [ref, width] = useWidth();
  const [hovered, setHovered] = useState(null);
  const gradientId = useId().replace(/:/g, "");

  const n = points.length;
  const prev = previous ? previous.slice(0, n) : null;
  // The month under the pointer, forgotten if a new period has fewer months than the one it was chosen in.
  const active = hovered != null && hovered < n ? hovered : null;
  const max = Math.max(0, ...points.map((p) => p.count), ...(prev ?? []).map((p) => p.count));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1];

  const M = { l: 52, r: 34, t: 22, b: 30 };
  const plotW = Math.max(1, width - M.l - M.r);
  const plotH = height - M.t - M.b;
  const x = (i) => M.l + (n <= 1 ? plotW / 2 : (i * plotW) / (n - 1));
  const y = (v) => M.t + plotH - (v / top) * plotH;
  const linePath = (series) => series.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.count).toFixed(1)}`).join("");
  const areaPath = n > 1 ? `${linePath(points)}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z` : "";

  // "Oct 2026" under each month where there is room, "Oct" where there is not, and every second or third month
  // where even that would collide; labels are centred under their month, so the gaps between them are even.
  const fullLabels = n <= 1 || plotW / Math.max(1, n - 1) >= 80;
  const step = labelStep(n, plotW, fullLabels ? 80 : 40);

  function indexAt(clientX) {
    const rect = ref.current.getBoundingClientRect();
    const scale = width / rect.width;
    const px = (clientX - rect.left) * scale;
    if (n <= 1) return 0;
    return Math.min(n - 1, Math.max(0, Math.round(((px - M.l) / plotW) * (n - 1))));
  }

  function onKeyDown(event) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const current = active ?? n - 1;
    const next = event.key === "Home" ? 0 : event.key === "End" ? n - 1
      : Math.min(n - 1, Math.max(0, current + (event.key === "ArrowRight" ? 1 : -1)));
    setHovered(next);
  }

  const tip = active == null || !width ? null : {
    x: x(active),
    y: Math.min(y(points[active].count), prev?.[active] ? y(prev[active].count) : Infinity) - 12,
    title: points[active].label,
    rows: [
      { name: prev ? "This period" : `${noun}s`, value: fmt(points[active].count), colour, line: true },
      ...(prev?.[active] ? [{ name: `Previous period (${prev[active].label})`, value: fmt(prev[active].count), colour: REPORT_COLOURS.previous, line: true }] : []),
    ],
  };

  const last = points[n - 1];
  const summary = `${label}. ${points.map((p) => `${p.label}: ${fmt(p.count)}`).join("; ")}.`;

  return (
    <div className="rc-frame" ref={ref}>
      {width > 0 && (
        <svg
          className="rc-svg" viewBox={`0 0 ${width} ${height}`} width="100%"
          role="img" aria-label={summary} tabIndex={0}
          onPointerMove={(e) => setHovered(indexAt(e.clientX))} onPointerLeave={() => setHovered(null)}
          onFocus={() => setHovered((a) => a ?? n - 1)} onBlur={() => setHovered(null)} onKeyDown={onKeyDown}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={colour} stopOpacity="0.16" />
              <stop offset="100%" stopColor={colour} stopOpacity="0.01" />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.l} x2={width - M.r} y1={y(t)} y2={y(t)} className={t === 0 ? "rc-baseline" : "rc-grid"} />
              <text x={M.l - 10} y={y(t)} className="rc-tick" textAnchor="end" dominantBaseline="middle">{formatTick(t)}</text>
            </g>
          ))}
          {points.map((p, i) => (i % step === 0 || i === n - 1) && (i === n - 1 || n - 1 - i >= step) ? (
            <text key={p.month} x={x(i)} y={height - 8} className="rc-tick" textAnchor="middle">
              {fullLabels ? p.label : monthOnly(p.label)}
            </text>
          ) : null)}
          {prev && prev.length > 1 && <path d={linePath(prev)} className="rc-line" stroke={REPORT_COLOURS.previous} />}
          {n > 1 && <path d={areaPath} fill={`url(#${gradientId})`} />}
          {n > 1 && <path d={linePath(points)} className="rc-line" stroke={colour} />}
          {active != null && <line x1={x(active)} x2={x(active)} y1={M.t - 6} y2={y(0)} className="rc-crosshair" />}
          {active != null && prev?.[active] && <circle cx={x(active)} cy={y(prev[active].count)} r="4.5" fill={REPORT_COLOURS.previous} className="rc-dot" />}
          {(active != null || n === 1) && <circle cx={x(active ?? 0)} cy={y(points[active ?? 0].count)} r="5" fill={colour} className="rc-dot" />}
          {active == null && n > 1 && (
            <>
              <circle cx={x(n - 1)} cy={y(last.count)} r="5" fill={colour} className="rc-dot" />
              <text x={x(n - 1) - 9} y={y(last.count) - 11} className="rc-end-label" textAnchor="end">{fmt(last.count)}</text>
            </>
          )}
        </svg>
      )}
      <Tooltip tip={tip} frameWidth={width} />
    </div>
  );
}

/**
 * Columns, one per category (the eight blood groups), each topped by its value; the hovered column is named with
 * its share of the total. One series, one colour.
 */
export function ColumnChart({ rows, colour = REPORT_COLOURS.navy, noun, height = 190 }) {
  const [ref, width] = useWidth();
  const [tip, setTip] = useState(null);
  const max = Math.max(0, ...rows.map((r) => r.count));
  const total = rows.reduce((sum, r) => sum + r.count, 0);
  const plotH = height - 46;

  function show(event, row) {
    const frame = ref.current.getBoundingClientRect();
    const bar = event.currentTarget.querySelector(".rc-col-bar") ?? event.currentTarget;
    const box = bar.getBoundingClientRect();
    setTip({
      x: box.left + box.width / 2 - frame.left, y: box.top - frame.top - 26,
      title: row.label,
      rows: [{ name: `${noun}s${total ? ` · ${Math.round((row.count / total) * 100)}% of all` : ""}`, value: fmt(row.count) }],
    });
  }

  return (
    <div className="rc-frame" ref={ref}>
      <div className="rc-cols" style={{ height }} onPointerLeave={() => setTip(null)}>
        {rows.map((row) => (
          <div
            className="rc-col" key={row.label} tabIndex={0}
            aria-label={`${row.label}: ${plural(row.count, noun)}`}
            onPointerEnter={(e) => show(e, row)} onFocus={(e) => show(e, row)} onBlur={() => setTip(null)}
          >
            <span className={`rc-col-value${row.count === 0 ? " is-zero" : ""}`}>{fmt(row.count)}</span>
            <span
              className="rc-col-bar"
              style={{ height: max ? Math.max(row.count ? 3 : 0, (row.count / max) * plotH) : 0, background: colour }}
            />
            <span className="rc-col-label">{row.label}</span>
          </div>
        ))}
      </div>
      <Tooltip tip={tip} frameWidth={width} />
    </div>
  );
}

/**
 * Horizontal bars, one per row, longest first if the caller sorted them, the value at the bar's end. `colourOf`
 * colours a row by meaning (urgency); otherwise every bar is one colour.
 */
export function BarList({ rows, colour = REPORT_COLOURS.navy, colourOf, noun, wideLabels = false }) {
  const [ref, width] = useWidth();
  const [tip, setTip] = useState(null);
  const max = Math.max(0, ...rows.map((r) => r.count));
  const total = rows.reduce((sum, r) => sum + r.count, 0);

  function show(event, row) {
    const frame = ref.current.getBoundingClientRect();
    const bar = event.currentTarget.querySelector(".rc-hbar-fill").getBoundingClientRect();
    setTip({
      x: Math.max(bar.left + bar.width / 2 - frame.left, 60), y: bar.top - frame.top - 8,
      title: row.label,
      rows: [{ name: `${noun}s${total ? ` · ${Math.round((row.count / total) * 100)}% of all` : ""}`, value: fmt(row.count) }],
    });
  }

  return (
    <div className={`rc-frame rc-hbars${wideLabels ? " rc-hbars--wide" : ""}`} ref={ref} onPointerLeave={() => setTip(null)}>
      {rows.map((row) => (
        <div
          className="rc-hbar" key={row.label} tabIndex={0} aria-label={`${row.label}: ${plural(row.count, noun)}`}
          onPointerEnter={(e) => show(e, row)} onFocus={(e) => show(e, row)} onBlur={() => setTip(null)}
        >
          <span className="rc-hbar-label" title={row.label}>{row.label}</span>
          <span className="rc-hbar-track">
            <span
              className="rc-hbar-fill"
              style={{ width: `calc((100% - 56px) * ${max ? row.count / max : 0})`, background: colourOf ? colourOf(row) : colour }}
            />
            <span className={`rc-hbar-value${row.count === 0 ? " is-zero" : ""}`}>{fmt(row.count)}</span>
          </span>
        </div>
      ))}
      <Tooltip tip={tip} frameWidth={width} />
    </div>
  );
}

/**
 * One whole split into parts: a 28px bar of blocks in proportion, each block's share printed inside it where it
 * fits (white or near-black by the fill), and a legend naming the parts with their counts, in block order.
 */
export function SegmentBar({ parts, noun, label }) {
  const [ref, width] = useWidth();
  const [tip, setTip] = useState(null);
  const shown = withShares(parts);
  const gaps = Math.max(0, shown.length - 1) * 2;

  function show(event, part) {
    const frame = ref.current.getBoundingClientRect();
    const box = event.currentTarget.getBoundingClientRect();
    setTip({
      x: box.left + box.width / 2 - frame.left, y: box.top - frame.top - 8,
      title: part.label, rows: [{ name: `${noun}s · ${part.percent}`, value: fmt(part.value), colour: part.colour }],
    });
  }

  return (
    <div className="rc-frame" ref={ref}>
      <div
        className="rc-seg" role="img" onPointerLeave={() => setTip(null)}
        aria-label={`${label}: ${shown.map((p) => `${p.label} ${fmt(p.value)} (${p.percent})`).join(", ")}`}
      >
        {shown.map((part) => {
          const px = (width - gaps) * part.share;
          return (
            <span
              key={part.key} className="rc-seg-part" tabIndex={0} aria-label={`${part.label}: ${plural(part.value, noun)}, ${part.percent}`}
              style={{ flexGrow: part.value, background: part.colour, color: inkOn(part.colour) }}
              onPointerEnter={(e) => show(e, part)} onFocus={(e) => show(e, part)} onBlur={() => setTip(null)}
            >
              {px >= 44 ? part.percent : ""}
            </span>
          );
        })}
      </div>
      <div className="rc-seg-legend">
        {parts.map((part) => (
          <span key={part.key} className={`rc-legend-item${part.value === 0 ? " is-zero" : ""}`}>
            <i className="rc-key-box" style={{ background: part.colour }} />
            {part.label}
            <b>{fmt(part.value)}</b>
          </span>
        ))}
      </div>
      <Tooltip tip={tip} frameWidth={width} />
    </div>
  );
}

/**
 * Columns in pairs (or alone): for each category one thin column per series, side by side on one baseline and one
 * scale, e.g. units requested beside units received. Values sit above the columns where there is room; months thin
 * their labels out ("Oct", then every second month) rather than collide. A tooltip gives every series' value.
 * rows: [{ key, label, values: [n, ...] }]; series: [{ key, label, colour }] in the same order as values.
 */
export function GroupedColumns({ rows, series, height = 200, label, monthly = false }) {
  const [ref, width] = useWidth();
  const [tip, setTip] = useState(null);
  const max = Math.max(0, ...rows.flatMap((r) => r.values));
  const plotH = height - 46;
  const slot = width / Math.max(1, rows.length);
  const showValues = slot >= 30 * series.length + 10;
  const fullLabels = !monthly || slot >= 64;
  const step = monthly ? labelStep(rows.length + 1, width, fullLabels ? 64 : 34) : 1;

  function show(event, row) {
    const frame = ref.current.getBoundingClientRect();
    const box = event.currentTarget.querySelector(".rc-gcol-bars").getBoundingClientRect();
    setTip({
      x: box.left + box.width / 2 - frame.left, y: box.top - frame.top - 26,
      title: row.label,
      rows: series.map((s, i) => ({ name: s.label, value: fmt(row.values[i]), colour: s.colour })),
    });
  }

  return (
    <div className="rc-frame" ref={ref}>
      <div className="rc-cols" style={{ height }} onPointerLeave={() => setTip(null)} role="list" aria-label={label}>
        {rows.map((row, i) => (
          <div
            className="rc-col" key={row.key ?? row.label} tabIndex={0} role="listitem"
            aria-label={`${row.label}: ${series.map((s, j) => `${s.label} ${fmt(row.values[j])}`).join(", ")}`}
            onPointerEnter={(e) => show(e, row)} onFocus={(e) => show(e, row)} onBlur={() => setTip(null)}
          >
            <span className="rc-gcol-bars">
              {series.map((s, j) => {
                const value = row.values[j];
                return (
                  <span className="rc-gcol" key={s.key}>
                    {showValues && <span className={`rc-col-value${value === 0 ? " is-zero" : ""}`}>{fmt(value)}</span>}
                    <span
                      className="rc-col-bar rc-gcol-bar"
                      style={{ height: max ? Math.max(value ? 3 : 0, (value / max) * plotH) : 0, background: s.colour }}
                    />
                  </span>
                );
              })}
            </span>
            {i % step === 0 && <span className="rc-col-label">{fullLabels ? row.label : monthOnly(row.label)}</span>}
          </div>
        ))}
      </div>
      <Tooltip tip={tip} frameWidth={width} />
    </div>
  );
}

/** A share as a short bar in a table cell, with its words beside it ("75%", "6 of 8"). */
export function ShareBar({ fraction, colour = REPORT_COLOURS.green, text }) {
  const width = fraction == null ? 0 : Math.max(0, Math.min(1, fraction)) * 100;
  return (
    <span className="rc-share">
      <span className="rc-share-track" aria-hidden="true">
        <span className="rc-share-fill" style={{ width: `${width}%`, background: colour }} />
      </span>
      <span className={`rc-share-text${fraction == null ? " is-muted" : ""}`}>{text}</span>
    </span>
  );
}

/**
 * A designed table for figures that read best side by side (a hospital's requests, units and share received; an
 * urgency's rate and time to fill). It is its own table view, so it needs no Chart / Table switch.
 * columns: [{ key, label, numeric, render(row) }].
 */
export function MetricTable({ columns, rows, label }) {
  return (
    <div className="rc-table-wrap rc-mtable-wrap">
      <table className="rc-table rc-mtable" aria-label={label}>
        <thead>
          <tr>{columns.map((c) => <th key={c.key} className={c.numeric ? "rc-num" : ""} scope="col">{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.key ?? i}>
              {columns.map((c, j) => {
                const content = c.render ? c.render(row) : typeof row[c.key] === "number" ? fmt(row[c.key]) : row[c.key];
                return j === 0
                  ? <th key={c.key} scope="row">{content}</th>
                  : <td key={c.key} className={c.numeric ? "rc-num" : ""}>{content}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A coloured dot and a name, for a row whose meaning has a colour elsewhere on the page (urgency, reason). */
export function DotLabel({ colour, children }) {
  return <span className="rc-dot-label"><i className="rc-key-box" style={{ background: colour }} />{children}</span>;
}

/** A stock status's mark beside its number, so the status never rests on the tint alone. */
function StatusMark({ status }) {
  if (status === "CRITICAL") {
    return <svg className="rc-status-mark" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="5.25" fill="currentColor" /><path d="M6 3.2v3.3M6 8.6v.01" stroke="#FFF" strokeWidth="1.6" strokeLinecap="round" /></svg>;
  }
  if (status === "LOW") {
    return <svg className="rc-status-mark" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1.2 11.2 10.4H.8z" fill="currentColor" /><path d="M6 4.6v2.4M6 8.6v.01" stroke="#FFF" strokeWidth="1.4" strokeLinecap="round" /></svg>;
  }
  return <svg className="rc-status-mark" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="5.25" fill="currentColor" /><path d="m3.6 6.1 1.6 1.6 3.2-3.4" stroke="#FFF" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

/**
 * Usable units by blood bank and blood group: a grid of tinted cells (Critical red, Low amber, Sufficient green,
 * Business Rule 3), each with its number and a status mark, the bank's total at the end of its row, and citywide an
 * "All blood banks" row. The first column stays put while a narrow screen scrolls the groups sideways.
 */
export function StockGrid({ stock, bankScoped }) {
  const rows = stockGridRows(stock, bankScoped);
  const groups = (rows[0]?.cells ?? stock.groups).map((c) => c.bloodType);
  return (
    <div className="rc-stock">
      <div className="rc-stock-legend" aria-hidden="true">
        {["CRITICAL", "LOW", "SUFFICIENT"].map((status) => {
          const { label, tone } = describeStockStatus(status);
          const rule = status === "CRITICAL" ? "under 15" : status === "LOW" ? "15–39" : "40 or more";
          return <span key={status} className={`rc-stock-key is-${tone}`}><StatusMark status={status} />{label}<em>{rule} units</em></span>;
        })}
      </div>
      <div className="rc-stock-scroll">
        <table className="rc-stock-table">
          <thead>
            <tr>
              <th scope="col" className="rc-stock-name">{bankScoped ? "Blood group" : "Blood bank"}</th>
              {groups.map((g) => <th scope="col" key={g}>{g}</th>)}
              <th scope="col" className="rc-stock-total">Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className={row.isTotal ? "is-total" : ""}>
                <th scope="row" className="rc-stock-name">{bankScoped ? "Usable units" : row.name}</th>
                {row.cells.map((cell) => {
                  const { tone } = describeStockStatus(cell.status);
                  const words = describeStockCell(row.name, cell);
                  return (
                    <td key={cell.bloodType} className={`rc-stock-cell is-${tone}`} title={words} aria-label={words}>
                      <span className="rc-stock-units">{fmt(cell.units)}</span>
                      <StatusMark status={cell.status} />
                    </td>
                  );
                })}
                <td className="rc-stock-total">{fmt(row.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** A tiny trend inside a summary card: the months as a soft white line, the latest one marked. */
export function Sparkline({ values, width = 120, height = 34 }) {
  if (!values || values.length < 2) return null;
  const max = Math.max(1, ...values);
  const px = (i) => 2 + (i * (width - 4)) / (values.length - 1);
  const py = (v) => height - 3 - (v / max) * (height - 8);
  const path = values.map((v, i) => `${i ? "L" : "M"}${px(i).toFixed(1)},${py(v).toFixed(1)}`).join("");
  return (
    <svg className="rc-spark" viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden="true">
      <path d={`${path}L${px(values.length - 1)},${height}L${px(0)},${height}Z`} fill="rgba(255,255,255,.16)" />
      <path d={path} fill="none" stroke="rgba(255,255,255,.92)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={px(values.length - 1)} cy={py(values.at(-1))} r="3.5" fill="#FFF" />
    </svg>
  );
}

export const REPORT_CHART_STYLES = `
  .rc-block {
    min-width: 0; display: flex; flex-direction: column; gap: 12px;
    border: 1px solid #EAECF0; border-radius: 12px; background: #FFF;
    padding: clamp(12px, 1.6vh, 16px) clamp(14px, 1.2vw, 18px);
  }
  .rc-block-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
  .rc-block-titles { min-width: 0; }
  .rc-block-title { margin: 0; font-size: 14px; font-weight: 700; color: #101828; letter-spacing: -.005em; }
  .rc-block-sub { margin-top: 2px; font-size: 12.5px; color: #667085; line-height: 1.4; }

  .rc-view-switch { flex: 0 0 auto; display: inline-flex; padding: 2px; border-radius: 8px; background: #F2F4F7; }
  .rc-view-switch button {
    font: inherit; font-size: 12px; font-weight: 650; color: #667085; background: transparent; border: 0;
    padding: 4px 10px; border-radius: 6px; cursor: pointer;
  }
  .rc-view-switch button[aria-pressed="true"] { background: #FFF; color: #101828; box-shadow: 0 1px 2px rgba(16,24,40,.1); }
  .rc-view-switch button:focus-visible { outline: 2px solid var(--navy, #1C3A5E); outline-offset: 1px; }

  .rc-legend, .rc-seg-legend { display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 12.5px; color: #475467; }
  .rc-legend-item { display: inline-flex; align-items: center; gap: 7px; white-space: nowrap; }
  .rc-legend-item b { color: #101828; font-weight: 700; font-variant-numeric: tabular-nums; }
  .rc-legend-item.is-zero { color: #98A2B3; }
  .rc-legend-item.is-zero b { color: #98A2B3; font-weight: 500; }
  .rc-key-box { display: inline-block; width: 10px; height: 10px; border-radius: 3px; flex: 0 0 auto; }
  .rc-key-line { display: inline-block; width: 14px; height: 3px; border-radius: 2px; flex: 0 0 auto; }

  .rc-frame { position: relative; min-width: 0; }
  .rc-svg { display: block; height: auto; overflow: visible; outline: none; border-radius: 6px; }
  .rc-svg:focus-visible { box-shadow: 0 0 0 2px #FFF, 0 0 0 4px var(--navy, #1C3A5E); }
  .rc-grid { stroke: #EEF0F3; stroke-width: 1; shape-rendering: crispEdges; }
  .rc-baseline { stroke: #D0D5DD; stroke-width: 1; shape-rendering: crispEdges; }
  .rc-tick { font-size: 11.5px; fill: #667085; font-variant-numeric: tabular-nums; font-family: inherit; }
  .rc-line { fill: none; stroke-width: 2.25; stroke-linejoin: round; stroke-linecap: round; }
  .rc-crosshair { stroke: #98A2B3; stroke-width: 1; shape-rendering: crispEdges; }
  .rc-dot { stroke: #FFF; stroke-width: 2; }
  .rc-end-label { font-size: 12.5px; font-weight: 700; fill: #101828; font-variant-numeric: tabular-nums; }

  .rc-tip {
    position: absolute; z-index: 4; transform: translate(-50%, -100%); pointer-events: none;
    min-width: 132px; max-width: 220px; padding: 8px 10px; border-radius: 9px;
    background: #101828; color: #FFF; box-shadow: 0 8px 20px -6px rgba(16,24,40,.35);
    font-size: 12px; line-height: 1.35;
  }
  .rc-tip-title { font-weight: 650; color: #D0D5DD; margin-bottom: 4px; white-space: nowrap; }
  .rc-tip-row { display: flex; align-items: center; gap: 7px; }
  .rc-tip-row + .rc-tip-row { margin-top: 3px; }
  .rc-tip-row b { font-size: 13.5px; font-weight: 750; font-variant-numeric: tabular-nums; }
  .rc-tip-row span { color: #D0D5DD; }

  /* columns: the bars grow from one baseline, 24px at most, rounded only at the top */
  .rc-cols { display: flex; align-items: stretch; gap: 4px; border-bottom: 1px solid #D0D5DD; padding-top: 4px; }
  .rc-col {
    flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: flex-end;
    gap: 5px; position: relative; outline: none; border-radius: 6px; cursor: default;
  }
  .rc-col:hover, .rc-col:focus-visible { background: #F7F8FA; }
  .rc-col:focus-visible { box-shadow: inset 0 0 0 2px var(--navy, #1C3A5E); }
  .rc-col-value { font-size: 12.5px; font-weight: 700; color: #101828; font-variant-numeric: tabular-nums; }
  .rc-col-value.is-zero { color: #98A2B3; font-weight: 500; }
  .rc-col-bar { width: min(24px, 46%); border-radius: 4px 4px 0 0; transition: filter .15s ease; }
  .rc-col:hover .rc-col-bar { filter: brightness(1.15); }
  .rc-col-label {
    position: absolute; bottom: -22px; font-size: 12px; font-weight: 650; color: #475467; white-space: nowrap;
  }
  .rc-cols + .rc-tip, .rc-frame:has(.rc-cols) { padding-bottom: 24px; }

  /* horizontal bars: the label, then the bar with its value at the tip */
  /* Centred in their box, so a short list beside a taller chart does not leave a gap underneath. */
  .rc-hbars { display: flex; flex-direction: column; gap: 8px; flex: 1 1 auto; justify-content: center; }
  .rc-hbar {
    display: grid; grid-template-columns: minmax(70px, 30%) 1fr; align-items: center; gap: 12px;
    padding: 5px 6px; border-radius: 6px; outline: none;
  }
  .rc-hbars--wide .rc-hbar { grid-template-columns: 1fr; gap: 5px; }
  .rc-hbar:hover, .rc-hbar:focus-visible { background: #F7F8FA; }
  .rc-hbar:focus-visible { box-shadow: inset 0 0 0 2px var(--navy, #1C3A5E); }
  .rc-hbar-label { font-size: 13px; font-weight: 600; color: #344054; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rc-hbars--wide .rc-hbar-label { white-space: normal; }
  .rc-hbar-track { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .rc-hbar-fill { display: block; height: 18px; border-radius: 0 4px 4px 0; min-width: 0; transition: filter .15s ease; }
  .rc-hbar:hover .rc-hbar-fill { filter: brightness(1.15); }
  .rc-hbar-value { font-size: 13px; font-weight: 700; color: #101828; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .rc-hbar-value.is-zero { color: #98A2B3; font-weight: 500; }

  /* one whole in parts */
  .rc-seg { display: flex; gap: 2px; height: 28px; }
  .rc-seg-part {
    min-width: 3px; border-radius: 4px; display: flex; align-items: center; padding: 0 8px;
    font-size: 12px; font-weight: 750; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden;
    outline: none; transition: filter .15s ease;
  }
  .rc-seg-part:hover { filter: brightness(1.1); }
  .rc-seg-part:focus-visible { box-shadow: 0 0 0 2px #FFF, 0 0 0 4px var(--navy, #1C3A5E); }
  .rc-seg-legend { margin-top: 12px; }

  /* stock grid */
  .rc-stock { display: flex; flex-direction: column; gap: 10px; }
  .rc-stock-legend { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 12.5px; color: #344054; font-weight: 650; }
  .rc-stock-key { display: inline-flex; align-items: center; gap: 6px; }
  .rc-stock-key em { font-style: normal; font-weight: 500; color: #667085; }
  .rc-stock-scroll { overflow-x: auto; border: 1px solid #EAECF0; border-radius: 10px; }
  .rc-stock-table { width: 100%; border-collapse: separate; border-spacing: 0; font-variant-numeric: tabular-nums; }
  .rc-stock-table th, .rc-stock-table td { padding: 0; border-bottom: 1px solid #EAECF0; }
  .rc-stock-table tbody tr:last-child > * { border-bottom: 0; }
  .rc-stock-table thead th {
    background: #F8F9FB; font-size: 12px; font-weight: 700; color: #475467; text-align: center; padding: 9px 6px;
    letter-spacing: .02em;
  }
  .rc-stock-table thead th.rc-stock-name { text-align: left; padding-left: 14px; text-transform: uppercase; font-size: 11.5px; letter-spacing: .04em; }
  .rc-stock-name {
    position: sticky; left: 0; z-index: 1; background: #FFF; text-align: left; font-size: 13px; font-weight: 650;
    color: #101828; padding: 0 14px !important; min-width: 170px; white-space: normal; border-right: 1px solid #EAECF0;
  }
  .rc-stock-table thead .rc-stock-name { background: #F8F9FB; }
  .rc-stock-cell { text-align: center; height: 50px; min-width: 66px; border-left: 2px solid #FFF; }
  .rc-stock-cell .rc-stock-units { font-size: 15px; font-weight: 750; margin-right: 5px; vertical-align: middle; }
  .rc-stock-cell .rc-status-mark { width: 12px; height: 12px; vertical-align: middle; }
  .rc-stock-cell.is-critical { background: #FDECEE; color: #A50E26; }
  .rc-stock-cell.is-low { background: #FDF3E4; color: #8A5410; }
  .rc-stock-cell.is-sufficient { background: #EAF6EF; color: #17663A; }
  .rc-stock-key.is-critical .rc-status-mark { color: #C8102E; }
  .rc-stock-key.is-low .rc-status-mark { color: #D98A1F; }
  .rc-stock-key.is-sufficient .rc-status-mark { color: #1E7F45; }
  .rc-stock-key .rc-status-mark { width: 13px; height: 13px; }
  .rc-stock-total { text-align: center; font-size: 15px; font-weight: 750; color: #101828; min-width: 76px; background: #F8F9FB; }
  .rc-stock-table thead th.rc-stock-total { background: #F1F3F6; }
  .rc-stock-table tr.is-total > * { border-top: 2px solid #D0D5DD; }
  .rc-stock-table tr.is-total .rc-stock-name { font-weight: 800; }

  /* table view */
  .rc-table-wrap { overflow-x: auto; border: 1px solid #EAECF0; border-radius: 10px; }
  .rc-table { width: 100%; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
  .rc-table th { background: #F8F9FB; text-align: left; font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: #475467; padding: 8px 12px; border-bottom: 1px solid #EAECF0; }
  .rc-table td { padding: 8px 12px; border-bottom: 1px solid #EAECF0; color: #344054; }
  .rc-table tr:last-child td { border-bottom: 0; }
  .rc-table .rc-num { text-align: right; }

  .rc-spark { display: block; }

  /* grouped columns: two thin columns per category, 2px apart */
  .rc-gcol-bars { display: flex; align-items: flex-end; justify-content: center; gap: 2px; width: 100%; }
  .rc-gcol { display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 4px; min-width: 0; }
  .rc-gcol .rc-col-value { font-size: 11.5px; }
  .rc-gcol-bar { width: clamp(6px, 1.1vw, 16px); }
  .rc-col:hover .rc-gcol-bar { filter: brightness(1.15); }

  /* metric tables: rows of figures with a share bar */
  .rc-mtable th[scope="row"] {
    text-transform: none; letter-spacing: 0; font-size: 13px; font-weight: 650; color: #101828;
    background: transparent; border-bottom: 1px solid #EAECF0; padding: 10px 12px;
  }
  .rc-mtable tbody tr:last-child th { border-bottom: 0; }
  .rc-mtable td { padding: 10px 12px; }
  .rc-mtable tbody tr:hover > * { background: #F9FAFB; }
  .rc-share { display: inline-flex; align-items: center; justify-content: flex-end; gap: 8px; width: 100%; }
  .rc-share-track { flex: 0 1 90px; min-width: 40px; height: 8px; border-radius: 4px; background: #EEF0F3; overflow: hidden; }
  .rc-share-fill { display: block; height: 100%; border-radius: 4px; }
  .rc-share-text { min-width: 44px; text-align: right; font-weight: 700; color: #101828; }
  .rc-share-text.is-muted { color: #98A2B3; font-weight: 500; }
  .rc-dot-label { display: inline-flex; align-items: center; gap: 8px; }

  @media (prefers-reduced-motion: reduce) { .rc-col-bar, .rc-hbar-fill, .rc-seg-part { transition: none; } }
`;
