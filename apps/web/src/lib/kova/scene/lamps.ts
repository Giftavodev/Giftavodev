// 📖 Docs: obsidian/frontend/can-scene.md → "Pedestal lamps"

import * as THREE from "three";

/**
 * The carousel's pagination, built into the pedestal: one slit of light in
 * each of the eight front flutes of its wall, one per flavour.
 *
 * At rest a slit is a short, dim dash in its flavour's colour. The active one
 * grows to the flute's full height, burns and washes the metal either side of
 * it; under the pointer any of them does, so its colour says where it leads. The levels follow the carousel's own spring,
 * so the light travels along the wall with the cans.
 *
 * Curved patches a hair outside the wall, additive, one draw call. They are
 * children of the pedestal: they ride its lift and mirror in the floor.
 */

/** Flutes round the whole wall (`studio.ts` cuts them, the lamps sit in them). */
export const FLUTES = 24;
const PITCH = (Math.PI * 2) / FLUTES;
/** Just proud of the wall's fillets (0.96), in pedestal units. */
const RADIUS = 0.9625;
/** The flute's straight run, between the bevels. */
const FLUTE_Y = { from: -0.592, to: -0.378 } as const;
const MID_Y = (FLUTE_Y.from + FLUTE_Y.to) / 2;
const HALF_H = (FLUTE_Y.to - FLUTE_Y.from) / 2;

/** Pointer target round a lamp, px: half its height (its width is the pitch). */
const HIT_HALF_H = 26;
/** Columns per patch, enough to follow the wall's curve. */
const COLS = 4;

export interface PedestalLamps {
  mesh: THREE.Mesh;
  /**
   * @param ring  The carousel's (unwrapped) position: 2.5 is between 2 and 3.
   * @param glow  The rig's light, 0–1: the lamps come on one after another.
   * @param hover The lamp under the pointer, or -1.
   */
  update(ring: number, glow: number, hover: number, ease: number): void;
  /** The lamp under a canvas point (CSS px), or -1. */
  pick(x: number, y: number, width: number, height: number, camera: THREE.Camera): number;
  dispose(): void;
}

export const buildLamps = (colours: readonly THREE.Color[], floorY: number): PedestalLamps => {
  const count = colours.length;
  const angle = (i: number): number => (i - (count - 1) / 2) * PITCH;

  const position: number[] = [];
  const local: number[] = [];
  const lamp: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const start = position.length / 3;
    for (let c = 0; c <= COLS; c += 1) {
      const a = (c / COLS - 0.5) * PITCH;
      for (const y of [FLUTE_Y.from, FLUTE_Y.to]) {
        position.push(Math.sin(angle(i) + a) * RADIUS, y, Math.cos(angle(i) + a) * RADIUS);
        local.push(a * RADIUS, y - MID_Y);
        lamp.push(i);
      }
    }
    for (let c = 0; c < COLS; c += 1) {
      const k = start + c * 2;
      index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("aLocal", new THREE.Float32BufferAttribute(local, 2));
  geometry.setAttribute("aLamp", new THREE.Float32BufferAttribute(lamp, 1));
  geometry.setIndex(index);

  const uniforms = {
    /** Per lamp: x = how lit (0–1), y = switched on at all (0–1). */
    uLamp: { value: Array.from({ length: count }, () => new THREE.Vector2()) },
    /** Each lamp burns in its own flavour's colour. */
    uOwn: { value: colours.map((c) => c.clone()) },
    uFloorY: { value: floorY },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec2 aLocal;
      attribute float aLamp;
      uniform vec2 uLamp[${count}];
      uniform vec3 uOwn[${count}];
      varying vec3 vOwn;
      varying vec2 vLocal;
      varying vec2 vLamp;
      varying float vWorldY;
      void main() {
        vLocal = aLocal;
        vLamp = uLamp[int(aLamp + 0.5)];
        vOwn = uOwn[int(aLamp + 0.5)];
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorldY = world.y;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vOwn;
      uniform float uFloorY;
      varying vec2 vLocal;
      varying vec2 vLamp;
      varying float vWorldY;
      void main() {
        // The pedestal sinks into the floor: nothing shows below it.
        if (vWorldY < uFloorY) discard;
        float lit = vLamp.x;
        // The slit: a capsule that grows from a dash to the flute's height.
        float halfW = mix(0.0055, 0.0085, lit);
        float halfH = mix(0.022, ${(HALF_H * 0.8).toFixed(4)}, lit);
        vec2 d = vec2(vLocal.x, max(abs(vLocal.y) - (halfH - halfW), 0.0));
        float dist = length(d) - halfW;
        float aa = max(fwidth(dist), 1e-4);
        float core = 1.0 - smoothstep(-aa, aa, dist);
        // Its wash on the metal, gone before the patch's own edges.
        float x = abs(vLocal.x) / ${((PITCH / 2) * RADIUS).toFixed(4)};
        float y = abs(vLocal.y) / ${HALF_H.toFixed(4)};
        float edge = (1.0 - smoothstep(0.55, 1.0, x)) * (1.0 - smoothstep(0.82, 1.0, y));
        float wash = exp(-max(dist, 0.0) / 0.028) * edge;
        vec3 colour = vOwn * mix(0.6, 1.7, lit) * core;
        // Burning, the middle of the slit goes toward white.
        float heart = 1.0 - smoothstep(-halfW, 0.0, dist);
        colour += vec3(0.75) * heart * lit;
        colour += vOwn * wash * lit * 0.6;
        gl_FragColor = vec4(colour * vLamp.y, 1.0);
      }
    `,
  });
  material.customProgramCacheKey = () => "kova-lamps-2";
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 1;

  const hovered = new Float32Array(count);
  const centre = new THREE.Vector3();
  const side = new THREE.Vector3();
  const project = (out: THREE.Vector3, a: number, w: number, h: number, camera: THREE.Camera) => {
    out.set(Math.sin(a) * RADIUS, MID_Y, Math.cos(a) * RADIUS);
    mesh.localToWorld(out).project(camera);
    return out.set((out.x * 0.5 + 0.5) * w, (0.5 - out.y * 0.5) * h, 0);
  };

  return {
    mesh,
    update(ring, glow, hover, ease) {
      for (let i = 0; i < count; i += 1) {
        // The short way round: from the last lamp the light comes in at the first.
        const off = ((((i - ring) % count) + count * 1.5) % count) - count / 2;
        const near = THREE.MathUtils.clamp(1 - Math.abs(off), 0, 1);
        hovered[i] += ((i === hover ? 1 : 0) - hovered[i]) * ease;
        const lit = near * near * (3 - 2 * near);
        const from = (i / count) * 0.6;
        uniforms.uLamp.value[i].set(
          Math.max(lit, hovered[i] * 0.85),
          THREE.MathUtils.smoothstep(glow, from, from + 0.4),
        );
      }
    },
    pick(x, y, width, height, camera) {
      for (let i = 0; i < count; i += 1) {
        project(centre, angle(i), width, height, camera);
        project(side, angle(i) + PITCH / 2, width, height, camera);
        // Round the wall's side the flutes close up: never under 5 px a side.
        const half = Math.max(5, Math.abs(side.x - centre.x));
        if (Math.abs(x - centre.x) <= half && Math.abs(y - centre.y) <= HIT_HALF_H) return i;
      }
      return -1;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
};
