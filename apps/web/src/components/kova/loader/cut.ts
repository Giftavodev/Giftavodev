// 📖 Docs: obsidian/frontend/preloaders.md → "The drawn fruits"

/** A cut fruit's measures, in its own units: its radius is 1. Apart from the drawing, which the page leaves to a worker. */
export const TURN = Math.PI * 2;
/** Its middle, left plain for the count. */
export const HUB = 0.61;

export const at = (a: number, r: number): [number, number] => [Math.cos(a) * r, Math.sin(a) * r];
/** A segment with parallel walls `g` from its middle lines and round corners. */
export const segment = (a: number, b: number, ri: number, ro: number, g: number, k: number): Path2D => {
  const p = new Path2D();
  p.moveTo(...at(a + g / ri, ri + k));
  p.lineTo(...at(a + g / ro, ro - k));
  p.quadraticCurveTo(...at(a + g / ro, ro), ...at(a + (g + k) / ro, ro));
  p.arc(0, 0, ro, a + (g + k) / ro, b - (g + k) / ro);
  p.quadraticCurveTo(...at(b - g / ro, ro), ...at(b - g / ro, ro - k));
  p.lineTo(...at(b - g / ri, ri + k));
  p.quadraticCurveTo(...at(b - g / ri, ri), ...at(b - (g + k * 0.6) / ri, ri));
  p.arc(0, 0, ri, b - (g + k * 0.6) / ri, a + (g + k * 0.6) / ri, true);
  p.quadraticCurveTo(...at(a + g / ri, ri), ...at(a + g / ri, ri + k));
  p.closePath();
  return p;
};
/** Segment `i` of the loader's slice: ten alike, with even walls. */
export const CHAMBERS = 10;
export const slicePart = (i: number): { path: Path2D; angle: number } => {
  const step = TURN / CHAMBERS;
  return { path: segment(i * step, (i + 1) * step, HUB + 0.03, 0.83, 0.03, 0.045), angle: (i + 0.5) * step };
};
