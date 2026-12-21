// 📖 Docs: obsidian/frontend/preloaders.md → "The flat art"

import type { Geo } from "./kit";

/** One frame of a flat loader, in CSS pixels. */
export interface Frame {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  geo: Geo;
  /** The hero's picture behind: its height and its middle. */
  tall: number;
  mid: number;
  /** Where that picture's edges are at this moment, when it `grow`s. */
  view: { top: number; bottom: number; left: number; right: number };
  /** The load (0 … 1), and what follows it (0 … 1). */
  p: number;
  go: number;
  time: number;
  dt: number;
}
/** Draws a frame; says whether it has shown the whole load and may open. */
export type Play = (frame: Frame) => boolean;
