/**
 * A three-dimensional column for the dashboards' bar charts: a front face, a lit top and a shaded side, `depth` units
 * deep. Shared by the Admin Console's charts and the Donor Dashboard's (Business Rule 42), so both are drawn the same
 * way. Draws nothing for a zero-height or zero-width bar.
 */
export default function ExtrudedBar({ x, y, baseY, width, depth = 5, front, top, side }) {
  if (baseY <= y || width <= 0) return null;

  return (
    <g aria-hidden="true">
      <path d={`M ${x} ${y} H ${x + width} V ${baseY} H ${x} Z`} fill={front} />
      <path d={`M ${x + width} ${y} l ${depth} -${depth} v ${baseY - y} l -${depth} ${depth} Z`} fill={side} />
      <path d={`M ${x} ${y} l ${depth} -${depth} h ${width} l -${depth} ${depth} Z`} fill={top} />
      <path d={`M ${x} ${baseY} H ${x + width}`} fill="none" stroke="rgba(255,255,255,.28)" strokeWidth="1" />
    </g>
  );
}
