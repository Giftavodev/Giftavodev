// 📖 Docs: obsidian/frontend/components/kova-footer.md → "Zero gravity"

import * as THREE from "three";
import { pixelRatio } from "@/lib/scene/pixel-budget";

import { INGREDIENTS, type IngredientKind } from "@/data/kova";
import type { SceneTier } from "@/lib/kova/device";
import {
  loadIngredients,
  type IngredientPack,
} from "@/lib/kova/scene/ingredient-assets";

/**
 * The footer's ingredients, floating round the giant type in zero gravity:
 * the scene's own low-poly pieces (one GLB, one photo atlas), drawn on two
 * transparent canvases — one under the type, one over it — so the type stays
 * real text and the pieces pass behind and in front of it.
 *
 * Every piece is held to its place by a weak, barely damped spring, so a push
 * carries it off and it drifts back the long way, overshooting and turning
 * as it goes. The pointer pushes them away (harder the closer, and along its
 * own motion) and sets them tumbling. A slow wander and spin keep them alive
 * at rest.
 *
 * They knock into each other like solid things: each piece is a sphere that
 * holds its whole model (the farthest vertex), so two never pass into one
 * another — overlap is pushed out at once and the meeting speed bounces back,
 * with a spin from a glancing hit.
 *
 * When most of the footer is on screen they fly in from beyond its edges,
 * one after another, aimed a little past their places towards the middle, so
 * they meet and knock each other about before drifting home. Leaving the
 * footer parks them again for the next time.
 *
 * Positions are CSS px of the footer, on the plane z = 0 seen by a camera
 * that maps that plane 1:1; the layout comes in as the giant type's box, and
 * each piece's place and size are fractions of it (`FLOAT_DESKTOP`,
 * `FLOAT_STACK`, taken from the Figma frame).
 */

export interface FloatPiece {
  asset: string;
  /** Its place: across the type box (0 = left edge, 1 = right), down it (0 = top). */
  u: number;
  v: number;
  /** Longest side, × the type box's height. */
  size: number;
  /** Its turn on the screen (deg, clockwise like Figma). */
  turn: number;
  /** 0: under the type; 1: over it. */
  layer: 0 | 1;
}

const P = (
  asset: string,
  x: number,
  y: number,
  h: number,
  turn: number,
  layer: 0 | 1,
): FloatPiece => ({
  asset,
  // Figma frame "KOVA Footer 17": the type box is x 300–1220, y 150–628.
  u: (x - 300) / 920,
  v: (y - 150) / 478,
  size: h / 478,
  turn,
  layer,
});

/** Desktop: the Figma frame's fourteen pieces (centres and heights, design px). */
export const FLOAT_DESKTOP: readonly FloatPiece[] = [
  P("star0", 140, 215, 210, -28, 0),
  P("coin0", 1242, 185, 195, 14, 0),
  P("star1", 1311, 525, 175, 20, 0),
  P("coin1", 68, 568, 185, -10, 0),
  P("star2", 1395, 815, 115, 30, 0),
  P("coin2", 1018, 662, 140, -12, 0),
  P("star3", 305, 312, 195, -18, 1),
  P("coin3", 1282, 298, 150, 12, 1),
  P("star4", 1079, 550, 200, -20, 1),
  P("coin4", 407, 585, 190, 24, 1),
  P("star5", 718, 385, 150, -40, 1),
  P("coin5", 212, 720, 110, 30, 1),
  P("star6", 1286, 755, 90, -10, 1),
  P("coin6", 1010, 112, 85, 0, 1),
];

/** Phones (the stacked layout): eight, round a narrow type box and in the air under it. */
export const FLOAT_STACK: readonly FloatPiece[] = [
  { asset: "star3", u: 0.0, v: -0.12, size: 0.5, turn: -18, layer: 1 },
  {
    asset: "coin0",
    u: 1.0,
    v: -0.18,
    size: 0.46,
    turn: 14,
    layer: 0,
  },
  { asset: "star5", u: 0.55, v: 0.52, size: 0.5, turn: -40, layer: 1 },
  { asset: "coin3", u: 0.95, v: 1.05, size: 0.5, turn: 12, layer: 1 },
  { asset: "coin4", u: 0.12, v: 1.25, size: 0.62, turn: 24, layer: 1 },
  { asset: "coin1", u: 0.02, v: 0.5, size: 0.52, turn: -10, layer: 0 },
  {
    asset: "star4",
    u: 0.66,
    v: 1.4,
    size: 0.56,
    turn: -20,
    layer: 1,
  },
  { asset: "star1", u: 0.94, v: 0.5, size: 0.4, turn: 20, layer: 0 },
];

export const FLOAT = {
  /** Every piece is drawn this much larger than its place in the lists (desktop, phones). */
  grow: { desktop: 1.35, stack: 1.2 },
  /** The spring home (1/s²) and the air (1/s): weak and loose, so a push drifts a long way. */
  stiffness: 1.5,
  damping: 0.8,
  /** The slow wander round home (× the piece's size) and its rate (rad/s, min–max). */
  wander: 0.07,
  wanderRate: [0.16, 0.32] as const,
  /** The pointer's reach (× the type box's height) and its push (px/s² at full strength, × scale). */
  reach: 0.5,
  push: 3400,
  /** How much of the pointer's own speed a piece in reach picks up (1/s). */
  carry: 2.2,
  /** Spin a push puts in (rad/s per unit of strength, per second in reach). */
  kick: 9,
  /** The turn back to its pose (1/s²) and the spin's own air (1/s). */
  settle: 0.7,
  spinAir: 0.55,
  /** The idle tumble: a slow roll on the screen plus a little wobble (rad/s). */
  roll: [0.08, 0.22] as const,
  wobble: 0.18,
  /** Speed caps (px/s × scale; rad/s). */
  maxSpeed: 1600,
  maxSpin: 7,
  /** The least air between two resting pieces (× the type box's height). */
  gap: 0.08,
  /** A knock: how much of the meeting speed bounces back, and below which (px/s × scale) it just rests. */
  bounce: 0.6,
  rest: 40,
  /** Spin a glancing knock puts in (rad/s per px/s of sliding, ÷ the radius in px). */
  scuff: 0.6,
  /** Depth of the two layers (× the type box's height): behind the type, before it. */
  depth: [-0.32, 0.26] as const,
  /** The fly-in. */
  enter: {
    /** One piece after another (s apart). */
    stagger: 0.09,
    /**
     * Each reaches its aim in this long (s), through thick air (1/s) that
     * thins back to the footer's own over the second span (s after launch):
     * a quick start that slows right down at the end, like an ease-out.
     */
    time: 1.6,
    drag: 2.4,
    thin: [1.4, 2.2] as const,
    /** Aim this far past its place, towards the middle (× the footer's shorter side). */
    overshoot: 0.2,
    /** The pull home is off for the first of these (s) and full by the second. */
    free: [1.0, 2.2] as const,
    /** The tumble it flies with (rad/s, min–max). */
    tumble: [1.5, 4] as const,
    /** Speed cap while flying (px/s × scale). */
    maxSpeed: 3400,
  },
  /** The camera's vertical field (deg): a little perspective for the tumble. */
  fov: 28,
} as const;

const ROUGHNESS: Readonly<Record<IngredientKind, number>> = {
  citrus: 0.4,
  leaf: 0.5,
  berry: 0.28,
  dry: 0.68,
};

const KIND = new Map<string, IngredientKind>(
  Object.values(INGREDIENTS)
    .flat()
    .map((i) => [i.asset, i.kind] as const),
);

const SUB = 1 / 120;

interface Body {
  piece: FloatPiece;
  mesh: THREE.Mesh;
  home: THREE.Vector3;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  /** Rest pose (thin side to the camera, turned as in the design). */
  pose: THREE.Quaternion;
  quat: THREE.Quaternion;
  spin: THREE.Vector3;
  size: number;
  radius: number;
  /** Its collision sphere (CSS px): the farthest vertex from its centre. */
  hull: number;
  /** parked: waiting off screen; flying: launched (the second is when); home. */
  state: "parked" | "flying" | "home";
  launched: number;
  /** Its turn in the fly-in (s after the start). */
  delay: number;
  phase: [number, number, number];
  rate: [number, number];
  roll: number;
}

export interface FloatLayout {
  /** The footer's size (CSS px). */
  width: number;
  height: number;
  /** The giant type's box in the footer (CSS px). */
  box: { x: number; y: number; w: number; h: number };
  pieces: readonly FloatPiece[];
  /** Phones (the stacked layout). */
  stack: boolean;
}

export interface FooterFloat {
  layout(next: FloatLayout): void;
  /** Run while the footer is on screen; sleep when not. */
  run(on: boolean): void;
  /** Most of the footer is on screen: fly the parked pieces in. */
  enter(): void;
  /** The footer is wholly off screen: park the pieces for the next fly-in. */
  leave(): void;
  /**
   * Compile both canvases' programs and upload the atlas off the frame, before the footer shows.
   * The first draw did this inside a scroll frame: 208 ms (3/3 runs, desktop) in optimization pass 1.
   */
  warm(): Promise<void>;
  dispose(): void;
}

/** Turn the mesh's thinnest axis to the camera, so flat pieces show their face. */
const facePose = (g: THREE.BufferGeometry): THREE.Quaternion => {
  g.computeBoundingBox();
  const s = g.boundingBox!.getSize(new THREE.Vector3());
  const thin =
    s.x <= s.y && s.x <= s.z
      ? new THREE.Vector3(1, 0, 0)
      : s.y <= s.z
        ? new THREE.Vector3(0, 1, 0)
        : new THREE.Vector3(0, 0, 1);
  return new THREE.Quaternion().setFromUnitVectors(
    thin,
    new THREE.Vector3(0, 0, 1),
  );
};

const hash = (i: number, k: number): number => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export const createFooterFloat = async ({
  host,
  back,
  front,
  tier,
  motionOff,
  parked,
}: {
  /** Listens for the pointer (the footer). */
  host: HTMLElement;
  back: HTMLCanvasElement;
  front: HTMLCanvasElement;
  tier: SceneTier;
  motionOff: boolean;
  /** Start off screen, waiting for `enter()` (false: start at home). */
  parked: boolean;
}): Promise<FooterFloat> => {
  const pack: IngredientPack = await loadIngredients(tier);

  const makeRenderer = (canvas: HTMLCanvasElement): THREE.WebGLRenderer => {
    const r = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });
    r.setClearColor(0x000000, 0);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    return r;
  };
  const renderers = [makeRenderer(back), makeRenderer(front)] as const;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FLOAT.fov, 1, 1, 20000);
  // Lit like produce on a dark set: a soft top key, a cool fill, and the
  // type's lime as a rim from behind, so every piece is edged in its colour.
  const sun = (
    color: number,
    power: number,
    x: number,
    y: number,
    z: number,
  ): THREE.DirectionalLight => {
    const l = new THREE.DirectionalLight(color, power);
    l.position.set(x, y, z);
    return l;
  };
  const lights: THREE.Light[] = [
    new THREE.HemisphereLight(0xffffff, 0x101010, 1.1),
    sun(0xffffff, 2.4, -0.5, 0.9, 1),
    sun(0xdfe8ff, 0.5, 0.9, -0.4, 0.7),
    sun(0xc9f31f, 1.6, 0.4, 0.2, -1),
  ];
  for (const l of lights) {
    l.layers.enableAll();
    scene.add(l);
  }

  const materials = new Map<IngredientKind, THREE.MeshStandardMaterial>();
  const material = (kind: IngredientKind): THREE.MeshStandardMaterial => {
    let m = materials.get(kind);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        map: pack.atlas,
        roughness: ROUGHNESS[kind],
        metalness: 0,
        side: THREE.DoubleSide,
      });
      materials.set(kind, m);
    }
    return m;
  };
  const poses = new Map<string, THREE.Quaternion>();
  /** Each model's farthest vertex from its centre (longest side 1). */
  const hulls = new Map<string, number>();
  const hullOf = (asset: string, g: THREE.BufferGeometry): number => {
    let r = hulls.get(asset);
    if (r === undefined) {
      const p = g.getAttribute("position");
      r = 0;
      for (let i = 0; i < p.count; i++)
        r = Math.max(r, Math.hypot(p.getX(i), p.getY(i), p.getZ(i)));
      hulls.set(asset, r);
    }
    return r;
  };

  let bodies: Body[] = [];
  let width = 1;
  let height = 1;
  let unit = 1;
  let reach = 200;
  /** When the fly-in started (s, the step clock), or -1. */
  let enterAt = -1;
  let parkAll = parked && !motionOff;
  let clock = 0;

  const toWorld = (
    x: number,
    y: number,
    out: THREE.Vector3,
    z = 0,
  ): THREE.Vector3 => out.set(x - width / 2, height / 2 - y, z);
  /** The camera distance at which the plane z = 0 is 1 CSS px per unit. */
  const lens = (): number =>
    height / 2 / Math.tan(THREE.MathUtils.degToRad(FLOAT.fov / 2));

  const build = (next: FloatLayout): void => {
    for (const b of bodies) scene.remove(b.mesh);
    const old = new Map(bodies.map((b) => [b.piece, b] as const));
    const { box } = next;
    bodies = next.pieces.flatMap((piece, i) => {
      const g = pack.geometries.get(piece.asset);
      if (!g) return [];
      let face = poses.get(piece.asset);
      if (!face) {
        face = facePose(g);
        poses.set(piece.asset, face);
      }
      const size =
        piece.size *
        box.h *
        (next.stack ? FLOAT.grow.stack : FLOAT.grow.desktop);
      const z = FLOAT.depth[piece.layer] * box.h;
      const home = toWorld(
        box.x + piece.u * box.w,
        box.y + piece.v * box.h,
        new THREE.Vector3(),
        z,
      );
      // The design's turn on the screen, and a tilt of its own (so the
      // models read as solid, not stickers).
      const tilt = new THREE.Euler(
        (hash(i, 1) - 0.5) * 0.9,
        (hash(i, 2) - 0.5) * 0.9,
        0,
      );
      const pose = new THREE.Quaternion()
        .setFromAxisAngle(
          new THREE.Vector3(0, 0, 1),
          THREE.MathUtils.degToRad(-piece.turn),
        )
        .multiply(new THREE.Quaternion().setFromEuler(tilt))
        .multiply(face);
      const mesh = new THREE.Mesh(
        g,
        material(KIND.get(piece.asset) ?? "citrus"),
      );
      mesh.scale.setScalar(size);
      mesh.layers.set(piece.layer + 1);
      mesh.frustumCulled = false;
      scene.add(mesh);
      const was = old.get(piece);
      const body: Body = {
        piece,
        mesh,
        home,
        pos: was ? was.pos.clone() : home.clone(),
        vel: was ? was.vel.clone() : new THREE.Vector3(),
        pose,
        quat: was ? was.quat.clone() : pose.clone(),
        spin: was ? was.spin.clone() : new THREE.Vector3(),
        size,
        radius: size * 0.46,
        hull: hullOf(piece.asset, g) * size,
        state: was ? was.state : parkAll ? "parked" : "home",
        launched: was ? was.launched : 0,
        delay: 0,
        phase: [hash(i, 3) * 6.28, hash(i, 4) * 6.28, hash(i, 5) * 6.28],
        rate: [
          THREE.MathUtils.lerp(
            FLOAT.wanderRate[0],
            FLOAT.wanderRate[1],
            hash(i, 6),
          ),
          THREE.MathUtils.lerp(
            FLOAT.wanderRate[0],
            FLOAT.wanderRate[1],
            hash(i, 7),
          ),
        ],
        roll:
          THREE.MathUtils.lerp(FLOAT.roll[0], FLOAT.roll[1], hash(i, 8)) *
          (hash(i, 9) < 0.5 ? -1 : 1),
      };
      return [body];
    });
    // Places that would rest touching (the design tucks a few pieces into
    // each other) are eased apart on the screen's plane, the lighter piece
    // the most, so at rest nothing leans on a neighbour.
    const gap = FLOAT.gap * box.h;
    for (let pass = 0; pass < 40; pass++) {
      let moved = false;
      for (let i = 0; i < bodies.length; i++) {
        for (let j = i + 1; j < bodies.length; j++) {
          const a = bodies[i];
          const b = bodies[j];
          const min = a.hull + b.hull + gap;
          const dz = b.home.z - a.home.z;
          if (Math.abs(dz) >= min) continue;
          const dx = b.home.x - a.home.x;
          const dy = b.home.y - a.home.y;
          const flat = Math.hypot(dx, dy);
          const need = Math.sqrt(min * min - dz * dz);
          if (flat >= need) continue;
          const nx = flat > 1e-3 ? dx / flat : 0;
          const ny = flat > 1e-3 ? dy / flat : 1;
          const ia = 1 / a.hull ** 3;
          const ib = 1 / b.hull ** 3;
          const push = (need - flat) / (ia + ib);
          a.home.x -= nx * push * ia;
          a.home.y -= ny * push * ia;
          b.home.x += nx * push * ib;
          b.home.y += ny * push * ib;
          moved = true;
        }
      }
      if (!moved) break;
    }
    for (const b of bodies) if (!old.has(b.piece)) b.pos.copy(b.home);
    // The fly-in's order: shuffled, so neighbours come in at different times.
    [...bodies]
      .map((b, i) => ({ b, k: hash(i, 11) }))
      .sort((p, q) => p.k - q.k)
      .forEach(({ b }, n) => {
        b.delay = n * FLOAT.enter.stagger;
      });
  };

  /** Off screen beyond the edge it flies in from, with its speed and tumble. */
  const launch = (b: Body, i: number, t: number): void => {
    const short = Math.min(width, height);
    const dir = tmpDir.set(b.home.x, b.home.y);
    if (dir.length() < 0.12 * short) {
      const a = hash(i, 12) * Math.PI * 2;
      dir.set(Math.cos(a), Math.sin(a));
    } else dir.normalize();
    // How far from its place to the footer's edge along that line.
    const tx =
      dir.x > 1e-3
        ? (width / 2 - b.home.x) / dir.x
        : dir.x < -1e-3
          ? (-width / 2 - b.home.x) / dir.x
          : Infinity;
    const ty =
      dir.y > 1e-3
        ? (height / 2 - b.home.y) / dir.y
        : dir.y < -1e-3
          ? (-height / 2 - b.home.y) / dir.y
          : Infinity;
    const out = Math.max(0, Math.min(tx, ty)) + b.hull * 1.3 + 0.06 * short;
    const over = FLOAT.enter.overshoot * short;
    b.pos.set(b.home.x + dir.x * out, b.home.y + dir.y * out, 0);
    // Straight at its aim, through the flight's thick air: d = v0 (1 - e^(-cT)) / c.
    const T = FLOAT.enter.time;
    const cf = FLOAT.enter.drag;
    const v0 = ((out + over) * cf) / (1 - Math.exp(-cf * T));
    b.vel.set(-dir.x * v0, -dir.y * v0, 0);
    const turn = new THREE.Euler(
      (hash(i, 13) - 0.5) * 3,
      (hash(i, 14) - 0.5) * 3,
      (hash(i, 15) - 0.5) * 3,
    );
    b.quat.copy(b.pose).multiply(new THREE.Quaternion().setFromEuler(turn));
    const spin = THREE.MathUtils.lerp(
      FLOAT.enter.tumble[0],
      FLOAT.enter.tumble[1],
      hash(i, 16),
    );
    b.spin
      .set(hash(i, 17) - 0.5, hash(i, 18) - 0.5, hash(i, 19) - 0.5)
      .normalize()
      .multiplyScalar(spin);
    b.state = "flying";
    b.launched = t;
  };

  const enter = (): void => {
    if (motionOff || !parkAll) return;
    parkAll = false;
    enterAt = clock;
  };
  const leave = (): void => {
    if (motionOff || parkAll) return;
    parkAll = true;
    enterAt = -1;
    for (const b of bodies) {
      b.state = "parked";
      b.vel.set(0, 0, 0);
      b.spin.set(0, 0, 0);
    }
    draw();
  };

  const layout = (next: FloatLayout): void => {
    width = Math.max(1, next.width);
    height = Math.max(1, next.height);
    unit = next.box.h / 478;
    reach = FLOAT.reach * next.box.h;
    const dpr = pixelRatio(width,height,Math.min(window.devicePixelRatio || 1,tier === "desktop" ? 1.5 : 2),tier === "desktop" ? 3_000_000 : 1_600_000);
    for (const r of renderers) {
      r.setDrawingBufferSize(width, height, dpr);
    }
    camera.aspect = width / height;
    camera.position.set(0, 0, lens());
    camera.near = 1;
    camera.far = lens() * 4;
    camera.updateProjectionMatrix();
    build(next);
    draw();
  };

  // The pointer, in footer px; its velocity smoothed over a few frames.
  const pointer = { x: 0, y: 0, vx: 0, vy: 0, in: false, at: 0 };
  const onMove = (e: PointerEvent): void => {
    const r = host.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const now = performance.now();
    if (pointer.in) {
      const dt = Math.max(1, now - pointer.at) / 1000;
      const k = 0.35;
      pointer.vx += ((x - pointer.x) / dt - pointer.vx) * k;
      pointer.vy += ((y - pointer.y) / dt - pointer.vy) * k;
    }
    pointer.x = x;
    pointer.y = y;
    pointer.at = now;
    pointer.in = true;
  };
  const onLeave = (): void => {
    pointer.in = false;
    pointer.vx = 0;
    pointer.vy = 0;
  };
  if (!motionOff) {
    host.addEventListener("pointermove", onMove, { passive: true });
    host.addEventListener("pointerdown", onMove, { passive: true });
    host.addEventListener("pointerleave", onLeave);
    host.addEventListener("pointercancel", onLeave);
  }

  const tmp = new THREE.Vector3();
  const tmpDir = new THREE.Vector2();
  const normal = new THREE.Vector3();
  const rel = new THREE.Vector3();
  const target = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const dq = new THREE.Quaternion();
  const want = new THREE.Quaternion();
  const inv = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);
  const rollQ = new THREE.Quaternion();

  const step = (dt: number, t: number): void => {
    const D = lens();
    const k = FLOAT.stiffness;
    const c = FLOAT.damping;
    // The pointer fades its push out over 0.6 s of stillness.
    const fresh = pointer.in
      ? Math.max(0, 1 - (performance.now() - pointer.at) / 600)
      : 0;
    const mx = pointer.x - width / 2;
    const my = height / 2 - pointer.y;
    bodies.forEach((b, i) => {
      if (b.state === "parked" && enterAt >= 0 && t >= enterAt + b.delay)
        launch(b, i, t);
    });
    for (const b of bodies) {
      if (b.state === "parked") continue;
      // Flying: the pull home comes on once it is in.
      const age = t - b.launched;
      const pull =
        b.state === "flying"
          ? THREE.MathUtils.smoothstep(
              age,
              FLOAT.enter.free[0],
              FLOAT.enter.free[1],
            )
          : 1;
      if (b.state === "flying" && age >= FLOAT.enter.free[1]) b.state = "home";
      const w = FLOAT.wander * b.size;
      target.set(
        b.home.x + Math.sin(t * b.rate[0] + b.phase[0]) * w,
        b.home.y + Math.cos(t * b.rate[1] + b.phase[1]) * w,
        b.home.z + Math.sin(t * b.rate[1] * 0.7 + b.phase[2]) * w * 0.6,
      );
      // a = k (target - p) - c v
      const air =
        b.state === "flying"
          ? THREE.MathUtils.lerp(
              FLOAT.enter.drag,
              c,
              THREE.MathUtils.smoothstep(
                age,
                FLOAT.enter.thin[0],
                FLOAT.enter.thin[1],
              ),
            )
          : c;
      tmp
        .copy(target)
        .sub(b.pos)
        .multiplyScalar(k * pull)
        .addScaledVector(b.vel, -air);
      if (pointer.in) {
        // Where the piece shows on the screen (its depth moves it off the plane).
        const s = D / Math.max(1, D - b.pos.z);
        const dx = b.pos.x * s - mx;
        const dy = b.pos.y * s - my;
        const d = Math.hypot(dx, dy);
        const r = reach + b.radius * 0.5;
        if (d < r) {
          const f = (1 - d / r) ** 2;
          const nx = d > 1e-3 ? dx / d : 0;
          const ny = d > 1e-3 ? dy / d : 1;
          const speed = Math.hypot(pointer.vx, pointer.vy) * fresh;
          const strength = f * (0.35 + Math.min(1, speed / 900));
          tmp.x +=
            nx * FLOAT.push * unit * strength +
            pointer.vx * fresh * f * FLOAT.carry;
          tmp.y +=
            ny * FLOAT.push * unit * strength -
            pointer.vy * fresh * f * FLOAT.carry;
          tmp.z +=
            (b.piece.layer ? 1 : -1) * FLOAT.push * unit * strength * 0.12;
          // Spin about the axis across the push, plus a roll from the pointer passing by.
          const cross = nx * -pointer.vy - ny * pointer.vx;
          b.spin.x += -ny * FLOAT.kick * strength * dt * 3;
          b.spin.y += nx * FLOAT.kick * strength * dt * 3;
          b.spin.z += Math.sign(cross) * FLOAT.kick * strength * dt * 1.5;
        }
      }
      b.vel.addScaledVector(tmp, dt);
      const v = b.vel.length();
      const vmax =
        (b.state === "flying" ? FLOAT.enter.maxSpeed : FLOAT.maxSpeed) * unit;
      if (v > vmax) b.vel.multiplyScalar(vmax / v);
    }
    for (const b of bodies) {
      if (b.state === "parked") continue;
      b.pos.addScaledVector(b.vel, dt);
      // The pose it turns back to rolls slowly on the screen and wobbles.
      rollQ.setFromAxisAngle(zAxis, t * b.roll);
      want.copy(rollQ).multiply(b.pose);
      axis.set(
        Math.sin(t * 0.4 + b.phase[0]),
        Math.cos(t * 0.33 + b.phase[1]),
        0,
      );
      want.multiply(dq.setFromAxisAngle(axis.normalize(), FLOAT.wobble));
      // Angular spring toward it: q_err = want · q⁻¹ as axis × angle.
      dq.copy(want).multiply(inv.copy(b.quat).invert());
      if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
      const angle = 2 * Math.acos(Math.min(1, dq.w));
      const sn = Math.sqrt(Math.max(1e-9, 1 - dq.w * dq.w));
      axis.set(dq.x / sn, dq.y / sn, dq.z / sn);
      b.spin.addScaledVector(axis, angle * FLOAT.settle * dt);
      b.spin.multiplyScalar(Math.exp(-FLOAT.spinAir * dt));
      const s = b.spin.length();
      if (s > FLOAT.maxSpin) b.spin.multiplyScalar(FLOAT.maxSpin / s);
      if (s > 1e-5) {
        dq.setFromAxisAngle(axis.copy(b.spin).divideScalar(s), s * dt);
        b.quat.premultiply(dq).normalize();
      }
    }
    collide();
  };

  /**
   * Solid knocks, every piece against every other (both layers: they share
   * one space). Overlap is pushed out at once, split by weight (the cube of
   * the radius), so no model ever shows inside another; the meeting speed
   * bounces back, and the sliding part of it sets both spinning. Twice per
   * step, so a piece pressed between two settles.
   */
  const collide = (): void => {
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < bodies.length; i++) {
        const a = bodies[i];
        if (a.state === "parked") continue;
        for (let j = i + 1; j < bodies.length; j++) {
          const b = bodies[j];
          if (b.state === "parked") continue;
          normal.copy(b.pos).sub(a.pos);
          const d = normal.length();
          const min = a.hull + b.hull;
          if (d >= min) continue;
          if (d < 1e-3) normal.set(0, 1, 0);
          else normal.divideScalar(d);
          const ia = 1 / a.hull ** 3;
          const ib = 1 / b.hull ** 3;
          const share = (min - d) / (ia + ib);
          a.pos.addScaledVector(normal, -share * ia);
          b.pos.addScaledVector(normal, share * ib);
          rel.copy(b.vel).sub(a.vel);
          const vn = rel.dot(normal);
          if (vn >= 0) continue;
          const e = -vn > FLOAT.rest * unit ? FLOAT.bounce : 0;
          const jn = (-(1 + e) * vn) / (ia + ib);
          a.vel.addScaledVector(normal, -jn * ia);
          b.vel.addScaledVector(normal, jn * ib);
          // The sliding part spins them about the axis across the contact.
          rel.addScaledVector(normal, -vn);
          axis.crossVectors(normal, rel).multiplyScalar(FLOAT.scuff);
          a.spin.addScaledVector(axis, 1 / a.hull);
          b.spin.addScaledVector(axis, 1 / b.hull);
        }
      }
    }
  };

  const place = (): void => {
    for (const b of bodies) {
      b.mesh.visible = b.state !== "parked";
      b.mesh.position.copy(b.pos);
      b.mesh.quaternion.copy(b.quat);
    }
  };

  const draw = (): void => {
    place();
    camera.layers.set(1);
    renderers[0].render(scene, camera);
    camera.layers.set(2);
    renderers[1].render(scene, camera);
  };

  let raf = 0;
  let last = 0;
  let acc = 0;
  let running = false;
  const frame = (now: number): void => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    acc += dt;
    while (acc >= SUB) {
      clock += SUB;
      step(SUB, clock);
      acc -= SUB;
    }
    draw();
  };

  const run = (on: boolean): void => {
    if (motionOff) {
      draw();
      return;
    }
    if (on === running) return;
    running = on;
    if (on) {
      last = performance.now();
      acc = 0;
      raf = requestAnimationFrame(frame);
    } else {
      cancelAnimationFrame(raf);
    }
  };

  const dispose = (): void => {
    cancelAnimationFrame(raf);
    host.removeEventListener("pointermove", onMove);
    host.removeEventListener("pointerdown", onMove);
    host.removeEventListener("pointerleave", onLeave);
    host.removeEventListener("pointercancel", onLeave);
    for (const m of materials.values()) m.dispose();
    for (const g of pack.geometries.values()) g.dispose();
    pack.atlas.dispose();
    for (const r of renderers) {
      r.dispose();
      // Hand the GPU memory back now, not at garbage collection.
      r.forceContextLoss();
    }
  };

  const warm = async (): Promise<void> => {
    const hidden = bodies.filter((b) => !b.mesh.visible);
    hidden.forEach((b) => (b.mesh.visible = true));
    for (const [i, r] of renderers.entries()) {
      camera.layers.set(i + 1);
      r.initTexture(pack.atlas);
      await r.compileAsync(scene, camera);
    }
    // One draw with every piece in: the buffers go up now. The canvases are off screen, and the
    // next draw (parked pieces) clears it.
    camera.layers.set(1);
    renderers[0].render(scene, camera);
    camera.layers.set(2);
    renderers[1].render(scene, camera);
    hidden.forEach((b) => (b.mesh.visible = false));
    draw();
  };

  return { layout, run, enter, leave, warm, dispose };
};
