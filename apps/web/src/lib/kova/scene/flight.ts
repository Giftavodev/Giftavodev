// 📖 Docs: obsidian/frontend/can-scene.md → "The line-up"

import { FLAVOURS, ZERO_INDEX } from "@/data/kova";

import { CAN } from "./can-size";

/**
 * The line-up: the scroll from the Zero stage into the range, one move.
 *
 * The Zero can never leaves the middle of the screen. The smoke blows apart
 * round it (stage.ts), it leaps, turns and slams down on the floor while the
 * camera cranes down to a low angle. The others follow in mirrored pairs, the
 * inner pair first: each drops in from over the lens, tumbles past it into the
 * depth, swings up and slams down in its place. They end standing on the floor
 * in an arc, shoulder to shoulder.
 *
 * One scroll value `fp` (0–1) runs it: everything here is a pure function of
 * the scroll and the clock (results go into caller-owned objects), so it
 * reverses exactly when the page scrolls back up.
 */

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** A can's target in the flight (written in place). */
export interface FlightPose {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  scale: number;
  lit: number;
}

/** Where a can starts (the Zero section's pose, read live). */
export type FlightStart = FlightPose;

export interface FlightView {
  portrait: boolean;
  /** 1 on landscape, down to 0.42 on narrow portrait. */
  xScale: number;
  /** The floor's height (world). */
  floorY: number;
}

/**
 * The places, left to right, by flavour: the spectrum, so the colours run
 * teal → blue → purple → pink (the middle) → red → orange → gold. Eight cans
 * cannot mirror round one, so the eighth stands right behind the middle one.
 */
const LEFT_TO_RIGHT = [
  "link",
  "group",
  "keep",
  "zero",
  "note",
  "split",
  "monthly",
] as const;
/** The row as flavour indices, the front can first (it covers the ones beside it). */
export const FRONT_FIRST: readonly number[] = [3, 2, 4, 1, 5, 0, 6].map((k) =>
  FLAVOURS.findIndex((f) => f.id === LEFT_TO_RIGHT[k]),
);
const MIDDLE = (LEFT_TO_RIGHT.length - 1) / 2;
/** Flavour index → place: 0 the middle, −3…3 left to right, null the one behind. */
const PLACE: readonly (number | null)[] = FLAVOURS.map((f) => {
  const k = LEFT_TO_RIGHT.findIndex((id) => id === f.id);
  return k < 0 ? null : k - MIDDLE;
});

/**
 * The arc on the floor: the middle can in front, the rest falling back round a
 * circle of `radius`. `gap` is the space between neighbours, in can diameters
 * (1 = touching).
 */
const LAYOUT = {
  landscape: { z: 0.8, radius: 2.3, gap: 1.05, scale: 0.88 },
  portrait: { z: 0.8, radius: 1.1, gap: 1.05, scale: 0.69 },
} as const;
const layoutOf = (view: FlightView) => (view.portrait ? LAYOUT.portrait : LAYOUT.landscape);

/** The cans' turn from facing the eye (radians): as they stand, and picked. */
export const ROW_TURN = { rest: 0.34, picked: -0.06, sway: 0.04 } as const;

/** Every can stands by here; the hold begins. */
export const LOCKED = 0.72;

/** The middle can's leap: when (fp), how high, how many turns. */
const LEAP = { from: 0.03, land: 0.36, height: 0.55, turns: 2 } as const;

/**
 * A pair's drop. The pairs start `stagger` apart (fp) and fly for `dur`. Each
 * can comes from `above`, over the lens (`near`, by pair: how far in front of
 * its place; the camera is still on its way in for the first), falls past it by
 * `dive` of the flight, then swings up by `hop` and comes down hard. `wide` is
 * how far it swings out to its side on the way.
 */
const DROP = {
  first: 0.17,
  stagger: 0.095,
  dur: 0.34,
  above: 3.1,
  near: [6.4, 5.2, 4.8],
  dive: 0.36,
  hop: 1.15,
  wide: 0.85,
  widePortrait: 0.35,
  bank: 0.6,
} as const;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** How far the scene has turned from the Zero stage into the line-up (0–1). */
export const standing = (fp: number): number => smooth(0.03, 0.5, fp);

/** The middle can's centre (the camera aims exactly here). */
export const lineUpCentre = (view: FlightView, out: Vec3Like): void => {
  const lay = layoutOf(view);
  out.x = 0;
  out.y = view.floorY + (CAN.height / 2) * lay.scale;
  out.z = lay.z;
};

/** Can `i` standing in its place (written into `out`). */
export const lineUpPose = (
  i: number,
  view: FlightView,
  t: number,
  motionOff: boolean,
  out: FlightPose,
): void => {
  const lay = layoutOf(view);
  const place = PLACE[i];
  const pitch = CAN.radius * 2 * lay.scale * lay.gap;
  const step = 2 * Math.asin(pitch / (2 * lay.radius));
  lineUpCentre(view, out);
  const a = (place ?? 0) * step;
  out.x = Math.sin(a) * lay.radius;
  out.z = lay.z - (1 - Math.cos(a)) * lay.radius - (place === null ? pitch * 1.1 : 0);
  out.rx = 0;
  // All show the eye the same side of the print, and sway together: the lens
  // is close, so for that each is turned to it from its own place.
  const eye = lay.z + (view.portrait ? LINE_UP_CAMERA.distancePortrait : LINE_UP_CAMERA.distance);
  const sway = motionOff ? 0 : Math.sin(t * 0.5) * ROW_TURN.sway;
  out.ry = Math.atan2(-out.x, eye - out.z) + ROW_TURN.rest + sway;
  out.rz = 0;
  out.scale = lay.scale;
  out.lit = 1;
};

/**
 * Can `i`'s target at flight progress `fp`. `start` is the Zero can's live
 * pose on its stage; the others come from off-stage. Writes into `out`.
 */
export const flightPose = (
  i: number,
  fp: number,
  t: number,
  start: FlightStart,
  view: FlightView,
  motionOff: boolean,
  out: FlightPose,
): void => {
  lineUpPose(i, view, t, motionOff, out);
  if (i === ZERO_INDEX) {
    const v = (fp - LEAP.from) / (LEAP.land - LEAP.from);
    const k = smooth(0, 1, v);
    out.x = start.x + (out.x - start.x) * k;
    // Falls into the floor (no easing at the end): it lands, it doesn't settle.
    out.y =
      start.y + (out.y - start.y) * clamp01(v) ** 2 + LEAP.height * Math.sin(Math.PI * clamp01(v));
    out.z = start.z + (out.z - start.z) * k;
    out.rx = start.rx + (out.rx - start.rx) * k;
    // One way round all along: its idle sway is gone before the spin gets going.
    out.ry = start.ry * (1 - smooth(0, 0.35, v)) + (out.ry + Math.PI * 2 * LEAP.turns) * k;
    out.rz = start.rz + (out.rz - start.rz) * k;
    out.scale = start.scale + (out.scale - start.scale) * k;
    return;
  }
  const place = PLACE[i];
  if (place === null) {
    // The one behind grows there once the middle can stands in front of it.
    out.scale *= smooth(LEAP.land + 0.06, LEAP.land + 0.16, fp);
    return;
  }
  const ring = Math.abs(place);
  const side = Math.sign(place);
  const v = clamp01((fp - DROP.first - (ring - 1) * DROP.stagger) / DROP.dur);
  const left = 1 - v;
  const swing = Math.sin(Math.PI * v);
  out.x += side * (view.portrait ? DROP.widePortrait : DROP.wide) * (swing + left * 0.5);
  out.y +=
    DROP.above * clamp01(1 - v / DROP.dive) ** 2 +
    DROP.hop * Math.sin(Math.PI * clamp01((v - 0.16) / 0.84));
  out.z += DROP.near[ring - 1] * left ** 1.7;
  // Upright and facing front a moment before it lands.
  const roll = 1 - smooth(0, 0.9, v);
  out.rx += roll * Math.PI * 2;
  out.ry += side * roll * Math.PI * 2;
  out.rz -= side * DROP.bank * Math.sin(Math.PI * clamp01(v / 0.9));
  out.lit = smooth(0, 0.2, v);
};

/**
 * Leaving (`gone`, 0–1): the floor is a sheet, a table top with the cans on
 * it, and it tips over backwards: one rigid turn about the middle can's feet,
 * over `turn`. Its near edge rises from below the screen, passes the eye and
 * ends `cover` of a can's height up the cans; by then the sheet is seen from
 * underneath, and that is all black. The eye is low, so ten degrees
 * do all of this. `drift` is how fast the picture rises meanwhile (screens per
 * screen of scroll); `paper` is when the black has become the page's own.
 */
export const LEAN = { turn: 0.55, cover: 0.42, paper: 0.2, drift: 0.22 } as const;

export interface Sheet {
  /** Its near edge (z). */
  front: number;
  /** How far it tips in all (rad). */
  angle: number;
}

/**
 * The sheet for this screen: it reaches just past the bottom edge at rest
 * (the line-up's camera), so its near edge enters the frame with the first
 * degrees of the turn.
 */
export const sheetOf = (view: FlightView): Sheet => {
  const lay = layoutOf(view);
  const eye = LINE_UP_CAMERA.low;
  const dist = view.portrait ? LINE_UP_CAMERA.distancePortrait : LINE_UP_CAMERA.distance;
  const fov = view.portrait ? LINE_UP_CAMERA.fovPortrait : LINE_UP_CAMERA.fov;
  const can = CAN.height * lay.scale;
  const down = (fov * Math.PI) / 360 - Math.atan2(can / 2 - eye, dist);
  const reach = dist - eye / Math.tan(down);
  // Where the near edge must end up to hide `cover` of the can behind it.
  const end = eye + ((dist - reach) * (LEAN.cover * can - eye)) / dist;
  return {
    front: lay.z + reach,
    angle: Math.asin(Math.min(1, end / reach)),
  };
};

/** How much of the turn is done: off at once, settling slowly. */
export const tipped = (gone: number): number => 1 - (1 - clamp01(gone / LEAN.turn)) ** 1.6;

/**
 * How far the picture has risen (screens) after `s` screens of scroll: a slow
 * drift, then the page's own pace once the next block shows (at `shows`), so
 * the block follows it and never slides over it.
 */
export const leanRise = (s: number, shows: number): number => {
  const ease = 0.3;
  const t = s - shows;
  const run = t <= -ease ? 0 : t >= ease ? t : (t + ease) ** 2 / (4 * ease);
  return LEAN.drift * s + (1 - LEAN.drift) * run;
};

/** The camera's part in a section (targets; the scene springs them). */
export interface FlightCamera {
  /** Dolly along the view axis (world units, − = in). */
  dolly: number;
  /** Truck sideways (world units). */
  truck: number;
  /** Orbit round the look-at (rad). */
  orbit: number;
  /** Roll (rad). */
  roll: number;
  /** How much the look-at leans toward the hero (0–1). */
  lean: number;
  /** The camera rises (world units). */
  rise: number;
}

/**
 * Where the camera stands for the line-up: just over the floor, `low` above
 * it, aimed up at the middle can, so that can is dead centre. Near, through a
 * wide lens (`fov`, degrees): the perspective is what makes the way out read
 * as a turn (`LEAN`).
 */
export const LINE_UP_CAMERA = {
  low: 0.42,
  distance: 4.05,
  distancePortrait: 5.3,
  fov: 44,
  fovPortrait: 54,
} as const;

/** On top of that: a pull back as the pairs sweep in, then a slow push. */
export const flightCamera = (fp: number, view: FlightView, out: FlightCamera): void => {
  const p = view.portrait ? 0.6 : 1;
  const pull = Math.sin(Math.PI * clamp01((fp - 0.1) / (LOCKED - 0.1)));
  out.dolly = (0.4 * pull - 0.14 * smooth(LOCKED, 1, fp)) * p;
  out.truck = 0;
  out.orbit = 0;
  out.roll = 0;
  out.lean = 0;
  out.rise = 0;
};

/**
 * The world's colour on the way: the Zero stage's pink goes down into black,
 * and the hero's leaf green comes up out of it behind the lit cans. The two
 * never mix (pink into green is mud).
 */
const JOURNEY_IDS = ["zero", "wrap"] as const;
export const JOURNEY: readonly number[] = JOURNEY_IDS.map((id) =>
  Math.max(0, FLAVOURS.findIndex((f) => f.id === id)),
);
