// 📖 Docs: obsidian/frontend/can-scene.md → "Stepping"

import type Lenis from "lenis";

import { FLAVOURS, ZERO_INDEX } from "@/data/kova";

import { useKova } from "./store";

/**
 * The hero carousel is scroll-driven: the hero section is one screen plus
 * one `STEP_VH` per extra flavour, its content sticky. The scroll position
 * picks the active flavour (`activeFromScroll`), so arrows, keys and clicks
 * on a neighbour step by *scrolling* to that flavour's position — one source
 * of truth, and the browser's back/forward scroll restoration just works.
 *
 * The scroll stops at Zero, the fifth can: the pink block is the next thing
 * on the page (user, 2026-12-17). The flavours after it in the ring have no
 * stop of their own: the arrows, the keys and a click reach them at Zero's
 * stop (`stepTo` sets them), and scrolling on from one hands the stage over
 * to Zero where it stands (`handOver`, the scroll driver).
 */

/** Scroll per carousel step, in viewport heights. */
export const STEP_VH = 0.6;
/** The flavours the scroll stops at: the ring from its first can to Zero. */
export const STOPS = ZERO_INDEX + 1;
/** The last of them: Zero's. */
export const LAST_STOP = STOPS - 1;

const heroEl = (): HTMLElement | null =>
  document.querySelector<HTMLElement>("[data-section='hero']");

const stepPx = (): number => window.innerHeight * STEP_VH;

/** The stop the scroll is at (hero only), or null without a hero. */
export const activeFromScroll = (): number | null => {
  const hero = heroEl();
  if (!hero) return null;
  const top = hero.getBoundingClientRect().top;
  const i = Math.round(-top / stepPx());
  return Math.max(0, Math.min(LAST_STOP, i));
};

/**
 * Scroll to a section of the page by its id. `into`: how far into its own
 * scroll (0–1), for a section that plays a scene before its content stands.
 * An opened can holds the page still, so it shuts first.
 */
export const goTo = (id: string, into = 0): void => {
  const target = document.getElementById(id);
  if (!target) return;
  if (useKova.getState().mode === "room") {
    useKova.getState().back();
    window.setTimeout(() => goTo(id, into), 60);
    return;
  }
  const lenis = (window as typeof window & { lenis?: Lenis }).lenis;
  const offset = into * Math.max(0, target.offsetHeight - window.innerHeight);
  if (lenis) lenis.scrollTo(target, { offset, duration: 1.6 });
  else window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY + offset });
};

/** Scroll to flavour `index` (wraps around the ring). */
export const stepTo = (index: number): void => {
  const hero = heroEl();
  if (!hero) return;
  const n = FLAVOURS.length;
  const i = ((index % n) + n) % n;
  // A flavour past the stops is shown at the last one.
  const stop = Math.min(i, LAST_STOP);
  const y = hero.offsetTop + stop * stepPx();
  const current = activeFromScroll() ?? 0;
  const lenis = (window as typeof window & { lenis?: Lenis }).lenis;
  // A jump of more than one step (the wrap, a click across the ring) lands
  // at once: the ring itself takes the short way round.
  const immediate = Math.abs(stop - current) > 1;
  if (lenis) lenis.scrollTo(y, { immediate, duration: 0.6 });
  else window.scrollTo({ top: y, behavior: immediate ? "instant" : "smooth" });
  // The scroll cannot say it: a flavour past the stops, or one at the stop
  // the page is already on (back from such a flavour).
  if (i > LAST_STOP || stop === current) useKova.getState().setActive(i);
};
