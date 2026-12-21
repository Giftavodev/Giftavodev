// 📖 Docs: obsidian/frontend/preloaders.md → "The flat art"

import { FLAVOURS } from "@/data/kova";

/** The labels' flat colours (`blender/labels/flavours.json`), in the flavours' order. */
export const FIELD = [
  "#161416",
  "#ee3f12",
  "#35cfa4",
  "#8e1f78",
  "#f79a0c",
  "#2448ee",
  "#e2c348",
  "#ff4a8f",
] as const;
/** The yuzu's own inks. */
export const YUZU = {
  ink: "#211b19",
  rind: "#f2ee2e",
  pith: "#ffefd3",
  flesh: "#efc584",
  leaf: "#0b5a1e",
  vein: "#161416",
} as const;
/** The loader's slice: the label's ink and its flesh, and a chamber still empty. */
export const SLICE = { ink: YUZU.ink, flesh: YUZU.flesh, empty: "#523924", count: YUZU.pith } as const;
export const BLACK = "#000000";

const image = async (src: string): Promise<HTMLImageElement> => {
  const el = new Image();
  el.src = src;
  await el.decode();
  return el;
};

export const layer = (w: number, h: number): CanvasRenderingContext2D => {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2d canvas unavailable");
  ctx.imageSmoothingQuality = "high";
  return ctx;
};

/** The eight fruits in their rings, as bitmaps `size` pixels across. */
export const loadCuts = (size: number): Promise<HTMLCanvasElement[]> =>
  Promise.all(
    FLAVOURS.map(async ({ id }) => {
      const ctx = layer(size, size);
      ctx.drawImage(await image(`/assets/preloaders/cut-${id}.svg`), 0, 0, size, size);
      return ctx.canvas;
    }),
  );
/** The eight prints, as the cans wear them. */
export const loadPrints = (): Promise<HTMLImageElement[]> =>
  Promise.all(FLAVOURS.map(({ id }) => image(`/assets/labels/${id}.webp`)));
export const loadPicture = (key: string): Promise<HTMLImageElement> =>
  image(`/assets/preloaders/scene-${key}.webp`);

/** A spring a drawing steps by itself, frame by frame. */
export interface Coil {
  at: number;
  v: number;
}
export const coil = (at = 0): Coil => ({ at, v: 0 });
export const pull = (c: Coil, to: number, dt: number, tension = 210, friction = 20): number => {
  // Small steps, so a slow frame cannot throw it.
  const n = Math.max(1, Math.ceil(dt / 0.006));
  const d = dt / n;
  for (let i = 0; i < n; i += 1) {
    c.v += (tension * (to - c.at) - friction * c.v) * d;
    c.at += c.v * d;
  }
  return c.at;
};

export const ease = (t: number): number => {
  const v = Math.min(1, Math.max(0, t));
  return v * v * v * (v * (v * 6 - 15) + 10);
};
