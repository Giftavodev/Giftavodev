// 📖 Docs: obsidian/frontend/preloaders.md → "The count"

import { YUZU } from "./art";
import { HUB } from "./cut";

/** The figures' lean, as the hero's lettering has it, and their cap height to the type's size. */
const LEAN = 0.21;
const CAP = 0.71;
/** The figures' height to the plain middle's radius: one size, for two figures and for three. */
const SIZE = 0.38;

/** Writes the count (0 … 1) round the origin, in the middle of a fruit of radius `r`. */
export const say = (
  ctx: CanvasRenderingContext2D,
  family: string,
  value: number,
  r: number,
  ink: string = YUZU.ink,
): void => {
  const said = String(Math.round(value * 100)).padStart(2, "0");
  const type = (r * HUB * SIZE) / CAP;
  ctx.save();
  ctx.font = `${type}px ${family}`;
  const cell = ctx.measureText("0").width * 0.985;
  ctx.transform(1, 0, -LEAN, 1, 0, 0);
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  // Each figure in a place of its own width, or the number would shiver as it runs.
  [...said].forEach((ch, k) => {
    ctx.fillText(ch, (k - (said.length - 1) / 2) * cell, (type * CAP) / 2);
  });
  ctx.restore();
};
