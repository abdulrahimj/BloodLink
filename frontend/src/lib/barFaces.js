/*
 * BloodLink — the colours of a 3D column's three faces (front, lit top, shaded side), for the Hospital and Blood Bank
 * Dashboards' HTML columns. The values are the Admin Dashboard's own (AdminConsole.jsx, ExtrudedBar), so a column
 * looks the same on every dashboard. hospitalDashboard.css reads them as the custom properties --bar-front,
 * --bar-top and --bar-side.
 */

/** The Admin Dashboard's faces for each of the app's chart colours. Red's front is its left-to-right shading. */
export const BAR_FACES = {
  "#C8102E": { front: "linear-gradient(90deg, #A50E26, #D92C49)", top: "#F06B7D", side: "#85091F" },
  "#1C3A5E": { front: "#1C3A5E", top: "#52759A", side: "#102944" },
  "#1E7F45": { front: "#1E7F45", top: "#5FB383", side: "#145A30" },
  "#D98A1F": { front: "#D98A1F", top: "#F2B865", side: "#9C5F0F" },
  "#7B91A8": { front: "#7B91A8", top: "#A8B6C5", side: "#566A7F" },
};

/**
 * The faces of a column in `colour`: the Admin Dashboard's set when it has one, otherwise the colour itself with a
 * top mixed towards white and a side mixed towards black, so a new series colour still draws as a solid column.
 */
export function barFaces(colour) {
  const known = BAR_FACES[String(colour ?? "").toUpperCase()];
  if (known) return known;
  return {
    front: colour,
    top: `color-mix(in srgb, ${colour} 62%, white)`,
    side: `color-mix(in srgb, ${colour} 68%, black)`,
  };
}

/** The same faces as inline style custom properties, for a column whose colour comes from its data series. */
export function barFaceStyle(colour) {
  const faces = barFaces(colour);
  return { "--bar-front": faces.front, "--bar-top": faces.top, "--bar-side": faces.side };
}
