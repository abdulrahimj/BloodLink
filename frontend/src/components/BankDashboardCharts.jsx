import React from "react";
import { barFaceStyle } from "../lib/barFaces.js";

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
