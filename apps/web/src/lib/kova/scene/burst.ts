// 📖 Docs: obsidian/frontend/can-scene.md → "Ingredient burst"

import * as THREE from "three";

import { INGREDIENTS, type Ingredient, type IngredientKind } from "@/data/kova";
import type { SceneTier } from "@/lib/kova/device";

import { CAN } from "./can";
import { gapTo, partSpheres, pushOut, type Body } from "./collide";
import { APERTURE_PX, DEAD_ZONE, MAX_COC_PX } from "./dof";
import type { IngredientPack } from "./ingredient-assets";

/**
 * The ingredient burst: on select and on every step the flavour's
 * ingredients blow out of the can, tumbling, smeared by their own speed,
 * then the same springs that threw them gather them into a slow orbit.
 *
 * - **Instanced:** one `InstancedMesh` per ingredient, each with the full
 *   capacity; a flavour uses two, the others draw nothing (count 0).
 * - **A hard throw, a slow settle** (iteration 5): pieces leave at 4.5–9.5
 *   u/s (× power) against quadratic air drag, so they *crack* outward and
 *   hang; the spring that gathers them ramps in over the first half second
 *   (no tug during the throw), then settles them (ζ ≈ 0.6). On select they
 *   erupt out of the can's open end, in a cone round its axis.
 * - **Where they rest:** a tilted ring round the can, in the carousel and in
 *   the room, where it leans with the can (`frame.roll`). Every rest point is
 *   then clamped into a screen rectangle (`frame.rest`, NDC), and pieces in
 *   flight meet a soft wall (`frame.wallTop`) — the vertex shader also shrinks any
 *   piece that still reaches the header (`uTop`).
 * - **Solid cans** (`collide.ts`): pieces start on the can's surface, not
 *   inside it, and every position and rest point is kept outside the cans,
 *   the pedestal and the emitter, with the piece's own size and its velocity
 *   stretch counted in.
 * - **Solid pieces:** they keep apart from each other the same way, as
 *   spheres. They leave the can as specks and grow as they spread, so a burst
 *   starts with nothing overlapping.
 * - **Lens:** each instance carries its velocity (`aVel`); the vertex shader
 *   stretches it along it over a fixed shutter (1/40 s). Desktop pieces join
 *   the depth-of-field CoC pass (`dof.ts`), so far and near ones are true
 *   bokeh; phones fade a defocused piece's silhouette by its own CoC
 *   (`SOFT`), the same optics without a pass.
 * - **Low-poly pieces** (`ingredient-assets.ts`): real meshes of 34–252
 *   triangles with their photo projected on, one atlas for all of them, the
 *   same on desktop and phones. They tumble freely in 3D. Until the pack
 *   lands the burst is simulated but not drawn; then the pieces pop in.
 */

export const BURST = {
  desktop: 14,
  mobile: 8,
  /** Every piece is drawn this much larger than its size in `INGREDIENTS`. */
  grow: 1.4,
  /** Spring toward the rest point (1/s²) and its damping (1/s). */
  stiffness: 8,
  damping: 3.4,
  /** The gathering spring fades in over this window after the throw (s). */
  gather: [0.1, 0.6] as const,
  /**
   * Air during the throw: linear (1/s, fades out as the gather spring fades
   * in — sets how far each piece travels, ∝ its launch speed) plus a little
   * quadratic (1/m, brakes the fastest hardest).
   */
  air: 4,
  drag: 0.12,
  /** Launch speed (world units/s) at power 1, min–max. */
  speed: [4.5, 9.5] as const,
  /** Spin at launch (rad/s, min–max) and the slow tumble it decays to. */
  spin: [9, 20] as const,
  idleSpin: 0.45,
  /** Rest radius (× the can's scale), height band, angular speed (rad/s). */
  radius: [0.85, 1.5] as const,
  height: [-0.35, 0.75] as const,
  orbit: 0.26,
  /**
   * The ring is tilted like a planet's: pieces passing in front of the can
   * dip this far below their height, the ones behind rise.
   */
  tilt: 0.9,
  /** The ring sits a little behind the can (× scale). */
  back: 0.1,
  /** Air kept between a piece at rest and a can (world units). */
  gap: 0.05,
  /** Air kept between two pieces: in contact, and between their rest points. */
  skin: 0.015,
  space: 0.06,
  /** How much of the closing speed two pieces bounce apart with. */
  bounce: 0.35,
  /** Vertical band the ring is clamped to (× scale, around the can's centre). */
  band: [-1.0, 0.85] as const,
  /** The ring grows with the can up to this scale. */
  reach: 1.3,
  /** Soft walls for pieces in flight: stiffness (1/s²), and how fast outward speed dies (1/s). */
  wall: 70,
  wallBrake: 16,
  /** Velocity-blur shutter (s). */
  shutter: 1 / 40,
  /**
   * A burst thrown at a pace runs in slow time from the first frame (the
   * whole wave out of the can is long and even: a real-time crack before
   * the slow part read as a jump, user 2026-12-17), and comes back to real
   * time over `unwind` (s after the throw) as the pieces gather.
   */
  unwind: [4.5, 8.5] as const,
} as const;

/** How glossy each kind of surface is: wet cut fruit, a leaf, a shiny skin, a husk. */
const ROUGHNESS: Readonly<Record<IngredientKind, number>> = {
  citrus: 0.36,
  leaf: 0.45,
  berry: 0.28,
  dry: 0.66,
};

/** Every asset once, with its size and kind (from `INGREDIENTS`). */
const ASSETS: readonly Ingredient[] = Array.from(
  new Map(
    Object.values(INGREDIENTS)
      .flat()
      .map((i) => [i.asset, i] as const),
  ).values(),
);

/** Width of the soft edge band of the rest rectangle (NDC). */
const SOFT_BAND = 0.22;

/** Clamp to [lo, hi], easing exponentially into the last `band` on each side. */
const softClamp = (x: number, lo: number, hi: number, band: number): number => {
  const m = Math.max(1e-4, Math.min(band, (hi - lo) / 2));
  if (x > hi - m) return hi - m * Math.exp(-(x - (hi - m)) / m);
  if (x < lo + m) return lo + m * Math.exp(-(lo + m - x) / m);
  return x;
};
const SUB = 1 / 120;
/** Rounds of "pieces apart, then out of the bodies": per step, and for rest points. */
const ROUNDS = 4;
const REST_ROUNDS = 6;
/** Golden-ratio steps round the circle: any number of pieces spreads evenly. */
const GOLDEN = 0.618034;

interface Piece {
  /** The recipe line this piece belongs to (null: unused). */
  entry: Ingredient | null;
  pos: THREE.Vector3;
  /** Where it is heading this frame. */
  rest: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Quaternion;
  axis: THREE.Vector3;
  spin: number;
  size: number;
  scale: number;
  scaleVel: number;
  /** Which mesh draws it, and its instance there. */
  mesh: number;
  slot: number;
  radius: number;
  height: number;
  phase: number;
  /** Rests over the title (1) or under it (-1). */
  lane: 1 | -1;
  age: number;
}

/** Per frame: the camera and where on screen the pieces may be. */
export interface BurstFrame {
  camera: THREE.PerspectiveCamera;
  /** Where pieces may rest, NDC: left, right, bottom, top. */
  rest: readonly [number, number, number, number];
  /**
   * A strip across the screen kept clear for the title (NDC y: bottom, top),
   * and how much it counts (0–1): half the pieces rest over it, half under.
   */
  clear: readonly [number, number];
  clearing: number;
  /** The wall above for pieces in flight (NDC y). */
  wallTop: number;
  /** How far the ring leans with its can (rad, screen plane): it turns about the can's axis. */
  roll: number;
  /** What the pieces cannot enter. */
  bodies: readonly Body[];
}

/* ---------------- The material ---------------- */

/** Shared uniforms of every piece material. */
export interface PieceUniforms {
  uShutter: { value: number };
  uFocus: { value: number };
  uAperture: { value: number };
  uTop: { value: number };
}

/**
 * A piece's material: lit like everything else in the studio, the photo
 * atlas as its colour, the velocity stretch, the header guard and (phones)
 * the defocus softness. One program for every kind.
 */
export const pieceMaterial = (
  kind: IngredientKind,
  u: PieceUniforms,
  soft: boolean,
  map: THREE.Texture,
): THREE.MeshStandardMaterial => {
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: ROUGHNESS[kind],
    metalness: 0,
    envMapIntensity: 0.85,
    // Leaves, petals and flakes are single sheets.
    side: THREE.DoubleSide,
    transparent: soft,
    // Blended and double-sided, three would draw (and re-key) each mesh twice.
    forceSinglePass: true,
    map,
  });
  m.customProgramCacheKey = () => `kova-piece-${soft ? "soft" : "hard"}-5`;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    if (soft) shader.defines = { ...shader.defines, SOFT: "" };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec3 aVel;
        uniform float uShutter;
        uniform float uFocus;
        uniform float uAperture;
        uniform float uTop;
        varying float vCoc;`,
      )
      .replace(
        "#include <project_vertex>",
        `vec4 mvPosition = vec4(transformed, 1.0);
        vCoc = 0.0;
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
          vec3 pc = instanceMatrix[3].xyz;
          // Velocity stretch: the half facing the motion moves forward, the
          // other half back, over the shutter (world units; the mesh has an
          // identity model matrix).
          float sp = length(aVel);
          if (sp > 1e-3) {
            vec3 vd = aVel / sp;
            float side = dot(mvPosition.xyz - pc, vd) >= 0.0 ? 0.5 : -0.5;
            mvPosition.xyz += vd * side * sp * uShutter;
          }
          // The header guard: a piece whose centre reaches uTop (NDC y)
          // shrinks away instead of crossing the wordmark.
          vec4 cc = projectionMatrix * modelViewMatrix * vec4(pc, 1.0);
          float ny = cc.y / max(cc.w, 1e-3);
          float keep = 1.0 - smoothstep(uTop - 0.08, uTop + 0.02, ny);
          mvPosition.xyz = pc + (mvPosition.xyz - pc) * keep;
          // Circle of confusion of the piece (0–1 of the largest), as dof.ts.
          float d = max(cc.w, 0.1);
          vCoc = clamp(uAperture * max(abs(d - uFocus) / d - ${DEAD_ZONE.toFixed(3)}, 0.0) / ${MAX_COC_PX.toFixed(1)}, 0.0, 1.0);
        #endif
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying float vCoc;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        // A breath of its own colour, so a piece in shadow never goes flat black.
        totalEmissiveRadiance += diffuseColor.rgb * 0.035;`,
      )
      .replace(
        "#include <opaque_fragment>",
        `#ifdef SOFT
          // Phones: a defocused piece loses its hard silhouette and some of
          // its weight, like a bokeh disc (desktop: the real CoC gather).
          float fres = abs(dot(normal, normalize(vViewPosition)));
          diffuseColor.a *= mix(1.0, smoothstep(0.0, 0.75, fres), vCoc) * (1.0 - 0.4 * vCoc);
        #endif
        // A wet face turned square to a rim light keeps its highlight, but
        // under the bloom: it would go off like a flash.
        outgoingLight /= max(1.0, max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b)));
        #include <opaque_fragment>`,
      );
  };
  return m;
};

/* ---------------- The system ---------------- */

export interface Burst {
  group: THREE.Group;
  /** Every instanced mesh (the CoC pass draws them too). */
  meshes: readonly THREE.InstancedMesh[];
  /**
   * Throw the pieces out of a can at `origin` with this flavour's recipe.
   * `power` scales the launch (step ≈ 0.75, select 1.2); `dirX` leans it
   * along the direction of travel. With `axis` (the can's up, scaled to
   * its half height) most pieces erupt out of the open end, in a cone.
   * `pace` < 1 slows the pieces' time (the same paths, longer), easing back
   * to real time as they gather (`BURST.unwind`).
   */
  burst(
    origin: THREE.Vector3,
    recipe: readonly Ingredient[],
    power: number,
    dirX: number,
    axis?: THREE.Vector3,
    pace?: number,
  ): void;
  /** Step the physics; `alive` false gathers the pieces away (scale → 0). */
  update(
    dt: number,
    t: number,
    center: THREE.Vector3,
    scale: number,
    alive: boolean,
    frame: BurstFrame,
  ): void;
  /** The largest |d − focus| / d among visible pieces (for dof.ts). */
  spread(camera: THREE.Camera, focus: number): number;
  /** The tightest gap between a drawn piece and a body (lab probe). */
  clearance(bodies: readonly Body[]): number;
  /** The tightest gap between two drawn pieces (lab probe). */
  spacing(): number;
  /** Set the focus the phone softness follows, and how soft it may get (0–1). */
  setFocus(focus: number, blur: number): void;
  /** The models and their atlas arrived: from now on the pieces are drawn. */
  setPack(pack: IngredientPack): void;
  /** Show every mesh once (prewarm compiles every program). */
  warm(on: boolean): void;
  dispose(): void;
}

interface Slot {
  asset: string;
  mesh: THREE.InstancedMesh;
  /** World size of the piece's longest side. */
  size: number;
  /** Radius of the sphere that holds the model at any angle (model units). */
  reach: number;
  vel: THREE.InstancedBufferAttribute;
}

/** The reach of a model (longest side 1) before its geometry is in. */
const REACH = 0.56;

/** The farthest vertex from the origin, which is what a piece turns about. */
const reachOf = (geometry: THREE.BufferGeometry): number => {
  const pos = geometry.getAttribute("position");
  let r = 0;
  for (let i = 0; i < pos.count; i += 1) {
    r = Math.max(r, Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i)));
  }
  return r;
};

export const createBurst = (
  tier: SceneTier,
  motionOff: boolean,
  soft: boolean,
): Burst => {
  const capacity = tier === "desktop" ? BURST.desktop : BURST.mobile;
  const uniforms: PieceUniforms = {
    uShutter: { value: BURST.shutter },
    uFocus: { value: 9 },
    uAperture: { value: APERTURE_PX },
    uTop: { value: 0.8 },
  };
  const group = new THREE.Group();
  // Until the pack lands the materials hold a white pixel (so the program
  // compiled under the loader already has a map) and the meshes a speck.
  const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  blank.needsUpdate = true;
  const materials: Readonly<Record<IngredientKind, THREE.MeshStandardMaterial>> = {
    citrus: pieceMaterial("citrus", uniforms, soft, blank),
    leaf: pieceMaterial("leaf", uniforms, soft, blank),
    berry: pieceMaterial("berry", uniforms, soft, blank),
    dry: pieceMaterial("dry", uniforms, soft, blank),
  };
  const slots: Slot[] = ASSETS.map(({ asset, kind, size }) => {
    const geometry = new THREE.PlaneGeometry(0.01, 0.01);
    const mesh = new THREE.InstancedMesh(geometry, materials[kind], capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const vel = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    vel.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("aVel", vel);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    group.add(mesh);
    return { asset, mesh, size: size * BURST.grow, reach: REACH, vel };
  });
  const meshes = slots.map((sl) => sl.mesh);
  let atlas: THREE.Texture | null = null;

  let seed = 987654321;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const range = ([a, b]: readonly [number, number]) => a + (b - a) * rnd();

  const pieces: Piece[] = Array.from({ length: capacity }, () => ({
    entry: null,
    pos: new THREE.Vector3(),
    rest: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    rot: new THREE.Quaternion(),
    axis: new THREE.Vector3(0, 1, 0),
    spin: 0,
    size: 1,
    scale: 0,
    scaleVel: 0,
    mesh: -1,
    slot: 0,
    radius: 1,
    height: 0,
    phase: 0,
    lane: 1,
    age: 0,
  }));
  let live = false;
  /** The current burst's pace, and the real seconds since it was thrown. */
  let tempo = 1;
  let thrown = Infinity;
  const target = new THREE.Vector3();
  const dq = new THREE.Quaternion();
  const m4 = new THREE.Matrix4();
  const sv = new THREE.Vector3();
  const vp = new THREE.Vector3();
  const lateral = new THREE.Vector3();
  const helper = new THREE.Vector3();
  const camUp = new THREE.Vector3();

  /** Give every live piece its mesh and instance. */
  const assign = (): void => {
    const used = slots.map(() => 0);
    for (const p of pieces) {
      const asset = p.entry?.asset;
      p.mesh = asset ? slots.findIndex((sl) => sl.asset === asset) : -1;
      if (p.mesh < 0) continue;
      p.slot = used[p.mesh];
      used[p.mesh] += 1;
    }
    slots.forEach((sl, k) => {
      sl.mesh.count = used[k];
    });
  };

  /** A piece's radius at full size, and as it is drawn now. */
  const fullRadius = (p: Piece): number => {
    const sl = slots[p.mesh];
    return sl.reach * sl.size * p.size;
  };
  const drawnRadius = (p: Piece): number => fullRadius(p) * Math.max(0, p.scale);
  /** How far its velocity blur reaches past that. */
  const smear = (p: Piece): number => p.vel.length() * BURST.shutter * 0.5;

  /** Call `fn` for every pair of pieces in use. */
  const eachPair = (fn: (a: Piece, b: Piece) => void): void => {
    for (let i = 0; i < pieces.length; i += 1) {
      if (pieces[i].mesh < 0) continue;
      for (let j = i + 1; j < pieces.length; j += 1) {
        if (pieces[j].mesh >= 0) fn(pieces[i], pieces[j]);
      }
    }
  };

  /** Spread the rest points, so no spring presses a piece into another or a can. */
  const spreadRests = (bodies: readonly Body[]): void => {
    for (let k = 0; k < REST_ROUNDS; k += 1) {
      eachPair((a, b) => {
        partSpheres(a.rest, b.rest, fullRadius(a) + fullRadius(b) + BURST.space);
      });
      for (const p of pieces) {
        if (p.mesh >= 0) pushOut(bodies, p.rest, fullRadius(p) + BURST.gap);
      }
    }
  };

  /** Nothing overlaps: pieces off each other, then out of the bodies. */
  const solve = (bodies: readonly Body[]): void => {
    for (let k = 0; k < ROUNDS; k += 1) {
      let hit = false;
      eachPair((a, b) => {
        const apart = drawnRadius(a) + drawnRadius(b) + smear(a) + smear(b) + BURST.skin;
        if (partSpheres(a.pos, b.pos, apart, a.vel, b.vel, BURST.bounce)) hit = true;
      });
      for (const p of pieces) {
        if (p.mesh >= 0) pushOut(bodies, p.pos, fullRadius(p) + smear(p), p.vel);
      }
      if (!hit) return;
    }
  };

  /** The tilted ring round the can, the same in the carousel and the room. */
  const restPoint = (
    p: Piece,
    t: number,
    center: THREE.Vector3,
    s: number,
    frame: BurstFrame,
  ): THREE.Vector3 => {
    const tt = motionOff ? 0 : t;
    const a = p.phase + tt * BURST.orbit;
    const y = THREE.MathUtils.clamp(
      p.height - Math.sin(a) * BURST.tilt,
      BURST.band[0],
      BURST.band[1],
    );
    const bob = motionOff ? 0 : Math.sin(t * 0.6 + p.phase) * 0.05;
    const across = Math.cos(a) * p.radius * s;
    const up = y * s;
    const cos = Math.cos(frame.roll);
    const sin = Math.sin(frame.roll);
    target.set(
      center.x + across * cos - up * sin,
      center.y + across * sin + up * cos + bob,
      center.z + (Math.sin(a) * p.radius * 0.7 - BURST.back) * s,
    );
    // Keep inside the rest rectangle (view space, so it is exact at any
    // depth) with a soft clamp: points ease into a band along each edge
    // instead of stacking on a line.
    const cam = frame.camera;
    vp.copy(target).applyMatrix4(cam.matrixWorldInverse);
    const zd = Math.max(-vp.z, 0.5);
    const th = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    const hw = th * cam.aspect * zd;
    const hh = th * zd;
    const [l, r, b, tp] = frame.rest;
    vp.x = softClamp(vp.x, l * hw, r * hw, SOFT_BAND * hw);
    vp.y = softClamp(vp.y, b * hh, tp * hh, SOFT_BAND * hh);
    if (frame.clearing > 0.001) {
      const [lo, hi] = frame.clear;
      const kept = p.lane > 0 ? Math.max(vp.y, hi * hh) : Math.min(vp.y, lo * hh);
      vp.y += (kept - vp.y) * Math.min(1, frame.clearing);
    }
    return target.copy(vp).applyMatrix4(cam.matrixWorld);
  };

  return {
    group,
    meshes,
    burst(origin, recipe, power, dirX, axis, pace = 1) {
      if (!recipe.length) return;
      live = true;
      tempo = pace;
      thrown = 0;
      // Ingredients by share, largest remainder, in recipe order.
      const total = recipe.reduce((a, r) => a + r.share, 0) || 1;
      const counts = recipe.map((r) => Math.floor((r.share / total) * capacity));
      let left = capacity - counts.reduce((a, c) => a + c, 0);
      for (let k = 0; left > 0; k = (k + 1) % recipe.length, left -= 1) counts[k] += 1;
      const up = axis ? helper.copy(axis).normalize() : null;
      let i = 0;
      recipe.forEach((r, k) => {
        for (let n = 0; n < counts[k]; n += 1, i += 1) {
          const p = pieces[i];
          p.entry = r;
          const a = ((i * GOLDEN + rnd() * 0.06) % 1) * Math.PI * 2;
          const speed = range(BURST.speed) * power;
          if (up && axis && rnd() < 0.6) {
            // Out of the open end, in a cone round the can's axis.
            lateral.set(Math.cos(a), rnd() - 0.5, Math.sin(a)).projectOnPlane(up).normalize();
            p.pos.copy(origin).add(axis).addScaledVector(lateral, CAN.radius * 0.6);
            p.vel
              .copy(up)
              .addScaledVector(lateral, 0.25 + rnd() * 1.1)
              .normalize()
              .multiplyScalar(speed * (0.8 + rnd() * 0.35));
          } else {
            // Off the can's wall, flung outward and toward the camera.
            const rise = -0.35 + rnd() * 1.1;
            p.pos.set(
              origin.x + Math.cos(a) * CAN.radius,
              origin.y + (rnd() - 0.5) * 0.6,
              origin.z + Math.sin(a) * CAN.radius,
            );
            p.vel
              .set(Math.cos(a) + dirX * 0.5, rise, Math.sin(a) * 0.8 + 0.35)
              .normalize()
              .multiplyScalar(speed);
          }
          p.axis.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
          p.spin = range(BURST.spin) * (0.6 + 0.4 * power);
          p.rot.setFromAxisAngle(p.axis, rnd() * Math.PI * 2);
          p.size = 0.7 + rnd() * 0.5;
          p.scale = motionOff ? 1 : 0.05;
          p.scaleVel = 0;
          p.age = 0;
          // Each piece keeps flying the way it was thrown into its slot.
          p.phase = a;
          p.lane = i % 2 ? -1 : 1;
          p.radius = range(BURST.radius);
          p.height = range(BURST.height);
        }
      });
      for (; i < pieces.length; i += 1) pieces[i].entry = null;
      assign();
    },
    update(real, t, center, scale, alive, frame) {
      // The burst's own time: slow for a burst thrown at a pace, real again
      // once its pieces have gathered.
      thrown += real;
      const rate = THREE.MathUtils.lerp(
        tempo,
        1,
        THREE.MathUtils.smoothstep(thrown, BURST.unwind[0], BURST.unwind[1]),
      );
      const dt = real * rate;
      if (!live) {
        // They cleared out (the feature tour, a scroll away): back again.
        if (!alive || !pieces.some((p) => p.mesh >= 0)) return;
        live = true;
      }
      const s = Math.min(scale, BURST.reach);
      const cam = frame.camera;
      cam.updateMatrixWorld();
      camUp.setFromMatrixColumn(cam.matrixWorld, 1);
      const th = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
      uniforms.uTop.value = frame.wallTop + 0.08;
      const goal = alive ? 1 : 0;
      for (const p of pieces) {
        if (p.mesh >= 0) p.rest.copy(restPoint(p, motionOff ? 0 : t, center, s, frame));
      }
      spreadRests(frame.bodies);
      for (const p of pieces) {
        if (p.mesh < 0) continue;
        if (motionOff) {
          p.pos.copy(p.rest);
          p.vel.set(0, 0, 0);
          p.scale = goal;
          continue;
        }
        p.age += dt;
        // A soft wall (per frame, view space): the header above.
        vp.copy(p.pos).applyMatrix4(cam.matrixWorldInverse);
        const zd = Math.max(-vp.z, 0.5);
        const overTop = vp.y - frame.wallTop * th * zd;
        if (overTop > -0.05) {
          const out = p.vel.dot(camUp);
          if (out > 0) p.vel.addScaledVector(camUp, -out * (1 - Math.exp(-BURST.wallBrake * dt)));
          p.vel.addScaledVector(camUp, -BURST.wall * (overTop + 0.05) * dt);
        }
        // Spin decays to a slow tumble (time-based, refresh-independent).
        p.spin = BURST.idleSpin + (p.spin - BURST.idleSpin) * Math.exp(-1.4 * dt);
        dq.setFromAxisAngle(p.axis, p.spin * dt);
        p.rot.multiply(dq);
      }
      // All pieces take each step together, so they can meet.
      let left = motionOff ? 0 : Math.min(dt, 0.1);
      while (left > 1e-6) {
        const h = Math.min(SUB, left);
        for (const p of pieces) {
          if (p.mesh < 0) continue;
          const ramp = THREE.MathUtils.smoothstep(p.age, BURST.gather[0], BURST.gather[1]);
          const pull = BURST.stiffness * ramp;
          const drag =
            BURST.drag * p.vel.length() + BURST.air * (1 - ramp) + BURST.damping * ramp;
          p.vel.x += (pull * (p.rest.x - p.pos.x) - drag * p.vel.x) * h;
          p.vel.y += (pull * (p.rest.y - p.pos.y) - drag * p.vel.y) * h;
          p.vel.z += (pull * (p.rest.z - p.pos.z) - drag * p.vel.z) * h;
          p.pos.addScaledVector(p.vel, h);
          // Scale: a quick spring (pops in, shrinks away when gathered), in
          // real time: a slowed burst's pieces are full size as they hang.
          const hs = h / rate;
          p.scaleVel += (110 * (goal - p.scale) - 16 * p.scaleVel) * hs;
          p.scale += p.scaleVel * hs;
        }
        solve(frame.bodies);
        left -= h;
      }
      let any = false;
      for (const p of pieces) {
        if (p.mesh < 0) continue;
        const sl = slots[p.mesh];
        const sc = Math.max(0, p.scale) * p.size * sl.size;
        if (sc > 0.01) any = true;
        sv.setScalar(sc);
        m4.compose(p.pos, p.rot, sv);
        sl.mesh.setMatrixAt(p.slot, m4);
        // (As it moves on screen: the smear follows the slowed time.)
        sl.vel.setXYZ(p.slot, p.vel.x * rate, p.vel.y * rate, p.vel.z * rate);
      }
      slots.forEach((sl) => {
        sl.mesh.instanceMatrix.needsUpdate = true;
        sl.vel.needsUpdate = true;
        sl.mesh.visible = atlas !== null && any && sl.mesh.count > 0;
      });
      if (!any && !alive) live = false;
    },
    spread(camera, focus) {
      if (!live || !atlas) return 0;
      let worst = 0;
      for (const p of pieces) {
        if (p.mesh < 0 || p.scale < 0.05) continue;
        vp.copy(p.pos).applyMatrix4(camera.matrixWorldInverse);
        const d = Math.max(-vp.z, 0.1);
        worst = Math.max(worst, Math.abs(d - focus) / d);
      }
      return worst;
    },
    clearance(bodies) {
      if (!live || !atlas) return Infinity;
      return pieces.reduce((g, p) => {
        if (p.mesh < 0 || p.scale < 0.05) return g;
        return Math.min(g, gapTo(bodies, p.pos, drawnRadius(p)));
      }, Infinity);
    },
    spacing() {
      let g = Infinity;
      if (!live || !atlas) return g;
      eachPair((a, b) => {
        if (a.scale < 0.05 || b.scale < 0.05) return;
        g = Math.min(g, a.pos.distanceTo(b.pos) - drawnRadius(a) - drawnRadius(b));
      });
      return g;
    },
    setFocus(focus, blur) {
      uniforms.uFocus.value = focus;
      uniforms.uAperture.value = APERTURE_PX * blur;
    },
    setPack(pack) {
      atlas = pack.atlas;
      Object.values(materials).forEach((m) => {
        m.map = pack.atlas;
      });
      slots.forEach((sl) => {
        const geometry = pack.geometries.get(sl.asset);
        if (!geometry) return;
        geometry.setAttribute("aVel", sl.vel);
        sl.mesh.geometry.dispose();
        sl.mesh.geometry = geometry;
        sl.reach = reachOf(geometry);
      });
      // A burst already in the air pops in where it has got to.
      if (!motionOff) pieces.forEach((p) => {
        p.scale = 0;
        p.scaleVel = 0;
      });
    },
    warm(on) {
      meshes.forEach((m) => {
        m.count = on ? 1 : 0;
        m.visible = on;
        if (on) {
          m.setMatrixAt(0, m4.makeScale(0.001, 0.001, 0.001));
          m.instanceMatrix.needsUpdate = true;
        }
      });
    },
    dispose() {
      slots.forEach((sl) => {
        sl.mesh.geometry.dispose();
        sl.mesh.dispose();
      });
      Object.values(materials).forEach((m) => m.dispose());
      atlas?.dispose();
      blank.dispose();
    },
  };
};
