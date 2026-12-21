// 📖 Docs: obsidian/frontend/can-scene.md → "State"

import { create } from "zustand";

import { FEATURES, FLAVOURS, ZERO_INDEX } from "@/data/kova";

/**
 * The one state the DOM and the 3D scene share.
 *
 * - `mode`: the hero carousel, or the product room of the active flavour.
 * - `feature`: in the room, the stop of the ingredient tour (-1 = the
 *   front, then the four label blocks in order; iteration 13 — the scroll,
 *   the list and the keys all walk the same sequence).
 * - `section`: which part of the page owns the scene (from the scroll).
 * - `rowPick`: the can of the line-up under the pointer, the focus or the
 *   last tap (-1 = none): it rises, and the room takes its colour.
 * - `rangeProgress`: 0–1 through the range row section.
 * - `zeroProgress`: 0–1 from the Zero section taking the scene to its giant
 *   type fully assembled (the first part of the section's scroll).
 * - `rangeEnter`: 0–1 while the range section rises into the viewport
 *   (its top from the bottom edge to the top): the smoke blows apart and
 *   the cans launch over it (the flight, iteration 9).
 * - `rangeExit`: 0–1 while the range section's bottom leaves the screen
 *   (from the bottom edge to the top): the scene scrolls away with the page
 *   (iteration 10; a can peeked under the header over the FAQ).
 * - `wordsEnter`: screens the words block's top has risen from the bottom
 *   edge (0–1): the line-up's picture rises with it, edge to edge.
 * - `heroExit`: 0–1, the scroll from the hero's last stop to the next
 *   section. Past `HERO_LEFT` the name and the UI are gone; the stage is taken
 *   down with the scroll (create-scene.ts, `EXIT`).
 * - `roomPull`: 0–1, how far a scroll-down in the room has pulled it back
 *   toward the range (the scene eases the push out by it; 1 commits `back`).
 * - `orderEnter` / `orderProgress` / `orderExit` (iteration 11): the order
 *   section rising into view (its top from the bottom edge to the top), its
 *   pinned scroll, and its bottom leaving — the 3D return (`encore.ts`).
 * - `built` / `ready`: the scene stands / the loader has opened on it, and the
 *   hero may come in. `round` counts the mounts of the scene.
 * - `cart`: cases of twelve put aside from the hero, per flavour.
 * - `aim`: which of the two 3D switches the keyboard is on (-1, 1, 0 none).
 * - `flat`: there is no WebGL scene; the DOM shows what it would have.
 * - `orderFlavour`: the can that stops beside the order panel (starts as
 *   the hero's last flavour; the panel's flavour choice sets it).
 */
export type KovaMode = "carousel" | "room";
export type KovaSection = "hero" | "zero" | "range" | "order" | "below";

/** The scroll readings the page publishes for the scene (ScrollDriver). */
export interface KovaScroll {
  section: KovaSection;
  rangeProgress: number;
  covered: boolean;
  zeroProgress: number;
  rangeEnter: number;
  rangeExit: number;
  wordsEnter: number;
  heroExit: number;
  orderEnter: number;
  orderProgress: number;
  orderExit: number;
}

interface KovaState {
  built: boolean;
  round: number;
  ready: boolean;
  progress: number;
  active: number;
  /**
   * Counts the hand-overs: the scroll went on from a flavour that has no stop
   * of its own (`nav.ts`), and the can on stage became Zero where it stood.
   */
  handOvers: number;
  mode: KovaMode;
  feature: number;
  rowPick: number;
  setRowPick(index: number): void;
  section: KovaSection;
  rangeProgress: number;
  zeroProgress: number;
  rangeEnter: number;
  rangeExit: number;
  wordsEnter: number;
  heroExit: number;
  /** The opaque sections below cover the whole canvas: the scene may rest. */
  covered: boolean;
  roomPull: number;
  orderEnter: number;
  orderProgress: number;
  orderExit: number;
  orderFlavour: number;
  /** The panel has picked a flavour: the stopped can no longer follows the hero. */
  orderTouched: boolean;
  setOrderFlavour(index: number): void;
  /** Counts confirmed reservations: the scene answers each with a beat of light. */
  cheers: number;
  cheer(): void;
  /**
   * Portrait only: the free band between the header and the order panel's
   * top, as fractions of the screen height (iteration 12) — the stopped can
   * is centred and sized into it.
   */
  orderBand: readonly [number, number];
  setOrderBand(top: number, bottom: number): void;
  cart: readonly number[];
  addCase(index: number): void;
  aim: -1 | 0 | 1;
  setAim(aim: -1 | 0 | 1): void;
  flat: boolean;
  setFlat(): void;
  setBuilt(): void;
  setReady(ready: boolean): void;
  /** The scene is taken down with its page: the next one loads afresh. */
  leave(): void;
  setProgress(progress: number): void;
  setActive(index: number): void;
  /** Zero takes the stage from the flavour on it, in place (see `handOvers`). */
  handOver(): void;
  open(): void;
  back(): void;
  /** Go to one stop of the tour (-1 = the front, 0… the features), clamped. */
  setFeature(feature: number): void;
  /**
   * One stop along the tour (+1 next, -1 back). Returns false at either end
   * (the front going back, the last feature going on): the caller decides
   * what an end means (a resist, or the pull to leave).
   */
  stepFeature(dir: 1 | -1): boolean;
  setRoomPull(pull: number): void;
  setSection(next: KovaScroll): void;
}

/** How far into `heroExit` the hero's words let go. */
export const HERO_LEFT = 0.1;

const count = FLAVOURS.length;

export const useKova = create<KovaState>((set, get) => ({
  built: false,
  round: 0,
  ready: false,
  progress: 0,
  active: 0,
  handOvers: 0,
  mode: "carousel",
  feature: -1,
  rowPick: -1,
  setRowPick: (rowPick) => {
    if (rowPick !== get().rowPick) set({ rowPick });
  },
  section: "hero",
  rangeProgress: 0,
  zeroProgress: 0,
  rangeEnter: 0,
  rangeExit: 0,
  wordsEnter: 0,
  heroExit: 0,
  covered: false,
  roomPull: 0,
  orderEnter: 0,
  orderProgress: 0,
  orderExit: 0,
  orderFlavour: 0,
  orderTouched: false,
  cheers: 0,
  cheer: () => set({ cheers: get().cheers + 1 }),
  orderBand: [0.1, 0.4],
  setOrderBand: (top, bottom) => {
    const [a, b] = get().orderBand;
    if (Math.abs(a - top) > 0.002 || Math.abs(b - bottom) > 0.002) set({ orderBand: [top, bottom] });
  },
  setOrderFlavour: (index) => {
    const orderFlavour = ((index % count) + count) % count;
    if (orderFlavour !== get().orderFlavour) set({ orderFlavour, orderTouched: true });
  },
  cart: FLAVOURS.map(() => 0),
  addCase: (index) =>
    set({
      cart: get().cart.map((v, i) => (i === index ? v + 1 : v)),
      // The order opens on the flavour just put aside.
      orderFlavour: index,
      orderTouched: true,
    }),
  aim: 0,
  setAim: (aim) => {
    if (aim !== get().aim) set({ aim });
  },
  flat: false,
  setFlat: () => set({ flat: true }),
  setBuilt: () => set({ built: true, progress: 1 }),
  setReady: (ready) => set({ ready }),
  leave: () => set({ built: false, ready: false, progress: 0, round: get().round + 1 }),
  setProgress: (progress) =>
    set({ progress: Math.max(get().progress, progress) }),
  setActive: (index) => {
    const active = ((index % count) + count) % count;
    if (active !== get().active) set({ active });
  },
  handOver: () => {
    if (get().active !== ZERO_INDEX)
      set({ active: ZERO_INDEX, handOvers: get().handOvers + 1 });
  },
  open: () => {
    if (get().section === "hero") set({ mode: "room", feature: -1 });
  },
  back: () => set({ mode: "carousel", feature: -1, roomPull: 0 }),
  setFeature: (feature) => {
    const next = Math.min(FEATURES.length - 1, Math.max(-1, Math.round(feature)));
    if (next !== get().feature) set({ feature: next });
  },
  stepFeature: (dir) => {
    const cur = get().feature;
    const next = cur + dir;
    if (next < -1 || next > FEATURES.length - 1) return false;
    set({ feature: next });
    return true;
  },
  setRoomPull: (pull) => {
    const roomPull = Math.min(1, Math.max(0, pull));
    if (Math.abs(roomPull - get().roomPull) > 1e-3) set({ roomPull });
  },
  setSection: (next) => {
    const s = get();
    const { section, rangeProgress, covered, zeroProgress, rangeEnter, rangeExit, heroExit } =
      next;
    const near = (a: number, b: number) => Math.abs(a - b) <= 1e-4;
    if (
      !near(s.orderEnter, next.orderEnter) ||
      !near(s.orderProgress, next.orderProgress) ||
      !near(s.orderExit, next.orderExit) ||
      s.section !== section ||
      !near(s.heroExit, heroExit) ||
      Math.abs(s.rangeExit - rangeExit) > 1e-4 ||
      !near(s.wordsEnter, next.wordsEnter) ||
      s.covered !== covered ||
      Math.abs(s.rangeProgress - rangeProgress) > 1e-4 ||
      Math.abs(s.zeroProgress - zeroProgress) > 1e-4 ||
      Math.abs(s.rangeEnter - rangeEnter) > 1e-4
    ) {
      set({
        section,
        rangeProgress,
        zeroProgress,
        rangeEnter,
        rangeExit,
        wordsEnter: next.wordsEnter,
        heroExit,
        covered,
        orderEnter: next.orderEnter,
        orderProgress: next.orderProgress,
        orderExit: next.orderExit,
        // Arriving at the order from the hero side: the can that stops is
        // the flavour last on show, until the panel picks another.
        ...(section === "order" && s.section !== "order" && !s.orderTouched
          ? { orderFlavour: s.active }
          : {}),
        ...(section !== "hero" && s.mode === "room"
          ? { mode: "carousel" as const, feature: -1 }
          : {}),
      });
    }
  },
}));
