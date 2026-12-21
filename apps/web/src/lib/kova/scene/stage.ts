// 📖 Docs: obsidian/frontend/can-scene.md → "The stage"

import * as THREE from "three";

/**
 * The stage the cans stand in — one real cyclorama and the cove light:
 *
 * - **The cyc** (`buildCyc`): a floor that curves up through a cove into a
 *   back wall, as one extruded profile. It is drawn first and writes no
 *   depth (it is the background: a range can that dips under the floor
 *   plane still reads as in front of it, and the pedestal is clipped at the
 *   floor so it sinks *into* it like a stage lift). Its shader carries all
 *   the stage light: the overhead pool, the cove strip's wash up the wall and
 *   across the floor, the pedestal ring's coloured pool, contact shadows
 *   (the pedestal's footprint and the forward shadow it throws from the
 *   cove; a soft blob under every can, wider and fainter with height), the
 *   colour flood that rises from under the hero can up the cyc with a
 *   noise-broken soft front and a little grain, and the Zero section's
 *   smoke (in screen space).
 * - **The cove strip** (`buildStrip`): a thin emissive bar lying in the cove,
 *   in the flavour colour, above the bloom threshold, with fading ends.
 */

/** Cyc profile (z, y above the floor): floor → cove arc → wall. */
export const CYC = {
  /** Floor front edge (behind the camera's lowest ray on every layout). */
  front: 9,
  /** Where the cove starts curving up (z). */
  coveZ: -3.2,
  /** Cove radius. */
  coveR: 2.6,
  /** Wall height above the floor. */
  wallH: 13,
  /** Half width (wide enough for 21:9 plus the parallax). */
  halfW: 18,
} as const;

/** Arc length along the profile to the cove start, and the cove itself. */
const S_COVE = CYC.front - CYC.coveZ;
const S_ARC = (Math.PI / 2) * CYC.coveR;

const buildProfile = (): { z: number; y: number; s: number }[] => {
  const pts: { z: number; y: number; s: number }[] = [];
  // Floor: a few rows (the shader does the shading, rows only carry s).
  for (let k = 0; k <= 8; k += 1) {
    const z = CYC.front - (S_COVE * k) / 8;
    pts.push({ z, y: 0, s: CYC.front - z });
  }
  // Cove: a quarter circle.
  for (let k = 1; k <= 14; k += 1) {
    const a = (k / 14) * (Math.PI / 2);
    pts.push({
      z: CYC.coveZ - Math.sin(a) * CYC.coveR,
      y: CYC.coveR - Math.cos(a) * CYC.coveR,
      s: S_COVE + a * CYC.coveR,
    });
  }
  // Wall.
  for (let k = 1; k <= 6; k += 1) {
    const h = CYC.coveR + ((CYC.wallH - CYC.coveR) * k) / 6;
    pts.push({
      z: CYC.coveZ - CYC.coveR,
      y: h,
      s: S_COVE + S_ARC + (h - CYC.coveR),
    });
  }
  return pts;
};

const buildCycGeometry = (floorY: number): THREE.BufferGeometry => {
  const prof = buildProfile();
  const cols = 10;
  const pos: number[] = [];
  const arc: number[] = [];
  const nrm: number[] = [];
  prof.forEach((p, r) => {
    // Normal of the profile at this row (points into the room).
    const a = prof[Math.max(0, r - 1)];
    const b = prof[Math.min(prof.length - 1, r + 1)];
    const dz = b.z - a.z;
    const dy = b.y - a.y;
    const len = Math.hypot(dz, dy) || 1;
    for (let c = 0; c <= cols; c += 1) {
      const x = -CYC.halfW + (2 * CYC.halfW * c) / cols;
      pos.push(x, floorY + p.y, p.z);
      arc.push(p.s);
      // (dz, dy) runs back/up; the inward normal is (0, -dz, dy)/len rotated.
      nrm.push(0, -dz / len, dy / len);
    }
  });
  const index: number[] = [];
  for (let r = 0; r < prof.length - 1; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const i = r * (cols + 1) + c;
      const j = i + cols + 1;
      // Counter-clockwise seen from inside the room (the camera's side).
      index.push(i, i + 1, j, i + 1, j + 1, j);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute("arc", new THREE.Float32BufferAttribute(arc, 1));
  geo.setIndex(index);
  return geo;
};

/** Contact-shadow casters the cyc knows about (the eight cans). */
export const MAX_CASTERS = 8;

export type CycUniforms = {
  uTime: { value: number };
  uFrame: { value: number };
  uRes: { value: THREE.Vector2 };
  uAspect: { value: number };
  uFloorY: { value: number };
  /** Cove strip colour × strength (linear). */
  uGlow: { value: THREE.Color };
  /** Pedestal ring colour × strength (linear). */
  uRing: { value: THREE.Color };
  /** 1 while the pedestal stands on the floor, 0 once it has sunk. */
  uPedestal: { value: number };
  uFlood: { value: number };
  uFloodColor: { value: THREE.Color };
  /** Where the flood starts (x, z on the floor). */
  uFloodAt: { value: THREE.Vector2 };
  /** The room's light: the line of sight through the can (dx/dz), the glow's height above the floor. */
  uSet: { value: THREE.Vector2 };
  /** Where the key pools on the floor (x, z: under the hero can). */
  uKeyAt: { value: THREE.Vector2 };
  /** Lab only: 0 replaces the set by a flat fill (GPU A/B). */
  uSetOn: { value: number };
  /** The tour's dusk (0 … 1), and how much of the glow is left in it. */
  uDusk: { value: number };
  uEmber: { value: number };
  uZero: { value: number };
  uDark: { value: number };
  /** Per can: x, z, height above the floor, strength (0 = none). */
  uCasters: { value: THREE.Vector4[] };
  uSmoke: { value: THREE.Texture | null };
  uHasSmoke: { value: number };
  /** The smoke where the light catches it, in the Zero flavour's colour (linear). */
  uSmokeLit: { value: THREE.Color };
  /** The same smoke in shadow. */
  uSmokeAsh: { value: THREE.Color };
  /** The smoke's velocity field (`smoke-field.ts`): RG velocity, BA displacement. */
  uField: { value: THREE.Texture | null };
  uFieldOn: { value: number };
  /** The blast that clears the smoke (0 → 1, scroll-driven) and its centre (screen uv). */
  uBlast: { value: number };
  uBlastAt: { value: THREE.Vector2 };
  /** The world's colour (iteration 9): floor (A) → backdrop (B), linear × strength. */
  uWashA: { value: THREE.Color };
  uWashB: { value: THREE.Color };
  /** How much the wash replaces the neutral studio key (0–1). */
  uWashAmt: { value: number };
  /**
   * The grade (iteration 10): where the world's one luminous accent sits on
   * the backdrop (x, height above the floor) and its strength.
   */
  uAccent: { value: THREE.Vector3 };
  /** The line-up (`flight.ts`): 1 = cans stand on a lit, glossy floor seen from just above it. */
  uStand: { value: number };
  /** The line-up's sheet of floor: its near edge (z), 0–1 = how much it is cut there. */
  uSheet: { value: THREE.Vector2 };
  /** Where the cans hit the floor: x, z, the ring's radius, its strength (0 = none). */
  uHits: { value: THREE.Vector4[] };
  uHitColours: { value: THREE.Color[] };
  /** The strongest of them (0 skips them all). */
  uHitMax: { value: number };
  /** The planar reflection (`reflect.ts`, desktop): texture, world → uv, strength (0 = off). */
  uRefl: { value: THREE.Texture | null };
  uReflMatrix: { value: THREE.Matrix4 };
  uReflAmt: { value: number };
  /** One texel of the reflection target (uv). */
  uReflTexel: { value: THREE.Vector2 };
};

/** Where the cove strip lies (z) and its half length. */
export const STRIP = { z: CYC.coveZ - 0.05, halfLength: 3.4 } as const;

export const buildCyc = (
  floorY: number,
): { mesh: THREE.Mesh; uniforms: CycUniforms; dispose(): void } => {
  const uniforms: CycUniforms = {
    uTime: { value: 0 },
    uFrame: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uAspect: { value: 1 },
    uFloorY: { value: floorY },
    uGlow: { value: new THREE.Color() },
    uRing: { value: new THREE.Color() },
    uPedestal: { value: 0 },
    uFlood: { value: 0 },
    uFloodColor: { value: new THREE.Color() },
    uFloodAt: { value: new THREE.Vector2(0, 0) },
    uSet: { value: new THREE.Vector2(0, 2.2) },
    uKeyAt: { value: new THREE.Vector2(0.2, 1.1) },
    uSetOn: { value: 1 },
    uDusk: { value: 0 },
    uEmber: { value: 1 },
    uZero: { value: 0 },
    uDark: { value: 0 },
    uCasters: {
      value: Array.from({ length: MAX_CASTERS }, () => new THREE.Vector4()),
    },
    uSmoke: { value: null },
    uHasSmoke: { value: 0 },
    uSmokeLit: { value: new THREE.Color(0.62, 0.6, 0.55) },
    uSmokeAsh: { value: new THREE.Color(0.1, 0.11, 0.1) },
    uField: { value: null },
    uFieldOn: { value: 0 },
    uBlast: { value: 0 },
    uBlastAt: { value: new THREE.Vector2(0.5, 0.5) },
    uWashA: { value: new THREE.Color(0, 0, 0) },
    uWashB: { value: new THREE.Color(0, 0, 0) },
    uWashAmt: { value: 0 },
    uAccent: { value: new THREE.Vector3(0, 1.8, 1) },
    uStand: { value: 0 },
    uSheet: { value: new THREE.Vector2() },
    uHits: { value: Array.from({ length: MAX_CASTERS }, () => new THREE.Vector4()) },
    uHitColours: { value: Array.from({ length: MAX_CASTERS }, () => new THREE.Color()) },
    uHitMax: { value: 0 },
    uRefl: { value: null },
    uReflMatrix: { value: new THREE.Matrix4() },
    uReflAmt: { value: 0 },
    uReflTexel: { value: new THREE.Vector2(1, 1) },
  };
  const f = (n: number) => n.toFixed(3);
  const material = new THREE.ShaderMaterial({
    uniforms,
    depthWrite: false,
    depthTest: false,
    vertexShader: /* glsl */ `
      attribute float arc;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vArc;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vNormal = normal;
        vArc = arc;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uFrame;
      uniform vec2 uRes;
      uniform float uAspect;
      uniform float uFloorY;
      uniform vec3 uGlow;
      uniform vec3 uRing;
      uniform float uPedestal;
      uniform float uFlood;
      uniform vec3 uFloodColor;
      uniform vec2 uFloodAt;
      uniform vec2 uSet;
      uniform vec2 uKeyAt;
      uniform float uSetOn;
      uniform float uDusk;
      uniform float uEmber;
      uniform float uZero;
      uniform float uDark;
      uniform vec4 uCasters[${MAX_CASTERS}];
      uniform sampler2D uSmoke;
      uniform float uHasSmoke;
      uniform vec3 uSmokeLit;
      uniform vec3 uSmokeAsh;
      uniform sampler2D uField;
      uniform float uFieldOn;
      uniform float uBlast;
      uniform vec2 uBlastAt;
      uniform vec3 uWashA;
      uniform vec3 uWashB;
      uniform float uWashAmt;
      uniform vec3 uAccent;
      uniform float uStand;
      uniform vec2 uSheet;
      uniform vec4 uHits[${MAX_CASTERS}];
      uniform vec3 uHitColours[${MAX_CASTERS}];
      uniform float uHitMax;
      uniform sampler2D uRefl;
      uniform mat4 uReflMatrix;
      uniform float uReflAmt;
      uniform vec2 uReflTexel;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vArc;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float a = 0.5, s = 0.0;
        for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; }
        return s;
      }
      float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      // No pow() on bases that can be negative or zero: undefined in GLSL,
      // NaN on Metal, and bloom spreads one NaN over the whole frame.
      float sq(float x) { return x * x; }
      // A colour's own shadow: the same light after a second pass through the
      // pigment. Darker and purer, never greyer (a plainly dimmed lime is
      // olive, a dimmed orange is brown: both read as dirt).
      vec3 deep(vec3 c) { return c * c / max(max(c.r, max(c.g, c.b)), 1e-4); }

      void main() {
        vec2 uv = gl_FragCoord.xy / uRes;
        float h = max(0.0, vWorld.y - uFloorY);
        // How much this point is floor (1) vs wall (0).
        float floorness = clamp(vNormal.y, 0.0, 1.0);

        /* Stage light (irradiance, linear). */
        // The overhead key: a soft pool on the floor around the rig that
        // climbs the cove and dies off up the wall into the void.
        vec2 kp = vec2(vWorld.x * 0.2, (vWorld.z - 0.4) * 0.26);
        float key = exp(-dot(kp, kp)) * 0.34;
        key *= exp(-h * 0.85);
        // The cove strip grazes the wall above it and spills across the floor.
        float ax = vWorld.x / ${f(STRIP.halfLength * 0.82)};
        float along = exp(-ax * ax * ax * ax);
        float dz = vWorld.z - ${f(STRIP.z)};
        float wash = along * (exp(-h * 1.5) * 0.85 * (1.0 - floorness) + exp(-max(dz, 0.0) * 0.75) * 0.3 * floorness);
        wash += along * exp(-abs(dz) * 9.0 - h * 9.0) * 0.35;
        // The pedestal ring throws a coloured pool around its foot.
        float r = length(vWorld.xz);
        float pool = exp(-max(r - 0.5, 0.0) * 2.1) * floorness * uPedestal;

        /* Contact shadows. */
        float occ = 1.0;
        // The pedestal's footprint (ambient occlusion around its base) and
        // the long soft shadow it throws forward, away from the cove strip.
        occ *= 1.0 - uPedestal * 0.78 * exp(-max(r - 0.48, 0.0) * 9.0) * floorness;
        float fwd = smoothstep(0.3, 1.2, vWorld.z) * exp(-max(vWorld.z, 0.0) * 0.32);
        occ *= 1.0 - uPedestal * 0.5 * fwd * exp(-sq(vWorld.x / 0.62)) * floorness;
        // A soft blob under every can: wider and fainter the higher it hovers.
        float shade = 0.0;
        for (int i = 0; i < ${MAX_CASTERS}; i++) {
          vec4 c = uCasters[i];
          if (c.w <= 0.0) continue;
          float rad = 0.32 + c.z * 0.32;
          vec2 d = (vWorld.xz - c.xy) / vec2(rad, rad * 0.8);
          shade += c.w * exp(-dot(d, d) * 1.6) / (1.0 + c.z * 0.9);
        }
        occ *= 1.0 - clamp(shade, 0.0, 0.85) * floorness;

        vec3 albedo = vec3(0.55);
        // The neutral key gives way to the world's colour (iteration 9): a
        // beige pool under a lime can read as a tint, not a world.
        vec3 light = vec3(1.0, 0.95, 0.9) * key * (1.0 - uWashAmt) + mix(deep(uGlow), uGlow, clamp(wash, 0.0, 1.0)) * wash + mix(deep(uRing), uRing, 0.4) * pool * 0.45;
        vec3 col = albedo * light * occ;
        /* The world's colour (iteration 9): a saturated wash pooled round
           the rig on the floor and climbing the backdrop behind it, from the
           floor's colour (A) to the backdrop's (B) by height, broken by slow
           noise so it reads as coloured light. The floor toward the lens
           falls to near black: the overlay type sits there. */
        if (uWashAmt > 0.001) {
          /* Pure colour into black (ADR-0050): the field is the colour's own
             shadow (deep()), the frame's edges are black, and the light
             lives in ONE luminous accent on the backdrop. Nothing here is
             mixed toward grey. */
          /* A tall screen (phones, tablets upright) looks down on three
             times as much floor before the stage as a wide one, and with
             the wide screen's fall-off all of it past the pedestal was
             black: a hole under the stage (user, 2026-12-17). There the
             light reaches further toward the lens and dies off slowly, to
             the same near black at the frame's foot. */
          float tall = 1.0 - smoothstep(0.8, 1.2, uAspect);
          vec2 wq = vec2(vWorld.x * 0.2, (vWorld.z + 1.6) * mix(0.34, 0.15, tall));
          float wPool = exp(-dot(wq, wq)) * floorness;
          vec2 ww = vec2(vWorld.x * 0.15, (h - 1.2) * 0.42);
          float wWall = exp(-dot(ww, ww)) * (1.0 - floorness);
          float wNear = 1.0 - smoothstep(0.0, mix(3.6, 9.5, tall), vWorld.z) * 0.96 * floorness;
          vec3 wc = mix(uWashA, uWashB, smoothstep(-0.3, 3.2, h + (1.0 - floorness) * 0.9));
          vec3 field = deep(wc);
          float br = 0.8 + 0.4 * noise(vec2(vWorld.x * 0.45 + uTime * 0.05, h * 0.35 + vWorld.z * 0.3 - uTime * 0.03));
          // The rig's own pool reads hotter in the wash (a light from above).
          float core = exp(-max(r - 0.4, 0.0) * mix(1.1, 0.55, tall)) * floorness * uPedestal;
          // The accent: on the wall (a source behind the subject), and its
          // reflection pooled on the lacquered floor beneath it.
          // (Wider for the line-up, whose wide lens sets the wall further back.)
          float spread = 1.0 + 0.4 * uStand;
          vec2 aq = vec2((vWorld.x - uAccent.x) * 0.55, (h - uAccent.y) * 0.62) / spread;
          float aWall = exp(-dot(aq, aq)) * (1.0 - floorness);
          float aHot = exp(-dot(aq, aq) * 4.0) * (1.0 - floorness);
          vec2 af = vec2((vWorld.x - uAccent.x) * 0.45, (vWorld.z + 2.2) * 0.5);
          float aFloor = exp(-dot(af, af)) * floorness;
          vec3 accent = mix(field, wc, aWall) * aWall * 1.15 + field * aFloor * 0.3
            + wc * (core * 0.6 + aHot * 1.5);
          col += (field * (wPool * mix(0.4, 0.75, tall) + wWall * 0.5) + accent * uAccent.z) * wNear * br * occ;
          // The line-up's floor: the colour pooled under the row of cans.
          if (uStand > 0.001) {
            float lit = exp(-sq(vWorld.x / 2.7)) * exp(-max(vWorld.z - 0.6, 0.0) * 0.42) * floorness;
            col += mix(field, wc, lit) * lit * 0.85 * uStand * occ;
            // And the light behind it: a broad glow standing on the horizon, as in
            // the hero, paler at its heart, its foot spilling over the floor.
            vec2 bq = vec2(vWorld.x * 0.2, (h - 0.7) * 0.3);
            float bd = dot(bq, bq);
            float glow = exp(-bd);
            float heart = exp(-bd * 3.4);
            float spill = exp(-sq(vWorld.x * 0.24)) * exp(-max(vWorld.z + 3.2, 0.0) * 0.5);
            vec3 pale = mix(wc, vec3(max(wc.r, max(wc.g, wc.b))), 0.3);
            col += (mix(field, wc, glow) * glow * 1.9 + pale * heart * 1.5) * (1.0 - floorness) * uStand;
            col += mix(wc, pale, spill) * spill * 1.1 * floorness * uStand * occ;
          }
          // The frame falls away from the light, all the way to black.
          float edge = smoothstep(0.7, 4.0, abs(vWorld.x - uAccent.x * 0.5) / (spread + 0.5 * uStand)) + smoothstep(3.0, 6.0, h) * 0.8 * (1.0 - uStand);
          col *= 1.0 - clamp(edge, 0.0, 1.0) * uWashAmt;
        }
        // A lacquered floor: the cove strip and the lit wall reflect in it as
        // a long soft streak toward the camera, strongest at grazing angles
        // (near the cove), and the pedestal's shadow breaks it.
        float graze = smoothstep(2.0, -3.0, vWorld.z);
        float streak = along * exp(-max(dz, 0.0) * 0.42) * (0.25 + 0.75 * exp(-sq(vWorld.x / 2.2)));
        col += deep(uGlow) * (0.32 * streak + 0.05 * graze * exp(-sq(vWorld.x / 3.0)))
          * floorness * mix(1.0, occ, 0.8);

        /* The flood: the colour rises from under the hero can, along the
           surface (arc length), up the cove and the wall. The front is soft
           and broken by slow noise, so it reads as light pouring in. */
        if (uFlood > 0.001) {
          float sAt = ${f(CYC.front)} - uFloodAt.y;
          vec2 q = vec2((vWorld.x - uFloodAt.x) * 0.7, vArc - sAt);
          float dist = length(q) + (fbm(vWorld.xz * 0.35 + vec2(0.0, vWorld.y * 0.35) + uTime * 0.04) - 0.5) * 2.2;
          float reach = uFlood * 17.0;
          float flood = smoothstep(reach, reach - 3.2, dist);
          // The flooded room is a lit set (iteration 6), not a colour field:
          // its own colour deep in shadow (near black in the corners), a round
          // glow on the cyc behind the can, the key pooling on the floor under
          // it, a brighter line where the light finds the cove, the glow
          // streaked in the lacquered floor. All of it < 1.25 linear: no bloom.
          vec3 fc = uFloodColor;
          /* Like the worlds (ADR-0050): walls and floor take the colour's own
             shadow (deep()), the glow is the one accent, in full colour
             with a little white in it, and the corners are black. */
          vec3 fcG = deep(fc);
          vec3 keyCol = mix(fc * 1.5, vec3(1.0), 0.1);
          vec3 room = fcG * 0.012;
          // (Lab switch: uSetOn 0 = a flat fill, to measure what the set costs.)
          if (uSetOn > 0.5) {
          // The line of sight through the can: the light mirrors about it on
          // screen at every depth, wherever the camera stands.
          float rx = vWorld.x - uKeyAt.x - uSet.x * (vWorld.z - uKeyAt.y);
          /* One source, and everything mirrored about it: a round glow on the
             wall behind the can. Gaussians only, so it has no edge to see. */
          vec2 bp = vec2(rx, h - uSet.y);
          float bd = dot(bp * vec2(0.52, 0.5), bp * vec2(0.52, 0.5));
          float hot = exp(-bd * 2.6);
          float halo = exp(-bd * 0.85);
          float spill = exp(-bd * 0.26);
          float portraitSet = 1.0 - step(0.9, uAspect);
          // (Portrait: the feature row sits on the horizon, so the spill
          // stays on the wall — on the floor it read as a pale band behind
          // the icons, iteration 7.)
          room += (keyCol * hot * 0.42 + mix(fcG, fc, halo) * halo * 0.42 + fcG * spill * 0.4)
            * (1.0 - floorness * mix(0.45, 0.7, portraitSet));
          // The cove catches the light along the horizon: depth.
          float coveLine = exp(-sq((vArc - ${f(S_COVE + S_ARC * 0.3)}) * 1.3));
          room += keyCol * coveLine * exp(-sq(rx / 3.2)) * mix(0.16, 0.025, portraitSet);
          // The key's pool on the floor under the can, and its wider skirt.
          vec2 kq = vec2(rx, vWorld.z - uKeyAt.y) / vec2(1.9, 1.2);
          float kd = dot(kq, kq);
          // (Portrait: the copy lies on this floor, so the pool is a glint.)
          room += (keyCol * exp(-kd) * 0.4 + fcG * exp(-kd * 0.22) * 0.2) * floorness * mix(1.0, 0.35, portraitSet);
          // The lacquered floor: the glow mirrored as a long streak,
          // strongest at grazing angles near the cove.
          float streakR = exp(-sq(rx / 0.95)) * exp(-max(vWorld.z + 3.2, 0.0) * 0.42);
          room += keyCol * streakR * 0.22 * floorness * mix(1.0, 0.35, portraitSet);
          // The key is above the can: the floor falls off toward the camera
          // (depth, and on portrait the copy sits there: it needs the dark).
          float front = smoothstep(uKeyAt.y + mix(0.6, -0.6, portraitSet), uKeyAt.y + mix(3.2, 2.2, portraitSet), vWorld.z) * floorness;
          room *= 1.0 - front * mix(0.45, 0.72, portraitSet);
          // The frame falls away from the light: darker sides and ceiling.
          float vig = smoothstep(1.2, 4.8, abs(rx)) + smoothstep(3.0, 6.0, h) * (1.0 - floorness) * 0.8;
          room *= 1.0 - clamp(vig, 0.0, 1.0);
          // The dusk: all of it sinks into black but a soft halo round the can.
          room *= mix(1.0, mix(1.05 * exp(-bd * 1.25), 0.22 * exp(-kd * 0.5), floorness) * uEmber, uDusk * 0.86);
          } else { room = fc * 0.5; }
          room *= mix(1.0, occ, 0.85);
          // A little grain: the flood is light on a painted cyc, not a fill.
          float g = ign(gl_FragCoord.xy + mod(uFrame, 61.0) * vec2(7.3, 3.1)) - 0.5;
          room *= 1.0 + g * 0.045;
          // The front edge glows a touch brighter as it passes.
          float edge = flood * (1.0 - flood) * 4.0;
          room += fcG * edge * 0.25;
          col = mix(col, room, flood);
        }

        /* A can slams down: a ring of its own colour runs out over the lacquer
           from its feet, and the reflections ripple as it passes. */
        vec2 ripple = vec2(0.0);
        if (uHitMax > 0.002 && floorness > 0.0) {
          for (int i = 0; i < ${MAX_CASTERS}; i++) {
            vec4 hit = uHits[i];
            if (hit.w < 0.002) continue;
            vec2 hv = vWorld.xz - hit.xy;
            float hd = length(hv);
            float hx = (hd - hit.z) / (0.07 + hit.z * 0.07);
            float ring = exp(-hx * hx);
            float pool = exp(-hd * hd * 3.5) * hit.w;
            col += uHitColours[i] * (ring * 1.1 + pool * 1.6) * hit.w * floorness;
            ripple += hv / max(hd, 1e-3) * hx * ring * hit.w;
          }
        }

        /* The planar reflection (desktop): the hero can and the pedestal in
           the lacquer, blurred wider the further it falls from the contact
           (a glossy floor, not a mirror), fading toward the camera. After
           the flood, so the room's sweep reflects the can too. */
        if (uReflAmt > 0.001 && floorness > 0.5) {
          vec4 rp = uReflMatrix * vec4(vWorld, 1.0);
          vec2 ruv = rp.xy / rp.w + ripple * 0.03;
          // (Seen from just over the floor, a little depth is a lot of screen.)
          float away = max(vWorld.z - mix(0.35, 1.0, uStand), 0.0) * mix(1.0, 0.22, uStand);
          float spread = 1.5 + away * 5.0;
          vec4 refl = texture2D(uRefl, ruv) * 0.2;
          refl += texture2D(uRefl, ruv + vec2(spread, 0.0) * uReflTexel) * 0.1;
          refl += texture2D(uRefl, ruv - vec2(spread, 0.0) * uReflTexel) * 0.1;
          refl += texture2D(uRefl, ruv + vec2(0.0, spread * 1.6) * uReflTexel) * 0.1;
          refl += texture2D(uRefl, ruv - vec2(0.0, spread * 1.6) * uReflTexel) * 0.1;
          refl += texture2D(uRefl, ruv + vec2(spread, spread * 1.6) * 0.7 * uReflTexel) * 0.1;
          refl += texture2D(uRefl, ruv - vec2(spread, spread * 1.6) * 0.7 * uReflTexel) * 0.1;
          refl += texture2D(uRefl, ruv + vec2(spread, -spread * 1.6) * 0.7 * uReflTexel) * 0.1;
          refl += texture2D(uRefl, ruv - vec2(spread, -spread * 1.6) * 0.7 * uReflTexel) * 0.1;
          float fade = uReflAmt * exp(-away * 0.3) * smoothstep(-3.4, -1.6, vWorld.z);
          // Over the floor's own light (the flood included): the mirrored
          // object replaces a share of it, as a glossy coat would show it.
          col = mix(col, refl.rgb, clamp(refl.a * fade, 0.0, 1.0));
        }

        /* Zero: a smoke field in the flavour's colour, drifting sideways (screen space).
           Iteration 9: the pointer pushes and swirls it (the velocity
           field's displacement, uField), and the launch blows it apart
           (uBlast): a ragged shock front races out from the Zero can,
           throwing the smoke outward with a twist; inside the front it is
           blown clear down to thin wisps, a dense rim rides the front, and
           the last of it goes as the front leaves the frame. */
        if (uZero > 0.001) {
          vec2 push = vec2(0.0);
          if (uFieldOn > 0.5) push = texture2D(uField, uv).zw * vec2(1.0 / uAspect, 1.0);
          vec2 bd = (uv - uBlastAt) * vec2(uAspect, 1.0);
          float br = length(bd);
          vec2 bn = bd / max(br, 1e-3);
          float rag = noise(vec2(atan(bd.y, bd.x) * 2.4 + 7.0, uBlast * 2.0)) - 0.5;
          float front = uBlast * (2.6 + rag * 1.1);
          float on = smoothstep(0.0, 0.06, uBlast);
          // The flow: thrown outward (hardest near the can) and twisted.
          float throwD = uBlast * (0.3 + 1.1 * uBlast) * exp(-br * 0.45);
          float twist = uBlast * 1.3 * exp(-br * 1.2);
          vec2 sd = bd - bn * throwD;
          float cs = cos(twist);
          float sn = sin(twist);
          sd = vec2(cs * sd.x - sn * sd.y, sn * sd.x + cs * sd.y);
          vec2 suvRaw = uBlastAt + sd * vec2(1.0 / uAspect, 1.0) - push;
          vec2 c = (uv - vec2(0.5, 0.3)) * vec2(uAspect, 1.0);
          vec2 p = vec2(suvRaw.x * uAspect, suvRaw.y) * 2.2;
          float t = uTime * 0.05;
          float s = fbm(p + vec2(t, -t * 0.4) + fbm(p * 0.8 - t) * 0.9);
          float bands = smoothstep(0.25, 0.8, s) * (0.55 + 0.45 * smoothstep(0.0, 0.5, uv.y) * smoothstep(1.0, 0.6, uv.y));
          if (uHasSmoke > 0.5) {
            vec2 suv = vec2((suvRaw.x - 0.5) * uAspect / 1.79 + 0.5, 1.0 - suvRaw.y);
            float a = texture2D(uSmoke, suv * vec2(0.9, 0.95) + vec2(t * 0.18, 0.02)).r;
            float b = texture2D(uSmoke, vec2(1.0 - suv.x, suv.y) * 1.12 + vec2(-t * 0.26, -0.04)).r;
            bands = smoothstep(0.04, 0.85, max(a, b * 0.75));
          }
          // Where the pointer stirred it, the smoke catches a little more light.
          bands = clamp(bands + smoothstep(0.0, 0.2, length(push)) * 0.12, 0.0, 1.0);
          float rim = exp(-sq((br - front) / 0.24)) * on * (1.0 - smoothstep(0.5, 0.95, uBlast));
          vec3 smoke = mix(uSmokeAsh, uSmokeLit, clamp(bands * 0.82 + rim * 0.35, 0.0, 1.0));
          smoke *= 0.12 + 0.88 * exp(-dot(c, c) * 2.0);
          float portrait = 1.0 - step(0.9, uAspect);
          vec2 qc = mix(vec2(0.12, 0.12), vec2(0.5, 0.3), portrait);
          vec2 qq = (uv - qc) * mix(vec2(uAspect * 0.9, 1.6), vec2(0.9, 3.2), portrait);
          smoke *= 1.0 - mix(0.55, 0.62, portrait) * exp(-dot(qq, qq) * 1.6) * (1.0 - on);
          // Blown clear inside the front, down to thin wisps that thin out.
          float clear = (1.0 - smoothstep(front - 0.6, front + 0.04, br)) * on;
          float wisps = bands * 0.42 * (1.0 - smoothstep(0.35, 0.9, uBlast));
          float cover = mix(1.0, wisps, clear);
          cover = max(cover, rim * 0.5 * bands);
          cover *= 1.0 - smoothstep(0.72, 1.0, uBlast);
          col = mix(col, smoke, clamp(cover, 0.0, 1.0) * uZero);
        }
        // The line-up's floor is a sheet: nothing this side of its near edge.
        if (uSheet.y > 0.0 && floorness > 0.5) {
          float past = vWorld.z - uSheet.x;
          float px = clamp(fwidth(past), 1e-4, 0.2);
          col *= 1.0 - smoothstep(-px, 0.0, past) * uSheet.y;
        }
        col *= 1.0 - uDark;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  material.customProgramCacheKey = () => "kova-cyc-32";
  const mesh = new THREE.Mesh(buildCycGeometry(floorY), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return {
    mesh,
    uniforms,
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
};

/**
 * The underside of the line-up's sheet of floor, once it has tipped past the
 * eye: plain black, and solid, so the cans' feet go behind its near edge (the
 * floor itself is a backdrop with no depth, drawn from above only). It runs far
 * back and to the sides, so nothing of the wall shows below it.
 */
export const buildUnderside = (
  floorY: number,
): { mesh: THREE.Mesh; set(front: number): void; dispose(): void } => {
  const REACH = 40;
  const material = new THREE.MeshBasicMaterial({ color: 0, side: THREE.DoubleSide });
  const geo = new THREE.PlaneGeometry(REACH * 2, REACH);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  return {
    mesh,
    set(front) {
      mesh.position.set(0, floorY, front - REACH / 2);
    },
    dispose() {
      geo.dispose();
      material.dispose();
    },
  };
};

/** The cove strip: a thin emissive bar in the flavour colour, fading at its ends. */
export const buildStrip = (
  floorY: number,
): { mesh: THREE.Mesh; setColour(c: THREE.Color): void; dispose(): void } => {
  const uColor = { value: new THREE.Color() };
  const material = new THREE.ShaderMaterial({
    uniforms: { uColor },
    depthWrite: false,
    transparent: true,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying float vX;
      void main() { vX = position.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vX;
      void main() {
        float ends = 1.0 - smoothstep(${(STRIP.halfLength * 0.55).toFixed(3)}, ${STRIP.halfLength.toFixed(3)}, abs(vX));
        gl_FragColor = vec4(uColor * ends, 1.0);
      }
    `,
  });
  material.customProgramCacheKey = () => "kova-strip-1";
  const geo = new THREE.BoxGeometry(STRIP.halfLength * 2, 0.004, 0.008, 24, 1, 1);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(0, floorY + 0.006, STRIP.z);
  mesh.renderOrder = -9;
  return {
    mesh,
    setColour(c) {
      uColor.value.copy(c);
      mesh.visible = c.r + c.g + c.b > 0.004;
    },
    dispose() {
      geo.dispose();
      material.dispose();
    },
  };
};
