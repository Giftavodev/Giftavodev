// 📖 Docs: obsidian/frontend/can-scene.md → "The Zero screen"

import * as THREE from "three";

import { pieceMaterial, type PieceUniforms } from "./burst";
import { CAN } from "./can-size";
import type { IngredientPack } from "./ingredient-assets";
import { beforeGrade } from "./post";

/**
 * The Zero screen: ZERO SUGAR across the frame, the can leaning in the exact
 * middle of it, smoke rolling in front of them both, leaves round the edges.
 *
 * It is composed in px of a 900 px tall frame (centre 0, y up) and hung in the
 * world at real depths, so the pointer's camera moves part the layers.
 */
const FRAME_H = 900;

/** The lettering at 1440 × 900: font size, the air between the rows, tracking (em). */
const TYPE = { size: 342, gap: 36, track: -0.028, depth: 11.4 } as const;
/** The can's length (px), or its share of a narrow frame's width, and its lean (rad). */
const ZERO_CAN = { length: 648, narrow: 0.92, lean: -0.122 } as const;
/** The least margin beside the lettering, as a share of the width. */
const MARGIN = 0.04;

/** The lens the Zero screen is seen through, at rest. */
export interface ZeroView {
  aspect: number;
  fov: number;
  camPos: THREE.Vector3;
  camAt: THREE.Vector3;
}

/** What the screen's width makes of the composition. */
export interface ZeroFit {
  /** The frame's width (px). */
  width: number;
  /** The lettering's scale. */
  type: number;
  /** The can's length (px). */
  can: number;
}

/** Places things given in frame px at a distance down the lens. */
const hang = (view: ZeroView) => {
  const turn = new THREE.Matrix4().lookAt(view.camPos, view.camAt, new THREE.Vector3(0, 1, 0));
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(turn);
  const tan = Math.tan(THREE.MathUtils.degToRad(view.fov) / 2);
  return {
    quaternion,
    /** World size of one px at `depth`. */
    px: (depth: number): number => (2 * depth * tan) / FRAME_H,
    put: (o: THREE.Object3D, depth: number): void => {
      o.position.set(0, 0, -depth).applyQuaternion(quaternion).add(view.camPos);
      o.quaternion.copy(quaternion);
      o.updateMatrixWorld(true);
    },
  };
};

/** The can's pose on this screen: how it leans, and its scale at depth `z`. */
export const zeroCan = (view: ZeroView, fit: ZeroFit, z: number): { lean: number; scale: number } => {
  const depth =
    ((view.camPos.z - z) / (view.camPos.z - view.camAt.z)) * view.camPos.distanceTo(view.camAt);
  return { lean: ZERO_CAN.lean, scale: (fit.can * hang(view).px(depth)) / CAN.height };
};

/* ------------------------------------------------------------------ type */

export interface ZeroType {
  mesh: THREE.Mesh;
  layout(view: ZeroView): ZeroFit;
  setOpacity(o: number): void;
  /** 0 scattered → 1 in its place. */
  setAssemble(a: number): void;
  dispose(): void;
}

/**
 * ZERO SUGAR behind the can. Every letter is its own quad, cut from a glyph
 * atlas: it flies in from a scattered, tilted, out-of-focus spot (a mip bias)
 * and lands sharp, in reading order, with the can's shadow on it.
 */
export const buildZeroType = (
  lines: readonly string[],
  family: string,
  /** 1 on desktop, smaller for a lighter atlas. */
  quality: number,
): ZeroType => {
  const font = Math.round(360 * quality);
  const cellW = Math.round(font * 1.36);
  const cellH = Math.round(font * 1.1);
  const words = lines.map((l) => [...l.toUpperCase()]);
  const glyphs = words.flat();
  const cols = 5;
  const canvas = document.createElement("canvas");
  canvas.width = cols * cellW;
  canvas.height = Math.ceil(glyphs.length / cols) * cellH;
  const ctx = canvas.getContext("2d");
  const position: number[] = [];
  const uv: number[] = [];
  const home: number[] = [];
  const seed: number[] = [];
  const order: number[] = [];
  const index: number[] = [];
  let rnd = 424242;
  const rand = () => {
    rnd = (rnd * 16807) % 2147483647;
    return rnd / 2147483647;
  };
  /** The widest word's ink (px of the frame). */
  let widest = 1;
  if (ctx) {
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.font = `italic 900 ${font}px ${family}`;
    const px = TYPE.size / font;
    const cap = ctx.measureText("Z").actualBoundingBoxAscent;
    const row = (cap * px + TYPE.gap) / 2;
    let g = 0;
    words.forEach((chars, r) => {
      const ink = chars.map((c) => ctx.measureText(c));
      const wide = (s: string): number => ctx.measureText(s).width;
      // Each letter's middle along the line, kerned.
      let pen = 0;
      const at = chars.map((c, i) => {
        const x = pen + ink[i].width / 2;
        const next = chars[i + 1];
        pen += (next ? wide(c + next) - wide(next) : ink[i].width) + TYPE.track * font;
        return x;
      });
      // Centred by the ink, not the advance: an italic leans out of its box.
      const last = chars.length - 1;
      const left = at[0] - ink[0].actualBoundingBoxLeft;
      const right = at[last] + ink[last].actualBoundingBoxRight;
      widest = Math.max(widest, (right - left) * px);
      chars.forEach((c, i) => {
        const cx = (g % cols) * cellW + cellW / 2;
        const cy = Math.floor(g / cols) * cellH + cellH / 2;
        ctx.fillText(c, cx, cy + cap / 2);
        const hw = (cellW / 2) * px;
        const hh = (cellH / 2) * px;
        const u0 = (cx - cellW / 2) / canvas.width;
        const u1 = (cx + cellW / 2) / canvas.width;
        const v0 = 1 - (cy + cellH / 2) / canvas.height;
        const v1 = 1 - (cy - cellH / 2) / canvas.height;
        const base = position.length / 3;
        position.push(-hw, -hh, 0, hw, -hh, 0, hw, hh, 0, -hw, hh, 0);
        uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
        const s = [rand() * 2 - 1, rand() * 2 - 1, rand()];
        for (let v = 0; v < 4; v += 1) {
          home.push((at[i] - (left + right) / 2) * px, r ? -row : row);
          seed.push(...s);
          order.push(g / Math.max(1, glyphs.length - 1));
        }
        index.push(base, base + 1, base + 2, base, base + 2, base + 3);
        g += 1;
      });
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute("aHome", new THREE.Float32BufferAttribute(home, 2));
  geometry.setAttribute("aSeed", new THREE.Float32BufferAttribute(seed, 3));
  geometry.setAttribute("aOrder", new THREE.Float32BufferAttribute(order, 1));
  geometry.setIndex(index);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.NoColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.anisotropy = 4;
  const uniforms = {
    uMap: { value: map as THREE.Texture },
    uOpacity: { value: 0 },
    uAssemble: { value: 0 },
    uColor: { value: beforeGrade("#fff1d9", 1.32) },
    /** The can over the type: half its straight part, its radius (px of the type). */
    uCan: { value: new THREE.Vector2(1, 1) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec2 aHome;
      attribute vec3 aSeed;
      attribute float aOrder;
      uniform float uAssemble;
      varying vec2 vUv;
      varying vec2 vAt;
      varying float vLand;
      void main() {
        // Each letter lands in reading order, overlapping its neighbours.
        float p = clamp(uAssemble * 1.7 - aOrder * 0.7, 0.0, 1.0);
        float e = 1.0 - (1.0 - p) * (1.0 - p) * (1.0 - p);
        float away = 1.0 - e;
        float ang = aSeed.x * 0.9 * away;
        float c = cos(ang), s = sin(ang);
        vec3 local = position * mix(1.0, 1.5, away * aSeed.z);
        local.xy = mat2(c, s, -s, c) * local.xy;
        // Scattered wide and toward the lens; they fly back into the wall.
        vec3 scatter = vec3(aSeed.x * 760.0, aSeed.y * 400.0, 200.0 + aSeed.z * 540.0) * away;
        vec3 at = vec3(aHome, 0.0) + local + scatter;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
        vUv = uv;
        vAt = at.xy;
        vLand = p;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform vec2 uCan;
      varying vec2 vUv;
      varying vec2 vAt;
      varying float vLand;
      void main() {
        // Out of focus in flight, sharp on landing.
        float a = texture2D(uMap, vUv, (1.0 - vLand) * 4.5).a;
        float o = a * uOpacity * smoothstep(0.0, 0.35, vLand);
        if (o < 0.004) discard;
        // The can's shadow: how far it is to the leaning can, a little below it.
        const vec2 axis = vec2(${Math.sin(-ZERO_CAN.lean).toFixed(4)}, ${Math.cos(ZERO_CAN.lean).toFixed(4)});
        vec2 q = vAt + vec2(0.0, 20.0);
        float d = length(q - axis * clamp(dot(q, axis), -uCan.x, uCan.x)) - uCan.y;
        float shade = smoothstep(64.0, -14.0, d) * smoothstep(0.75, 1.0, vLand);
        gl_FragColor = vec4(uColor * mix(vec3(1.0), vec3(0.34, 0.16, 0.22), shade * 0.8) * o, o);
      }
    `,
  });
  material.blending = THREE.CustomBlending;
  material.blendSrc = THREE.OneFactor;
  material.blendDst = THREE.OneMinusSrcAlphaFactor;
  material.customProgramCacheKey = () => "kova-zero-type-1";
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = -5;
  mesh.frustumCulled = false;
  return {
    mesh,
    layout(view) {
      const width = view.aspect * FRAME_H;
      const type = Math.min(1, (width * (1 - 2 * MARGIN)) / widest);
      const can = Math.min(ZERO_CAN.length, width * ZERO_CAN.narrow);
      const on = hang(view);
      mesh.scale.setScalar(on.px(TYPE.depth) * type);
      on.put(mesh, TYPE.depth);
      const r = (can * CAN.radius) / CAN.height / type;
      uniforms.uCan.value.set(can / 2 / type - r, r);
      return { width, type, can };
    },
    setOpacity(o) {
      uniforms.uOpacity.value = o;
      mesh.visible = o > 0.005;
    },
    setAssemble(a) {
      uniforms.uAssemble.value = a;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      map.dispose();
    },
  };
};

/* ----------------------------------------------------------------- smoke */

export interface FrontSmoke {
  mesh: THREE.Mesh;
  uniforms: {
    uTime: { value: number };
    uAspect: { value: number };
    /** Screen height (uv, from the bottom) its billows reach up to. */
    uTop: { value: number };
    uAmount: { value: number };
    uBlast: { value: number };
    uField: { value: THREE.Texture | null };
    uFieldOn: { value: number };
    /** Its light (the order retints it to the chosen flavour). */
    uLit: { value: THREE.Color };
  };
  dispose(): void;
}

/**
 * The smoke that stands before the can and the lettering. The same plate as
 * the backdrop's, two layers of it rolling past each other: its upper edge
 * follows the billows, its body keeps their shading, and it goes down into
 * black, where the words are.
 */
export const buildFrontSmoke = (
  plate: THREE.Texture | null,
  colour: THREE.Color,
): FrontSmoke => {
  const uniforms = {
    uTime: { value: 0 },
    uAspect: { value: 1 },
    uTop: { value: 0.25 },
    uAmount: { value: 0 },
    uBlast: { value: 0 },
    uField: { value: null as THREE.Texture | null },
    uFieldOn: { value: 0 },
    uSmoke: { value: plate },
    uLit: { value: colour.clone() },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv * vec2(1.0, 0.6);
        gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uAspect;
      uniform float uTop;
      uniform float uAmount;
      uniform float uBlast;
      uniform sampler2D uField;
      uniform float uFieldOn;
      uniform sampler2D uSmoke;
      uniform vec3 uLit;
      varying vec2 vUv;

      // One bank of billows: how thick it is here (x) and how lit (y).
      vec2 bank(vec2 at, float flip, float drift, float size, float low) {
        vec2 p = vec2(0.5 + flip * (at.x - 0.5) * uAspect / (1.79 * size) + drift, 0.63 + (uTop - at.y - low) / size);
        p += 0.011 * vec2(sin(p.y * 11.0 + uTime * 0.33), cos(p.x * 9.0 - uTime * 0.27));
        float soft = smoothstep(0.02, 0.8, texture2D(uSmoke, p, 2.5).r);
        float fine = smoothstep(0.03, 0.85, texture2D(uSmoke, p).r);
        float h = (p.y - 0.6) * 2.6;
        float body = smoothstep(0.6, 1.0, soft * 0.95 + h - 0.08) * smoothstep(0.1, 0.34, soft) * smoothstep(0.46, 0.6, p.y);
        return vec2(body, fine);
      }

      void main() {
        vec2 at = vUv;
        if (uFieldOn > 0.5) at -= texture2D(uField, vUv).zw * vec2(1.0 / uAspect, 1.0) * 1.25;
        // The launch throws it outward and down.
        at.x -= (vUv.x - 0.5) * uBlast * 0.5;
        at.y += uBlast * 0.4;
        vec2 far = bank(at, -1.0, 0.31 - uTime * 0.0042, 1.15, -0.015);
        vec2 near = bank(at, 1.0, uTime * 0.0065, 0.92, 0.045);
        float a = 1.0 - (1.0 - far.x * 0.9) * (1.0 - near.x);
        float lit = mix(far.y * 0.8, near.y, near.x);
        // The light stands behind the can: it burns through the middle.
        float x = (vUv.x - 0.5) * uAspect;
        float glow = 0.62 + 0.6 * exp(-x * x * 1.3);
        vec3 col = uLit * mix(0.1, 1.15, lit) * glow + vec3(0.05) * lit * lit * glow;
        float foot = 1.0 - smoothstep(-0.06, uTop - 0.03, vUv.y);
        col *= 1.0 - 0.78 * foot;
        a = max(a, foot * 0.8) * uAmount * (1.0 - smoothstep(0.05, 0.6, uBlast));
        if (a < 0.003) discard;
        gl_FragColor = vec4(col * a, a);
      }
    `,
  });
  material.blending = THREE.CustomBlending;
  material.blendSrc = THREE.OneFactor;
  material.blendDst = THREE.OneMinusSrcAlphaFactor;
  material.customProgramCacheKey = () => "kova-zero-smoke-1";
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  mesh.visible = false;
  return {
    mesh,
    uniforms,
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
};

/* ---------------------------------------------------------------- leaves */

interface Leaf {
  /** Its middle in the 1440 × 900 frame, and in a phone's (416 × 900). */
  at: readonly [number, number];
  phone: readonly [number, number];
  /** Its length (px), wide and phone. */
  size: readonly [number, number];
  /** How it hangs (degrees): tipped back, turned aside, and round on the screen. */
  pose: readonly [number, number, number];
  /** Its distance from the lens: the two near ones go soft. */
  depth: number;
}

const LEAVES: readonly Leaf[] = [
  { at: [172, 246], phone: [64, 264], size: [168, 104], pose: [-26, 22, 96], depth: 7.4 },
  { at: [72, 512], phone: [40, 600], size: [122, 84], pose: [30, -24, 8], depth: 7 },
  { at: [1374, 604], phone: [378, 610], size: [134, 92], pose: [-24, -26, -74], depth: 6.8 },
  { at: [1262, 318], phone: [364, 298], size: [128, 80], pose: [26, 30, 168], depth: 7.2 },
  { at: [1410, 160], phone: [408, 160], size: [320, 196], pose: [-24, 30, 140], depth: 4.2 },
  { at: [58, 850], phone: [-18, 712], size: [290, 170], pose: [-28, 20, -30], depth: 3.8 },
];
/** The hero's own piece they are made of. */
const LEAF = "star0";
const LEAF_TINT = "#ffeac1";

export interface ZeroLeaves {
  mesh: THREE.InstancedMesh;
  layout(view: ZeroView): void;
  /** The models and their atlas arrived. */
  setPack(pack: IngredientPack): void;
  /** `arrive` 0 = off the screen, 1 = in place; `blast` throws them out. */
  update(time: number, arrive: number, blast: number): void;
  /** The largest |d − focus| / d among them (for dof.ts). */
  spread(focus: number): number;
  /** Drawn once under the loader, as a speck. */
  warm(on: boolean): void;
  dispose(): void;
}

/**
 * Basil adrift round the edges, two leaves of it right before the lens: the
 * hero's own low-poly model in its own material, so the studio light runs over
 * the blades as they turn.
 */
export const buildZeroLeaves = (): ZeroLeaves => {
  const count = LEAVES.length;
  const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  blank.needsUpdate = true;
  // Always the solid variant: a phone's soft one thins a near piece out, and the pink
  // smoke shows through the green. (The header guard stands above the screen.)
  const uniforms: PieceUniforms = {
    uShutter: { value: 0 },
    uFocus: { value: 9 },
    uAperture: { value: 0 },
    uTop: { value: 9 },
  };
  const material = pieceMaterial("leaf", uniforms, false, blank);
  // The smoke's pink lies on the gloss and greys the green: less of it, a purer blade.
  material.envMapIntensity = 0.45;
  material.color.set(LEAF_TINT);
  // Among the transparent things, or the smoke in front would cover them.
  material.transparent = true;
  const still = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  const speck = new THREE.PlaneGeometry(0.01, 0.01);
  speck.setAttribute("aVel", still);
  const mesh = new THREE.InstancedMesh<THREE.BufferGeometry>(speck, material, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 11;
  mesh.visible = false;
  let packed = false;

  const leaves = LEAVES.map((leaf) => ({
    leaf,
    x: 0,
    y: 0,
    px: 1,
    long: 1,
    pose: new THREE.Quaternion().setFromEuler(
      new THREE.Euler(
        ...(leaf.pose.map((v) => THREE.MathUtils.degToRad(v)) as [number, number, number]),
        "ZYX",
      ),
    ),
  }));
  const eye = new THREE.Vector3();
  const aim = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const sway = new THREE.Euler(0, 0, 0, "ZYX");
  const size = new THREE.Vector3();
  const m4 = new THREE.Matrix4();

  return {
    mesh,
    layout(view) {
      const on = hang(view);
      const width = view.aspect * FRAME_H;
      const narrow = view.aspect < 0.9;
      eye.copy(view.camPos);
      aim.copy(on.quaternion);
      leaves.forEach((l) => {
        const [x, y] = narrow ? l.leaf.phone : l.leaf.at;
        const frame = narrow ? 416 : 1440;
        l.px = on.px(l.leaf.depth);
        l.x = x < frame / 2 ? x - width / 2 : width / 2 - (frame - x);
        l.y = FRAME_H / 2 - y;
        l.long = l.leaf.size[narrow ? 1 : 0] * l.px;
      });
    },
    setPack(pack) {
      const model = pack.geometries.get(LEAF);
      if (!model) return;
      // Its own geometry over the same buffers: the burst hangs its speeds on the other.
      const geometry = new THREE.BufferGeometry();
      geometry.setIndex(model.index);
      for (const name of ["position", "normal", "uv"]) {
        geometry.setAttribute(name, model.getAttribute(name));
      }
      geometry.setAttribute("aVel", still);
      mesh.geometry.dispose();
      mesh.geometry = geometry;
      material.map = pack.atlas;
      packed = true;
    },
    update(time, arrive, blast) {
      mesh.visible = packed && arrive > 0.01 && blast < 0.95;
      if (!mesh.visible) return;
      leaves.forEach((l, i) => {
        const k = THREE.MathUtils.clamp(arrive * 1.5 - i * 0.1, 0, 1);
        const off = (1 - k) ** 3;
        const side = Math.sign(l.x);
        const t = time * (0.5 + (i % 3) * 0.11) + i * 1.9;
        // They drift in from their own side and above, and the launch blows them out.
        const out = blast * blast * 900 + blast * 160;
        pos
          .set(
            (l.x + side * (off * 420 + out) + Math.sin(t) * 7) * l.px,
            (l.y + off * 260 + Math.sin(t * 0.8 + 1.3) * 11 + Math.sign(l.y) * out * 0.5) * l.px,
            -l.leaf.depth,
          )
          .applyQuaternion(aim)
          .add(eye);
        sway.set(
          Math.sin(t * 0.7) * 0.34 + off * 1.6 + blast * 2,
          Math.sin(t * 0.9 + 0.6) * 0.46 + side * (off * 2.4 + blast * 3),
          Math.sin(t * 0.6 + 2) * 0.12 + side * (off + blast * 1.4),
        );
        turn.setFromEuler(sway).premultiply(aim).multiply(l.pose);
        const shown = Math.min(1, k * 3) * (1 - THREE.MathUtils.smoothstep(blast, 0.45, 0.9));
        mesh.setMatrixAt(i, m4.compose(pos, turn, size.setScalar(l.long * shown)));
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
    spread(focus) {
      if (!mesh.visible) return 0;
      return leaves.reduce((far, l) => Math.max(far, Math.abs(l.leaf.depth - focus) / l.leaf.depth), 0);
    },
    warm(on) {
      mesh.visible = on;
      if (!on) return;
      for (let i = 0; i < count; i += 1) mesh.setMatrixAt(i, m4.makeScale(0.001, 0.001, 0.001));
      mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      mesh.geometry.dispose();
      mesh.dispose();
      material.dispose();
      blank.dispose();
    },
  };
};
