// 📖 Docs: obsidian/frontend/can-scene.md → "The line-up's UI"

import { FLAVOURS, ZERO_INDEX } from "@/data/kova";

import { JOURNEY, LOCKED } from "./scene/flight";
import { useKova, type KovaSection } from "./store";

/**
 * What the page and the scene both need to know about the line-up: how far its
 * scroll has come, whether the row stands, and which of its cans is picked.
 */

/**
 * The scroll the range section adds after its entrance, in screens (its
 * height 350vh minus the pinned screen, less `LEAN_SCROLL`): the flight's progress weighs the
 * entrance (1 screen) and the pinned scroll by the distance each takes.
 */
export const RANGE_SCROLL = 1.6;
/** After it the words are gone and the stage tips back: this far before the next block shows. */
export const LEAN_SCROLL = 0.9;

interface RowScroll {
  section: KovaSection;
  rangeEnter: number;
  rangeProgress: number;
  rangeExit: number;
}

/** The flight's progress (0–1) from the range's entrance and its pinned scroll. */
export const flightAt = ({ rangeEnter, rangeProgress }: RowScroll): number =>
  Math.min(1, (rangeEnter + rangeProgress * (RANGE_SCROLL + LEAN_SCROLL)) / (1 + RANGE_SCROLL));

/** How far the line-up has gone on its way out (0–1). */
export const leaningAt = ({ rangeProgress, rangeExit }: RowScroll): number => {
  const past = Math.max(0, rangeProgress * (RANGE_SCROLL + LEAN_SCROLL) - RANGE_SCROLL);
  return (past + rangeExit) / (LEAN_SCROLL + 1);
};

/** It has not begun to tip away yet. */
const upright = (s: RowScroll): boolean => leaningAt(s) <= 0.04;

/** The row stands: its words are up and a can can be picked. */
export const rowStands = (s: RowScroll): boolean =>
  s.section === "range" && flightAt(s) >= LOCKED && upright(s);

/** The range still belongs to the scene's own UI (the site's bar is away). */
export const rowUi = (s: RowScroll): boolean => s.section === "range" && upright(s);

/** The flavour whose light the row stands in while no can is picked. */
export const ROW_REST = JOURNEY[JOURNEY.length - 1];

/** The flavour the header and the contour are coloured for. */
export const uiFlavour = (s: { section: KovaSection; active: number; rowPick: number }): number => {
  if (s.section === "zero") return ZERO_INDEX;
  if (s.section === "range") return s.rowPick >= 0 ? s.rowPick : ROW_REST;
  return s.active;
};

/** Passing from one can to the next the pointer is over neither: not a change of mind. */
const GRACE = 200;
let letGo = 0;

/** A can tapped or pressed (−1 = put down). */
export const pickInRow = (index: number): void => {
  window.clearTimeout(letGo);
  useKova.getState().setRowPick(index);
};

/** A can under the pointer or the focus (−1 = none any more). */
export const aimRow = (index: number): void => {
  window.clearTimeout(letGo);
  if (index >= 0) useKova.getState().setRowPick(index);
  else letGo = window.setTimeout(() => useKova.getState().setRowPick(-1), GRACE);
};

/**
 * The words over the lids, by flavour. The scene moves them with its cans
 * (`create-scene.ts`), so they keep to a can that rises or drifts.
 */
export const rowMarks: (HTMLElement | null)[] = FLAVOURS.map(() => null);
