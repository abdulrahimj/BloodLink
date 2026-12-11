import React from "react";
import { barFaceStyle } from "../lib/barFaces.js";
import {
  GAUGE_TOP, STOCK_LINES, appealCell, expiredCell, expiringCell, gaugeFill, healthHeadline, inventoryColumns, levelOf,
  stockHealth, tableSummary, updatedParts, updatedTitle,
} from "../lib/inventoryStock.js";

/* BloodLink — the Blood Inventory page's two chart cards and its stock table (Business Rule 24), styled in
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
 * Usable units per blood group as the dashboards' 3D columns, each in its level's colour, with the Low and Critical
 * lines across and the level named under any group that is not Sufficient.
 */
export function UnitsByGroupCard({ stock }) {
  const view = inventoryColumns(stock);
  return (
    <Card id="iv-units-title" tone="navy" icon={<ColumnsIcon />} title="Usable units by blood group"
          subtitle="Expired units are not counted" aside={<span className="iv-live"><i aria-hidden="true" />Live stock</span>}>
      <div className="iv-cols" role="img"
           aria-label={`Usable units by blood group: ${view.columns.map((c) => `${c.bloodType} ${c.units} ${c.statusLabel}`).join(", ")}`}>
        <div className="iv-plot">
          <div className="iv-plot-layer" aria-hidden="true">
            <i className="iv-guide iv-guide--low" style={{ bottom: `${view.lowAt * 100}%` }}><span>Low &lt; {STOCK_LINES.lowBelow}</span></i>
            <i className="iv-guide iv-guide--critical" style={{ bottom: `${view.criticalAt * 100}%` }}><span>Critical &lt; {STOCK_LINES.criticalBelow}</span></i>
          </div>
          {view.columns.map((column) => (
            <div className="iv-col" key={column.bloodType} title={`${column.bloodType}: ${column.units} usable units, ${column.statusLabel}`}>
              <div className={`iv-bar${column.units > 0 ? "" : " is-empty"}`}
                   style={{ height: `${column.height * 100}%`, ...barFaceStyle(column.colour) }}>
                <span className="iv-bar-value">{column.units.toLocaleString("en-GB")}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="iv-axis">
          {view.columns.map((column) => (
            <div key={column.bloodType}>
              <b>{column.bloodType}</b>
              {column.status !== "SUFFICIENT" && <small style={{ color: column.colour }}>{column.statusLabel}</small>}
            </div>
          ))}
        </div>
      </div>
    </Card>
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

/**
 * The stock table: one row per blood group with its usable units (and a gauge marking the Critical and Low lines),
 * level, expiring and expired units, batches and the appeal action. The rows share the card's height, so all eight
 * always show; under 800px of card width each row becomes a small card.
 */
export function StockTable({ stock, total, expiredUnits, todayIso, onOpenBatches, onSendAppeal, appealLabel }) {
  return (
    <Card id="iv-table-title" tone="red" icon={<DropIcon />} title="Stock by blood group" className="iv-table-card"
          subtitle={tableSummary(stock, total, expiredUnits)}
          aside={expiredUnits > 0
            ? <span className="iv-chip iv-chip--red">{expiredUnits} expired to write off</span>
            : <span className="iv-chip iv-chip--green">No expired units</span>}>
      <div className="iv-table-wrap">
        <table className="iv-table">
          <colgroup>
            <col className="iv-c-group" /><col className="iv-c-units" /><col className="iv-c-status" />
            <col className="iv-c-expiring" /><col className="iv-c-expired" /><col className="iv-c-batches" />
            <col className="iv-c-action" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Blood group</th>
              <th scope="col">Usable units</th>
              <th scope="col">Status</th>
              <th scope="col">Expiring soon</th>
              <th scope="col">Expired</th>
              <th scope="col">Batches</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {stock.map((row) => {
              const level = levelOf(row.status);
              const expiring = expiringCell(row, todayIso);
              const expired = expiredCell(row);
              const action = appealCell(row);
              const updated = updatedParts(row.lastUpdated);
              return (
                <tr key={row.bloodType} style={{ "--level": level.colour }}>
                  <th scope="row" className="iv-td-group" title={updatedTitle(row.lastUpdated)}>
                    <span className="iv-group-text">
                      <b>{row.bloodType}</b>
                      <small>{updated.day}{updated.time && <span className="iv-time">, {updated.time}</span>}</small>
                    </span>
                  </th>
                  <td className="iv-td-units" data-label="Usable">
                    <span className="iv-units"><b>{row.unitsAvailable.toLocaleString("en-GB")}</b> units</span>
                    <span className="iv-gauge" aria-hidden="true">
                      <i className="iv-gauge-fill" style={{ width: `${gaugeFill(row.unitsAvailable) * 100}%` }} />
                      <i className="iv-gauge-mark" style={{ left: `${(STOCK_LINES.criticalBelow / GAUGE_TOP) * 100}%` }} />
                      <i className="iv-gauge-mark" style={{ left: `${(STOCK_LINES.lowBelow / GAUGE_TOP) * 100}%` }} />
                    </span>
                  </td>
                  <td data-label="Status">
                    <span className={`iv-status iv-status--${row.status.toLowerCase()}`}><i aria-hidden="true" />{level.label}</span>
                  </td>
                  <td data-label="Expiring soon" className={expiring.units ? "" : "iv-td-none"}>
                    <span className={`iv-two${expiring.urgent ? " is-urgent" : ""}`}>
                      <b>{expiring.text}</b>
                      {expiring.when && <small>{expiring.when}</small>}
                    </span>
                  </td>
                  <td data-label="Expired" className={expired.units ? "iv-td-expired" : "iv-td-none"}>
                    <span className="iv-two">
                      <b>{expired.text}</b>
                      {expired.note && <small>{expired.note}</small>}
                    </span>
                  </td>
                  <td data-label="Batches">
                    {row.batchCount > 0 ? (
                      <button type="button" className="iv-batches" onClick={() => onOpenBatches(row.bloodType)}
                              aria-label={`View the ${row.batchCount} ${row.bloodType} batches`}>
                        {row.batchCount} batch{row.batchCount === 1 ? "" : "es"}<ChevronIcon />
                      </button>
                    ) : <span className="iv-muted">No batches</span>}
                  </td>
                  <td data-label="Action" className="iv-td-action">
                    {/* Only the server knows whether an appeal may go now (Business Rule 12); the button shows only then. */}
                    {action.kind === "button" && (
                      <button type="button" className="iv-appeal" onClick={() => onSendAppeal(row.bloodType)}
                              aria-label={appealLabel(row)}>
                        <MegaphoneIcon />{action.text}
                      </button>
                    )}
                    {(action.kind === "sent" || action.kind === "responded" || action.kind === "quiet") && (
                      <span className={`iv-appeal-state iv-appeal-state--${action.kind}`} title={appealLabel(row)}>
                        {action.kind === "responded" ? <CheckIcon /> : action.kind === "sent" ? <ClockIcon /> : null}
                        {action.text}
                      </span>
                    )}
                    {action.kind === "none" && <span className="iv-muted" aria-label="No appeal needed">—</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

const ICON = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };
function ColumnsIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M4 20V11M10 20V5M16 20v-8M21 20H3" /></svg>); }
function PulseIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M3 12h4l2.5-6 4 12L16 12h5" /></svg>); }
function DropIcon() { return (<svg viewBox="0 0 24 24" {...ICON}><path d="M12 2.7S5.5 10 5.5 14.5a6.5 6.5 0 0 0 13 0C18.5 10 12 2.7 12 2.7z" /></svg>); }
function ChevronIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>); }
function MegaphoneIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1zM15.5 8.5a5 5 0 0 1 0 7" /></svg>); }
function CheckIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>); }
function ClockIcon() { return (<svg viewBox="0 0 24 24" {...ICON} aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>); }
