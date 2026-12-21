// 📖 Docs: obsidian/frontend/can-scene.md

import * as THREE from "three";
import { pixelRatio } from "@/lib/scene/pixel-budget";

import { copy, FEATURES, FLAVOURS, INGREDIENTS, ZERO_INDEX } from "@/data/kova";
import { subscribeToTicker } from "@/lib/animation/ticker";
import { readTier } from "@/lib/kova/device";
import { stepTo } from "@/lib/kova/nav";
import {
  aimRow,
  flightAt,
  leaningAt,
  pickInRow,
  rowMarks,
  rowStands,
  ROW_REST,
  uiFlavour,
} from "@/lib/kova/line-up";
import {
  HERO_LEFT,
  useKova,
  type KovaMode,
  type KovaSection,
} from "@/lib/kova/store";
import {
  createDrawGate,
  createFrameClock,
  perFrame,
} from "@/lib/scene/per-frame";

import {
  buildCanMaterial,
  CAN,
  loadCanGeometry,
  type CanUniforms,
} from "./can";
import { createBody, placeBody } from "./collide";
import { buildLabel, FEATURE_AT, labelUrl, loadImage } from "./label";
import { buildBeam, buildFizz, buildMist, buildShafts } from "./atmosphere";
import { createBurst, type BurstFrame } from "./burst";
import { APERTURE_PX, createDofPass, DEAD_ZONE } from "./dof";
import { loadIngredients } from "./ingredient-assets";
import { buildLamps } from "./lamps";
import { createFloorReflection, REFLECT_LAYER } from "./reflect";
import { createScenePointer } from "./pointer";
import { createPost, type SceneStats } from "./post";
import { Spring, SPRINGS, type SpringConfig } from "./spring";
import { buildCyc, buildStrip, buildUnderside, MAX_CASTERS } from "./stage";
import {
  buildRig,
  buildSoftbox,
  CAN_HALF,
  EMITTER_SCALE,
  PEDESTAL_DEPTH,
  RIG_BODIES,
} from "./studio";
import { buildSwitches } from "./switches";
import { buildFloorType } from "./floor-type";
import { buildTitle, buildTitleAtlas } from "./title";
import { createVelocityPass } from "./velocity";
import { CanWarp } from "./warp";
import {
  buildFrontSmoke,
  buildZeroLeaves,
  buildZeroType,
  zeroCan,
} from "./zero-set";
import {
  flightCamera,
  flightPose,
  FRONT_FIRST,
  JOURNEY,
  LEAN,
  LINE_UP_CAMERA,
  lineUpCentre,
  lineUpPose,
  LOCKED,
  ROW_TURN,
  sheetOf,
  standing,
  tipped,
  type FlightCamera,
  type FlightPose,
} from "./flight";
import { createSmokeField } from "./smoke-field";
import {
  drumUnder,
  encoreCamera,
  encorePose,
  encoreProgress,
  orderArrive,
  orderCamera,
  STOPPED,
  type OrderLens,
} from "./encore";
import { buildOrderSet, type OrderDrum } from "./order-set";

/**
 * The KOVA scene: eight cans, the levitation rig, the backdrop
 * (studio sweep, flood, smoke) and the giant Zero type. The camera never
 * moves; every object chases a target pose through its own springs
 * (`spring.ts`), and the poses come from the store: the carousel ring, the
 * product room (with the feature tour), the Zero section and the range row.
 *
 * Choreography:
 * - **Select** (two overlapping phases): the flood and the neighbours'
 *   exit start at once; the hero can's grow + tilt starts 0.22 s later.
 *   The camera pushes in softly (a spring with a hint of overshoot) and
 *   fast cans blur along their own velocity (`velocity.ts`).
 * - **Step:** the new can lands and a bar of light sweeps across it.
 * - **Back** (staggered return): the hero can settles first, then the
 *   neighbours return in pairs from the inside out, 0.1 s apart, then the
 *   pedestal and the emitter; the camera eases back out, and the light
 *   sweeps back down the can as it lands over the pedestal.
 *
 * The pointer (`pointer.ts`; an idle drift on touch) turns the active can
 * toward it, nudges the camera (parallax), rotates the studio environment so
 * the key highlights roll across the metal and the print, and makes the
 * neighbours lean and lift faintly.
 *
 * Lifted from Kestrel Park: the build-step loop, the device tiers, the
 * frame clock + desktop draw gate, the post chain and the context-loss
 * contract (the caller wraps this in `keepSceneAlive` + `watchContext`).
 */

export interface KovaSceneOptions {
  /** Reduced motion: no idle spin or bob, springs snap. */
  motionOff: boolean;
  /** Rebuild after a lost context — no intro. */
  settled: boolean;
  onProgress?(progress: number): void;
}

export interface KovaScene {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext | WebGLRenderingContext;
  frames(): number;
  isBroken(): boolean;
  dispose(): void;
}

/** What a can (or the rig) is currently following, and since when. */
interface Follow {
  mode: KovaMode;
  pending: KovaMode;
  switchAt: number;
}

/** A light sweep queued or running on one can. */
interface Sweep {
  spring: Spring;
  dir: 1 | -1;
  /** Start time (s, scene clock) of a queued sweep; -1 = none queued. */
  at: number;
}

interface CanObj {
  index: number;
  mesh: THREE.Mesh;
  uniforms: CanUniforms;
  warp: CanWarp;
  /** In the line-up's wings (or its place), not the carousel's: see `changeWings`. */
  staged: boolean;
  /** It is in the air over its place in the line-up: the next touch is a landing. */
  aloft: boolean;
  /** The last yaw the line-up's scroll asked for (null: not driven by it). */
  wound: number | null;
  /** Cuts the can along its axis for a hand-over (`HAND`); far away otherwise. */
  cut: THREE.Plane;
  label: THREE.Texture;
  /** The decoded print behind `label`, closed with the scene. */
  print: ImageBitmap | null;
  follow: Follow;
  sweep: Sweep;
  s: {
    x: Spring;
    y: Spring;
    z: Spring;
    rx: Spring;
    ry: Spring;
    rz: Spring;
    scale: Spring;
    lit: Spring;
  };
}

/** Pose targets for one can. */
interface Pose {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  scale: number;
  lit: number;
  cfg: SpringConfig;
  /** `ry` counts whole turns, so it is followed as it is, never the short way round. */
  wind?: boolean;
}

const N = FLAVOURS.length;
const WHITE = new THREE.Color(1, 1, 1);
const BLACK = new THREE.Color(0, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
const RIM_COOL = new THREE.Color(0xdfe8ff);

/**
 * The rig's real lights (candela, physical falloff) and the cove strip's
 * emissive power. The emitter is the one that reads on the hero can's lid
 * and shoulder; the strip clears the bloom threshold (1.25) on purpose.
 */
export const LIGHTS = {
  emitter: 0.1,
  ring: 0.03,
  strip: 2.2,
  /** The cinematic plot on the cans (directional, lux-ish). */
  key: 0.45,
  rim: 1.6,
  kicker: 0.2,
  /** Flavour bounce from the floor (hemisphere ground colour × this). */
  bounce: 0.22,
} as const;

/**
 * Where the ingredient pieces may rest on screen (NDC: left, right, bottom,
 * top), measured off the shots: clear of the header and the hero name; in
 * the room (landscape) the ring round the can, short of the type at both
 * sides. Pieces in flight meet a soft wall at `*Wall` (top).
 */
const REST = {
  desktopHero: [-0.95, 0.95, -0.6, 0.64],
  desktopRoom: [-0.58, 0.58, -0.86, 0.66],
  mobileHero: [-0.92, 0.92, -0.48, 0.58],
  mobileRoom: [-0.9, 0.9, -0.3, 0.46],
  desktopWall: 0.7,
  mobileWall: 0.6,
} as const;

/**
 * The opened can: how it leans, where it stands, and how far under it the
 * camera aims (`rise`): it keeps the middle of the screen across, and stands a
 * little above it, clear of the copy and the dock.
 */
const ROOM = {
  lean: -0.44,
  at: [0, 0.25, 1.1],
  portraitAt: [0, 0.48, 0.6],
  rise: 0.2,
  /** Its title: the air beside the can, and how far behind the can's axis it stands. */
  air: 0.08,
  airPortrait: 0.12,
  /** (The small words stand lower, where the leaning can is wider.) */
  aside: 0.1,
  behind: 0.5,
} as const;
/** The tour's one number: the light and the title read it. */
const TOUR_STEP: SpringConfig = { stiffness: 46, damping: 12.8 };
/**
 * The tour's dusk: the room goes black but a halo round the can, and one light
 * stands on the block of the label the stop is about. `ember`: what the halo
 * keeps while that light is out, `sink`: how far it comes down to stand behind
 * the can.
 */
const DUSK = { ember: 0.35, sink: 0.7 } as const;
/**
 * One step of the tour. From block to block the light slides down the label.
 * From the front (-1, the lit room) the room goes dark first, the can shows its
 * back and the light opens; back to the front the same the other way round.
 */
class Dusk {
  dusk = 0;
  aim = FEATURE_AT[0];
  open = 0;
  ember = 1;
  private start = -1;
  private to = -1;
  private from = { dusk: 0, aim: this.aim, open: 0, ember: 1 };

  update(stop: number, to: number): void {
    if (to !== this.to) {
      // (Also in mid-step: it goes on from the light as it stands.)
      this.start = stop;
      this.to = to;
      this.from = {
        dusk: this.dusk,
        aim: this.aim,
        open: this.open,
        ember: this.ember,
      };
    }
    const { lerp, smoothstep } = THREE.MathUtils;
    const { from } = this;
    const way = to - this.start;
    const p = Math.abs(way) < 0.001 ? 1 : (stop - this.start) / way;
    const first = smoothstep(p, 0, 0.45);
    const last = smoothstep(p, 0.4, 0.97);
    if (to < 0) {
      this.open = lerp(from.open, 0, first);
      this.dusk = lerp(from.dusk, 0, last);
      this.ember = lerp(lerp(from.ember, DUSK.ember, first), 1, last);
      return;
    }
    const block = FEATURE_AT[Math.min(to, FEATURE_AT.length - 1)];
    // Nothing is lit yet: the light opens where it is needed.
    this.aim = lerp(
      from.open < 0.05 ? block : from.aim,
      block,
      smoothstep(p, 0, 0.95),
    );
    this.dusk = lerp(from.dusk, 1, first);
    this.open = lerp(from.open, 1, last);
    this.ember = lerp(
      lerp(from.ember, from.open < 0.05 ? DUSK.ember : 1, first),
      1,
      last,
    );
  }
}

/**
 * The hero's framing (ADR-0052): a longer lens from below, so the can towers
 * over the rig and its name can stand behind it.
 *
 * `stack` is the framing for narrow screens, where the line and the button
 * stand under the rig: `floor` is the share of the screen under the pedestal,
 * `tall` / `wide` the least world height / width the frame holds.
 */
const HERO = {
  fov: 33,
  pos: [0, -0.62, 4.6],
  at: [0, 0.14, 0],
  stack: { floor: 0.25, tall: 3.4, wide: 1.95, low: 0.76 },
} as const;
/**
 * The first can a side, upright enough to read, both leaning the same way. A step rolls each can one whole turn on its way.
 */
const SIDE = {
  x: 1.5,
  y: [0.3, 0.2],
  z: -0.5,
  scale: 0.86,
  lean: [0.24, 0.2],
  yaw: 0.3,
  pitch: 0.06,
  sway: 0.035,
  lit: 0.34,
} as const;
/**
 * Behind the first pair the row goes on into the dark, two more a side, out of
 * line with each other: `x` and `z` from the pair before, `y` and `lean` per
 * side (left, right), `pitch` away from the lens on the left, to it on the right.
 */
const DEEP = [
  {
    x: 1.34,
    z: -1.4,
    y: [0.66, -0.02],
    lean: [-0.2, 0.46],
    pitch: 0.24,
    lit: 0.36,
  },
  {
    x: 1.7,
    z: -1.6,
    y: [-0.05, 0.85],
    lean: [0.5, -0.16],
    pitch: 0.34,
    lit: 0.32,
  },
] as const;
/**
 * Leaving the hero (`heroExit`, 0–1 with the scroll): the stage is taken down
 * under the last can while the camera goes to the next screen's place. `wide`:
 * how far the row opens; `sink` / `rise`: the pedestal and the emitter.
 */
const EXIT = { wide: 2.4, sink: 0.42, rise: 0.3 } as const;
/**
 * The hand-over (user, 2026-12-17): the scroll went on from a flavour that
 * has no stop of its own (`nav.ts`), and the pink block is next, so the can
 * on stage becomes Zero where it stands. Zero takes its place and its motion
 * and the two turn once together, each cut along the axis: the half that
 * faced the lens is the old can's, the half behind it Zero's. Half a turn
 * on, Zero is all there is to see, and the old can is let go off-stage.
 * The label never cross-fades (two saturated hues meet in mud): the new one
 * comes round with the can.
 *
 * The ring stands differently round Zero than round that flavour, so first
 * the others leave by their sides (past `clear` of `heroExit`), and Zero
 * takes over once none of them can be seen; they come back round Zero when
 * the page is back at the stop.
 */
const HAND = {
  spring: { stiffness: 46, damping: 12.5 },
  sweep: 0.04,
  /** Zero throws its ingredients as its half comes round (s after the hand-over). */
  burst: 0.18,
  clear: 0.12,
} as const;
/** A cut plane that cuts nothing (its constant: the whole scene is inside). */
const UNCUT = 1e4;
/** How far from the eye the line-up's bubbles are sharp. */
const ROW_FIZZ_FOCUS = 6.4;
/** The can under the pointer in the line-up: how far it rises, and how it hangs there (world units). */
const ROW_HOVER = {
  rise: 0.13,
  bob: 0.012,
  spring: { stiffness: 120, damping: 18 },
} as const;
/** The words over the lids keep this far from the screen's sides (px, half a word and some air). */
const ROW_WORD = 46;
/** How much of the lens's blur the flying pieces get in the hero. */
const PIECES_BLUR = 0.12;
/** And the leaves before the lens on the Zero screen, which are there to be soft. */
const LEAVES_BLUR = 0.26;
/** The title's plane: behind the hero can, before its neighbours; centred on the can's print. */
const TITLE = {
  y: 0.08,
  z: -0.12,
  gap: 0.458,
  /** Seconds from the loader's release to the letters coming round. */
  delay: 0.35,
} as const;
/** The letters turn a little behind the cans that push them round. */
const TITLE_STEP: SpringConfig = { stiffness: 62, damping: 12.6 };
const TITLE_AWAY: SpringConfig = { stiffness: 74, damping: 16 };
const TITLE_OUT: SpringConfig = { stiffness: 260, damping: 30 };
/** The Zero type comes together by itself once its scroll has begun. */
const ASSEMBLE: SpringConfig = { stiffness: 14, damping: 7.4 };
/** The hero's step: the cans cross the title in about half a second. */
const HERO_STEP: SpringConfig = { stiffness: 120, damping: 18.5 };

/** Wrap an offset into [-N/2, N/2). */
const wrapOffset = (o: number): number => {
  const h = N / 2;
  return ((((o + h) % N) + N) % N) - h;
};

/**
 * sRGB hex → the world's wash colour (iteration 9): saturation pushed,
 * lightness evened out, then scaled so its strongest channel sits at
 * `WASH.peak` (linear) with the luminance capped at `WASH.lum`. Scaling to
 * one *luminance* instead (first try) turned lotus blue electric — blue
 * carries 7 % of luminance, so it needed a channel at 1.6 — and made the
 * stage read as a gradient fill. By the strongest channel, blue is a deep
 * navy and lime a rich green: a lit colour, never neon, and the overlay
 * type keeps its contrast.
 */
const WASH = { peak: 0.2, lum: 0.085 } as const;
/** Coloured light is at least this saturated: a pale gold's shadow is khaki. */
const LIGHT_SAT = 0.66;
const washColour = (hex: string): THREE.Color => {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(0.88, Math.max(LIGHT_SAT, hsl.s)), 0.46);
  c.multiplyScalar(WASH.peak / Math.max(c.r, c.g, c.b, 1e-3));
  const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  if (lum > WASH.lum) c.multiplyScalar(WASH.lum / lum);
  return c;
};

/** A lamp's own light: the flavour's accent, saturated (a pale one burns white). */
const lampColour = (hex: string): THREE.Color => {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, 1, 0.5);
  return c.multiplyScalar(1 / Math.max(c.r, c.g, c.b, 1e-3));
};

/** sRGB hex → linear colour, its luminance capped so the flood never clips to white. */
const floodColour = (hex: string): THREE.Color => {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(0.88, Math.max(LIGHT_SAT, hsl.s)), hsl.l);
  const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  const cap = 0.36;
  if (lum > cap) c.multiplyScalar(cap / lum);
  return c;
};

/**
 * A light on its way to another colour passes through grey (red to mint is
 * khaki halfway). Take the grey out, all that the target does not have
 * itself: the light dips toward black and comes up in the new colour.
 */
const keepPure = (c: THREE.Color, target: THREE.Color): void => {
  const grey = Math.min(c.r, c.g, c.b) - Math.min(target.r, target.g, target.b);
  if (grey > 0) c.setRGB(c.r - grey, c.g - grey, c.b - grey);
};

/**
 * The Zero smoke in its flavour's colour: lit, a trace of white scattered in so
 * it reads as smoke and not as paint; in shadow, the same hue, near black.
 */
const SMOKE = { scatter: 0.02, lit: 1.2, ash: 0.02 } as const;

export const createKovaScene = async (
  container: HTMLElement,
  options: KovaSceneOptions,
): Promise<KovaScene> => {
  const step = (progress: number) =>
    new Promise<void>((resolve) => {
      options.onProgress?.(progress);
      requestAnimationFrame(() => resolve());
    });
  // A bare yield between heavy synchronous steps under the loader, so each
  // is its own task (iteration 15: the texture uploads and warm-ups ran as
  // 60–125 ms tasks at 4× CPU, the phone's Total Blocking Time).
  const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  /**
   * Each program's first use (link check, uniform and attribute lookup) ran
   * inside the first composer render: ~55 ms of one task at 4× CPU
   * (iteration 16, `yarn qa:profile`). Touch them a few per task first.
   */
  let primed = 0;
  const primePrograms = async (): Promise<void> => {
    const list = renderer.info.programs ?? [];
    for (let k = primed; k < list.length; k += 1) {
      list[k].getUniforms();
      list[k].getAttributes();
      if (k % 4 === 3) await breathe();
    }
    primed = list.length;
    await breathe();
  };
  const buildStart = performance.now();
  const budget = readTier();
  // The can and its labels download while the renderer and the environment
  // are built.
  const canLoad = loadCanGeometry(budget.tier);
  // Awaited further down: a failure before that must not go unhandled.
  canLoad.catch(() => undefined);
  const labelLoad = Promise.all(
    FLAVOURS.map((f) => loadImage(labelUrl(f.id, budget.labelSize))),
  );
  const smokeLoad = loadImage(
    budget.labelSize <= 1024
      ? "/assets/zero/smoke-1k.webp"
      : "/assets/zero/smoke.webp",
  );
  await step(0.2);

  /* Renderer + composer. */
  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    powerPreference: "high-performance",
    alpha: false,
    stencil: false,
  });
  renderer.toneMapping = THREE.NoToneMapping;
  // The pedestal is clipped at the floor (it sinks into it like a lift).
  renderer.localClippingEnabled = true;
  renderer.setClearColor(0x000000, 1);
  const canvas = renderer.domElement;
  canvas.className = "block size-full select-none outline-none";
  canvas.style.touchAction = "pan-y";
  canvas.setAttribute("aria-hidden", "true");
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 60);
  await breathe();
  const envTarget = await buildSoftbox(renderer);
  scene.environment = envTarget.texture;
  await step(0.32);

  /* Cans. */
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const geometry = await canLoad;
  const prints = await labelLoad;
  const cans: CanObj[] = [];
  for (let i = 0; i < N; i += 1) {
    const f = FLAVOURS[i];
    const print = prints[i];
    const { texture: label, field } = buildLabel(print, f.color, maxAniso);
    const { material, uniforms } = buildCanMaterial(label, f.color, field);
    // Every can has the plane from the start: adding one later would compile
    // a new program in the middle of the move.
    const cut = new THREE.Plane(new THREE.Vector3(0, 1, 0), UNCUT);
    material.clippingPlanes = [cut];
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.index = i;
    scene.add(mesh);
    const mk = (v: number, cfg: SpringConfig = SPRINGS.step) =>
      new Spring(v, cfg);
    cans.push({
      index: i,
      mesh,
      uniforms,
      warp: new CanWarp(uniforms),
      staged: false,
      aloft: false,
      wound: null,
      cut,
      label,
      print,
      follow: { mode: "carousel", pending: "carousel", switchAt: 0 },
      sweep: { spring: new Spring(1, SPRINGS.sweep), dir: 1, at: -1 },
      s: {
        x: mk(0),
        y: mk(0),
        z: mk(0),
        rx: mk(0),
        ry: mk(0),
        rz: mk(0),
        scale: mk(0),
        lit: mk(0, SPRINGS.fade),
      },
    });
    // One can per task (iteration 15).
    await step(0.32 + (0.36 * (i + 1)) / N);
  }
  await step(0.7);

  /* Rig, stage (cyc + cove strip), lights, giant type. */
  /** The hero can's height; the rig sits around it. */
  const HERO_Y = 0.22;
  const EMITTER_Y = HERO_Y + CAN_HALF + 0.2;
  /** Seconds from the loader's release to the first ingredient burst. */
  const FIRST_BURST_DELAY = 0.35;
  /**
   * The first burst is the big one (user, 2026-12-17: at a step's power it
   * was over inside the lens's run and hardly seen): thrown half as hard
   * again, so the pieces reach the frame's edges, and the whole of it in
   * slow time, the pieces and the pressure wave alike (`pace`: three times
   * as long as the same burst with a real-time start; user, 2026-12-17, a
   * long, even wave). (Harder still, 1.7, and they left the frame: an empty
   * second. A second, softer wave was tried and dropped: one wave.)
   */
  const FIRST_BURST = { power: 1.5, pace: 0.28 } as const;
  /** The line-up's floor tips about this (the screen's horizontal). */
  const TIP_AXIS = new THREE.Vector3(1, 0, 0);
  /** How far under the words block's top edge the sheet's near edge sits (screens). */
  const GLUE_UNDER = 0.1;
  /** The camera's springs hand over to the scroll over these last screens before the words block shows. */
  const CAM_SETTLE = 0.6;
  /** The least the edge may be under it (or under the screen's bottom edge). */
  const GLUE_MIN = 0.012;
  /** The stretch of the block's way in over which that margin comes into force (screens). */
  const GLUE_EASE = 0.06;

  const PEDESTAL_HOME = HERO_Y - CAN_HALF - 0.13;
  /** The pedestal stands on the floor. */
  const FLOOR_Y = PEDESTAL_HOME - PEDESTAL_DEPTH;
  const rig = buildRig(budget.rigSegments, FLOOR_Y);
  scene.add(rig.pedestal, rig.emitter);
  // The pagination: a lamp per flavour in the pedestal's front flutes.
  const lamps = buildLamps(
    FLAVOURS.map((f) => lampColour(f.accent)),
    FLOOR_Y,
  );
  rig.pedestal.add(lamps.mesh);
  let lampHover = -1;
  const cyc = buildCyc(FLOOR_Y);
  scene.add(cyc.mesh);
  const strip = buildStrip(FLOOR_Y);
  scene.add(strip.mesh);
  const underside = buildUnderside(FLOOR_Y);
  scene.add(underside.mesh);
  scene.add(rig.reflection);
  // Desktop: a true planar reflection of the hero can and the pedestal
  // (reflect.ts) replaces the pedestal's mirrored copy.
  const reflection = budget.reflection ? createFloorReflection(FLOOR_Y) : null;
  if (reflection) {
    rig.pedestal.traverse((o) => o.layers.enable(REFLECT_LAYER));
    cyc.uniforms.uRefl.value = reflection.texture;
    cyc.uniforms.uReflMatrix.value = reflection.matrix;
  }
  const burst = createBurst(
    budget.tier,
    options.motionOff,
    budget.dof === "cheap",
  );
  scene.add(burst.group);
  const zeroLeaves = buildZeroLeaves();
  scene.add(zeroLeaves.mesh);
  // The pieces load beside the build; without them the burst just stays empty.
  let disposed = false;
  let ingredientsIn: readonly string[] = [];
  void loadIngredients(budget.tier)
    .then((pack) => {
      if (disposed) {
        pack.atlas.dispose();
        pack.geometries.forEach((g) => g.dispose());
        return;
      }
      // Uploaded as it lands, never on the frame a burst fires.
      renderer.initTexture(pack.atlas);
      burst.setPack(pack);
      zeroLeaves.setPack(pack);
      ingredientsIn = Array.from(pack.geometries.keys());
    })
    .catch(() => undefined);
  const shafts = buildShafts(FLOOR_Y);
  const beam = buildBeam();
  const mist = buildMist(FLOOR_Y);
  const fizz =
    budget.tier === "desktop"
      ? buildFizz(170, 7, FLOOR_Y)
      : buildFizz(80, 3, FLOOR_Y);
  scene.add(shafts.mesh, beam.mesh, mist.mesh, fizz.mesh);
  // The rig's rings are real lights: the emitter's warm white falls on the
  // hero can's lid and shoulder, the pedestal ring's colour on its dome.
  // Always in the scene (intensity 0 when off) so the light count — part
  // of every program — never changes.
  const emitterLight = new THREE.PointLight(0xfff3e6, 0, 2.4, 2);
  const ringLight = new THREE.PointLight(0xffffff, 0, 1.4, 2);
  scene.add(emitterLight, ringLight);
  // The cinematic plot on the cans, over the softbox reflections: a warm key
  // high front-left, two rims behind (cool left, flavour right) that draw
  // the silhouette, a low kicker, and the flavour bouncing up off the floor.
  // The rims flare briefly when a new can lands (light that reacts).
  const keyLight = new THREE.DirectionalLight(0xfff0e0, LIGHTS.key);
  keyLight.position.set(-3.2, 4.2, 5);
  const rimL = new THREE.DirectionalLight(RIM_COOL, LIGHTS.rim);
  rimL.position.set(-4.5, 1.6, -4);
  const rimR = new THREE.DirectionalLight(0xffffff, LIGHTS.rim);
  rimR.position.set(4.5, 2.2, -4);
  const kicker = new THREE.DirectionalLight(0xffe6cc, LIGHTS.kicker);
  kicker.position.set(0.5, -3, 4);
  const bounce = new THREE.HemisphereLight(0x000000, 0xffffff, 0);
  scene.add(keyLight, rimL, rimR, kicker, bounce);
  /** A short flare of the rims when a can lands (0 → 1 → 0). */
  const flare = new Spring(0, SPRINGS.sweep);
  let flareAt = -1;
  const smokeBitmap = await smokeLoad;
  const smoke = smokeBitmap ? new THREE.Texture(smokeBitmap) : null;
  if (smoke) {
    smoke.colorSpace = THREE.NoColorSpace;
    smoke.wrapS = THREE.MirroredRepeatWrapping;
    smoke.wrapT = THREE.MirroredRepeatWrapping;
    smoke.flipY = false;
    smoke.needsUpdate = true;
    cyc.uniforms.uSmoke.value = smoke;
    cyc.uniforms.uHasSmoke.value = 1;
  }
  const family =
    getComputedStyle(document.body)
      .getPropertyValue("--font-inter-tight")
      .trim() || "sans-serif";
  const paper = new THREE.Color(
    getComputedStyle(document.body).getPropertyValue("--scene-paper").trim() ||
      "black",
  ).convertLinearToSRGB();
  const zeroColour = new THREE.Color(FLAVOURS[ZERO_INDEX].color);
  cyc.uniforms.uSmokeLit.value
    .copy(zeroColour)
    .lerp(WHITE, SMOKE.scatter)
    .multiplyScalar(SMOKE.lit);
  cyc.uniforms.uSmokeAsh.value.copy(zeroColour).multiplyScalar(SMOKE.ash);
  const giant = buildZeroType(
    copy.zeroGiant,
    family,
    budget.tier === "desktop" ? 1 : 0.6,
  );
  const frontSmoke = buildFrontSmoke(smoke, cyc.uniforms.uSmokeLit.value);
  // The flavour's name behind the hero can (title.ts). The canvas has to be
  // drawn in the real face, so the build waits for it (bounded: a font that
  // never comes costs its look, not the page).
  const wide =
    getComputedStyle(document.body)
      .getPropertyValue("--font-special-gothic")
      .trim() || "sans-serif";
  await Promise.race([
    document.fonts.load(`100px ${wide}`).catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, 2500)),
  ]);
  const titleAtlas = buildTitleAtlas(
    [...FLAVOURS.map((f) => f.title), ...FEATURES.map((f) => f.split)],
    [...copy.rangeFloor, ...FLAVOURS.flatMap((f) => f.lines)],
    wide,
    budget.tier === "desktop" ? 1 : 0.6,
  );
  const title = buildTitle(FLAVOURS, titleAtlas);
  scene.add(title.group);
  // The opened can's own: every flavour's name, then the tour's stops.
  const roomTitle = buildTitle(
    [
      ...FLAVOURS,
      ...FEATURES.map((f) => ({ title: f.split, accent: FLAVOURS[0].accent })),
    ],
    titleAtlas,
  );
  scene.add(roomTitle.group);
  // The line-up's: the row's own words, then every flavour's name.
  const floorType = buildFloorType(
    [
      { lines: copy.rangeFloor, accent: FLAVOURS[ROW_REST].accent },
      ...FLAVOURS,
    ],
    titleAtlas,
    FLOOR_Y,
    cyc.uniforms,
  );
  scene.add(floorType.group);
  /** The flavour the stops are coloured for. */
  let stopsFor = 0;
  const switches = buildSwitches(budget.rigSegments, FLOOR_Y);
  scene.add(switches.group);
  let switchHover: -1 | 0 | 1 = 0;
  scene.add(giant.mesh);
  if (smoke) scene.add(frontSmoke.mesh);
  const rigFollow: Follow = {
    mode: "carousel",
    pending: "carousel",
    switchAt: 0,
  };
  const rigS = {
    pedestal: new Spring(-4, SPRINGS.exit),
    // The emitter never travels: it would cross the header wordmark on its
    // way up. It retracts in place (shrinks into the ceiling, a short lift)
    // and grows back.
    emitter: new Spring(EMITTER_Y + 0.3, SPRINGS.exit),
    emitterScale: new Spring(0, SPRINGS.exit),
    glow: new Spring(0, SPRINGS.fade),
  };
  const global = {
    ring: new Spring(useKova.getState().active, HERO_STEP),
    /** The title's own position on the ring, and how far it is turned away. */
    title: new Spring(useKova.getState().active, TITLE_STEP),
    away: new Spring(1, TITLE_AWAY),
    /** The opened can's tour: -1 the front, 0… its stops; its title turned away (1). */
    stop: new Spring(-1, TOUR_STEP),
    roomAway: new Spring(1, TITLE_AWAY),
    flood: new Spring(0, SPRINGS.exit),
    zero: new Spring(0, SPRINGS.fade),
    giant: new Spring(0, SPRINGS.fade),
    dark: new Spring(0, SPRINGS.fade),
    /** The camera's soft push into the room (0 → 1). */
    push: new Spring(0, SPRINGS.push),
    /** The hero's close framing (1) against the other sections' (0). */
    close: new Spring(1, SPRINGS.push),
    /** The camera down at the floor for the line-up (0 → 1, follows the scroll). */
    stand: new Spring(0, SPRINGS.scroll),
    /** The line-up leaning back as it leaves (0 → 1, follows the scroll). */
    lean: new Spring(0, SPRINGS.scroll),
    /** The product room's slow highlight drift (0 → 1). */
    roomLight: new Spring(0, SPRINGS.fade),
    /** The focus distance (DOF rack on select / back). */
    focus: new Spring(9, SPRINGS.rack),
    /** How much air there is (fizz, mist): hero 1, room 0.6, sections less. */
    air: new Spring(1, SPRINGS.fade),
    /** The Zero giant type: 0 scattered → 1 assembled. */
    assemble: new Spring(0, ASSEMBLE),
    /** The planar reflection's strength. */
    refl: new Spring(0, SPRINGS.fade),
    /** The smoke's blast (0 → 1, follows the scroll). */
    blast: new Spring(0, SPRINGS.scroll),
    /** How much the world's wash replaces the neutral studio light. */
    wash: new Spring(0, SPRINGS.fade),
  };
  /**
   * The camera's part in the ingredient tour (iteration 14): on the turn
   * spring, the same as the can's pose, so a stop is one move.
   */
  const tourCam = {
    rise: new Spring(0, SPRINGS.turn),
    dolly: new Spring(0, SPRINGS.turn),
    orbit: new Spring(0, SPRINGS.turn),
    roll: new Spring(0, SPRINGS.turn),
  };
  /** The camera's part in the flight (iteration 9), sprung for weight. */
  const CAM_SPRING = { stiffness: 38, damping: 11 } as const;
  const camS = {
    dolly: new Spring(0, CAM_SPRING),
    truck: new Spring(0, CAM_SPRING),
    orbit: new Spring(0, CAM_SPRING),
    roll: new Spring(0, CAM_SPRING),
    lean: new Spring(0, CAM_SPRING),
    rise: new Spring(0, CAM_SPRING),
  };
  const camTarget: FlightCamera = {
    dolly: 0,
    truck: 0,
    orbit: 0,
    roll: 0,
    lean: 0,
    rise: 0,
  };
  /** The return's springs: a little loose, each can its own weight. */
  const ENCORE_CFG = FLAVOURS.map((_, i): SpringConfig => {
    const k = 96 + ((i * 37) % 5) * 9;
    // Nearly critical (iteration 18b): the cans glide in on their drums and settle, no bounce.
    return {
      stiffness: k,
      damping: 2 * Math.sqrt(k) * (0.9 + ((i * 13) % 4) * 0.025),
    };
  });
  const WASHES = FLAVOURS.map((f) => washColour(f.light ?? f.color));
  const ACCENTS = FLAVOURS.map((f) => new THREE.Color(f.accent));
  const FLOODS = FLAVOURS.map((f) => floodColour(f.light ?? f.color));
  /** Where the grade's accent sits on the backdrop (sprung, so it travels). */
  const accentS = {
    x: new Spring(0, CAM_SPRING),
    y: new Spring(2, CAM_SPRING),
  };
  const washA = new THREE.Color();
  const washB = new THREE.Color();
  const washTargetA = new THREE.Color();
  const washTargetB = new THREE.Color();
  /** The flight's colour at `k` (0–1): the first one down to black, then the last one up. */
  const journeyWash = (k: number, out: THREE.Color): void => {
    const down = 1 - THREE.MathUtils.smoothstep(k, 0.1, 0.4);
    const up = THREE.MathUtils.smoothstep(k, 0.36, 0.66);
    if (up > 0) out.copy(WASHES[JOURNEY[1]]).multiplyScalar(up);
    else out.copy(WASHES[JOURNEY[0]]).multiplyScalar(down);
  };
  const blastWorld = new THREE.Vector3();
  const dollyDir = new THREE.Vector3();
  /** Pose scratch for the flight: one per can, written in place (no allocation per frame). */
  const flightOut: FlightPose[] = FLAVOURS.map(() => ({
    x: 0,
    y: 0,
    z: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    scale: 1,
    lit: 0,
  }));
  const flightPoses: Pose[] = FLAVOURS.map(() => ({
    x: 0,
    y: 0,
    z: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    scale: 1,
    lit: 0,
    cfg: SPRINGS.scroll,
  }));
  /** The launch's shock fires once per pass forward through it. */
  let launchArmed = true;
  const hazeColour = new THREE.Color();
  const stageRim = new THREE.Color();
  const hinge = new THREE.Vector3();
  const nearEdge = new THREE.Vector3();
  let wordsBlock: Element | null = null;
  /** The words block's top edge on the canvas (0 = top, 1 = bottom), read live. */
  const wordsTop = (): number => {
    if (!wordsBlock?.isConnected)
      wordsBlock = document.querySelector("[data-section='words']");
    if (!wordsBlock) return Infinity;
    const box = canvas.getBoundingClientRect();
    return (
      (wordsBlock.getBoundingClientRect().top - box.top) /
      Math.max(1, box.height)
    );
  };
  let rangeBlock: Element | null = null;
  /**
   * How far the line-up has tipped away (0 → 1), from the page as it stands
   * in this frame: the store's copy is a frame or two late, and a spring
   * after it later still.
   */
  const leaningNow = (): number => {
    if (!rangeBlock?.isConnected)
      rangeBlock = document.querySelector("[data-section='range']");
    if (!rangeBlock) return leaning();
    const box = rangeBlock.getBoundingClientRect();
    const vh = Math.max(1, window.innerHeight);
    return leaningAt({
      ...useKova.getState(),
      rangeProgress: THREE.MathUtils.clamp(
        -box.top / Math.max(1, box.height - vh),
        0,
        1,
      ),
      rangeExit: THREE.MathUtils.clamp((vh - box.bottom) / vh, 0, 1),
    });
  };
  /**
   * The line-up's picture held on the words block (user, 2026-12-15: no
   * gap between them, and the turn kept). As the sheet tips its near edge
   * comes up the frame, and past that edge there is only black, so the edge
   * must stay under the blue. The block pushes the picture up (a view
   * offset, in screens): the edge is held `GLUE_UNDER` below the block's
   * top edge. And should the edge ever stand above the block (the safety
   * net), the picture is held down until it is under it again.
   *
   * The turn and the block's place are both read from the page in this very
   * frame (Lenis runs first on the shared ticker), not from the store a
   * frame or two late nor from a spring, and the frame is always drawn while
   * held (no 60 fps gate): the picture is the same at a scroll position
   * however fast the page got there. A turn that lagged the page had bared
   * the black on a fast scroll back up. Returns whether it holds.
   */
  const glueToWords = (on: boolean, tip: number): boolean => {
    if (camera.view?.enabled) camera.clearViewOffset();
    if (!on) return false;
    const top = wordsTop();
    if (!(top < 1.5) && tip <= 0) return false;
    camera.updateMatrixWorld();
    nearEdge.set(0, FLOOR_Y, sheetOf(view).front).project(camera);
    const edge = (1 - nearEdge.y) / 2;
    const push = edge - (top + GLUE_UNDER);
    // The net only once the block is on screen: the edge is never above
    // its top, and the margin under it eases in from nothing as the block
    // enters, so the standing row is never moved (a net that asked for the
    // edge to be off screen at rest had popped the picture ~5 px when the
    // block came within 1.5 screens, in the middle of the gathering).
    const margin =
      GLUE_MIN * THREE.MathUtils.clamp((1 - top) / GLUE_EASE, 0, 1);
    const net = top < 1 ? Math.max(0, top + margin - edge) : 0;
    const shift = push > 0 ? push : -net;
    if (Math.abs(shift) <= 1e-5) return false;
    camera.setViewOffset(view.aspect, 1, 0, shift, view.aspect, 1);
    return true;
  };
  let glued = false;
  const backLight = new THREE.Color();
  const ownRim = FLAVOURS.map((f) => new THREE.Color(f.color));
  const viewPos = new THREE.Vector3();
  const glowColour = new THREE.Color();
  const stripColour = new THREE.Color();
  const floodTarget = new THREE.Color();
  await step(0.78);

  // The smoke's velocity field: the pointer pushes and swirls the Zero smoke.
  const smokeField = createSmokeField(renderer, options.motionOff);
  cyc.uniforms.uFieldOn.value = options.motionOff ? 0 : 1;
  const post = createPost(renderer, scene, camera, budget);
  const composer = post.composer;
  const velocity = createVelocityPass(
    geometry,
    cans.map((c) => c.uniforms),
  );
  const dof =
    budget.dof === "gather"
      ? createDofPass(
          geometry,
          cans.map((c) => c.uniforms),
        )
      : null;
  // The ingredient pieces are drawn into the CoC pass too: true bokeh.
  dof?.attachInstanced([...burst.meshes, zeroLeaves.mesh]);
  // The order's drums (iteration 18): soft with their depth, like the cans.
  const orderSet = buildOrderSet(FLOOR_Y);
  scene.add(orderSet.group);
  dof?.attachInstanced(orderSet.meshes);
  // One drum per flavour, posed under its can every frame (can and drum are one).
  const orderDrums: OrderDrum[] = FLAVOURS.map(() => ({
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    r: 0.5,
    lit: 0,
  }));
  const drumUp = new THREE.Vector3();
  // The beam's stand (held on the middle place through a swap).
  const beamAt = new THREE.Vector3();
  let beamR = 0.5;
  let beamTop = 0;
  let beamFresh = true;
  const orderLens: OrderLens = {
    eye: { x: 0, y: 0, z: 0 },
    at: { x: 0, y: 0, z: 0 },
    fov: 26,
  };
  const orderAccent = new THREE.Color();
  const orderSmoke = new THREE.Color();
  const zeroSmoke = new THREE.Color();
  const zeroFront = new THREE.Color();
  const zeroAsh = new THREE.Color();
  const orderFront = new THREE.Color();
  const colourTmp = new THREE.Color();
  zeroSmoke.copy(cyc.uniforms.uSmokeLit.value);
  zeroAsh.copy(cyc.uniforms.uSmokeAsh.value);
  zeroFront.copy(frontSmoke.uniforms.uLit.value);
  orderAccent.set(FLAVOURS[useKova.getState().orderFlavour].accent);
  // The title stands in front of the blurred neighbours, and stays sharp.
  dof?.attachSharp([...title.flats, ...roomTitle.flats]);
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const pointer = createScenePointer({ coarse, motionOff: options.motionOff });

  /* Layout by aspect: the camera stays put, the poses adapt. */
  const view = {
    aspect: 1,
    portrait: false,
    /** The lens everywhere but in the line-up (degrees). */
    fov: 26,
    xScale: 1,
    /** Drawing-buffer width (px), for the blur threshold. */
    bufferW: 1,
    camPos: new THREE.Vector3(),
    camAt: new THREE.Vector3(),
    /** The hero carousel's own framing: nearer, the can and rig fill the frame. */
    heroPos: new THREE.Vector3(),
    heroAt: new THREE.Vector3(),
    /** The hero's lens, and how far out its neighbours and its switches stand. */
    heroFov: HERO.fov as number,
    sideX: SIDE.x as number,
    /** The strip of the screen the title keeps free of ingredients (NDC y). */
    clear: [-0.5, 0.42] as readonly [number, number],
    /** The line-up's framing: low, aimed up at the middle can. */
    standPos: new THREE.Vector3(),
    standAt: new THREE.Vector3(),
    floorY: FLOOR_Y,
    /** The Zero can's lean and scale, and how high the smoke before it reaches (uv). */
    zero: { lean: 0, scale: 1.35 },
    smokeTop: 0.25,
    /** Portrait: the free band above the order panel (`orderBand`). */
    bandTop: 0.1,
    bandBottom: 0.4,
  };
  /** The depth the Zero can stands at. */
  const ZERO_Z = 0.8;
  let lastW = 0;
  let lastH = 0;
  let lastDpr = 0;
  const gate = createDrawGate(budget.drawGate);
  /** The hero's own camera: the design's on a wide screen, further back on a narrow one. */
  const frameHero = (width: number): void => {
    view.heroFov = HERO.fov;
    // (The DOM's `stack` variant: the copy stands under the rig.)
    const stack = width < 640 || view.portrait;
    const half = Math.tan(THREE.MathUtils.degToRad(HERO.fov) / 2);
    if (!stack) {
      view.heroPos.set(...HERO.pos);
      view.heroAt.set(...HERO.at);
      // Narrower than the design: the neighbours and the switches keep their
      // places, so step back until they fit.
      const fit = Math.max(1, 1.42 / view.aspect);
      view.heroPos.sub(view.heroAt).multiplyScalar(fit).add(view.heroAt);
    } else {
      const tall = Math.max(HERO.stack.tall, HERO.stack.wide / view.aspect);
      const y = FLOOR_Y + (0.5 - HERO.stack.floor) * tall;
      view.heroAt.set(0, y, 0);
      view.heroPos.set(0, y - HERO.stack.low, tall / 2 / half);
    }
    const depth = view.heroPos.z - SIDE.z;
    view.sideX = Math.min(
      SIDE.x,
      Math.max(0.82, depth * half * view.aspect * 0.97),
    );
    switches.place(Math.min(0.69, view.heroPos.z * half * view.aspect - 0.2));
  };
  const resize = (): void => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    const dpr = pixelRatio(w, h, Math.min(window.devicePixelRatio || 1, budget.maxDpr), budget.tier === "desktop" ? 4_200_000 : 2_000_000);
    if (w === lastW && h === lastH && dpr === lastDpr) return;
    lastW = w;
    lastH = h;
    lastDpr = dpr;
    renderer.setDrawingBufferSize(w, h, dpr);
    post.setSize(w, h, dpr);
    velocity.setSize(w * dpr * 0.5, h * dpr * 0.5);
    dof?.setSize(w * dpr, h * dpr);
    reflection?.setSize(w * dpr, h * dpr);
    cyc.uniforms.uReflTexel.value.set(4 / (w * dpr), 4 / (h * dpr));
    view.aspect = w / h;
    view.portrait = view.aspect < 0.9;
    view.xScale = Math.min(1, Math.max(0.42, view.aspect / 1.6));
    view.bufferW = w * dpr;
    camera.aspect = view.aspect;
    view.fov = view.portrait ? 38 : 26;
    camera.fov = view.fov;
    view.camPos.set(0, 0.35, view.portrait ? 9.4 : 9);
    view.camAt.set(0, view.portrait ? 0.05 : -0.2, 0);
    frameHero(w);
    lineUpCentre(view, view.standAt);
    view.standPos.set(
      0,
      FLOOR_Y + LINE_UP_CAMERA.low,
      view.standAt.z +
        (view.portrait
          ? LINE_UP_CAMERA.distancePortrait
          : LINE_UP_CAMERA.distance),
    );
    floorType.layout({
      portrait: view.portrait,
      aspect: view.aspect,
      fov: view.portrait ? LINE_UP_CAMERA.fovPortrait : LINE_UP_CAMERA.fov,
      eye: view.standPos.z,
      pivot: view.standAt.z,
    });
    camera.position.copy(view.heroPos);
    camera.lookAt(view.heroAt);
    camera.fov = view.heroFov;
    camera.updateProjectionMatrix();
    view.clear = title.layout({
      camera,
      y: TITLE.y,
      z: TITLE.z,
      gap: TITLE.gap,
    });
    // The opened can's title is set for the lens it will be seen through.
    const roomZ = (view.portrait ? ROOM.portraitAt : ROOM.at)[2];
    const roomFrame =
      2 *
      (view.camPos.z - (view.portrait ? 0.35 : 0.55) - roomZ) *
      Math.tan(THREE.MathUtils.degToRad(view.fov / 2));
    const px = 900 / roomFrame;
    roomTitle.set(
      view.aspect,
      ((CAN.radius + 0.052) * roomScale() +
        (view.portrait ? ROOM.airPortrait : ROOM.air)) *
        px,
      ROOM.aside * px,
    );
    const zeroFit = giant.layout(view);
    view.zero = zeroCan(view, zeroFit, ZERO_Z);
    // The smoke comes up over the can's foot, wherever that is on this screen.
    view.smokeTop =
      0.5 - (zeroFit.can * 0.5 - (view.portrait ? 64 : 118)) / 900;
    frontSmoke.uniforms.uTop.value = view.smokeTop;
    frontSmoke.uniforms.uAspect.value = view.aspect;
    zeroLeaves.layout(view);
    cyc.uniforms.uAspect.value = view.aspect;
    cyc.uniforms.uRes.value.set(w * dpr, h * dpr);
    // The fizz fades out under the header (taller on phones: the tagline wraps).
    fizz.uniforms.uTopFade.value.set(
      view.portrait ? 0.42 : 0.6,
      view.portrait ? 0.7 : 0.86,
    );
    gate.force();
  };
  const observer = new ResizeObserver(resize);

  /* Poses. */
  /** The hero's way out, eased (0–1). */
  const leavingHero = (): number => {
    const { heroExit, section, mode } = useKova.getState();
    if (options.motionOff || section !== "hero" || mode !== "carousel")
      return 0;
    return THREE.MathUtils.smoothstep(heroExit, 0.06, 1);
  };

  const carouselPose = (i: number, ring: number, t: number): Pose => {
    const o = wrapOffset(i - ring);
    const ao = Math.abs(o);
    const s = Math.min(1, ao);
    const near = 1 - s;
    const k = o < 0 ? 0 : 1;
    const idle = options.motionOff ? 0 : Math.sin(t * 0.7 + i) * 0.02;
    const sway = options.motionOff
      ? 0
      : Math.sin(t * 0.5 - o * 0.9) * SIDE.sway * s;
    // The pointer: the active can turns toward it; the neighbours lean a
    // little, drift with depth, and the one under the cursor lifts faintly.
    const { x: px, y: py } = pointer;
    const dir = o < 0 ? -1 : 1;
    // How far into each deeper place it is (0–1 a step).
    const in2 = THREE.MathUtils.clamp(ao - 1, 0, 1);
    const in3 = THREE.MathUtils.clamp(ao - 2, 0, 1);
    const deep = (base: number, at2: number, at3: number): number =>
      THREE.MathUtils.lerp(THREE.MathUtils.lerp(base, at2, in2), at3, in3);
    const spread = view.sideX / SIDE.x;
    const exit = leavingHero() * EXIT.wide * s;
    const x =
      dir *
      (s * view.sideX + (in2 * DEEP[0].x + in3 * DEEP[1].x) * spread + exit);
    const reach = (px * 2.4 * view.xScale - x) / 0.7;
    const lift = s * 0.07 * Math.exp(-reach * reach) * pointer.presence;
    return {
      x: x + px * 0.06 * s * (1 + ao * 0.25),
      y:
        deep(
          THREE.MathUtils.lerp(HERO_Y, SIDE.y[k], s),
          DEEP[0].y[k],
          DEEP[1].y[k],
        ) +
        idle +
        lift,
      z: SIDE.z * s + in2 * DEEP[0].z + in3 * DEEP[1].z,
      rx:
        0.19 * near + deep(SIDE.pitch * s, dir * DEEP[0].pitch, dir * DEEP[1].pitch) +
        sway * 0.6 -
        py * (0.12 * near + 0.05 * s),
      // One whole roll a step, the way it travels.
      ry: -0.22 * near + o * (Math.PI * 2 - SIDE.yaw) + sway + px * (0.34 * near + 0.16 * s),
      rz:
        -deep(
          THREE.MathUtils.lerp(0.05, SIDE.lean[k], s),
          DEEP[0].lean[k],
          DEEP[1].lean[k],
        ) -
        sway -
        px * 0.03 * s,
      scale:
        THREE.MathUtils.lerp(1, SIDE.scale, s) *
        (1 - THREE.MathUtils.smoothstep(ao, 3.1, 3.7)),
      lit: near * near + s * deep(SIDE.lit, DEEP[0].lit, DEEP[1].lit),
      cfg: SPRINGS.step,
      wind: true,
    };
  };

  /**
   * The ingredient tour's stops (iteration 14): each one its own shot, not
   * a nudge. The can turns to present its block (`yaw` off the back panel,
   * `lean` the screen-plane tilt, `pitch` the block toward the lens) and the
   * camera takes part (`rise` above / below the eye line — the camera keeps
   * its aim, so a rise is a tilt down onto the can; `dolly` in along the
   * view; `orbit` round the can; `roll`). Can and camera share the turn
   * spring, so a stop is one move. `ride` drops the can on the stops where
   * the camera comes in or down, so its lid stays clear of the header
   * (iteration 13 lifted it 0.21 for the last block: its top went under
   * the wordmark). Measured with `__kova.box()` (`.loop/iter14/frame.mjs`).
   *  0 Caffeine — the top block: a high angle, looking down onto the shoulder.
   *  1 Botanicals — a three-quarter turn the other way, swung right.
   *  2 Minerals — upright and close: the monument shot.
   *  3 Sparkle — the bottom block: a low angle, the base tipped toward us.
   */
  const TOUR = [
    {
      yaw: -0.22,
      lean: -0.14,
      pitch: 0.2,
      ride: -0.04,
      rise: 0.55,
      dolly: 0.35,
      orbit: -0.05,
      roll: 0.012,
    },
    {
      yaw: 0.24,
      lean: 0.12,
      pitch: 0.05,
      ride: -0.06,
      rise: 0.12,
      dolly: 0.15,
      orbit: 0.16,
      roll: -0.03,
    },
    {
      yaw: -0.1,
      lean: -0.035,
      pitch: -0.04,
      ride: -0.1,
      rise: -0.15,
      dolly: 0.4,
      orbit: -0.02,
      roll: 0,
    },
    {
      yaw: 0.16,
      lean: 0.17,
      pitch: -0.2,
      ride: -0.14,
      rise: -0.4,
      dolly: 0.22,
      orbit: -0.12,
      roll: 0.035,
    },
  ] as const;
  /**
   * Portrait's own four shots (iteration 16; the critic: at 390 the four
   * stops differed by a few degrees and read as one image). A phone frame
   * is tall and the copy owns its lower half, so the moves are bigger and
   * each stop also re-frames the can (`sc`): a close high angle, a
   * wide swing with the can off-centre, a near-frontal monument, a worm's
   * view. Authored for portrait, not scaled from the desktop table. (The can
   * stays narrow enough for its title to be read either side of it.)
   */
  const TOUR_P = [
    {
      yaw: -0.26,
      lean: -0.2,
      pitch: 0.26,
      ride: 0.02,
      rise: 0.95,
      dolly: 0.45,
      orbit: -0.08,
      roll: 0.03,
      sc: 1.06,
    },
    {
      yaw: 0.28,
      lean: 0.2,
      pitch: 0.02,
      ride: 0.0,
      rise: 0.05,
      dolly: 0.15,
      orbit: 0.42,
      roll: -0.07,
      sc: 1.04,
    },
    {
      yaw: -0.08,
      lean: 0.0,
      pitch: -0.02,
      ride: -0.04,
      rise: -0.25,
      dolly: 0.7,
      orbit: 0.0,
      roll: 0,
      sc: 1.04,
    },
    {
      yaw: 0.18,
      lean: 0.24,
      pitch: -0.32,
      ride: 0.0,
      rise: -0.95,
      dolly: 0.55,
      orbit: -0.3,
      roll: 0.06,
      sc: 1.05,
    },
  ] as const;
  type TourStop = {
    readonly yaw: number;
    readonly lean: number;
    readonly pitch: number;
    readonly ride: number;
    readonly rise: number;
    readonly dolly: number;
    readonly orbit: number;
    readonly roll: number;
    readonly sc?: number;
  };
  const tourStopAt = (feature: number): TourStop => {
    const table: readonly TourStop[] = view.portrait ? TOUR_P : TOUR;
    return table[Math.min(feature, table.length - 1)];
  };

  const roomPose = (
    i: number,
    active: number,
    ring: number,
    feature: number,
    t: number,
  ): Pose => {
    if (i !== active) {
      const p = carouselPose(i, ring, t);
      const o = wrapOffset(i - ring);
      return {
        ...p,
        x:
          Math.sign(o || 1) *
          (5.5 + Math.abs(o) * 1.2) *
          Math.max(view.xScale, 0.7),
        lit: 0,
        cfg: SPRINGS.exit,
        scale: SIDE.scale,
      };
    }
    const touring = feature >= 0;
    const idle = options.motionOff ? 0 : Math.sin(t * 0.45) * 0.18;
    const bob = options.motionOff ? 0 : Math.sin(t * 0.9) * 0.035;
    // Toward the pointer — less while a feature block is on show.
    const turn = touring ? 0.1 : 0.34;
    const stop = touring ? tourStopAt(feature) : null;
    const [x, y, z] = view.portrait ? ROOM.portraitAt : ROOM.at;
    return {
      x,
      y: y + bob + (stop ? stop.ride : 0),
      z,
      rx: (stop ? 0.05 + stop.pitch : 0.14) - pointer.y * turn * 0.4,
      ry: (stop ? Math.PI + idle * 0.2 + stop.yaw : idle) + pointer.x * turn,
      rz: stop ? -0.06 + stop.lean : ROOM.lean,
      scale:
        roomScale() *
        (stop?.sc ?? 1) *
        (1 - 0.14 * useKova.getState().roomPull),
      lit: 1,
      cfg: touring ? SPRINGS.turn : SPRINGS.grow,
    };
  };

  /** The room can's scale (landscape 1.5, portrait 1.2). */
  const roomScale = (): number => (view.portrait ? 1.2 : 1.5);

  /** The height at depth `z` that sits in the exact middle of the Zero screen. */
  const onAxis = (z: number): number =>
    view.camAt.y +
    ((view.camPos.y - view.camAt.y) * (z - view.camAt.z)) /
      (view.camPos.z - view.camAt.z);

  const zeroPose = (i: number, ring: number, t: number): Pose => {
    const p = carouselPose(i, ring, t);
    if (i !== star) {
      // Off by the side it stands on in the ring (round Zero, or round the
      // flavour Zero is about to take over from).
      const o = wrapOffset(i - global.ring.target);
      return {
        ...p,
        x: Math.sign(o || 1) * 9,
        lit: 0,
        cfg: SPRINGS.exit,
        scale: SIDE.scale,
        wind: false,
      };
    }
    const bob = options.motionOff ? 0 : Math.sin(t * 0.9) * 0.012;
    return {
      x: 0,
      y: onAxis(ZERO_Z) + bob,
      z: ZERO_Z,
      rx: 0.06 - pointer.y * 0.1,
      // The front stays to camera (the label sells it): a slow sway, not a spin.
      ry: (options.motionOff ? 0 : Math.sin(t * 0.4) * 0.16) + pointer.x * 0.26,
      rz: view.zero.lean,
      scale: view.zero.scale,
      lit: 1,
      cfg: SPRINGS.scroll,
    };
  };

  /** How far each of the line-up's cans is off the floor. */
  const rowLift = FLAVOURS.map(() => new Spring(0, ROW_HOVER.spring));

  const flightProgress = (): number => flightAt(useKova.getState());
  const leaning = (): number => leaningAt(useKova.getState());

  /**
   * From the Zero stage into the line-up (`flight.ts`). Sprung without
   * overshoot: the cans land on a floor and against each other.
   */
  const flightPoseFor = (
    i: number,
    fp: number,
    ring: number,
    t: number,
  ): Pose => {
    const start = zeroPose(i, ring, t);
    const out = flightOut[i];
    flightPose(i, fp, t, start, view, options.motionOff, out);
    const pose = flightPoses[i];
    pose.x = out.x;
    const lift = Math.max(0, rowLift[i].value);
    pose.y =
      out.y +
      lift *
        (ROW_HOVER.rise +
          (options.motionOff ? 0 : Math.sin(t * 1.5) * ROW_HOVER.bob));
    pose.z = out.z;
    pose.rx = out.rx;
    // Off the floor each turns its print to the eye, by the same angle. (The pointer's lean stays
    // on all of them alike, or the turn would depend on where along the row it is.)
    const lean = THREE.MathUtils.lerp(0.22, 0.06, standing(fp));
    pose.ry =
      out.ry + pointer.x * lean + (ROW_TURN.picked - ROW_TURN.rest) * lift;
    pose.wind = true;
    pose.rz = out.rz;
    pose.scale = out.scale;
    pose.lit = out.lit;
    pose.cfg = SPRINGS.scroll;
    return pose;
  };

  /** The flight's last frame, held (the yaw keeps its whole turns: `wind`). */
  const belowPose = (i: number, ring: number, t: number): Pose => {
    const pose = flightPoseFor(i, 1, ring, t);
    pose.lit = 0.6;
    return pose;
  };

  /**
   * The return (iteration 11, `encore.ts`): round the viewer, then the
   * chosen can stops beside the order panel and the rest ring it, deep.
   */
  const swapS = new Spring(1, { stiffness: 22, damping: 9.4 });
  let swapPrev = -1;
  /**
   * Who stands on which drum (flavour → slot; 0 is the big one). A swap
   * trades two places, so the rest stay where they landed.
   */
  const placeOf = (chosen: number): number[] =>
    FLAVOURS.map((_, i) => (i - chosen + FLAVOURS.length) % FLAVOURS.length);
  const orderAt = placeOf(useKova.getState().orderFlavour);
  const encorePoseFor = (i: number, t: number): Pose => {
    const state = useKova.getState();
    const out = flightOut[i];
    view.bandTop = state.orderBand[0];
    view.bandBottom = state.orderBand[1];
    encorePose(
      i,
      encoreProgress(state.orderEnter, state.orderProgress),
      t,
      state.orderFlavour,
      swapPrev,
      swapPrev >= 0 ? orderAt[swapPrev] : 1,
      options.motionOff ? 1 : swapS.value,
      view,
      options.motionOff,
      orderAt[i],
      out,
    );
    const pose = flightPoses[i];
    pose.x = out.x;
    pose.y = out.y;
    pose.z = out.z;
    // (The cans stand on drums: the pointer only turns the chosen one, about its own axis.)
    pose.rx = out.rx;
    pose.ry = out.ry + (i === state.orderFlavour ? pointer.x * 0.24 : 0);
    // (Wound: the fly-in's spins are whole turns, not the short way round.)
    pose.wind = true;
    pose.rz = out.rz;
    pose.scale = out.scale;
    pose.lit = out.lit;
    pose.cfg = ENCORE_CFG[i];
    return pose;
  };

  /* Light sweeps: queue one on a can (it starts at `now + delay`). */
  let now = 0;
  const queueSweep = (c: CanObj, dir: 1 | -1, delay: number): void => {
    if (options.motionOff) return;
    c.sweep.dir = dir;
    c.sweep.at = now + delay;
  };

  /* Ingredient bursts: queued (they fire as the can lands / starts to grow). */
  let burstAt = -1;
  let burstPower = 1;
  let burstDir = 0;
  /** A select burst erupts out of the hero can's open end, wherever it is by then. */
  let burstOpen = false;
  /** The queued burst is the intro's (after the loader's hand-off). */
  let burstIntro = false;
  const burstOrigin = new THREE.Vector3();
  const burstAxis = new THREE.Vector3();
  const restRect: [number, number, number, number] = [-1, 1, -1, 1];
  /** The pieces go round these: every can, then the rig. */
  const canBodies = cans.map(createBody);
  const rigBodies = {
    top: createBody(),
    base: createBody(),
    emitter: createBody(),
  };
  const bodies = [...canBodies, ...Object.values(rigBodies)];
  const CAN_BODY = {
    radius: CAN.radius,
    from: -CAN_HALF,
    to: CAN_HALF,
  } as const;
  const burstFrame: BurstFrame = {
    bodies,
    camera,
    rest: restRect,
    clear: [-0.5, 0.42],
    clearing: 1,
    wallTop: 1,
    roll: 0,
  };
  const queueBurst = (
    from: THREE.Vector3,
    power: number,
    dir: number,
    delay: number,
    open = false,
  ): void => {
    burstOrigin.copy(from);
    burstPower = power;
    burstDir = dir;
    burstOpen = open;
    burstIntro = false;
    burstAt = now + delay;
  };
  /*
   * The hard part of a burst (iteration 5): a pressure wave that refracts
   * the frame outward from the can with a brief flash in the flavour's
   * colour (post.ts), and a camera kick — an impulse on an under-damped
   * spring (ζ ≈ 0.4), so the frame jolts back and settles.
   */
  const SHOCK = {
    life: 0.8,
    speed: 4.2,
    reach: 0.95,
    refract: 1.6,
    flash: 0.7,
    fade: 7,
  } as const;
  /** The ring's top speed on a one-can step (cans/s): the frame's full warp. */
  const STEP_SPEED = 4.6;
  let shockAt = -1;
  let shockPower = 0;
  /** The refraction's own strength: a step bends the frame more than it jolts it. */
  let shockWave = 0;
  /** The wave's own time: 1 real, less for a wave that runs slowly (the intro's). */
  let shockPace = 1;
  const shockUv = new THREE.Vector3();
  const shockFlash = new THREE.Color();
  const kick = new Spring(0, { stiffness: 190, damping: 11 });
  const fireShock = (power: number, wave = power, pace = 1): void => {
    if (options.motionOff) return;
    shockAt = now;
    shockPower = power;
    shockWave = wave;
    shockPace = pace;
    // A slow wave rolls through: it does not jolt the camera as hard.
    kick.velocity += 9 * power * pace;
  };
  /**
   * A can slams down in the line-up: a ring of light over the floor (stage.ts,
   * `uHits`), a jolt, the light behind the row flaring, a glint across the can.
   */
  const HIT = {
    life: 1.5,
    reach: 3.4,
    speed: 1.9,
    fade: 2.6,
    jolt: 2.6,
    flare: 0.9,
  } as const;
  const hits = cans.map(() => ({ at: -1, power: 0 }));
  const landedAt = new THREE.Vector3();
  const land = (c: CanObj): void => {
    const middle = c.index === ZERO_INDEX;
    hits[c.index].at = now;
    hits[c.index].power = middle ? 1 : 0.7;
    if (middle) fireShock(0.8);
    else kick.velocity += HIT.jolt;
    queueSweep(c, c.mesh.position.x < 0 ? -1 : 1, 0.05);
  };
  /** Watches the cans for landings (only on the way down the page's flight). */
  const watchLandings = (on: boolean): void => {
    lineUpCentre(view, landedAt);
    cans.forEach((c) => {
      const height = c.mesh.position.y - landedAt.y;
      if (height > 0.3) c.aloft = true;
      else if (c.aloft && height < 0.06) {
        c.aloft = false;
        if (on) land(c);
      }
    });
  };
  /** Writes the rings for this frame; returns how bright the landings still are (0–1). */
  const updateHits = (): number => {
    const u = cyc.uniforms;
    let flare = 0;
    let max = 0;
    hits.forEach((h, i) => {
      const age = now - h.at;
      const v = u.uHits.value[i];
      if (h.at < 0 || age > HIT.life) {
        h.at = -1;
        v.w = 0;
        return;
      }
      const p = cans[i].mesh.position;
      const amp =
        h.power *
        Math.exp(-age * HIT.fade) *
        (1 - THREE.MathUtils.smoothstep(age, 1, HIT.life));
      v.set(p.x, p.z, HIT.reach * (1 - Math.exp(-age * HIT.speed)), amp);
      u.uHitColours.value[i].copy(FLOODS[i]);
      max = Math.max(max, amp);
      flare = Math.max(flare, h.power * Math.exp(-age * 4));
    });
    u.uHitMax.value = max;
    return flare;
  };
  const heroHome = new THREE.Vector3(0, HERO_Y, 0);

  /* Mode changes: stagger who follows the new mode when. */
  let lastMode: KovaMode = useKova.getState().mode;
  const onMode = (mode: KovaMode): void => {
    const { active } = useKova.getState();
    const ring = global.ring.target;
    const toRoom = mode === "room";
    cans.forEach((c) => {
      const rank = Math.round(Math.abs(wrapOffset(c.index - ring)));
      const delay = options.motionOff
        ? 0
        : toRoom
          ? c.index === active
            ? 0.22
            : 0
          : c.index === active
            ? 0
            : 0.08 + rank * 0.1;
      c.follow.pending = mode;
      c.follow.switchAt = now + delay;
    });
    rigFollow.pending = mode;
    rigFollow.switchAt = now + (options.motionOff ? 0 : toRoom ? 0 : 0.5);
    // Back: the light runs back down the hero can as it lands over the rig.
    if (!toRoom) queueSweep(cans[active], -1, 0.42);
    // Select: the ingredients blow out of the can as it starts to grow.
    if (toRoom) queueBurst(cans[active].mesh.position, 1.2, 0, 0.26, true);
  };

  let lastActive = useKova.getState().active;
  let lastHandOvers = useKova.getState().handOvers;
  /** The can that leads the way out of the hero: Zero, or a flavour past the stops. */
  let star = ZERO_INDEX;
  /** The others are off to the sides: before a hand-over, and after it. */
  let aside = false;
  let handed = false;
  /** The flavour Zero is about to take the stage from (-1: none). */
  let handFrom = -1;
  /** The can it took it from, while the two still turn as one. */
  let ghost: CanObj | null = null;
  /** The turn they make (0 → 1: once round). */
  const hand = new Spring(0, HAND.spring);
  /** Where the cut lies in the can (object space), and in the world. */
  const cutLocal = new THREE.Vector3();
  const cutWorld = new THREE.Vector3();
  const cutAxis = new THREE.Vector3();
  const cutQuat = new THREE.Quaternion();
  let lastOrder = useKova.getState().orderFlavour;
  let lastCheers = useKova.getState().cheers;
  const unsubscribe = useKova.subscribe((state) => {
    if (state.handOvers !== lastHandOvers) {
      // Zero takes the stage in place: no step of the ring (see `HAND`).
      lastHandOvers = state.handOvers;
      handFrom = lastActive;
      lastActive = state.active;
    }
    if (state.active !== lastActive) {
      const delta = wrapOffset(state.active - lastActive);
      lastActive = state.active;
      global.ring.set(global.ring.target + delta);
      global.title.set(global.title.target + delta);
      if (options.motionOff) global.ring.snap(global.ring.target);
      // However the step was asked for, its switch goes down.
      if (state.section === "hero" && !options.motionOff)
        switches.press(delta >= 0 ? 1 : -1);
      // Step: the light sweeps across the new can as it lands, in the
      // direction of travel.
      if (state.section === "hero" && state.mode === "carousel") {
        queueSweep(cans[state.active], delta >= 0 ? 1 : -1, 0.14);
        if (!options.motionOff) flareAt = now + 0.1;
        // Step: the new can throws its ingredients as it lands.
        queueBurst(heroHome, 0.75, Math.sign(delta), 0.1);
      }
    }
    if (state.mode !== lastMode) {
      lastMode = state.mode;
      onMode(state.mode);
    }
    if (state.cheers !== lastCheers) {
      // A reservation went through: the stopped can answers with a beat
      // (the pressure wave, a rim flare, the light sweeping up it).
      lastCheers = state.cheers;
      if (state.section === "order" && !options.motionOff) {
        fireShock(0.75);
        queueSweep(cans[state.orderFlavour], 1, 0.08);
        flareAt = now + 0.05;
      }
    }
    if (state.orderFlavour !== lastOrder) {
      // A swap at the order: the new can rises out of the halo on an arc,
      // the old one drops back; light sweeps the new one as it lands.
      swapPrev = lastOrder;
      // The new can's small drum is the old one's now.
      orderAt[lastOrder] = orderAt[state.orderFlavour];
      orderAt[state.orderFlavour] = 0;
      lastOrder = state.orderFlavour;
      if (state.section === "order" && !options.motionOff) {
        swapS.snap(0);
        swapS.set(1);
        queueSweep(cans[state.orderFlavour], 1, 0.55);
        flareAt = now + 0.5;
      }
    }
    gate.force();
  });

  /* Pointer: click a can to step or open, click outside the room to go back. */
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const meshes = cans.map((c) => c.mesh);
  const rowPose: FlightPose = {
    x: 0,
    y: 0,
    z: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    scale: 1,
    lit: 0,
  };
  const rowPoint = new THREE.Vector3();
  let downAt: { x: number; y: number } | null = null;
  const pick = (clientX: number, clientY: number): number | null => {
    const rect = canvas.getBoundingClientRect();
    ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(meshes, false)[0];
    return hit ? (hit.object.userData.index as number) : null;
  };
  const pickLamp = (clientX: number, clientY: number): number => {
    const rect = canvas.getBoundingClientRect();
    return lamps.pick(
      clientX - rect.left,
      clientY - rect.top,
      rect.width,
      rect.height,
      camera,
    );
  };
  const pickSwitch = (clientX: number, clientY: number): -1 | 0 | 1 => {
    const rect = canvas.getBoundingClientRect();
    return switches.pick(
      clientX - rect.left,
      clientY - rect.top,
      rect.width,
      rect.height,
      camera,
    );
  };
  /** The can of the standing line-up at a point: by its place, so one that has risen stays under the pointer. */
  const pickRow = (clientX: number, clientY: number): number => {
    if (!rowStands(useKova.getState())) return -1;
    const rect = canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * 2 - 1;
    const y = -((clientY - rect.top) / rect.height) * 2 + 1;
    const found = FRONT_FIRST.find((i) => {
      lineUpPose(i, view, 0, true, rowPose);
      const r = CAN.radius * rowPose.scale;
      const half = CAN_HALF * rowPose.scale;
      const at = (dx: number, dy: number) =>
        rowPoint.set(rowPose.x + dx, rowPose.y + dy, rowPose.z).project(camera);
      if (x < at(-r, 0).x || x > at(r, 0).x) return false;
      return y > at(0, -half).y && y < at(0, half + ROW_HOVER.rise).y;
    });
    return found ?? -1;
  };
  /** The words over the lids go where their cans are (`RowMarks`). */
  const markRow = (): void => {
    camera.updateMatrixWorld();
    FRONT_FIRST.forEach((i, k) => {
      const mark = rowMarks[i];
      if (!mark) return;
      const can = cans[i].mesh;
      const edge = (
        { position: p, scale }: THREE.Object3D,
        side: number,
      ): number =>
        rowPoint
          .set(p.x + side * CAN.radius * scale.x, p.y, p.z)
          .project(camera).x;
      // Over the middle of what shows of the can: the next one in covers its inner side.
      let left = edge(can, -1);
      let right = edge(can, 1);
      if (k > 0) {
        const inner = cans[FRONT_FIRST[Math.max(0, k - 2)]].mesh;
        if (can.position.x < inner.position.x)
          right = Math.min(right, edge(inner, -1));
        else left = Math.max(left, edge(inner, 1));
      }
      const x =
        THREE.MathUtils.clamp(
          (left + right) / 4 + 0.5,
          ROW_WORD / lastW,
          1 - ROW_WORD / lastW,
        ) * lastW;
      // The lens is below the lids: the rim's near side is its top on screen.
      rowPoint.copy(can.position);
      rowPoint.y += CAN_HALF * can.scale.y;
      rowPoint.z += CAN.radius * can.scale.z;
      const y = (0.5 - rowPoint.project(camera).y * 0.5) * lastH;
      mark.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    });
  };
  /** The order's cans are picked once the chosen one has stopped, while the section is up. */
  const orderPickable = (state: ReturnType<typeof useKova.getState>): boolean =>
    state.orderExit < 0.05 &&
    encoreProgress(state.orderEnter, state.orderProgress) >= STOPPED;
  const onPointerLeave = (e: PointerEvent): void => {
    // (A finger leaves with every tap; what it tapped stays picked.)
    if (e.pointerType !== "touch" && useKova.getState().rowPick >= 0)
      aimRow(-1);
    lampHover = -1;
    switchHover = 0;
  };
  const onPointerDown = (e: PointerEvent): void => {
    downAt = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: PointerEvent): void => {
    if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 8) {
      downAt = null;
      return;
    }
    downAt = null;
    const state = useKova.getState();
    if (state.section === "range" && e.pointerType !== "mouse") {
      const hit = pickRow(e.clientX, e.clientY);
      pickInRow(hit === state.rowPick ? -1 : hit);
      return;
    }
    if (state.section === "order") {
      // A can on a small drum: it becomes the chosen one.
      const hit = orderPickable(state) ? pick(e.clientX, e.clientY) : null;
      if (hit !== null && hit !== state.orderFlavour)
        state.setOrderFlavour(hit);
      return;
    }
    if (state.section !== "hero") return;
    const side =
      state.mode === "carousel" ? pickSwitch(e.clientX, e.clientY) : 0;
    if (side !== 0) {
      stepTo(state.active + side);
      return;
    }
    const hit = pick(e.clientX, e.clientY);
    if (state.mode === "room") {
      if (hit !== state.active) state.back();
      return;
    }
    if (hit === null) {
      const lamp = pickLamp(e.clientX, e.clientY);
      if (lamp >= 0) stepTo(lamp);
      return;
    }
    if (hit === state.active) state.open();
    else stepTo(hit);
  };
  const onPointerMove = (e: PointerEvent): void => {
    if (coarse) return;
    const state = useKova.getState();
    if (state.section === "order") {
      const hit = orderPickable(state) ? pick(e.clientX, e.clientY) : null;
      canvas.style.cursor =
        hit !== null && hit !== state.orderFlavour ? "pointer" : "";
      return;
    }
    if (state.section === "range" && e.pointerType !== "touch") {
      const hit = pickRow(e.clientX, e.clientY);
      if (hit >= 0 || state.rowPick >= 0) aimRow(hit);
    }
    const choosing = state.section === "hero" && state.mode === "carousel";
    switchHover = choosing ? pickSwitch(e.clientX, e.clientY) : 0;
    const hit =
      choosing && switchHover === 0 ? pick(e.clientX, e.clientY) : null;
    lampHover =
      choosing && switchHover === 0 && hit === null
        ? pickLamp(e.clientX, e.clientY)
        : -1;
    canvas.style.cursor =
      hit !== null || lampHover >= 0 || switchHover !== 0 ? "pointer" : "";
  };
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerleave", onPointerLeave);

  /*
   * Lab switches for the probes (never touched by the page): turn the new
   * passes off to measure what each costs, and time whole draws on the GPU
   * with EXT_disjoint_timer_query_webgl2 (headless rAF at 60 Hz cannot
   * show GPU time; gl.finish() returns early on ANGLE-Metal).
   */
  const lab = {
    dof: true,
    reflection: true,
    burst: true,
    /** The room set (glow, pools); off = a flat fill. */
    set: true,
    timing: false,
    /** Track the tightest gaps: pieces to cans, and pieces to each other. */
    clearance: false,
    samples: [] as number[],
  };
  let tightest = Infinity;
  let closest = Infinity;
  const glx = renderer.getContext();
  const timer =
    glx instanceof WebGL2RenderingContext
      ? (glx.getExtension("EXT_disjoint_timer_query_webgl2") as {
          TIME_ELAPSED_EXT: number;
          GPU_DISJOINT_EXT: number;
        } | null)
      : null;
  const pendingQueries: WebGLQuery[] = [];
  const labBegin = (): WebGLQuery | null => {
    if (!timer || !(glx instanceof WebGL2RenderingContext)) return null;
    const q = glx.createQuery();
    if (q) glx.beginQuery(timer.TIME_ELAPSED_EXT, q);
    return q;
  };
  const labEnd = (q: WebGLQuery): void => {
    if (!timer || !(glx instanceof WebGL2RenderingContext)) return;
    glx.endQuery(timer.TIME_ELAPSED_EXT);
    pendingQueries.push(q);
  };
  const labPoll = (): void => {
    if (!timer || !(glx instanceof WebGL2RenderingContext)) return;
    const disjoint = glx.getParameter(timer.GPU_DISJOINT_EXT) as boolean;
    while (pendingQueries.length) {
      const q = pendingQueries[0];
      if (!glx.getQueryParameter(q, glx.QUERY_RESULT_AVAILABLE)) break;
      const ns = glx.getQueryParameter(q, glx.QUERY_RESULT) as number;
      if (!disjoint) lab.samples.push(ns / 1e6);
      glx.deleteQuery(q);
      pendingQueries.shift();
    }
  };

  /* Per frame. */
  const clock = createFrameClock();
  let frames = 0;
  let stats: SceneStats = { calls: 0, triangles: 0 };
  let coveredFor = 0;
  /**
   * The first frame after the scene rested under the opaque sections: every
   * spring snaps to its target, so the strip of canvas that shows first is
   * already the new section's state (never the fan sliding into the return,
   * or the return's halo sliding back into the fan).
   */
  let resumed = false;

  const follow = (f: Follow): KovaMode => {
    if (f.pending !== f.mode && now >= f.switchAt) f.mode = f.pending;
    return f.mode;
  };

  /** The can cannot be seen: past the side of the frame, or shrunk to nothing. */
  const outOfSight = (c: CanObj): boolean => {
    if (c.s.scale.value < 0.02) return true;
    viewPos.copy(c.mesh.position).project(camera);
    return Math.abs(viewPos.x) > 1.25 || Math.abs(viewPos.y) > 2.4;
  };

  /**
   * The carousel and the line-up put a can on different sides of the screen.
   * Between them it must not fly across the Zero screen, so it leaves by its
   * own side and changes wings only once it is out of sight.
   */
  const changeWings = (c: CanObj, section: KovaSection, t: number): void => {
    if (options.motionOff || c.index === ZERO_INDEX || c.index === star) return;
    const toStage = section !== "hero";
    if (resumed) c.staged = toStage;
    if (c.staged === toStage || !outOfSight(c)) return;
    c.staged = toStage;
    const ring = global.ring.value;
    const p = toStage
      ? flightPoseFor(c.index, 0, ring, t)
      : zeroPose(c.index, ring, t);
    (["x", "y", "z", "rx", "ry", "rz", "scale", "lit"] as const).forEach((k) =>
      c.s[k].snap(p[k]),
    );
    c.wound = null;
  };

  const poseFor = (c: CanObj, section: KovaSection, t: number): Pose => {
    const state = useKova.getState();
    const ring = global.ring.value;
    if (
      (section === "zero" || section === "range") &&
      c.index !== star &&
      !c.staged &&
      !options.motionOff
    ) {
      return zeroPose(c.index, ring, t);
    }
    // A flavour past the stops still on stage past the hero: Zero's place,
    // for the moment before Zero takes over (`HAND`).
    if (c.index === star && star !== ZERO_INDEX && section !== "hero")
      return zeroPose(star, ring, t);
    // The others clear the stage for a hand-over.
    if (aside && c.index !== star && section === "hero")
      return zeroPose(c.index, ring, t);
    // Reduced motion: no flight. Zero holds its pose, the range shows the
    // formation at rest (lit), and the section change is a cut.
    if (options.motionOff && section === "zero")
      return zeroPose(c.index, ring, t);
    if (options.motionOff && section === "range") {
      const p = belowPose(c.index, ring, t);
      p.lit = 1;
      return p;
    }
    if (section === "zero" || section === "range") {
      return flightPoseFor(c.index, flightProgress(), ring, t);
    }
    if (section === "below") return belowPose(c.index, ring, t);
    if (section === "order") return encorePoseFor(c.index, t);
    return follow(c.follow) === "room"
      ? roomPose(c.index, state.active, ring, state.feature, t)
      : leavePose(c.index, ring, t);
  };

  /** The hero can goes to its place on the next screen with the scroll. */
  const leavePose = (i: number, ring: number, t: number): Pose => {
    const p = carouselPose(i, ring, t);
    const out = leavingHero();
    // The can in front leads the way: Zero, or a flavour past the stops
    // until Zero takes over from it (`HAND`).
    if (out <= 0 || Math.abs(wrapOffset(i - ring)) > 0.5) return p;
    const to = zeroPose(star, ring, t);
    const mix = (a: number, b: number): number => a + (b - a) * out;
    return {
      ...p,
      x: mix(p.x, to.x),
      y: mix(p.y, to.y),
      z: mix(p.z, to.z),
      rx: mix(p.rx, to.rx),
      rz: mix(p.rz, to.rz),
      scale: mix(p.scale, to.scale),
    };
  };

  const night = new Dusk();

  const POSE_KEYS = ["x", "y", "z", "rx", "ry", "rz", "scale", "lit"] as const;
  /**
   * Who leads, and whether the others stand aside. A flavour past the stops
   * with the scroll going on: the others leave, and once none can be seen the
   * scene asks for the hand-over.
   */
  const cast = (section: KovaSection): void => {
    const was = useKova.getState();
    const leaving = section !== "hero" || was.heroExit > HAND.clear;
    if (was.active > ZERO_INDEX && was.mode === "carousel" && leaving) {
      const unseen =
        (section !== "hero" && section !== "zero") ||
        cans.every((c) => c.index === was.active || outOfSight(c));
      if (unseen) was.handOver();
    }
    const state = useKova.getState();
    star =
      state.active > ZERO_INDEX && state.mode === "carousel"
        ? state.active
        : ZERO_INDEX;
    const out = section === "hero" && state.heroExit > HAND.clear;
    if (!out) handed = false;
    aside = out && (star !== ZERO_INDEX || handed);
  };
  /** Zero takes the stage from the can on it, where it is and as it moves. */
  const beginHandOver = (section: KovaSection, t: number): void => {
    const host = cans[handFrom];
    const zero = cans[ZERO_INDEX];
    handFrom = -1;
    if (host === zero) return;
    const delta = wrapOffset(ZERO_INDEX - host.index);
    global.ring.snap(global.ring.target + delta);
    // (The name is away by now: `HERO_LEFT` comes before the hand-over.)
    global.title.snap(global.title.target + delta);
    POSE_KEYS.forEach((k) => {
      zero.s[k].value = host.s[k].value;
      zero.s[k].velocity = host.s[k].velocity;
      zero.s[k].target = host.s[k].target;
    });
    zero.wound = null;
    // The rest of the ring is round Zero now: each to its new side, unseen
    // (they had left the frame before the scene asked for the hand-over).
    handed = true;
    cans.forEach((c) => {
      if (c === zero) return;
      const p = zeroPose(c.index, global.ring.value, t);
      POSE_KEYS.forEach((k) => c.s[k].snap(p[k]));
      c.wound = null;
    });
    // Zero was a neighbour a frame ago: that jump is not motion to blur.
    cutBlur = true;
    // Past the Zero screen there is no one to see the turn.
    if (options.motionOff || (section !== "hero" && section !== "zero")) return;
    ghost = host;
    hand.snap(0);
    hand.set(1);
    // The cut: through the axis, across the line of sight, so all that faces
    // the lens is still the old can.
    cutQuat.copy(host.mesh.quaternion);
    cutAxis.set(0, 1, 0).applyQuaternion(cutQuat);
    cutWorld.copy(camera.getWorldPosition(viewPos)).sub(host.mesh.position);
    cutWorld.addScaledVector(cutAxis, -cutWorld.dot(cutAxis)).normalize();
    cutLocal.copy(cutWorld).applyQuaternion(cutQuat.invert());
    queueSweep(zero, 1, HAND.sweep);
    // Its own ingredients for the old can's, as on a step.
    if (section === "hero") queueBurst(host.mesh.position, 0.75, 0, HAND.burst);
  };
  /** The old can turns with Zero as one can until its half has gone round. */
  const followHandOver = (): void => {
    if (!ghost) return;
    const zero = cans[ZERO_INDEX];
    if (hand.value >= 0.5 || hand.value === 0) {
      zero.cut.constant = UNCUT;
      ghost.cut.constant = UNCUT;
      ghost.cut.normal.set(0, 1, 0);
      zero.cut.normal.set(0, 1, 0);
      ghost = null;
      return;
    }
    const m = ghost.mesh;
    m.position.copy(zero.mesh.position);
    m.quaternion.copy(zero.mesh.quaternion);
    m.scale.copy(zero.mesh.scale);
    m.visible = zero.mesh.visible;
    const from = zero.uniforms;
    const to = ghost.uniforms;
    to.uLit.value = from.uLit.value;
    to.uDusk.value = from.uDusk.value;
    to.uAim.value = from.uAim.value;
    to.uOpen.value = from.uOpen.value;
    to.uSweep.value = from.uSweep.value;
    to.uSweepAmt.value = from.uSweepAmt.value;
    to.uWarp.value.copy(from.uWarp.value);
    to.uTwist.value = from.uTwist.value;
    cutWorld.copy(cutLocal).applyQuaternion(zero.mesh.quaternion);
    const at = cutWorld.dot(zero.mesh.position);
    ghost.cut.normal.copy(cutWorld);
    ghost.cut.constant = -at;
    zero.cut.normal.copy(cutWorld).negate();
    zero.cut.constant = at;
  };

  /** The cans bend with their speed in the hero and as they drop into the line-up. */
  let warping = false;
  const applyPose = (c: CanObj, p: Pose, dt: number): void => {
    const s = c.s;
    s.x.set(p.x, p.cfg);
    s.y.set(p.y, p.cfg);
    s.z.set(p.z, p.cfg);
    s.rx.set(p.rx, p.cfg);
    s.rz.set(p.rz, p.cfg);
    // Yaw: take the short way to the target. Not in the line-up's flight: there
    // the cans spin whole turns with the scroll, and a fast scroll runs more than
    // half a turn ahead of the spring, whose short way is then backwards. So the
    // target is wound on by as much as the scroll turned it.
    const from = c.wound === null ? s.ry.value : s.ry.target;
    const dy = p.ry - from;
    s.ry.set(
      p.wind && c.wound !== null
        ? from + p.ry - c.wound
        : from + Math.atan2(Math.sin(dy), Math.cos(dy)),
      p.cfg,
    );
    c.wound = p.wind ? p.ry : null;
    s.scale.set(p.scale, p.cfg);
    s.lit.set(p.lit);
    if (options.motionOff || resumed)
      Object.values(s).forEach((sp) => sp.snap(sp.target));
    else Object.values(s).forEach((sp) => sp.update(dt));
    c.mesh.position.set(s.x.value, s.y.value, s.z.value);
    // (Zero's turn of a hand-over is about its own axis: yaw goes first.)
    const turn = c.index === ZERO_INDEX ? Math.PI * 2 * hand.value : 0;
    c.mesh.rotation.set(s.rx.value, s.ry.value + turn, s.rz.value, "ZXY");
    const sc = Math.max(0, s.scale.value);
    c.mesh.scale.setScalar(sc);
    c.mesh.visible = sc > 0.01;
    const k = warping ? 1 : 0;
    if (options.motionOff || resumed) c.warp.reset();
    else {
      c.warp.update(
        s.x.velocity * k,
        s.y.velocity * k,
        s.z.velocity * k,
        c.mesh.quaternion,
        dt,
      );
    }
    c.uniforms.uLit.value = THREE.MathUtils.clamp(s.lit.value, 0, 1);
    c.uniforms.uDusk.value =
      c.index === useKova.getState().active ? night.dusk : 0;
    c.uniforms.uAim.value = night.aim;
    c.uniforms.uOpen.value = night.open;
  };

  const applySweep = (c: CanObj, dt: number): void => {
    const sw = c.sweep;
    if (sw.at >= 0 && now >= sw.at) {
      sw.at = -1;
      sw.spring.snap(0);
      sw.spring.set(1);
    }
    sw.spring.update(dt);
    const v = THREE.MathUtils.clamp(sw.spring.value, 0, 1);
    const from = 1.15 * -sw.dir;
    c.uniforms.uSweep.value = from + 2.3 * sw.dir * v;
    c.uniforms.uSweepAmt.value = Math.sin(Math.PI * v) * 0.95;
  };

  const casters = cyc.uniforms.uCasters.value;
  const camOffset = new THREE.Vector3();
  const camAt = new THREE.Vector3();
  const frameAt = new THREE.Vector3();
  /** Time since the last drawn frame (the draw gate may skip ticks). */
  let sinceDraw = 0;
  let blurFrames = 0;
  /** When the loader let go (s, scene clock); -1 = not yet. */
  let releasedAt = -1;
  /** A can changed places unseen this frame: the blur pass forgets where it was. */
  let cutBlur = false;

  const tick = (nowMs: number): void => {
    if (disposed || renderer.getContext().isContextLost()) return;
    const { dt, t } = clock.tick(nowMs);
    now = t;
    const state = useKova.getState();
    // Covered by the opaque sections below for a moment: rest the GPU (the
    // canvas is not visible, so nothing goes stale on screen).
    const rested = coveredFor > 0.4;
    coveredFor = state.covered ? coveredFor + dt : 0;
    if (coveredFor > 0.4) {
      frames += 1;
      return;
    }
    resumed = rested;
    if (options.motionOff) swapS.snap(1);
    else swapS.update(dt);

    const section = state.section;
    const active = state.active;
    pointer.update(dt, t);
    if (options.motionOff) global.ring.snap(global.ring.target);
    else global.ring.update(dt);
    if (options.motionOff || resumed) global.title.snap(global.title.target);
    else global.title.update(dt);

    // The tour: the title's letters and the light read one position between its stops.
    global.stop.set(state.mode === "room" ? state.feature : -1);
    if (options.motionOff || resumed) global.stop.snap(global.stop.target);
    else global.stop.update(dt);
    night.update(global.stop.value, global.stop.target);
    warping = section === "hero" || section === "range";
    cast(section);
    if (handFrom >= 0) beginHandOver(section, t);
    if (options.motionOff || resumed) hand.snap(0);
    else hand.update(dt);
    // Once round is where it began.
    if (hand.value === 1) hand.snap(0);
    cans.forEach((c) => {
      changeWings(c, section, t);
      applyPose(c, poseFor(c, section, t), dt);
      applySweep(c, dt);
    });
    followHandOver();
    // The neighbours' rims take the stage's light (iteration 6: no neon):
    // the can's own colour, two-thirds desaturated, mixed into the warm
    // back light and the hero's wash, at a quieter level.
    stageRim.setRGB(1, 0.93, 0.84).lerp(glowColour, 0.35);
    cans.forEach((c, k) => {
      const own = ownRim[k];
      const l = 0.2126 * own.r + 0.7152 * own.g + 0.0722 * own.b;
      c.uniforms.uRim.value
        .setRGB(l, l, l)
        .lerp(own, 0.35)
        .lerp(stageRim, 0.5)
        .multiplyScalar(0.78);
    });
    // Aerial perspective on the far ring: the cans past the first pair sink
    // into the stage's air (never a black cut-out half hidden behind a
    // neighbour), and on phones, the cheap depth of field.
    // The line-up is a group portrait: every label sharp once they stand.
    // The order block is drawn sharp throughout (no lens blur there).
    const lensBlur =
      section === "below" || section === "order"
        ? 0
        : section === "range"
          ? 1 - THREE.MathUtils.smoothstep(flightProgress(), 0.4, LOCKED)
          : 1;
    const ringOn = section === "hero" && follow(rigFollow) === "carousel";
    camera.updateMatrixWorld();
    cans.forEach((c) => {
      // (The old can of a hand-over is one can with Zero: in front, clear.)
      const ao = c === ghost ? 0 : Math.abs(wrapOffset(c.index - global.ring.value));
      c.uniforms.uHazeAmt.value = ringOn
        ? THREE.MathUtils.smoothstep(ao, 1.1, 1.8) * 0.3
        : 0;
      c.uniforms.uHaze.value.copy(hazeColour);
      if (budget.dof === "cheap") {
        const v = viewPos
          .copy(c.mesh.position)
          .applyMatrix4(camera.matrixWorldInverse);
        const d = Math.max(-v.z, 0.1);
        const coc = Math.max(
          Math.abs(d - global.focus.value) / d - DEAD_ZONE,
          0,
        );
        // CoC (px at 1440) → a mip bias on the print: ~1 level per 4 px.
        c.uniforms.uDefocus.value = lab.dof
          ? Math.min(3, (coc * APERTURE_PX * lensBlur) / 4)
          : 0;
      }
    });

    // Rig: under the hero can in the carousel; sinks / rises away otherwise.
    const rigMode = follow(rigFollow);
    const rigHome = section === "hero" && rigMode === "carousel";
    const exit = leavingHero();
    rigS.pedestal.set(rigHome ? PEDESTAL_HOME - exit * EXIT.sink : -4.2);
    rigS.emitter.set(EMITTER_Y + (rigHome ? exit : 1) * EXIT.rise);
    rigS.emitterScale.set(
      rigHome ? 1 - THREE.MathUtils.smoothstep(exit, 0.1, 0.85) : 0,
    );
    rigS.glow.set(rigHome ? 1 : 0);
    const ordering = section === "order";
    if (!ordering) beamFresh = true;
    const chosen = state.orderFlavour;
    floodTarget.copy(
      FLOODS[
        ordering ? chosen : section === "range" ? uiFlavour(state) : active
      ],
    );
    glowColour.lerp(floodTarget, perFrame(ordering ? 0.045 : 0.08, dt));
    keepPure(glowColour, floodTarget);
    const flooded = section === "hero" && state.mode === "room";
    global.flood.set(flooded ? 1 : 0, flooded ? SPRINGS.exit : SPRINGS.fade);
    // The flight (iteration 9): from the range's entrance on, the smoke is
    // blown apart (not faded) and the giant type scatters with it.
    const fp = flightProgress();
    const flying =
      (section === "zero" && state.rangeEnter > 0) || section === "range";
    // The line-up's can under the pointer comes off the floor; nothing does while the row moves.
    const rowUp = rowStands(state);
    if (!rowUp && state.rowPick >= 0) state.setRowPick(-1);
    const picked = rowUp ? state.rowPick : -1;
    floorType.update(rowUp ? picked + 1 : -1, dt, options.motionOff || resumed);
    rowLift.forEach((sp, i) => {
      // Yuzu Basil stands hidden behind Zero, and rises with it.
      sp.set(i === picked || (i === ROW_REST && picked === ZERO_INDEX) ? 1 : 0);
      if (options.motionOff || resumed) sp.snap(sp.target);
      else sp.update(dt);
    });
    const smokeOn =
      section === "zero" || (section === "range" && state.rangeEnter < 0.995);
    // (Reduced motion: no blast; the smoke goes with the section, a cut.)
    global.blast.set(
      flying && !options.motionOff
        ? THREE.MathUtils.smoothstep(state.rangeEnter, 0.03, 0.8)
        : 0,
    );
    const smokeShown = options.motionOff ? section === "zero" : smokeOn;
    global.zero.set(smokeShown ? 1 : 0);
    // Back up in the hero it goes at once: the flavour's name stands there.
    global.giant.set(
      smokeShown ? 1 : 0,
      section === "hero" ? TITLE_OUT : SPRINGS.fade,
    );
    // (Only once the line-up is off the screen: it leaves in full light.)
    global.dark.set(
      section === "below" && useKova.getState().rangeExit > 0.98 ? 0.6 : 0,
    );
    // Scroll-down-to-leave: the pull eases the push out (up to 35 %) and
    // the can shrinks a little (roomPose), the reverse transition begun;
    // released under the threshold, both spring back.
    const pull = flooded ? state.roomPull : 0;
    // While pulling it follows the hand (the scroll spring); released or
    // committed, the soft push spring carries it.
    global.push.set(
      flooded ? 1 - 0.35 * pull : 0,
      pull > 0.001 ? SPRINGS.scroll : SPRINGS.push,
    );
    global.close.set(
      section === "hero" && !flooded ? 1 - exit : 0,
      exit > 0 ? SPRINGS.scroll : SPRINGS.push,
    );
    global.stand.set(section === "below" ? 1 : flying ? standing(fp) : 0);
    global.lean.set(flying || section === "below" ? leaning() : 0);
    global.roomLight.set(flooded ? 1 : 0);
    global.assemble.set(
      section === "zero" || section === "range"
        ? (state.zeroProgress > 0.1 && global.away.value > 0.95 ? 1 : 0) *
            (1 - THREE.MathUtils.smoothstep(state.rangeEnter, 0.02, 0.5))
        : section === "hero"
          ? 0
          : 1,
      // It plays through, so no letter is left hanging where the scroll stops;
      // the flight takes it apart with the scroll, as before.
      state.rangeEnter > 0 ? SPRINGS.scroll : ASSEMBLE,
    );
    global.refl.set(
      section === "hero" || ordering || section === "below"
        ? 1
        : flying
          ? THREE.MathUtils.smoothstep(fp, 0.25, 0.55)
          : 0,
    );
    global.air.set(
      section === "hero"
        ? flooded
          ? 0.7
          : 1
        : section === "zero"
          ? 0.5
          : section === "range"
            ? 1
            : ordering
              ? 0.45
              : 0,
    );
    // The title stands only over the open carousel, and comes round once the
    // loader has let go.
    if (releasedAt < 0 && state.ready) {
      releasedAt = now;
      // The first burst: the hero can throws its ingredients as the loader's
      // opening passes it by.
      queueBurst(
        heroHome,
        FIRST_BURST.power,
        0,
        options.settled ? 0.2 : FIRST_BURST_DELAY,
      );
      burstIntro = true;
    }
    const named =
      rigHome &&
      state.mode === "carousel" &&
      state.heroExit < HERO_LEFT &&
      global.giant.value < 0.05 &&
      global.roomAway.value > 0.5 &&
      (options.settled || (releasedAt >= 0 && now - releasedAt > TITLE.delay));
    // Past the hero it has to be gone before the next screen's own type comes.
    global.away.set(named ? 0 : 1, section === "hero" ? TITLE_AWAY : TITLE_OUT);
    // The opened can's title comes round as the can arrives.
    global.roomAway.set(
      flooded && global.away.value > 0.8 && global.flood.value > 0.55 ? 0 : 1,
      flooded ? TITLE_AWAY : TITLE_OUT,
    );
    const springs = [
      global.away,
      global.roomAway,
      rigS.pedestal,
      rigS.emitter,
      rigS.emitterScale,
      rigS.glow,
      global.flood,
      global.zero,
      global.giant,
      global.dark,
      global.push,
      global.close,
      global.stand,
      global.lean,
      global.roomLight,
      global.focus,
      global.air,
      global.assemble,
      global.refl,
      global.blast,
      global.wash,
    ];
    springs.forEach((sp) =>
      options.motionOff || resumed ? sp.snap(sp.target) : sp.update(dt),
    );
    rig.pedestal.position.y = rigS.pedestal.value;
    rig.emitter.position.y = rigS.emitter.value;
    // Below the floor plane it is all clipped: skip the draw.
    rig.pedestal.visible = rigS.pedestal.value > FLOOR_Y;
    const es = THREE.MathUtils.clamp(rigS.emitterScale.value, 0, 1.2);
    rig.emitter.scale.setScalar(EMITTER_SCALE * es);
    rig.emitter.visible = es > 0.01;
    const glow = Math.max(0, rigS.glow.value);
    rig.setGlow(glow, glowColour);
    title.update(global.title.value, global.away.value);
    if (stopsFor !== active) {
      stopsFor = active;
      FEATURES.forEach((_, k) =>
        roomTitle.tint(N + k, FLAVOURS[active].accent),
      );
    }
    for (let i = 0; i < N + FEATURES.length; i += 1) {
      const place = i < N ? (i === active ? -1 : Infinity) : i - N;
      roomTitle.show(i, place - global.stop.value, global.roomAway.value);
    }
    switches.update(
      dt,
      rigS.pedestal.value - PEDESTAL_HOME,
      glow,
      ACCENTS[active],
      switchHover !== 0 ? switchHover : state.aim,
      pointer,
      options.motionOff || resumed,
    );
    lamps.update(global.ring.value, glow, lampHover, perFrame(0.16, dt));
    rig.syncReflection();
    if (reflection) rig.reflection.visible = false;
    // The air the far cans sink into: black, with a trace of the flavour.
    hazeColour.copy(glowColour).multiplyScalar(0.03 * glow);

    // The plot: rims flare when a can lands; the right rim and the floor
    // bounce carry the flavour (the flood's colour in the room).
    if (flareAt >= 0 && now >= flareAt) {
      flareAt = -1;
      flare.snap(0);
      flare.set(1);
    }
    flare.update(dt);
    const flash = Math.sin(Math.PI * THREE.MathUtils.clamp(flare.value, 0, 1));
    const floodAmt = THREE.MathUtils.clamp(global.flood.value, 0, 1);
    rimR.color.copy(glowColour).lerp(WHITE, 0.45);
    // In the room both rims are the glow behind the can, so they match.
    backLight.copy(floodTarget).multiplyScalar(2.4).lerp(WHITE, 0.45);
    rimL.color.copy(RIM_COOL).lerp(backLight, floodAmt);
    rimR.color.lerp(backLight, floodAmt);
    rimL.intensity = LIGHTS.rim * (1 + 0.6 * flash + 0.7 * floodAmt);
    rimR.intensity = LIGHTS.rim * (1 + 0.9 * flash + 0.7 * floodAmt);
    rimR.position.y = THREE.MathUtils.lerp(2.2, 1.6, floodAmt);
    keyLight.position.x = -3.2 * (1 - floodAmt);
    bounce.groundColor
      .copy(glowColour)
      .multiplyScalar(glow)
      .lerp(floodTarget, floodAmt)
      .multiplyScalar(LIGHTS.bounce * (1 + 0.6 * floodAmt));
    bounce.intensity = 1;

    // The rig's lights: the emitter's warm white just under its ring, the
    // pedestal ring's colour just above the top disc.
    const heroCan = cans[active].mesh;
    emitterLight.position.set(0, rigS.emitter.value - 0.05, 0.05);
    emitterLight.intensity = LIGHTS.emitter * glow * Math.min(1, es);
    const pedTop = rigS.pedestal.value + 0.02;
    ringLight.position.set(0, pedTop + 0.1, 0.12);
    ringLight.color.copy(glowColour).lerp(WHITE, 0.35);
    ringLight.intensity = LIGHTS.ring * glow;
    // The hero can's shadow on the top disc: strong when it hovers close.
    const gap = heroCan.position.y - heroCan.scale.y * CAN_HALF - pedTop;
    rig.setCanShadow(
      heroCan.position.x,
      heroCan.position.z,
      glow *
        THREE.MathUtils.clamp(1 - gap / 0.9, 0, 1) *
        (1 -
          THREE.MathUtils.smoothstep(Math.abs(heroCan.position.x), 0.15, 0.5)),
    );

    // The stage: the strip and its wash in the flavour colour, the ring's
    // pool, the pedestal's footprint, a soft blob shadow under every can.
    const u = cyc.uniforms;
    u.uTime.value = options.motionOff ? 0 : t;
    u.uFrame.value = frames % 997;
    stripColour.copy(glowColour).multiplyScalar(LIGHTS.strip * glow);
    strip.setColour(stripColour);
    u.uGlow.value.copy(glowColour).multiplyScalar(0.9 * glow);
    u.uRing.value.copy(glowColour).lerp(WHITE, 0.3).multiplyScalar(glow);
    u.uPedestal.value = THREE.MathUtils.clamp(
      1 - (PEDESTAL_HOME - rigS.pedestal.value) / 0.6,
      0,
      1,
    );
    u.uFloodColor.value.lerp(floodTarget, perFrame(0.2, dt));
    u.uFlood.value = Math.max(0, global.flood.value);
    u.uFloodAt.value.set(0, 0.6);
    // The room set: a round glow straight behind the can and the key's pool
    // under it. Nothing to one side: the light mirrors about the can.
    const heroPos = cans[active].mesh.position;
    u.uSet.value.set(
      (heroPos.x - camera.position.x) /
        Math.min(heroPos.z - camera.position.z, -0.5),
      (view.portrait ? 2.5 : 1.85) - DUSK.sink * night.dusk,
    );
    u.uKeyAt.value.set(heroPos.x, heroPos.z);
    u.uSetOn.value = lab.set ? 1 : 0;
    u.uDusk.value = night.dusk;
    u.uEmber.value = night.ember;
    u.uZero.value = THREE.MathUtils.clamp(global.zero.value, 0, 1);
    u.uDark.value = THREE.MathUtils.clamp(global.dark.value, 0, 1);
    // The world's colour (iteration 9). Hero: the active flavour floods the
    // floor and the backdrop (a wash, not a tint). The flight: the blast
    // reveals a new world and it travels through the journey's colours,
    // floor and backdrop a step apart (a gradient between two hues).
    const blast = THREE.MathUtils.clamp(global.blast.value, 0, 1);
    if (flying || section === "below") {
      // (Reduced motion: static colours — the journey's last, no travel.)
      const j = options.motionOff
        ? 1
        : THREE.MathUtils.clamp(fp / LOCKED, 0, 1);
      journeyWash(j, washTargetA);
      journeyWash(j + 0.08, washTargetB);
      // A picked can lights the whole room in its own colour.
      if (picked >= 0) {
        washTargetA.copy(WASHES[picked]);
        washTargetB.copy(washTargetA);
      }
    } else {
      washTargetA.copy(
        WASHES[section === "zero" ? ZERO_INDEX : ordering ? chosen : active],
      );
      washTargetB.copy(washTargetA);
    }
    const washRate = perFrame(
      rowUp ? 0.1 : flying ? 0.2 : ordering ? 0.045 : 0.07,
      dt,
    );
    washA.lerp(washTargetA, options.motionOff || resumed ? 1 : washRate);
    washB.lerp(washTargetB, options.motionOff || resumed ? 1 : washRate);
    keepPure(washA, washTargetA);
    keepPure(washB, washTargetB);
    global.wash.set(
      // Full outside the hero: under the Zero smoke it waits to be uncovered
      // (the neutral key instead showed as a grey floor in the first gap).
      // In the hero it comes up with the rig, at the loader's release; shutting
      // the can it must not wait for it, or the floor stands there grey.
      section === "hero" && (flooded || releasedAt < 0 || now - releasedAt < 3)
        ? glow
        : 1,
    );
    const washAmt = THREE.MathUtils.clamp(global.wash.value, 0, 1);
    u.uWashAmt.value = washAmt;
    u.uWashA.value.copy(washA).multiplyScalar(washAmt);
    u.uWashB.value.copy(washB).multiplyScalar(washAmt);
    // The grade's accent (iteration 10): one luminous source per world on
    // the backdrop, behind the subject. Hero: behind the can, over the
    // halo's beam. Flight: behind the formation's hero, rising with it.
    const lead = cans[ordering ? chosen : star].mesh.position;
    const inFlight = flying || section === "below";
    const standAmt = inFlight
      ? THREE.MathUtils.clamp(global.stand.value, 0, 1)
      : 0;
    watchLandings(flying && !options.motionOff && !resumed);
    const landing = updateHits();
    // The line-up leaving: its floor, a sheet, tips over backwards (`LEAN`).
    const gone = inFlight ? THREE.MathUtils.clamp(global.lean.value, 0, 1) : 0;
    // The line-up leaving: its floor, a sheet, tips over backwards (`LEAN`).
    const sheet = sheetOf(view);
    // The turn follows the scroll itself, not a spring after it: a turn
    // that lags the page runs ahead of the words block on the way back up.
    const turned = inFlight ? THREE.MathUtils.clamp(leaningNow(), 0, 1) : 0;
    const tip = options.motionOff ? 0 : sheet.angle * tipped(turned);
    accentS.x.set(
      inFlight
        ? 0
        : ordering
          ? THREE.MathUtils.clamp(lead.x * 0.8, -2.2, 2.2)
          : 0,
    );
    accentS.y.set(
      // (Up the wall as the floor tips: the backdrop itself stays put.)
      (inFlight || ordering
        ? view.portrait
          ? 1.9
          : 1.45
        : view.portrait
          ? 2.4
          : 2.0) +
        Math.tan(tip) * 10.6,
    );
    accentS.x.update(dt);
    accentS.y.update(dt);
    if (options.motionOff || resumed) {
      accentS.x.snap(accentS.x.target);
      accentS.y.snap(accentS.y.target);
    }
    u.uAccent.value.set(
      accentS.x.value,
      accentS.y.value,
      1 + 0.6 * standAmt + HIT.flare * landing * standAmt,
    );
    u.uStand.value = standAmt;
    // The blast's centre: where the Zero can stood (screen uv).
    blastWorld.set(0, onAxis(ZERO_Z), ZERO_Z).project(camera);
    u.uBlast.value = blast;
    u.uBlastAt.value.set(blastWorld.x * 0.5 + 0.5, blastWorld.y * 0.5 + 0.5);
    // The launch's hard beat: a shock from the Zero can as the blast goes,
    // once per pass forward (re-armed when the page scrolls back up).
    if (
      flying &&
      !options.motionOff &&
      state.rangeEnter > 0.06 &&
      launchArmed
    ) {
      launchArmed = false;
      fireShock(0.9);
      queueSweep(cans[ZERO_INDEX], 1, 0.05);
    } else if (!flying || state.rangeEnter < 0.02) {
      launchArmed = true;
    }
    for (let k = 0; k < MAX_CASTERS; k += 1) {
      const c = cans[k];
      const v = casters[k];
      if (!c || !c.mesh.visible) {
        v.set(0, 0, 0, 0);
        continue;
      }
      const m = c.mesh;
      const h = m.position.y - m.scale.y * CAN_HALF * 0.85 - FLOOR_Y;
      // The hero can over the pedestal throws onto the disc, not the floor.
      // The Zero stage has no floor: no shadow until the line-up stands on one.
      const overRig =
        c.index === active && rigHome
          ? 0
          : section === "zero" || section === "range"
            ? THREE.MathUtils.smoothstep(fp, 0.25, 0.5)
            : 1;
      const lit = THREE.MathUtils.clamp(c.s.lit.value, 0, 1);
      v.set(
        m.position.x,
        m.position.z,
        Math.max(0, h),
        // (The order's cans stand on drums: no shadow on the floor under them.)
        h > -0.2 && !ordering ? overRig * m.scale.y * (0.35 + 0.35 * lit) : 0,
      );
    }
    // The air: shafts and the beam in the rig's light, mist and fizz lit by
    // the stage (the flood's colour in the room).
    const air = THREE.MathUtils.clamp(global.air.value, 0, 1);
    const airTint = stripColour.copy(glowColour).lerp(floodTarget, floodAmt);
    shafts.uniforms.uTime.value = u.uTime.value;
    // The haze shafts stay on in the room (the flood's colour, softer):
    // the set keeps its air.
    const shaftAmt = Math.max(glow, 0.65 * floodAmt);
    shafts.uniforms.uColor.value.copy(airTint).multiplyScalar(0.11 * shaftAmt);
    shafts.uniforms.uEven.value = floodAmt;
    shafts.mesh.visible = shaftAmt > 0.01;
    beam.uniforms.uColor.value
      .copy(airTint)
      .lerp(WHITE, 0.3)
      .multiplyScalar(0.022 * glow * es);
    beam.place(rigS.emitter.value - 0.03, pedTop);
    beam.mesh.visible = glow * es > 0.01;
    mist.uniforms.uTime.value = u.uTime.value;
    mist.uniforms.uAmount.value = air;
    mist.uniforms.uColor.value
      .copy(airTint)
      .multiplyScalar(0.035 + 0.04 * floodAmt);
    mist.mesh.visible = air > 0.01;
    fizz.uniforms.uTime.value = u.uTime.value;
    fizz.uniforms.uAmount.value = air;
    fizz.uniforms.uColor.value.setRGB(1, 0.97, 0.92).lerp(airTint, 0.3);
    fizz.mesh.visible = air > 0.01;
    // Focus: the hero over the rig; the room can after the push; further
    // back for the scroll sections. Racks with a spring.
    // Autofocus on the subject: the hero (or Zero) can's distance, so the
    // print is sharp on every layout; the spring makes each change a rack.
    const followHero = flying && fp < LOCKED - 0.12;
    if (ordering) {
      // The return: autofocus rides the can that stops.
      viewPos
        .copy(cans[chosen].mesh.position)
        .applyMatrix4(camera.matrixWorldInverse);
      global.focus.set(Math.max(-viewPos.z, 1));
    } else if (section === "hero" || section === "zero" || followHero) {
      // (The flight: the hero leads, the focus rides it until the lock,
      // then racks out to the formation.)
      const subject = cans[section === "hero" ? active : star].mesh;
      viewPos.copy(subject.position).applyMatrix4(camera.matrixWorldInverse);
      global.focus.set(Math.max(-viewPos.z, 1));
    } else if (flying || section === "below") {
      // The locked fan (iteration 10): the hero stands in front of it, so
      // the focus sits between them, nearer the hero — both read sharp,
      // the outer ribs soften a touch (depth, not blur).
      viewPos
        .copy(cans[ZERO_INDEX].mesh.position)
        .applyMatrix4(camera.matrixWorldInverse);
      const heroD = -viewPos.z;
      let fan = 0;
      cans.forEach((c) => {
        if (c.index === ZERO_INDEX) return;
        viewPos.copy(c.mesh.position).applyMatrix4(camera.matrixWorldInverse);
        fan += -viewPos.z;
      });
      fan /= Math.max(1, cans.length - 1);
      global.focus.set(Math.max(1, heroD + (fan - heroD) * 0.5));
    } else {
      global.focus.set(8.6);
    }
    // (Along the line-up the bubbles rise behind the cans: they are in focus there.)
    fizz.uniforms.uRow.value = standAmt;
    fizz.uniforms.uFocus.value = THREE.MathUtils.lerp(
      global.focus.value,
      ROW_FIZZ_FOCUS,
      standAmt,
    );
    fizz.uniforms.uScale.value =
      view.bufferW /
      view.aspect /
      (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));

    const zeroOn = THREE.MathUtils.clamp(global.giant.value, 0, 1);
    giant.setOpacity(
      zeroOn * (1 - THREE.MathUtils.smoothstep(blast, 0.2, 0.75)),
    );
    giant.setAssemble(THREE.MathUtils.clamp(global.assemble.value, 0, 1));
    // The smoke before the can comes up with the lettering, the leaves after it.
    const front = frontSmoke.uniforms;
    front.uTime.value = u.uTime.value;
    front.uBlast.value = blast;
    front.uFieldOn.value = u.uFieldOn.value;
    front.uField.value = u.uField.value;
    front.uAmount.value = u.uZero.value * zeroOn;
    // The order (iteration 18): the drums rise, the beam, the orbs, and the
    // Zero smoke again, behind and in front, in the chosen flavour's colour.
    const orderRp = ordering
      ? options.motionOff
        ? 1
        : encoreProgress(state.orderEnter, state.orderProgress)
      : 0;
    const orderOn = ordering
      ? THREE.MathUtils.smoothstep(orderRp, 0.02, 0.35) *
        (1 - THREE.MathUtils.smoothstep(state.orderExit, 0.3, 0.9))
      : 0;
    // (Slow enough to read as the light changing, with the UI's colours.)
    const orderRate =
      options.motionOff || resumed || !ordering ? 1 : perFrame(0.045, dt);
    orderAccent.lerp(colourTmp.set(FLAVOURS[chosen].accent), orderRate);
    orderSmoke.lerp(
      colourTmp.set(FLAVOURS[chosen].color).multiplyScalar(0.26),
      orderRate,
    );
    orderFront.lerp(
      colourTmp.set(FLAVOURS[chosen].color).multiplyScalar(0.42),
      orderRate,
    );
    cyc.uniforms.uSmokeLit.value.copy(ordering ? orderSmoke : zeroSmoke);
    cyc.uniforms.uSmokeAsh.value.copy(ordering ? BLACK : zeroAsh);
    front.uLit.value.copy(ordering ? orderFront : zeroFront);
    if (ordering) {
      u.uZero.value = Math.max(u.uZero.value, 0.8 * orderOn);
      front.uAmount.value = Math.max(front.uAmount.value, 0.7 * orderOn);
      front.uTop.value = view.portrait ? 0.16 : 0.22;
    } else {
      front.uTop.value = view.smokeTop;
    }
    frontSmoke.mesh.visible = front.uAmount.value > 0.004 && blast < 0.6;
    orderSet.group.visible = orderOn > 0.001;
    if (orderSet.group.visible) {
      // Each drum under its can, where the can is now (its springs and
      // all): they come in, bob and swap as one.
      const sw = options.motionOff
        ? 1
        : THREE.MathUtils.smoothstep(swapS.value, 0, 1);
      cans.forEach((can, i) => {
        const d = orderDrums[i];
        const mesh = can.mesh;
        d.quaternion.copy(mesh.quaternion);
        drumUp.set(0, 1, 0).applyQuaternion(mesh.quaternion);
        const main =
          i === chosen ? (swapPrev >= 0 ? sw : 1) : i === swapPrev ? 1 - sw : 0;
        d.r = drumUnder(mesh.position, drumUp, mesh.scale.x, main, d.position);
        const place = i === chosen ? 0 : Math.max(1, orderAt[i]);
        // Its rings come on as it lands, with a flash on touching down.
        const a = orderArrive(place, orderRp);
        const touch =
          a > 0.8 && a < 1 ? Math.sin(Math.PI * ((a - 0.8) / 0.2)) : 0;
        d.lit =
          (THREE.MathUtils.smoothstep(a, 0.55, 1) + 1.4 * touch) *
          (mesh.visible ? 1 : 0);
      });
      // The beam stands still on the middle place: while two cans trade it
      // does not move or dim, only its colour turns with the flavour
      // (orderAccent). Out of a trade it eases after the chosen drum's bob,
      // never snapping to it.
      const trading = swapPrev >= 0 && sw < 1;
      const main = orderDrums[chosen];
      const follow =
        beamFresh || options.motionOff ? 1 : trading ? 0 : perFrame(0.08, dt);
      beamAt.lerp(main.position, follow);
      beamR += (main.r - beamR) * follow;
      beamTop += (cans[chosen].mesh.position.y - beamTop) * follow;
      beamFresh = false;
      orderSet.update({
        drums: orderDrums,
        chosen,
        accent: orderAccent,
        beamTop,
        beamAt,
        beamR,
        beam:
          THREE.MathUtils.smoothstep(orderRp, STOPPED - 0.06, STOPPED + 0.12) *
          orderOn,
      });
    }
    zeroLeaves.update(
      u.uTime.value,
      zeroOn *
        (blast > 0
          ? 1
          : THREE.MathUtils.smoothstep(global.assemble.value, 0.25, 1)),
      blast,
    );

    // The ingredient burst: fire a queued one, then step the physics around
    // the hero can (gathered away outside the hero section).
    const heroMesh = cans[active].mesh;
    // The intro's burst never lands in the visitor's first scroll: if they
    // are already scrolling away from the hero when it is due, it is dropped
    // (iteration 12 — it now fires 0.85 s after the release, inside the
    // window a quick visitor starts scrolling in).
    if (burstAt >= 0 && now >= burstAt && burstIntro && window.scrollY > 8) {
      burstAt = -1;
    }
    if (burstAt >= 0 && now >= burstAt) {
      burstAt = -1;
      // Lab mark: the hand-off timing probe measures ready → first burst.
      performance.mark("kova:burst");
      const recipe = INGREDIENTS[FLAVOURS[active].id] ?? [];
      if (burstOpen) {
        // Out of the open end: the can's axis, scaled to its half height.
        burstOrigin.copy(heroMesh.position);
        burstAxis
          .set(0, 1, 0)
          .applyQuaternion(heroMesh.quaternion)
          .multiplyScalar(CAN_HALF * heroMesh.scale.y);
      }
      burst.burst(
        burstOrigin,
        recipe,
        burstPower,
        burstDir,
        burstOpen ? burstAxis : undefined,
        burstIntro ? FIRST_BURST.pace : 1,
      );
      fireShock(
        burstOpen ? 1 : burstPower * 0.55,
        1,
        burstIntro ? FIRST_BURST.pace : 1,
      );
      if (!options.motionOff) flareAt = now;
    }
    // Where the pieces may rest and fly: clear of the header.
    const restHero = view.portrait ? REST.mobileHero : REST.desktopHero;
    const restRoom = view.portrait ? REST.mobileRoom : REST.desktopRoom;
    const roomAmt = THREE.MathUtils.clamp(global.roomLight.value, 0, 1);
    for (let k = 0; k < 4; k += 1) {
      restRect[k] = THREE.MathUtils.lerp(restHero[k], restRoom[k], roomAmt);
    }
    // The hero's title keeps its strip; the room has none.
    burstFrame.clear = view.clear;
    burstFrame.clearing = 1 - roomAmt;
    burstFrame.roll = ROOM.lean * roomAmt;
    burstFrame.wallTop = view.portrait ? REST.mobileWall : REST.desktopWall;
    cans.forEach((c, k) => {
      placeBody(canBodies[k], c.mesh, CAN_BODY, c.mesh.scale.x, dt);
      canBodies[k].radius += c.warp.reach;
    });
    placeBody(rigBodies.top, rig.pedestal, RIG_BODIES.top, 1, dt);
    placeBody(rigBodies.base, rig.pedestal, RIG_BODIES.base, 1, dt);
    placeBody(
      rigBodies.emitter,
      rig.emitter,
      RIG_BODIES.emitter,
      rig.emitter.scale.x,
      dt,
    );
    burst.group.visible = lab.burst;
    // The pieces stay readable in front of the lens.
    burst.setFocus(global.focus.value, PIECES_BLUR);
    post.setSpark(section === "hero" ? 1.9 : Infinity);
    burst.update(
      dt,
      t,
      heroMesh.position,
      heroMesh.scale.x * (view.portrait ? 0.7 : 1),
      // The feature tour is about the print: the pieces clear out of it.
      section === "hero" && state.feature < 0 && exit < 0.4,
      burstFrame,
    );
    if (lab.clearance) {
      tightest = Math.min(tightest, burst.clearance(bodies));
      closest = Math.min(closest, burst.spacing());
    }
    // The pressure wave follows the can it came from.
    let shockAmt = 0;
    if (shockAt >= 0) {
      const age = (now - shockAt) * shockPace;
      if (age > SHOCK.life) {
        shockAt = -1;
      } else {
        shockUv
          .copy(
            (section === "order" ? cans[state.orderFlavour].mesh : heroMesh)
              .position,
          )
          .project(camera);
        shockAmt =
          shockWave *
          SHOCK.refract *
          Math.exp(-age * 5) *
          THREE.MathUtils.smoothstep(age, 0, 0.03);
        shockFlash
          .copy(glowColour)
          .lerp(WHITE, 0.55)
          .multiplyScalar(
            SHOCK.flash * shockPower * Math.exp(-age * SHOCK.fade),
          );
        post.setShock(
          shockUv.x * 0.5 + 0.5,
          shockUv.y * 0.5 + 0.5,
          SHOCK.reach * (1 - Math.exp(-age * SHOCK.speed)),
          shockAmt,
          shockFlash,
        );
      }
    }
    if (shockAmt === 0)
      post.setShock(0.5, 0.5, 0, 0, shockFlash.setRGB(0, 0, 0));
    post.setWarp(
      section === "hero" && !options.motionOff && !resumed
        ? THREE.MathUtils.clamp(global.ring.velocity / STEP_SPEED, -1.4, 1.4)
        : 0,
    );
    if (options.motionOff) kick.snap(0);
    else kick.update(dt);

    // The planar reflection follows the hero can.
    if (reflection) {
      cans.forEach((c) => c.mesh.layers.disable(REFLECT_LAYER));
      if (section === "hero") heroMesh.layers.enable(REFLECT_LAYER);
      else if (ordering) cans[chosen].mesh.layers.enable(REFLECT_LAYER);
      else if (flying || section === "below")
        cans.forEach((c) => c.mesh.layers.enable(REFLECT_LAYER));
      u.uReflAmt.value =
        (0.42 + 0.2 * standAmt) *
        THREE.MathUtils.clamp(global.refl.value, 0, 1);
    }

    // The camera: a soft push into the room, and parallax from the pointer.
    // In the flight it takes part (iteration 9): dolly, orbit, roll, the
    // look-at leaning toward the hero, a slow track along the formation.
    // (Below the range the camera holds the flight's last frame: springing
    // home shifted the fan across the frame as the FAQ came up.)
    if (flying || section === "below") {
      flightCamera(section === "below" ? 1 : fp, view, camTarget);
    } else if (ordering) {
      encoreCamera(
        encoreProgress(state.orderEnter, state.orderProgress),
        view,
        camTarget,
      );
    } else {
      camTarget.dolly = 0;
      camTarget.truck = 0;
      camTarget.orbit = 0;
      camTarget.roll = 0;
      camTarget.lean = 0;
      camTarget.rise = 0;
    }
    camS.dolly.set(camTarget.dolly);
    camS.truck.set(camTarget.truck);
    camS.orbit.set(camTarget.orbit);
    camS.roll.set(camTarget.roll);
    camS.lean.set(camTarget.lean);
    camS.rise.set(camTarget.rise);
    Object.values(camS).forEach((sp) =>
      options.motionOff
        ? sp.snap(0)
        : resumed
          ? sp.snap(sp.target)
          : sp.update(dt),
    );
    // The tour's camera: each stop's rise, dolly, orbit and roll (portrait
    // has its own table, `TOUR_P`).
    const tourStop =
      section === "hero" && state.mode === "room" && state.feature >= 0
        ? tourStopAt(state.feature)
        : null;
    tourCam.rise.set(tourStop ? tourStop.rise : 0);
    tourCam.dolly.set(tourStop ? tourStop.dolly : 0);
    tourCam.orbit.set(tourStop ? tourStop.orbit : 0);
    tourCam.roll.set(tourStop ? tourStop.roll : 0);
    Object.values(tourCam).forEach((sp) =>
      options.motionOff || resumed ? sp.snap(sp.target) : sp.update(dt),
    );
    // By the time the words block shows, the flight's camera is where the
    // scroll puts it, not where its springs have got to. On a fast scroll
    // they were still a long way behind as the block came in (the dolly at
    // +0.1 for −0.14, the stand at 0.6 for 1): the floor's near edge then
    // stood above the block's top, and the glue's net threw the picture
    // down 5 % of the screen for a frame or two and let it go again
    // (measured at ~3300 px/s: view offset −0.05). The hand-over follows the
    // block's approach over the last `CAM_SETTLE` screens before it shows,
    // so it is as smooth as the scroll, and the edge is where the glue
    // expects it.
    const settled = inFlight
      ? 1 - THREE.MathUtils.smoothstep(wordsTop(), 1, 1 + CAM_SETTLE)
      : 0;
    const cam = (sp: Spring): number =>
      settled > 0
        ? THREE.MathUtils.lerp(sp.value, sp.target, settled)
        : sp.value;
    const push = global.push.value;
    const par = view.portrait ? 0.6 : 1;
    camOffset.set(
      pointer.x * 0.24 * par,
      pointer.y * 0.12 * par - push * 0.06 + kick.value * 0.03,
      -push * (view.portrait ? 0.35 : 0.55) + kick.value * 0.22,
    );
    // A dolly with intent: the push also swings the camera a few degrees
    // round the can (an orbit), and back unwinds it.
    const close = cam(global.close);
    const stand = cam(global.stand);
    frameAt
      .lerpVectors(view.camAt, view.heroAt, close)
      .lerp(view.standAt, stand);
    camera.position
      .lerpVectors(view.camPos, view.heroPos, close)
      .lerp(view.standPos, stand)
      .sub(frameAt)
      .applyAxisAngle(
        UP,
        push * (view.portrait ? 0.08 : 0.15) +
          cam(camS.orbit) +
          tourCam.orbit.value,
      )
      .add(frameAt)
      .add(camOffset);
    camera.position.y += tourCam.rise.value;
    camAt.copy(frameAt);
    if (view.portrait) camAt.y += push * 0.08;
    // The order's own lens (iteration 18): from a little above, wider.
    if (ordering) {
      orderCamera(view, orderLens);
      camera.position.x += orderLens.eye.x - view.camPos.x;
      camera.position.y += orderLens.eye.y - view.camPos.y;
      camera.position.z += orderLens.eye.z - view.camPos.z;
      camAt.x += orderLens.at.x - view.camAt.x;
      camAt.y += orderLens.at.y - view.camAt.y;
      camAt.z += orderLens.at.z - view.camAt.z;
    }
    camera.position.x += cam(camS.truck);
    camera.position.y += cam(camS.rise);
    camAt.x += cam(camS.truck);
    // In the room it aims straight under the can, so the can keeps the middle of
    // the screen across, and its height, however the camera drifts. (Portrait:
    // across only; the copy stands underneath, so the view line stays.)
    const held = THREE.MathUtils.clamp(global.roomLight.value, 0, 1);
    if (held > 0) {
      const [rx, ry, rz] = view.portrait ? ROOM.portraitAt : ROOM.at;
      const along = (camera.position.z - rz) / (camera.position.z - camAt.z);
      const y = view.portrait
        ? camera.position.y + (camAt.y - camera.position.y) * along
        : ry - ROOM.rise;
      camAt.lerp(dollyDir.set(rx, y, rz), held);
    }
    // The dolly runs along the view axis (− = in).
    dollyDir.copy(camAt).sub(camera.position).normalize();
    camera.position.addScaledVector(
      dollyDir,
      -cam(camS.dolly) + tourCam.dolly.value,
    );
    // The look-at leans toward the hero in flight (the frame follows it).
    const leader = cans[star].mesh.position;
    const lean = cam(camS.lean);
    camAt.x += (leader.x - camAt.x) * lean;
    camAt.y += (leader.y - camAt.y) * lean;
    // The line-up has its own, wider lens.
    const fov =
      THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(
          view.fov,
          view.heroFov,
          THREE.MathUtils.clamp(close, 0, 1),
        ),
        view.portrait ? LINE_UP_CAMERA.fovPortrait : LINE_UP_CAMERA.fov,
        THREE.MathUtils.clamp(stand, 0, 1),
      ) + (ordering ? orderLens.fov - view.fov : 0);
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    // The sheet's turn about the middle can's feet, which is the camera
    // swinging down under it, aim and all.
    if (tip > 0) {
      hinge.set(0, FLOOR_Y, view.standAt.z);
      camera.position.sub(hinge).applyAxisAngle(TIP_AXIS, tip).add(hinge);
      camAt.sub(hinge).applyAxisAngle(TIP_AXIS, tip).add(hinge);
      underside.set(sheet.front);
    }
    underside.mesh.visible = tip > 0 && camera.position.y < FLOOR_Y;
    // No cut at the near edge: the floor runs on under the words block, so
    // a frame of lag shows floor there, never black.
    u.uSheet.value.set(sheet.front, 0);
    post.setPaper(paper.r, paper.g, paper.b, Math.min(1, gone / LEAN.paper));
    // The order section leaves under the footer. The picture drifts up only a
    // third of the page's pace: at the page's own pace (the subject's
    // distance) the floor's near edge, closer to the lens, ran ahead of the
    // footer's top and opened a black band between them. The opaque footer
    // slides over it instead.
    const orderOut = ordering ? state.orderExit : 0;
    if (orderOut > 0) {
      const dist = camera.position.distanceTo(camAt);
      const shift =
        orderOut *
        0.3 *
        2 *
        dist *
        Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      camera.position.y -= shift;
      camAt.y -= shift;
    }
    camera.lookAt(camAt);
    // The kick also rolls the frame a hair; the flight rolls it with the vortex.
    const roll = kick.value * 0.012 + cam(camS.roll) + tourCam.roll.value;
    if (roll !== 0) camera.rotateZ(roll);
    glued = glueToWords(inFlight, tip);
    if (section === "range" && fp > LOCKED - 0.1) {
      markRow();
      floorType.face(camera.position, camAt);
    }
    if (global.roomAway.value < 0.999) {
      const [rx, ry, rz] = view.portrait ? ROOM.portraitAt : ROOM.at;
      camera.updateMatrixWorld();
      dollyDir.set(rx, ry, rz);
      const depth = -viewPos
        .copy(dollyDir)
        .applyMatrix4(camera.matrixWorldInverse).z;
      roomTitle.follow({
        camera,
        depth: depth + ROOM.behind,
        y: dollyDir.project(camera).y,
      });
    }
    // The studio light follows the pointer: the softboxes turn with it, so
    // the key highlights roll across the metal and the print. In the room
    // they drift slowly on their own (the lacquer catches it, the matte ink
    // stays quiet).
    const drift = options.motionOff
      ? 0
      : Math.sin(t * 0.32) * 0.3 * global.roomLight.value;
    scene.environmentRotation.set(
      -pointer.y * 0.14,
      pointer.x * 0.55 + drift,
      0,
    );

    sinceDraw += dt;
    if (lab.timing) labPoll();
    if (glued) gate.force();
    if (gate.shouldDraw(dt)) {
      const query = lab.timing ? labBegin() : null;
      renderer.info.reset();
      // Motion blur: only when a can moves fast enough to smear. After a
      // rest the cans have jumped to new poses unseen: not motion. Without
      // the reset the resumed frame (FAQ → order) ran the velocity pass and
      // the gather for 4 frames on top of the first full draw (iteration 16).
      if (resumed || cutBlur) velocity.reset();
      cutBlur = false;
      // None in the order block either: it stays sharp end to end.
      const blur =
        budget.motionBlur &&
        !options.motionOff &&
        section !== "order" &&
        velocity.update(meshes, camera, sinceDraw, view.bufferW);
      if (blur) velocity.render(renderer, camera);
      post.setBlur(velocity.texture, blur);
      // Depth of field (desktop): only while a can is out of focus.
      // The order's big drum stays as sharp as its can.
      if (ordering) {
        const main = orderDrums[chosen].position;
        dof?.setSharp(main.x, main.y, main.z, 0.3);
      } else dof?.setSharp(0, 0, 0, 0);
      const defocus =
        dof && lab.dof
          ? dof.update(
              meshes,
              camera,
              global.focus.value,
              Math.max(
                lab.burst ? burst.spread(camera, global.focus.value) : 0,
                zeroLeaves.spread(global.focus.value),
              ),
              section === "hero"
                ? active
                : ordering
                  ? chosen
                  : section === "zero" || inFlight
                    ? ZERO_INDEX
                    : -1,
              lensBlur,
              section === "zero" ? LEAVES_BLUR : ordering ? 1 : PIECES_BLUR,
            )
          : false;
      if (dof && defocus) dof.render(renderer, camera);
      post.setDof(dof?.texture ?? null, defocus);
      if (reflection && lab.reflection && u.uReflAmt.value > 0.001) {
        reflection.render(renderer, scene, camera);
      }
      // The smoke's field steps with the drawn frames (dt in seconds).
      const smokeVisible = u.uZero.value > 0.001;
      smokeField.step(sinceDraw, view.aspect, smokeVisible);
      u.uField.value = smokeField.texture;
      blurFrames += blur ? 1 : 0;
      sinceDraw = 0;
      post.setFrame(frames);
      composer.render(dt);
      stats = {
        ...post.stats(),
        velocity: blur ? velocity.calls() : 0,
        dof: defocus && dof ? dof.calls() : 0,
        reflection:
          reflection && u.uReflAmt.value > 0.001 ? reflection.calls() : 0,
      };
      frames += 1;
      if (query) labEnd(query);
    }
  };

  /* Prewarm: size, compile every program, upload every texture, draw once. */
  resize();
  if (options.settled || options.motionOff) {
    cans.forEach((c) => {
      const p = carouselPose(c.index, global.ring.value, 0);
      Object.entries(c.s).forEach(([k, sp]) =>
        sp.snap(p[k as keyof Pose] as number),
      );
    });
    rigS.pedestal.snap(PEDESTAL_HOME);
    rigS.emitter.snap(EMITTER_Y);
    rigS.emitterScale.snap(1);
  } else {
    // Intro: cans start small and low and rise into the ring. The rig is
    // already in place (iteration 12, user note): the pedestal used to rise
    // from below the floor, and its glowing ring — a bright line edge-on —
    // flew up the frame to the can during the loader's hand-off; the halo
    // beam stretched with it. The hand-off is the crack, the fizz and the
    // lid scaling through the camera; no line travels.
    cans.forEach((c) => {
      c.s.y.snap(-2.5);
      c.s.scale.snap(0.2);
    });
    rigS.pedestal.snap(PEDESTAL_HOME);
    rigS.emitter.snap(EMITTER_Y);
    rigS.emitterScale.snap(1);
  }
  await step(0.86);
  for (const c of cans) {
    renderer.initTexture(c.label);
    await breathe();
  }
  if (smoke) renderer.initTexture(smoke);
  await breathe();
  // Every ingredient mesh is drawn once under the loader (one program).
  burst.warm(true);
  zeroLeaves.warm(true);
  floorType.warm(true);
  await breathe();
  // Compile with the composer's target bound: three keys a program on its
  // output colour space, and the scene only ever draws into that (linear)
  // target. Compiled against the canvas (sRGB), every program was built
  // again — synchronously — on the first composer.render: one ~270 ms task
  // at 4× CPU on the phone profile (iteration 5).
  smokeField.warm();
  cyc.uniforms.uField.value = smokeField.texture;
  await breathe();
  renderer.setRenderTarget(composer.readBuffer);
  // (compile() only walks what is visible: the order's set is hidden till then.)
  orderSet.group.visible = true;
  const compiling = renderer.compileAsync(scene, camera);
  orderSet.group.visible = false;
  renderer.setRenderTarget(null);
  await Promise.all([compiling, post.warm()]);
  await primePrograms();
  // The blur's programs (the velocity pass and the gather branch) are
  // compiled now, under the loader, never on the first fast move.
  if (budget.motionBlur) await velocity.warm(renderer, camera);
  post.setBlur(velocity.texture, false);
  await breathe();
  if (dof) {
    await dof.warm(renderer, camera);
    // Compile the finish pass's defocus branch now, not on the first frame.
    post.setDof(dof.texture, true);
    composer.render(0);
    post.setDof(dof.texture, false);
    await breathe();
  }
  if (reflection) {
    cans[useKova.getState().active].mesh.layers.enable(REFLECT_LAYER);
    reflection.render(renderer, scene, camera);
  }
  await primePrograms();
  await step(0.94);
  composer.render(0);
  await breathe();
  burst.warm(false);
  zeroLeaves.warm(false);
  floorType.warm(false);
  frames += 1;
  performance.measure("kova:scene-build", { start: buildStart });
  await step(1);
  observer.observe(container);

  const unsubscribeTicker = subscribeToTicker(tick, () => 0);
  // Lab probes (yarn qa:*, pipeline shots) read the scene's own counters.
  const w = window as typeof window & {
    __kova?: {
      frames(): number;
      stats(): SceneStats;
      blurFrames(): number;
      lab(flags: Partial<Omit<typeof lab, "samples">>): void;
      samples(): number[];
      ingredients(): readonly string[];
      clearance(): { now: number; worst: number; pieces: number };
      box(): { l: number; r: number; b: number; t: number };
      programs(): number;
    };
  };
  w.__kova = {
    frames: () => frames,
    stats: () => stats,
    blurFrames: () => blurFrames,
    lab: (flags) => {
      Object.assign(lab, flags);
      if (flags.timing) lab.samples = [];
      gate.force();
    },
    samples: () => lab.samples.slice(),
    ingredients: () => ingredientsIn,
    // The tightest gap between a piece and a can or the rig: now, and since
    // the last call (below 0 = one is inside the other); `pieces` the same
    // between two pieces.
    clearance: () => {
      const worst = tightest;
      const pieces = closest;
      tightest = Infinity;
      closest = Infinity;
      return { now: burst.clearance(bodies), worst, pieces };
    },
    // How many GPU programs exist (a rise mid-scroll = a compile on that frame).
    programs: () => renderer.info.programs?.length ?? 0,
    // The subject can's screen box (NDC, −1…1): the framing checks read it.
    box: () => {
      const st = useKova.getState();
      const mesh =
        cans[st.section === "order" ? st.orderFlavour : st.active].mesh;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const bb = geometry.boundingBox as THREE.Box3;
      const out = { l: 9, r: -9, b: 9, t: -9 };
      const v = new THREE.Vector3();
      for (let k = 0; k < 8; k++) {
        v.set(
          k & 1 ? bb.max.x : bb.min.x,
          k & 2 ? bb.max.y : bb.min.y,
          k & 4 ? bb.max.z : bb.min.z,
        )
          .applyMatrix4(mesh.matrixWorld)
          .project(camera);
        out.l = Math.min(out.l, v.x);
        out.r = Math.max(out.r, v.x);
        out.b = Math.min(out.b, v.y);
        out.t = Math.max(out.t, v.y);
      }
      return out;
    },
  };

  return {
    canvas,
    gl: renderer.getContext(),
    frames: () => frames,
    isBroken: () => renderer.getContext().isContextLost(),
    dispose() {
      disposed = true;
      unsubscribeTicker();
      unsubscribe();
      observer.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      cans.forEach((c) => {
        (c.mesh.material as THREE.Material).dispose();
        c.label.dispose();
        c.print?.close();
      });
      geometry.dispose();
      lamps.dispose();
      title.dispose();
      roomTitle.dispose();
      floorType.dispose();
      titleAtlas.map.dispose();
      switches.dispose();
      rig.dispose();
      cyc.dispose();
      strip.dispose();
      underside.dispose();
      shafts.dispose();
      beam.dispose();
      orderSet.dispose();
      mist.dispose();
      fizz.dispose();
      velocity.dispose();
      dof?.dispose();
      reflection?.dispose();
      burst.dispose();
      pointer.dispose();
      smoke?.dispose();
      smokeField.dispose();
      smokeBitmap?.close();
      giant.dispose();
      frontSmoke.dispose();
      zeroLeaves.dispose();
      post.dispose();
      envTarget.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      delete w.__kova;
    },
  };
};
