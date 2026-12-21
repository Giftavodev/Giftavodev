// 📖 Docs: obsidian/frontend/can-scene.md → "The hero's UI"

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";

import { FLAVOURS } from "@/data/kova";

/** `--flavour` for an element showing flavour `i` (content → a custom property). */
export const flavourVar = (i: number): CSSProperties =>
  ({ "--flavour": FLAVOURS[i].color }) as CSSProperties;

/** The hero's colours of flavour `i`: the can's, and its bright accent. */
export const heroVars = (i: number): CSSProperties => {
  const { color, accent } = FLAVOURS[i];
  return { "--flavour": color, "--accent": accent } as CSSProperties;
};

const N = FLAVOURS.length;
/** The short way round the ring: +1 forward, -1 back. */
export const directionOf = (from: number, to: number): 1 | -1 => {
  const d = ((((to - from + N / 2) % N) + N) % N) - N / 2;
  return d >= 0 ? 1 : -1;
};

export interface Layer {
  /** The flavour it shows. */
  i: number;
  key: number;
  dir: 1 | -1;
}

/**
 * The flavours an element still shows, oldest first. Colours never cross-fade
 * here (two saturated hues meet in mud): the new one is laid over the old and
 * runs across it, and once it has arrived (`settle`) what is under it goes.
 */
export const useLayers = (active: number) => {
  const [layers, setLayers] = useState<readonly Layer[]>([
    { i: active, key: 0, dir: 1 },
  ]);
  const top = layers[layers.length - 1];
  // Derived state, adjusted while rendering (React's documented pattern).
  if (top.i !== active) {
    setLayers([
      ...layers.slice(-3),
      { i: active, key: top.key + 1, dir: directionOf(top.i, active) },
    ]);
  }
  const settle = useCallback((key: number) => {
    setLayers((now) =>
      now[0].key < key ? now.filter((l) => l.key >= key) : now,
    );
  }, []);
  return { layers, settle };
};

/** Design units in one rem-like `--hero-unit` (the hero is drawn on 1440 × 900). */
export const UNIT = 16;

/**
 * An element's size in design px: its CSS size over `--hero-unit`, which a
 * child one unit wide (`probe`) measures.
 */
export const useDesignSize = (
  box: RefObject<HTMLElement | null>,
  probe: RefObject<HTMLElement | null>,
): { w: number; h: number } | null => {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const last = useRef("");
  useEffect(() => {
    const el = box.current;
    const one = probe.current;
    if (!el || !one) return;
    const read = (): void => {
      const unit =
        one.offsetWidth > 0 ? one.getBoundingClientRect().width / UNIT : 1;
      const next = { w: el.offsetWidth / unit, h: el.offsetHeight / unit };
      const id = `${next.w.toFixed(1)}/${next.h.toFixed(1)}`;
      if (id === last.current) return;
      last.current = id;
      setSize(next);
    };
    const ro = new ResizeObserver(read);
    ro.observe(el);
    ro.observe(one);
    return () => ro.disconnect();
  }, [box, probe]);
  return size;
};

/** The header tab: a tongue let down from the top edge, `h` long. */
export const tabPath = (w: number, h: number): string =>
  `M0 0C15 0 21 6 21 21V${h - 26}C21 ${h - 9} 29 ${h} 46 ${h}H${w - 46}C${w - 29} ${h} ${w - 21} ${h - 9} ${w - 21} ${h - 26}V21C${w - 21} 6 ${w - 15} 0 ${w} 0`;

/**
 * The left half of the screen's contour, from the bottom's middle round to the
 * top's. Its corners are shouldered, the way a can's neck meets its wall.
 */
export const framePath = (
  w: number,
  h: number,
  inset: number,
  a: number,
  b: number,
): string => {
  const x = inset;
  const y = inset;
  const q = h - inset;
  return `M${w / 2} ${q}H${x + a}C${x + a * 0.35} ${q} ${x + a * 0.42} ${q - b} ${x} ${q - b}V${y + b}C${x + a * 0.42} ${y + b} ${x + a * 0.35} ${y} ${x + a} ${y}H${w / 2}`;
};

/**
 * A key's face, `w` × `h` design px: its corners are shouldered like the
 * screen's contour (`bx` along, `by` down).
 */
export const keyBody = (w: number, h: number, bx = 22, by = 12): string =>
  `M0 ${by}C${bx * 0.42} ${by} ${bx * 0.35} 0 ${bx} 0H${w - bx}C${w - bx * 0.35} 0 ${w - bx * 0.42} ${by} ${w} ${by}V${h - by}C${w - bx * 0.42} ${h - by} ${w - bx * 0.35} ${h} ${w - bx} ${h}H${bx}C${bx * 0.35} ${h} ${bx * 0.42} ${h - by} 0 ${h - by}Z`;

/**
 * The button: its face (`body`, `face` high) stands `depth` proud of a
 * thin side of the same shape. `split` is where the price's cell begins.
 */
const [BW, BH] = [300, 51];
const DEPTH = 3;
export const BUTTON = {
  w: BW,
  h: BH + DEPTH,
  face: BH,
  depth: DEPTH,
  split: 212,
  body: keyBody(BW, BH),
} as const;

/** The order's key (iteration 18): the same, wider. */
export const ORDER_BUTTON = {
  ...BUTTON,
  w: 316,
  split: 224,
  body: keyBody(316, BH),
} as const;

/** The footer's key (2026-12-15): one word, no price cell (`split` = its width). */
export const FOOT_BUTTON = {
  ...BUTTON,
  w: 176,
  split: 176,
  body: keyBody(176, BH),
} as const;

