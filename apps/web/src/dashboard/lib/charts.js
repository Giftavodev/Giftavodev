export const LOLLIPOPS = [
  0.25, 0.34, 0.42, 0.5, 0.56, 0.63, 0.7, 0.78, 0.86, 0.95, 1,
].map((h, i) => ({ x: 6 + i * 17, y: 46 - h * 40 }));

// Claim rate: 34 ticks on a half circle
const NT = 34;
export const GAUGE_TICKS = Array.from({ length: NT }, (_, i) => {
  const a = Math.PI * (1 - i / (NT - 1)),
    cx = 91,
    cy = 82,
    r1 = 60,
    r2 = 76;
  return {
    x1: cx + r1 * Math.cos(a),
    y1: cy - r1 * Math.sin(a),
    x2: cx + r2 * Math.cos(a),
    y2: cy - r2 * Math.sin(a),
  };
});
export const TICK_OFF = "rgba(246,234,216,.16)";
export function setGauge(ticks, v) {
  const k = (v / 100) * NT;
  ticks.forEach((t, i) => {
    t.setAttribute(
      "stroke",
      i < k ? `hsl(${30 + (i / NT) * 8},78%,${52 + (i / NT) * 16}%)` : TICK_OFF,
    );
  });
}

// Gift status: three 270deg arcs (radius, percent, colour)
const arc = (r) => {
  const a0 = (135 * Math.PI) / 180,
    a1 = (405 * Math.PI) / 180,
    c = 92;
  return `M${c + r * Math.cos(a0)} ${c + r * Math.sin(a0)} A${r} ${r} 0 1 1 ${c + r * Math.cos(a1)} ${c + r * Math.sin(a1)}`;
};
export const DONUT = [
  [78, 46, "#f2b25c"],
  [60, 34, "#9fb5c9"],
  [42, 20, "#da6662"],
].map(([r, v, color]) => ({
  d: arc(r),
  color,
  v: Math.min(96, (v / 50) * 100),
}));
export function setDonut(arcs, p, data) {
  arcs.forEach((a, i) =>
    a.setAttribute("stroke-dasharray", `${data[i] * p} 100`),
  );
}
