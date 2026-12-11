import React from "react";

/* BloodLink — the Hospital Dashboard's charts (Business Rule 43), drawn in HTML and CSS so they fill whatever space
   the dashboard gives them (styles in hospitalDashboard.css). The columns are the Admin Dashboard's 3D columns, drawn
   in CSS (a lit top and a shaded side on each). The arithmetic is lib/hospitalDashboard.js; every
   figure is the server's. Each chart says its figures in words too (tooltips and labels), never by colour alone. */

const FONT = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";

/** A chart card: a tinted icon tile, the title over a one-line explanation, an optional chip or link, then the chart. */
export function ChartPanel({ id, tone, icon, title, subtitle, aside, className = "", children }) {
  return (
    <section className={`hd-panel hd-panel--${tone} ${className}`} aria-labelledby={id}>
      <header className="hd-panel-head">
        <span className="hd-panel-icon" aria-hidden="true">{icon}</span>
        <div className="hd-panel-heading">
          <h2 className="hd-panel-title" id={id}>{title}</h2>
          {subtitle && <p className="hd-panel-sub">{subtitle}</p>}
        </div>
        {aside && <div className="hd-panel-aside">{aside}</div>}
      </header>
      <div className="hd-chart-wrap">{children}</div>
    </section>
  );
}

/** A chart's empty state: a short title and one line saying why there is nothing yet. */
export function ChartEmpty({ title, text }) {
  return (
    <div className="hd-empty" role="status">
      <div className="hd-empty-title">{title}</div>
      <div className="hd-empty-text">{text}</div>
    </div>
  );
}

/**
 * Citywide usable units per blood group (stockColumns): a 3D column each, coloured by Business Rule 3's level, with
 * the Low and Critical lines across, the units above each column and the level under any that is not Healthy.
 */
export function StockColumns({ view }) {
  return (
    <div className="hd-cols" role="img"
         aria-label={`Usable units by blood group: ${view.columns.map((c) => `${c.bloodType} ${c.units} ${c.statusLabel}`).join(", ")}`}>
      <div className="hd-plot hd-plot--stock">
        <div className="hd-plot-layer" aria-hidden="true">
          <i className="hd-guide hd-guide--low" style={{ bottom: `${view.lowAt * 100}%` }}><span>Low &lt; {view.lowBelow}</span></i>
          <i className="hd-guide hd-guide--critical" style={{ bottom: `${view.criticalAt * 100}%` }}><span>Critical &lt; {view.criticalBelow}</span></i>
        </div>
        {view.columns.map((column) => (
          <div className="hd-col" key={column.bloodType} title={`${column.bloodType}: ${column.units} usable units, ${column.statusLabel}`}>
            <div className={`hd-bar hd-bar--${column.status.toLowerCase()}${column.units > 0 ? "" : " is-empty"}`} style={{ height: `${column.height * 100}%` }}>
              <span className="hd-bar-value">{column.units.toLocaleString("en-GB")}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="hd-axis hd-axis--stock">
        {view.columns.map((column) => (
          <div key={column.bloodType}>
            <b>{column.bloodType}</b>
            {column.status !== "HEALTHY" && <small className={`is-${column.status.toLowerCase()}`}>{column.statusLabel}</small>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Requests raised (navy) and filled (green) per month, side by side on one scale (trendColumns), as 3D columns. */
export function RequestTrend({ view }) {
  return (
    <div className="hd-cols hd-cols--trend" role="img"
         aria-label={`Requests raised and filled per month: ${view.months.map((m) => `${m.fullLabel} ${m.raised} raised, ${m.fulfilled} filled`).join("; ")}`}>
      <div className="hd-legend" aria-hidden="true">
        <span><i className="hd-key hd-key--raised" />Raised <b>{view.raisedTotal}</b></span>
        <span><i className="hd-key hd-key--filled" />Filled <b>{view.filledTotal}</b></span>
      </div>
      <div className="hd-plot hd-plot--trend" style={{ gridTemplateColumns: `repeat(${view.months.length}, minmax(0, 1fr))` }}>
        <div className="hd-plot-layer" aria-hidden="true">
          <i className="hd-gridline" style={{ bottom: "50%" }} />
          <i className="hd-gridline" style={{ bottom: "100%" }}><span>{view.top} requests</span></i>
        </div>
        {view.months.map((month) => (
          <div className="hd-pair" key={month.key} title={`${month.fullLabel}: ${month.raised} raised, ${month.fulfilled} filled`}>
            <i className={`hd-pair-bar hd-pair-bar--raised${month.raised > 0 ? "" : " is-empty"}`} style={{ height: `${month.raisedHeight * 100}%` }} />
            <i className={`hd-pair-bar hd-pair-bar--filled${month.fulfilled > 0 ? "" : " is-empty"}`} style={{ height: `${month.filledHeight * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="hd-axis hd-axis--months" style={{ gridTemplateColumns: `repeat(${view.months.length}, minmax(0, 1fr))` }}>
        {view.months.map((month) => <div key={month.key}><b>{month.label}</b></div>)}
      </div>
    </div>
  );
}

/** Per blood group asked for: a track the length of the units requested, filled green as far as units arrived. */
export function GroupSupply({ rows, short }) {
  return (
    <div className="hd-cols">
    <div className="hd-legend" aria-hidden="true">
      <span><i className="hd-key hd-key--filled" />Received</span>
      <span><i className="hd-key hd-key--short" />Not received</span>
    </div>
    <ul className="hd-supply" aria-label="Units requested against units received, by blood group">
      {rows.map((row) => (
        <li key={row.bloodType} title={`${row.bloodType}: ${row.received} of ${row.requested} units received`}>
          <b className="hd-supply-group">{row.bloodType}</b>
          <span className="hd-supply-track" style={{ width: `${Math.max(row.width * 100, 6)}%` }}>
            <i style={{ width: `${row.receivedShare * 100}%` }} />
          </span>
          <span className="hd-supply-figure">
            {row.received}<small> / {row.requested}</small>
          </span>
        </li>
      ))}
    </ul>
    <div className="hd-foot">
      {short ? <>Most short: <b>{short.bloodType}</b> ({short.short} unit{short.short === 1 ? "" : "s"})</> : "Every unit requested has arrived"}
    </div>
    </div>
  );
}

/** How the period's requests stand now: a donut in the Reports page's outcome colours, with a labelled legend. */
export function OutcomeDonut({ view }) {
  const R = 46;
  const C = 2 * Math.PI * R;
  const gap = view.slices.length > 1 ? 1.8 : 0;
  let offset = 0;
  const arcs = view.slices.map((slice) => {
    const length = slice.share * C;
    const arc = { ...slice, length, offset };
    offset += length;
    return arc;
  });

  return (
    <div className="hd-donut-row">
      <svg viewBox="0 0 120 120" role="img" className="hd-donut"
           aria-label={`Request outcomes: ${view.legend.map((part) => `${part.label} ${part.value}`).join(", ")}`}>
        <g transform="translate(60 60) rotate(-90)">
          <circle r={R} fill="none" stroke="#F0F1F3" strokeWidth="16" />
          {arcs.map((arc) => (
            <circle key={arc.key} r={R} fill="none" stroke={arc.colour} strokeWidth="16"
                    strokeDasharray={`${Math.max(0.5, arc.length - gap)} ${C}`} strokeDashoffset={-arc.offset}>
              <title>{`${arc.label}: ${arc.value} (${arc.percent})`}</title>
            </circle>
          ))}
        </g>
        <text x="60" y="58" textAnchor="middle" fontSize="22" fontWeight="800" fill="#111" fontFamily={FONT}>{view.total}</text>
        <text x="60" y="74" textAnchor="middle" fontSize="10" fill="#7A7A7A" fontFamily={FONT}>
          {view.total === 1 ? "request" : "requests"}
        </text>
      </svg>
      <ul className="hd-donut-legend">
        {view.legend.map((part) => (
          <li key={part.key} className={part.value === 0 ? "is-zero" : ""}>
            <i style={{ background: part.colour }} aria-hidden="true" />
            <span>{part.label}</span>
            <b>{part.value}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Units received from each blood bank, most first, each bar in that bank's own colour, with its share. */
export function SupplierBars({ view }) {
  return (
    <ul className="hd-suppliers" aria-label="Units received from each blood bank">
      {view.rows.map((row) => (
        <li key={row.name} title={`${row.name}: ${row.units} units (${row.share})`}>
          <span className="hd-supplier-name"><i style={{ background: row.colour }} aria-hidden="true" />{row.name}</span>
          <div className="hd-supplier-line">
            <span className="hd-supplier-track"><i style={{ width: `${row.width * 100}%`, background: row.colour }} /></span>
            <span className="hd-supplier-figure"><b>{row.units.toLocaleString("en-GB")}</b> · {row.share}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
