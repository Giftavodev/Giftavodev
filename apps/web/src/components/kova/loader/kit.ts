// 📖 Docs: obsidian/frontend/preloaders.md → "Slice"

import { useSyncExternalStore } from "react";

import { useMedia } from "@/hooks/use-media";

/** Which picture of the stage fits the screen (the exact complement of `side`). */
const SIDE = "(min-width: 40rem) and (min-aspect-ratio: 9/10)";
/** Upright, but nowhere near a phone: a tablet, a narrow window. */
const SQUARE = "(min-aspect-ratio: 5/8)";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where things stand in the two captures of the real hero, in shares of the
 * picture's height: x from its middle, y from its top.
 */
export interface Geo {
  /** Which capture. */
  key: "wide" | "tall";
  /** Its height and its middle, in shares of the screen's (it covers the screen unless `soft`). */
  size: number;
  mid: number;
  /** It ends inside the screen, so its top and bottom melt into black. */
  soft?: boolean;
  ratio: number;
  can: Box;
  /** The name: cap height, half the gap for the can, the line through its middle. */
  title: { cap: number; gap: number; mid: number; row: number };
}

const WIDE: Geo = {
  key: "wide",
  size: 1,
  mid: 0.5,
  ratio: 2947 / 1350,
  can: { x: -0.1137, y: 0.2074, w: 0.2222, h: 0.523 },
  title: { cap: 0.18, gap: 0.136, mid: 0.5278, row: 0.1404 },
};

const TALL: Geo = {
  key: "tall",
  size: 1,
  mid: 0.5,
  ratio: 780 / 1688,
  can: { x: -0.0732, y: 0.314, w: 0.144, h: 0.3379 },
  title: { cap: 0.0326, gap: 0.0917, mid: 0.5169, row: 0.026 },
};

/** The wide picture, smaller and higher up: the line and the button stand under it. */
const MID: Geo = {
  ...WIDE,
  size: 0.752,
  mid: 0.44,
  soft: true,
  title: { cap: 0.115, gap: 0.15, mid: 0.5278, row: 0.0897 },
};

export const useGeo = (): Geo => {
  const side = useMedia(SIDE);
  const square = useMedia(SQUARE);
  if (side) return WIDE;
  return square ? MID : TALL;
};

/** A length in shares of the picture's height. */
export const u = (n: number): string => `calc(var(--h) * ${n})`;

/** The picture's height (`--frame` is the screen's); it always covers the screen's width. */
export const coverHeight = (geo: Geo): string =>
  `max(calc(var(--frame) * ${geo.size}), calc(100vw / ${geo.ratio.toFixed(4)}))`;
/** The same in pixels, with the picture's middle. */
export const coverBox = (geo: Geo, w: number, h: number): { tall: number; mid: number } => ({
  tall: Math.max(h * geo.size, w / geo.ratio),
  mid: h * geo.mid,
});

/**
 * The height that stays put while the hero grows from `first` of its size: it
 * takes the can from the screen's middle to its place. (Of a box `h` high that
 * is all picture.)
 */
export const stillPoint = (geo: Geo, w: number, h: number, first: number): number => {
  const { tall, mid } = coverBox(geo, w, h);
  const can = mid + (geo.can.y + geo.can.h / 2 - 0.5) * tall;
  return (h / 2 - can * first) / (1 - first);
};

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** The title's face as the browser knows it, once it has loaded. */
let face = "";
let asked: Promise<string> | undefined;
const waiting = new Set<() => void>();
export const loadFace = (): Promise<string> => {
  asked ??= (async () => {
    const family = getComputedStyle(document.body).getPropertyValue("--font-special-gothic").trim();
    await document.fonts.load(`100px ${family}`);
    face = family;
    waiting.forEach((tell) => tell());
    return family;
  })();
  return asked;
};
export const useFace = (): string =>
  useSyncExternalStore(
    (tell) => {
      waiting.add(tell);
      void loadFace();
      return () => waiting.delete(tell);
    },
    () => face,
    () => "",
  );

let ruler: CanvasRenderingContext2D | null = null;
/** Each letter's middle and the word's width, for type one unit high. */
export const setWord = (
  text: string,
  family: string,
  track: number,
): { at: readonly number[]; width: number } => {
  ruler ??= document.createElement("canvas").getContext("2d");
  if (!ruler || !text) return { at: [], width: 0 };
  ruler.font = `100px ${family}`;
  const wide = (s: string): number => (ruler?.measureText(s).width ?? 0) / 100;
  const at = [...text].map((ch, i) => wide(text.slice(0, i + 1)) - wide(ch) / 2 + i * track);
  return { at, width: wide(text) + (text.length - 1) * track };
};
