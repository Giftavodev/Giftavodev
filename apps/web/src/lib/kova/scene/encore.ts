// 📖 Docs: obsidian/frontend/can-scene.md → "Iteration 11: the return and the order"

import type { FlightCamera, FlightPose } from "./flight";

/**
 * The 3D return (iteration 11, ADR-0042; calmed in iteration 18): below the
 * campaign sections the cans come back, each standing on its own drum, and
 * the chosen one takes the big drum in the middle, under the order's name.
 *
 * One scroll value `rp` (0–1, `encoreProgress`) runs it:
 *
 * 1. **Out of the dark** (≈ 0.04–0.7): every can, on its drum, glides in
 *    from deep behind its place, a little higher and wider, and settles —
 *    the big drum first (in by `STOPPED`), the small ones one after
 *    another. Can and drum are one: the drum is drawn under the can where
 *    the can actually is (create-scene, `drumUnder`).
 * 2. The camera only breathes: a slight pull back and rise, home by `STOPPED`.
 *
 * A flavour swap (`swap` 0 → 1) trades two places: the new can glides on
 * its drum from its small place to the middle, a little toward the lens;
 * the old one glides back to the place it left.
 *
 * Pure and allocation-free: results go into caller-owned objects; a
 * function of the scroll and the clock, so it reverses exactly.
 */

export interface EncoreView {
  portrait: boolean;
  /** Width / height of the canvas. */
  aspect: number;
  /** Portrait: the free band between the name and the form (fractions of the height from the top). */
  bandTop?: number;
  bandBottom?: number;
  /** The floor's height (create-scene's `FLOOR_Y`). */
  floorY?: number;
}

/** `CAN.height`, copied: components import this file, and can.ts would bring three with it. */
const CAN_H = 1.315;

/** The order section's scroll after its entrance, in screens (280vh − one pinned screen). */
export const ORDER_SCROLL = 1.8;
/** The chosen can is in its slot by here: the panel slides in. */
export const STOPPED = 0.6;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const bump = (v: number, a: number, b: number): number =>
  Math.sin(Math.PI * clamp01((v - a) / (b - a)));

/** The return's progress from the section's entrance and its pinned scroll. */
export const encoreProgress = (enter: number, progress: number): number =>
  Math.min(1, (enter + progress * ORDER_SCROLL) / (1 + ORDER_SCROLL));

/**
 * The order set (iteration 18, Figma "KOVA Order 13"): eight drums, slot 0
 * the chosen can's, in the middle; the rest scattered round and behind it at
 * their own heights, depths and tilts, none alike. Seen through the order's
 * own lens (`orderCamera`). Per drum: x, height over the floor, z, tilt
 * (x, z), its can's scale. A drum's radius is half its can's scale.
 */
export const ORDER_SLOTS = 8;
type SlotRow = readonly [x: number, y: number, z: number, rx: number, rz: number, s: number];
const SIDE_WIDE: readonly SlotRow[] = [
  [-2.85, 1.2, -1.5, 0.1, 0.16, 0.8],
  [-1.7, -0.05, -2.0, -0.06, -0.12, 0.74],
  [-3.0, 2.75, -4.2, 0.12, 0.05, 0.66],
  [2.25, 2.0, -3.3, -0.1, -0.14, 0.7],
  [1.55, 0.3, -1.4, 0.07, 0.18, 0.76],
  [3.05, 2.15, -2.6, -0.12, -0.07, 0.76],
  [3.7, 0.75, -4.4, 0.06, 0.12, 0.66],
];
/** Portrait: the same scatter drawn in, stacked higher and lower round the band. */
const SIDE_TALL: readonly SlotRow[] = [
  [-1.25, 2.3, -2.2, 0.1, 0.16, 0.66],
  [-0.95, -0.1, -2.6, -0.06, -0.12, 0.6],
  [-1.55, 4.4, -5.4, 0.12, 0.05, 0.56],
  [1.2, 3.5, -4.0, -0.1, -0.14, 0.58],
  [0.95, 0.15, -2.0, 0.07, 0.18, 0.62],
  [1.45, 5.0, -3.4, -0.12, -0.07, 0.6],
  [1.65, 1.5, -5.4, 0.06, 0.12, 0.54],
];
/** Each small can turns its label a little its own way. */
const SIDE_TURN = [0.35, 0.1, 0.3, -0.05, 0.2, 0.0, 0.4] as const;
/** The big drum: height of its top over the floor, radius, its can's scale (wide). */
const MAIN = { y: 0.38, r: 0.62, s: 1.4 } as const;
/** `PLATE` (order-set.ts), copied: components import this file. */
const PLATE_H = 0.09;
const FLOOR_FALLBACK = -0.9107;

export interface OrderSlot {
  /** The drum's origin (the top of its wall), its tilt and turn, radius, its can's scale. */
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  r: number;
  s: number;
}

/** The order's lens: wide, from a little above (Figma "KOVA Order 13"). */
export interface OrderLens {
  eye: { x: number; y: number; z: number };
  at: { x: number; y: number; z: number };
  fov: number;
}

const WIDE_LENS = { eye: [0, 1.2, 7.6], at: [0, 0.52, -1.2], fov: 32 } as const;
const TALL_LENS = { eye: [0, 1.25, 10.6], at: [0, 0.75, -1.2], fov: 40 } as const;
const tan = (deg: number): number => Math.tan((deg * Math.PI) / 180);

/** The world height of the screen at the lens's aim (it frames the chosen can). */
const screenHeight = (lens: typeof WIDE_LENS | typeof TALL_LENS): number =>
  2 * Math.hypot(lens.eye[1] - lens.at[1], lens.eye[2] - lens.at[2]) * tan(lens.fov / 2);

/** Portrait: the chosen can, scaled to fill ~72 % of the free band (at most its wide size). */
const mainScale = (view: EncoreView): number => {
  if (!view.portrait) return MAIN.s;
  const band = (view.bandBottom ?? 0.75) - (view.bandTop ?? 0.25);
  return Math.min(MAIN.s, Math.max(0.7, (0.72 * band * screenHeight(TALL_LENS)) / CAN_H));
};

/** The chosen can's centre height (its drum stands under it whatever its scale). */
const mainCanY = (floorY: number): number =>
  floorY + MAIN.y + MAIN.r * PLATE_H + (CAN_H / 2) * MAIN.s + 0.003;

/**
 * Slot `k`'s drum at time `t` (a slow bob each its own, none under reduced
 * motion), into `out`.
 */
export const orderSlot = (
  view: EncoreView,
  k: number,
  t: number,
  motionOff: boolean,
  out: OrderSlot,
): OrderSlot => {
  const floorY = view.floorY ?? FLOOR_FALLBACK;
  const bob = motionOff ? 0 : Math.sin(t * 0.55 + k * 1.7) * (k === 0 ? 0.02 : 0.04);
  if (k === 0) {
    const s = mainScale(view);
    out.s = s;
    out.r = (MAIN.r * s) / MAIN.s;
    out.x = 0;
    out.z = 0;
    out.y = mainCanY(floorY) - (CAN_H / 2) * s - out.r * PLATE_H - 0.003 + bob;
    out.rx = 0;
    out.ry = 0;
    out.rz = 0;
    return out;
  }
  const [x, y, z, rx, rz, s] = (view.portrait ? SIDE_TALL : SIDE_WIDE)[k - 1];
  out.x = x;
  out.y = floorY + 0.3 + y + bob;
  out.z = z;
  out.rx = rx;
  out.ry = SIDE_TURN[k - 1];
  out.rz = rz;
  out.s = s;
  out.r = s * 0.5;
  return out;
};

/** The centre of the can standing on a drum (along the drum's own axis). */
export const canOnSlot = (d: OrderSlot, out: { x: number; y: number; z: number }): void => {
  const lift = d.r * PLATE_H + (CAN_H / 2) * d.s + 0.003;
  // The drum's up axis: Euler XYZ (rx, ry, rz) applied to +y.
  const sx = Math.sin(d.rx);
  const cx = Math.cos(d.rx);
  const sy = Math.sin(d.ry);
  const cy = Math.cos(d.ry);
  const sz = Math.sin(d.rz);
  const cz = Math.cos(d.rz);
  out.x = d.x - sz * cy * lift;
  out.y = d.y + (cz * cx - sz * sy * sx) * lift;
  out.z = d.z + (cz * sx + sz * sy * cx) * lift;
};

/** The order's lens (portrait: raised or lowered so the chosen can sits mid-band). */
export const orderCamera = (view: EncoreView, out: OrderLens): OrderLens => {
  const lens = view.portrait ? TALL_LENS : WIDE_LENS;
  let shift = 0;
  if (view.portrait) {
    const floorY = view.floorY ?? FLOOR_FALLBACK;
    const worldH = screenHeight(lens);
    const mid = ((view.bandTop ?? 0.25) + (view.bandBottom ?? 0.75)) / 2;
    // Where the can's middle is on screen now (from the top), and where it goes.
    const canY = mainCanY(floorY);
    const seen = 0.5 - (canY - lens.at[1]) / worldH;
    shift = (mid - seen) * worldH;
  }
  out.eye.x = lens.eye[0];
  out.eye.y = lens.eye[1] + shift;
  out.eye.z = lens.eye[2];
  out.at.x = lens.at[0];
  out.at.y = lens.at[1] + shift;
  out.at.z = lens.at[2];
  out.fov = lens.fov;
  return out;
};

const slotPose: OrderSlot = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, r: 1, s: 1 };
const fromPose: OrderSlot = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, r: 1, s: 1 };
const slot = { x: 0, y: 0, z: 0 };
const from = { x: 0, y: 0, z: 0 };

/**
 * How far the can on place `at` (0 the big drum) has come in at return
 * progress `rp` (0 → 1, eased both ends): the big one first, then the
 * small ones one after another. Its drum's lights follow it.
 */
export const orderArrive = (at: number, rp: number): number =>
  // (Late enough to be seen: the section is fully up at rp ≈ 0.36.)
  at === 0
    ? clamp01((rp - 0.34) / (STOPPED - 0.34))
    : clamp01((rp - 0.16 - (at - 1) * 0.03) / 0.26);

const ctrl = { x: 0, y: 0, z: 0 };
/** Quick away, a long glide into place. */
const easeOut = (v: number): number => 1 - (1 - clamp01(v)) ** 3;
/** Quadratic Bézier, one axis. */
const bez = (a: number, b: number, c: number, t: number): number =>
  (1 - t) * (1 - t) * a + 2 * (1 - t) * t * b + t * t * c;

/**
 * Can `i`'s target at return progress `rp`. `chosen` stands on the big
 * drum; the others on the small ones, can `i` on place `at` (the scene
 * keeps who stands where: a swap trades two places). `prev` is the can
 * the chosen one replaced (or −1), `prevAt` the place it took (the one the
 * chosen can came from) and `swap` (0 → 1) the swap's progress.
 */
export const encorePose = (
  i: number,
  rp: number,
  t: number,
  chosen: number,
  prev: number,
  prevAt: number,
  swap: number,
  view: EncoreView,
  motionOff: boolean,
  at: number,
  out: FlightPose,
): void => {
  const p = motionOff ? 1 : rp;
  const place = i === chosen ? 0 : Math.max(1, at);
  orderSlot(view, place, t, motionOff, slotPose);
  canOnSlot(slotPose, slot);
  const sway = motionOff ? 0 : Math.sin(t * 0.42) * 0.16;
  const restRy = place === 0 ? -0.22 + sway : slotPose.ry;

  // A swap: the two glide between their places, the new one a little
  // toward the lens, the old one a little back.
  const sw = swapEase(swap);
  const trading = sw < 1 && prev >= 0 && (i === chosen || i === prev);
  if (trading) {
    const other = i === chosen ? Math.max(1, prevAt) : 0;
    orderSlot(view, other, t, motionOff, fromPose);
    canOnSlot(fromPose, from);
    const arc = Math.sin(Math.PI * sw);
    // (Apart in depth, so the two drums pass each other, not through.)
    const lift = i === chosen ? 0.3 : -0.1;
    const depth = i === chosen ? 1.1 : -1;
    out.x = from.x + (slot.x - from.x) * sw;
    out.y = from.y + (slot.y - from.y) * sw + arc * lift;
    out.z = from.z + (slot.z - from.z) * sw + arc * depth;
    const fromRy = other === 0 ? -0.22 + sway : fromPose.ry;
    out.rx = fromPose.rx + (slotPose.rx - fromPose.rx) * sw;
    out.ry = fromRy + (restRy - fromRy) * sw;
    out.rz = fromPose.rz + (slotPose.rz - fromPose.rz) * sw;
    out.scale = fromPose.s + (slotPose.s - fromPose.s) * sw;
    out.lit = place === 0 ? 0.3 + 0.7 * sw : 1 - 0.7 * sw;
    return;
  }

  // Flying in, can and drum as one, on a curve from high off its own side
  // and behind, swinging toward the lens before it settles; banked into
  // the turn and spinning about its axis. The big one last, straight down
  // from above with a whole turn, as the beam comes on.
  const u = orderArrive(place, p);
  const e = easeOut(u);
  const left = 1 - e;
  if (place === 0) {
    from.x = slot.x;
    from.y = slot.y + 4.2;
    from.z = slot.z - 1;
    ctrl.x = slot.x;
    ctrl.y = slot.y + 0.9;
    ctrl.z = slot.z + 0.9;
  } else {
    const dir = slot.x < 0 ? -1 : 1;
    const wide = view.portrait ? 2.2 : 4.4;
    from.x = slot.x + dir * wide;
    from.y = slot.y + 2.4;
    from.z = slot.z - 2.5;
    ctrl.x = slot.x + dir * wide * 0.3;
    ctrl.y = slot.y + 2;
    ctrl.z = slot.z + 1.4;
  }
  out.x = bez(from.x, ctrl.x, slot.x, e);
  out.y = bez(from.y, ctrl.y, slot.y, e);
  out.z = bez(from.z, ctrl.z, slot.z, e);
  const dir = place === 0 ? -1 : slot.x < 0 ? -1 : 1;
  out.rx = slotPose.rx * e + 0.35 * left * left;
  out.ry = restRy + dir * Math.PI * (place === 0 ? 2 : 1.5) * left;
  out.rz = slotPose.rz * e + (place === 0 ? 0 : dir * 0.6 * left * left);
  out.scale = slotPose.s;
  out.lit = (place === 0 ? 1 : 0.3) * (0.2 + 0.8 * e);
};

/** The swap's progress, eased in and out (calm, no overshoot). */
const swapEase = (v: number): number => smooth(0, 1, v);

/**
 * The drum under a can whose centre is `pos`, its axis `up` (unit),
 * scale `s`; `main` 0 → 1 from a small drum's proportions to the big
 * one's. Writes the drum's centre (plate top minus the plate) into `out`
 * and returns its radius.
 */
export const drumUnder = (
  pos: { x: number; y: number; z: number },
  up: { x: number; y: number; z: number },
  s: number,
  main: number,
  out: { x: number; y: number; z: number },
): number => {
  const r = s * (0.5 + (MAIN.r / MAIN.s - 0.5) * main);
  const lift = r * PLATE_H + (CAN_H / 2) * s + 0.003;
  out.x = pos.x - up.x * lift;
  out.y = pos.y - up.y * lift;
  out.z = pos.z - up.z * lift;
  return r;
};

/** The camera's part in the return (targets; the scene springs them). */
export const encoreCamera = (rp: number, view: EncoreView, out: FlightCamera): void => {
  const p = view.portrait ? 0.6 : 1;
  // Only a breath: a little back and up while they come, home as the can stops.
  out.dolly = 0.35 * bump(rp, 0, STOPPED + 0.06) * p;
  out.truck = 0;
  out.orbit = 0;
  out.roll = 0;
  out.lean = 0;
  out.rise = 0.12 * bump(rp, 0.04, STOPPED) * p;
};
