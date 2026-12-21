// 📖 Docs: obsidian/frontend/can-scene.md → "The line-up's UI"

import * as THREE from "three";

import { CELL_H, CELL_W, GLYPH, setWord, type TitleAtlas } from "./title";
import { beforeGrade } from "./post";
import { Spring } from "./spring";

/**
 * Two short words lying on the line-up's floor, before the cans' feet: a white
 * one and one in the accent, set as one block, both lines exactly as wide, so
 * their sides run to one point. They are cut from the title's atlas and lie in
 * the scene, so the lens gives them their perspective.
 *
 * On a change the old words are drawn back toward the cans, letter by letter
 * from the middle, and the new ones run out from there.
 */

export interface FloorWords {
  lines: readonly [string, string];
  accent: string;
}

export interface FloorTypeView {
  portrait: boolean;
  aspect: number;
  /** The line-up's lens (degrees), where it stands and what it turns about (z). */
  fov: number;
  eye: number;
  pivot: number;
}

/** The floor's own mirror (`stage.ts`): the cans show in the letters as they do beside them. */
export interface FloorMirror {
  uRefl: { value: THREE.Texture | null };
  uReflMatrix: { value: THREE.Matrix4 };
  uReflAmt: { value: number };
  uReflTexel: { value: THREE.Vector2 };
}

export interface FloorType {
  group: THREE.Group;
  layout(view: FloorTypeView): void;
  /** Keeps the words square before the lens as it sways: so near the eye they would turn and slide. */
  face(camera: THREE.Vector3, at: THREE.Vector3): void;
  /** `index` −1 = none; `still` = no motion. */
  update(index: number, dt: number, still: boolean): void;
  warm(on: boolean): void;
  dispose(): void;
}

/**
 * The block's far and near edge, as distances from the eye along the floor;
 * `tall`: how much longer than wide its letters are drawn (the eye sees them
 * from very low). They lie flat on the floor: any other plane shows against the
 * cans' reflections. The wider the block, the more its outer letters lean.
 */
const BLOCK = {
  landscape: { far: 3.42, near: 1.66, tall: 4.4 },
  portrait: { far: 3.5, near: 1.45, tall: 4.4 },
} as const;
/** How much longer than its width asks each line is: the far one is seen from lower still. */
const LONGER = [1.45, 1] as const;
/** The gap between the lines, of the block's length. */
const GAP = 0.075;
const TRACK = -0.02;
/** The most of the screen's width the block may take at its near edge. */
const FILL = 0.8;
/** How much of the floor's mirror lies over the letters. */
const SHEEN = 0.3;
const SPREAD = 0.45;
const IN = { stiffness: 70, damping: 16.5 } as const;
const OUT = { stiffness: 260, damping: 32 } as const;
/** The new words wait until the old ones are nearly gone. */
const CLEARED = 0.16;

const VERTEX = /* glsl */ `
  attribute float aFar;
  attribute float aOrder;
  attribute float aRow;
  uniform float uOn;
  varying vec2 vUv;
  varying float vRow;
  varying float vOn;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vRow = aRow;
    float p = clamp((uOn - aOrder * ${SPREAD.toFixed(2)}) / ${(1 - SPREAD).toFixed(2)}, 0.0, 1.0);
    vOn = p;
    vec3 at = position;
    at.z = mix(aFar, at.z, p);
    vWorld = (modelMatrix * vec4(at, 1.0)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uInk;
  uniform vec3 uAccent;
  varying vec2 vUv;
  varying float vRow;
  varying float vOn;
  varying vec3 vWorld;
  uniform sampler2D uRefl;
  uniform mat4 uReflMatrix;
  uniform float uReflAmt;
  uniform vec2 uReflTexel;
  void main() {
    float a = texture2D(uMap, vUv).r * smoothstep(0.0, 0.25, vOn);
    if (a < 0.004) discard;
    vec3 col = mix(uInk, uAccent, vRow);
    if (uReflAmt > 0.001) {
      vec4 rp = uReflMatrix * vec4(vWorld, 1.0);
      vec2 ruv = rp.xy / rp.w;
      vec2 off = uReflTexel * 5.0;
      vec4 refl = 0.25 * (texture2D(uRefl, ruv + off) + texture2D(uRefl, ruv - off) +
        texture2D(uRefl, ruv + off * vec2(1.0, -1.0)) + texture2D(uRefl, ruv - off * vec2(1.0, -1.0)));
      col = mix(col, refl.rgb, clamp(refl.a * uReflAmt * ${SHEEN.toFixed(2)}, 0.0, 1.0));
    }
    gl_FragColor = vec4(col, a);
  }
`;

export const buildFloorType = (
  entries: readonly FloorWords[],
  atlas: TitleAtlas,
  floorY: number,
  mirror: FloorMirror,
): FloorType => {
  const group = new THREE.Group();
  group.position.y = floorY + 0.002;
  const ink = beforeGrade("#ffffff", 1.3);
  const words = entries.map((entry) => {
    const uniforms = {
      uMap: { value: atlas.map },
      uOn: { value: 0 },
      uInk: { value: ink },
      uAccent: { value: beforeGrade(entry.accent, 1.6) },
      uRefl: mirror.uRefl,
      uReflMatrix: mirror.uReflMatrix,
      uReflAmt: mirror.uReflAmt,
      uReflTexel: mirror.uReflTexel,
    };
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      // It lies on the floor, before everything that stands there.
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    material.forceSinglePass = true;
    material.customProgramCacheKey = () => "kova-floor-type-4";
    const geometry = new THREE.BufferGeometry();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    mesh.visible = false;
    group.add(mesh);
    return { entry, uniforms, material, geometry, mesh, on: new Spring(0, IN), leaving: false };
  });

  return {
    group,
    layout({ portrait, aspect, fov, eye, pivot }) {
      const { far: end, near, tall } = portrait ? BLOCK.portrait : BLOCK.landscape;
      group.position.z = pivot;
      const widest = 2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)) * aspect * FILL * near;
      const long = end - near;
      /** Along the block, from the near edge (0) to the far one (1). */
      const along = (v: number): number => eye - pivot - THREE.MathUtils.lerp(near, end, v);
      words.forEach(({ entry, geometry }) => {
        const position: number[] = [];
        const uv: number[] = [];
        const far: number[] = [];
        const order: number[] = [];
        const row: number[] = [];
        const index: number[] = [];
        const set = entry.lines.map((line) => setWord(atlas, line.toUpperCase(), 1, TRACK));
        // Both lines as wide as the block, each as long as that makes it.
        const thin = set.reduce((sum, { width }, r) => sum + LONGER[r] / width, 0);
        const wide = Math.min(widest, ((1 - GAP) * long) / (atlas.cap * tall * thin));
        let top = 1;
        set.forEach(({ at, width }, r) => {
          const kx = wide / width;
          const length = ((1 - GAP) * LONGER[r]) / width / thin;
          const middle = top - length / 2;
          const hw = (CELL_W / GLYPH / 2) * kx;
          const hv = (CELL_H / GLYPH / 2) * (length / atlas.cap);
          const edge = along(top);
          at.forEach((l) => {
            const g = atlas.glyphs.get(l.char);
            if (!g || l.char === " ") return;
            const x = (l.x - width / 2) * kx;
            const [u0, u1, v0, v1] = g.uv;
            const b = position.length / 3;
            const lower = along(middle - hv);
            const upper = along(middle + hv);
            position.push(x - hw, 0, lower, x + hw, 0, lower, x + hw, 0, upper, x - hw, 0, upper);
            uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
            for (let v = 0; v < 4; v += 1) {
              far.push(edge);
              order.push(Math.min(1, Math.abs(x) / (wide / 2)));
              row.push(r);
            }
            index.push(b, b + 1, b + 2, b, b + 2, b + 3);
          });
          top -= length + GAP;
        });
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
        geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
        geometry.setAttribute("aFar", new THREE.Float32BufferAttribute(far, 1));
        geometry.setAttribute("aOrder", new THREE.Float32BufferAttribute(order, 1));
        geometry.setAttribute("aRow", new THREE.Float32BufferAttribute(row, 1));
        geometry.setIndex(index);
      });
    },
    face(camera, at) {
      group.position.x = at.x;
      group.rotation.y = Math.atan2(camera.x - at.x, camera.z - at.z);
    },
    update(index, dt, still) {
      const clear = words.every((w, i) => i === index || w.on.value < CLEARED);
      words.forEach((w, i) => {
        const wanted = i === index;
        if (wanted && clear) w.on.set(1, IN);
        else if (!wanted) w.on.set(0, OUT);
        if (still) w.on.snap(wanted ? 1 : 0);
        else w.on.update(dt);
        const on = THREE.MathUtils.clamp(w.on.value, 0, 1);
        w.uniforms.uOn.value = on;
        w.mesh.visible = on > 0.004;
      });
    },
    warm(on) {
      words[0].mesh.visible = on;
    },
    dispose() {
      words.forEach((w) => {
        w.geometry.dispose();
        w.material.dispose();
      });
    },
  };
};
