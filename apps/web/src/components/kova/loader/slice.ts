// 📖 Docs: obsidian/frontend/preloaders.md → "Slice"

import { BLACK, coil, FIELD, pull, SLICE } from "./art";
import { say } from "./count";
import { CHAMBERS, HUB, slicePart, TURN } from "./cut";
import { loadFace, smooth } from "./kit";
import type { Play } from "./play";

const N = CHAMBERS;
/** How small the hero is when it first shows in the fruit's middle. */
const SMALL = 0.44;
/** The opening's spring, and how far it is when the name and the UI come in. */
export const PACE = { tension: 6.5, friction: 5.2 } as const;
export const HOME = 0.52;
/** How it stands as it starts: the still on the page has it so. */
export const LEANS = -TURN / 4;
/**
 * The lens's run, read off the opening's spring: a hard take-off, a short
 * rush, a long landing (user, 2026-12-17: the hand-off read as one steady
 * push). The spring is critically damped, quick off the mark and then a
 * long tail, so a plain ease of it spent 0.5 s at one speed. Its remainder
 * falls off evenly, so `-ln(1 - go)` is all but the spring's own clock; the
 * run is laid out over that (`from` → `to`, about 0.4 → 1.7 s): up to
 * `peak` of the way it speeds up (power `rise`), from there it slows
 * (power `land`), the two meeting at one speed. Measured on the hero's
 * size: 0.04 → 1.1 /s in 0.4 s, then down to 0.06 /s over 0.7 s.
 */
const LENS = { from: 0.1, to: 3.3, peak: 0.25, rise: 3, land: 6 } as const;
/** How far it has gone where the speeding up hands over to the slowing. */
const HANDOVER = (LENS.land * LENS.peak) / (LENS.rise * (1 - LENS.peak) + LENS.land * LENS.peak);
/** How far the lens has gone in: the fruit and the hero follow the same one. */
const dive = (go: number): number => {
  const clock = Math.min(
    1,
    Math.max(0, (-Math.log(Math.max(1e-6, 1 - go)) - LENS.from) / (LENS.to - LENS.from)),
  );
  return clock < LENS.peak
    ? HANDOVER * (clock / LENS.peak) ** LENS.rise
    : 1 - (1 - HANDOVER) * ((1 - clock) / (1 - LENS.peak)) ** LENS.land;
};
export const grow = (go: number): number => SMALL ** (1 - dive(go));

const radius = (w: number, h: number): number => Math.min(w * 0.23, h * 0.23);

/** The fruit's middle as an opening: a circle with a soft swell for each segment. */
const opening = (ctx: CanvasRenderingContext2D, r: number, swell: number): void => {
  ctx.beginPath();
  for (let i = 0; i <= 180; i += 1) {
    const a = (i / 180) * TURN;
    const q = r * (1 + Math.cos(a * N) * swell);
    ctx.lineTo(Math.cos(a) * q, Math.sin(a) * q);
  }
  ctx.closePath();
};

/**
 * A slice in two colours, the label's ink and its flesh. It fills up a segment
 * at a time round the count; at a hundred its middle opens on the hero, small,
 * and the lens goes straight in: the fruit leaves over the edges while the hero
 * grows to its size.
 */
export const prepareSlice = async (stands = false): Promise<Play> => {
  const family = await loadFace();
  const stamp = new Image();stamp.src="/Ornament.png";await stamp.decode().catch(()=>{});
  const segments = Array.from({ length: N }, (_, i) => slicePart(i));
  // On the page it already stands there, as a still.
  const body = coil(stands ? 1 : 0);
  const parts = segments.map(() => coil(0));
  const turn = coil(LEANS);
  const beat = coil(0);
  let on = 0;
  let held = 0;

  return ({ ctx, w, h, view, p, go, dt }) => {
    const R = radius(w, h);
    // A segment sets off a little early, to stand when its ten is said.
    if (on < Math.floor(p * N + 0.5)) {
      on += 1;
      beat.v += 1.1;
    }
    const size = pull(body, 1, dt, 150, 15) * (1 + pull(beat, 0, dt, 260, 16) * 0.5);
    // Every segment that lands knocks the wheel on.
    const spin = pull(turn, on * (TURN / N) * 0.35 + LEANS, dt, 70, 11) + dive(go) * 0.35;

    const reach = Math.hypot(w, h) / 2 / (R * HUB * 0.9);
    const zoom = Math.exp(dive(go) * Math.log(reach * 1.06)) * (1 - Math.sin(smooth(0, 0.3, go) * Math.PI) * 0.035);

    ctx.fillStyle = FIELD[0];
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.save();
    ctx.scale(zoom, zoom);
    ctx.save();
    ctx.scale(size * R, size * R);
    ctx.rotate(spin);
    ctx.fillStyle = SLICE.ink;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, TURN);
    ctx.fill();
    segments.forEach(({ path, angle }, i) => {
      const g = pull(parts[i], i < on ? 1 : 0, dt, 300, 25);
      ctx.fillStyle = SLICE.empty;
      if (g < 0.97) ctx.fill(path);
      if (g < 0.01) return;
      ctx.save();
      // It swells out of the middle of its chamber.
      const x = Math.cos(angle) * 0.6;
      const y = Math.sin(angle) * 0.6;
      ctx.translate(x, y);
      ctx.scale(g, g);
      ctx.translate(-x, -y);
      ctx.fillStyle = SLICE.flesh;
      ctx.fill(path);
      ctx.restore();
    });
    ctx.restore();
    ctx.restore();

    // One size from first to last: no beat and no lens reaches the count. It
    // is gone when the middle opens.
    const seen = smooth(0.7, 1, body.at) * (1 - smooth(0, 0.11, go));
    if (seen > 0.01) {
      ctx.globalAlpha = seen;
      if(stamp.naturalWidth)ctx.drawImage(stamp,-R*.215,-R*.445,R*.43,R*.55);
      ctx.save();ctx.translate(0,R*.30);say(ctx,family,p,R*.72,SLICE.count);ctx.restore();
      ctx.globalAlpha = 1;
    }
    ctx.scale(zoom, zoom);
    const open = smooth(0.1, 0.42, go);
    if (open > 0) {
      ctx.rotate(spin);
      opening(ctx, R * HUB * 0.97 * open, 0.028 * open);
      ctx.globalCompositeOperation = "destination-out";
      ctx.fill();
      ctx.restore();
      // The hero is smaller than the screen yet: past its edges it sinks into black.
      ctx.globalCompositeOperation = "destination-over";
      const { top, bottom, left, right } = view;
      const soft = (bottom - top) * 0.2 * (1 - dive(go));
      const edge = (x0: number, y0: number, x1: number, y1: number): void => {
        const fade = ctx.createLinearGradient(x0, y0, x1, y1);
        fade.addColorStop(0, BLACK);
        fade.addColorStop(1, "rgb(0 0 0 / 0)");
        ctx.fillStyle = fade;
        ctx.fillRect(0, 0, w, h);
      };
      if (soft > 0.5) {
        edge(0, top, 0, top + soft);
        edge(0, bottom, 0, bottom - soft);
        edge(left, 0, left + soft, 0);
        edge(right, 0, right - soft, 0);
      }
    } else ctx.restore();

    if (on >= N && p > 0.998 && Math.abs(parts[N - 1].at - 1) < 0.03) held += dt;
    return held > 0.12;
  };
};
