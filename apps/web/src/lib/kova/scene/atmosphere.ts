// 📖 Docs: obsidian/frontend/can-scene.md → "Atmosphere"

import * as THREE from "three";

/**
 * The air in the studio — what turns the cyc into a place:
 *
 * - **Shafts** (`buildShafts`): soft volumetric light falling from above
 *   behind the pedestal, slanted, broken up by slow noise, in the rig's
 *   light. One additive plane behind the cans (depth-tested, no depth
 *   write), so the cans and the pedestal stand in front of the light.
 * - **Beam** (`buildBeam`): the emitter's light as a faint cone down to the
 *   pedestal — brightest where the eye looks through the most of it.
 * - **Mist** (`buildMist`): two drifting fog layers low on the floor at
 *   different depths; with the camera's parallax they slide against each
 *   other and the cyc.
 * - **Fizz** (`buildFizz`): rising bubbles and floating droplets around the
 *   hero (one `Points` draw), plus a few large out-of-focus discs close to
 *   the camera. Each point's softness and size follow its distance from the
 *   focus plane (`uFocus`), so racking focus on select really re-focuses
 *   the air. Positions are a pure function of the seed and time (in the
 *   vertex shader): nothing per particle on the CPU.
 *
 * Everything here stays well under the bloom threshold: atmosphere, not
 * glare (quality bar 3).
 */

const additive = {
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
} as const;

export interface Layer {
  mesh: THREE.Object3D;
  dispose(): void;
}

/* ---------------- Shafts ---------------- */

export const buildShafts = (
  floorY: number,
): Layer & { uniforms: {
    uColor: { value: THREE.Color };
    uTime: { value: number };
    /** 0 = slanted from the top left (the hero), 1 = a mirrored fan (the room). */
    uEven: { value: number };
  };
} => {
  const uniforms = {
    uColor: { value: new THREE.Color() },
    uTime: { value: 0 },
    uEven: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    ...additive,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uEven;
      varying vec2 vUv;
      float hash(float n) { return fract(sin(n) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash(i.x + i.y * 57.0), b = hash(i.x + 1.0 + i.y * 57.0);
        float c = hash(i.x + (i.y + 1.0) * 57.0), d = hash(i.x + 1.0 + (i.y + 1.0) * 57.0);
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }
      void main() {
        // Slanted beams: x shifts with height (light from top-left).
        float x = vUv.x + (1.0 - vUv.y) * 0.16;
        float beams = 0.0;
        beams += smoothstep(0.09, 0.0, abs(x - 0.5)) * 0.9;
        beams += smoothstep(0.05, 0.0, abs(x - 0.36)) * 0.55;
        beams += smoothstep(0.06, 0.0, abs(x - 0.63)) * 0.5;
        beams += smoothstep(0.035, 0.0, abs(x - 0.72)) * 0.35;
        // The room: the same light straight from above, opening evenly.
        float m = abs(vUv.x - 0.5) / (0.55 + (1.0 - vUv.y) * 0.75);
        float fan = smoothstep(0.17, 0.0, m) * 0.8 + smoothstep(0.07, 0.0, abs(m - 0.24)) * 0.4;
        beams = mix(beams, fan, uEven);
        // Dust in the air: slow noise drifting through the beams.
        float dust = 0.55 + 0.45 * noise(vec2(vUv.x * 7.0, vUv.y * 3.0 - uTime * 0.12));
        dust *= 0.7 + 0.3 * noise(vec2(vUv.x * 19.0 + uTime * 0.05, vUv.y * 9.0));
        // Fade in from the top, out toward the floor and the sides.
        float v = smoothstep(1.0, 0.7, vUv.y) * smoothstep(0.0, 0.35, vUv.y);
        float h = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x);
        gl_FragColor = vec4(uColor * beams * dust * v * h, 1.0);
      }
    `,
  });
  material.customProgramCacheKey = () => "kova-shafts-2";
  const geo = new THREE.PlaneGeometry(6.5, 5.2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(0, floorY + 2.5, -1.6);
  mesh.renderOrder = -8;
  return {
    mesh,
    uniforms,
    dispose() {
      geo.dispose();
      material.dispose();
    },
  };
};

/* ---------------- Beam ---------------- */

export const buildBeam = (): Layer & {
  uniforms: { uColor: { value: THREE.Color } };
  /** Place the cone between the emitter (top) and the pedestal (bottom). */
  place(topY: number, bottomY: number): void;
} => {
  const uniforms = { uColor: { value: new THREE.Color() } };
  const material = new THREE.ShaderMaterial({
    ...additive,
    side: THREE.DoubleSide,
    uniforms,
    vertexShader: /* glsl */ `
      varying float vFacing;
      varying float vY;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        vFacing = abs(dot(n, normalize(-mv.xyz)));
        vY = uv.y;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vFacing;
      varying float vY;
      void main() {
        // Thickest where the eye looks straight through the cone.
        // No pow(): NaN on Metal at 0, and bloom spreads it frame-wide.
        float f = clamp(vFacing, 0.0, 1.0);
        float through = f * f * sqrt(f);
        float fall = smoothstep(0.0, 0.35, vY) * (0.35 + 0.65 * vY);
        gl_FragColor = vec4(uColor * through * fall, 1.0);
      }
    `,
  });
  material.customProgramCacheKey = () => "kova-beam-1";
  // Unit cone section (top radius 0.36, bottom 0.62), height 1, origin top.
  const geo = new THREE.CylinderGeometry(0.36, 0.62, 1, 48, 1, true);
  geo.translate(0, -0.5, 0);
  const mesh = new THREE.Mesh(geo, material);
  mesh.renderOrder = 2;
  return {
    mesh,
    uniforms,
    place(topY, bottomY) {
      mesh.position.y = topY;
      mesh.scale.y = Math.max(0.01, topY - bottomY);
    },
    dispose() {
      geo.dispose();
      material.dispose();
    },
  };
};

/* ---------------- Mist ---------------- */

export const buildMist = (
  floorY: number,
): Layer & {
  uniforms: {
    uColor: { value: THREE.Color };
    uTime: { value: number };
    uAmount: { value: number };
  };
} => {
  const uniforms = {
    uColor: { value: new THREE.Color() },
    uTime: { value: 0 },
    uAmount: { value: 1 },
  };
  const material = new THREE.ShaderMaterial({
    ...additive,
    uniforms,
    vertexShader: /* glsl */ `
      attribute float layer;
      varying vec2 vUv;
      varying float vLayer;
      void main() { vUv = uv; vLayer = layer; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uAmount;
      varying vec2 vUv;
      varying float vLayer;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.07; a *= 0.5; } return s; }
      void main() {
        float dir = vLayer > 0.5 ? -1.0 : 1.0;
        vec2 p = vec2(vUv.x * 5.0 + uTime * 0.035 * dir, vUv.y * 1.6);
        float m = fbm(p + fbm(p * 0.7 + uTime * 0.02) * 0.8);
        m = smoothstep(0.35, 0.85, m);
        // Hugs the floor, thins out upward and at the sides.
        float v = smoothstep(0.0, 0.12, vUv.y) * (1.0 - vUv.y) * sqrt(max(1.0 - vUv.y, 0.0));
        float h = smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.8, vUv.x);
        gl_FragColor = vec4(uColor * m * v * h * uAmount * mix(1.0, 0.7, vLayer), 1.0);
      }
    `,
  });
  material.customProgramCacheKey = () => "kova-mist-1";
  // Two planes merged: one behind the pedestal, one in front of it.
  const back = new THREE.PlaneGeometry(16, 1.6, 1, 1);
  back.translate(0, floorY + 0.8, -2.2);
  const front = new THREE.PlaneGeometry(14, 1.2, 1, 1);
  front.translate(0, floorY + 0.6, 1.6);
  const tag = (g: THREE.BufferGeometry, v: number) =>
    g.setAttribute(
      "layer",
      new THREE.Float32BufferAttribute(new Array(g.getAttribute("position").count).fill(v), 1),
    );
  tag(back, 0);
  tag(front, 1);
  const geo = new THREE.BufferGeometry();
  const merge = (gs: THREE.BufferGeometry[]) => {
    const pos: number[] = [];
    const uv: number[] = [];
    const layer: number[] = [];
    const index: number[] = [];
    let off = 0;
    gs.forEach((g) => {
      const p = g.getAttribute("position");
      const u = g.getAttribute("uv");
      const l = g.getAttribute("layer");
      for (let i = 0; i < p.count; i += 1) {
        pos.push(p.getX(i), p.getY(i), p.getZ(i));
        uv.push(u.getX(i), u.getY(i));
        layer.push(l.getX(i));
      }
      const idx = g.getIndex();
      if (idx) for (let i = 0; i < idx.count; i += 1) index.push(idx.getX(i) + off);
      off += p.count;
    });
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute("layer", new THREE.Float32BufferAttribute(layer, 1));
    geo.setIndex(index);
  };
  merge([back, front]);
  back.dispose();
  front.dispose();
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return {
    mesh,
    uniforms,
    dispose() {
      geo.dispose();
      material.dispose();
    },
  };
};

/* ---------------- Fizz ---------------- */

export type FizzUniforms = {
  uTime: { value: number };
  uColor: { value: THREE.Color };
  /** Focus distance from the camera (world units). */
  uFocus: { value: number };
  /** Pixel scale: drawing-buffer height / (2·tan(fov/2)). */
  uScale: { value: number };
  uAmount: { value: number };
  uFloorY: { value: number };
  /** 0 = round the hero can, 1 = along the line-up: wider apart and larger. */
  uRow: { value: number };
  /**
   * Where the fizz fades out toward the top of the frame (NDC y: start,
   * gone): the header's type sits there and bubbles drifting through the
   * wordmark read as dirt on the glass.
   */
  uTopFade: { value: THREE.Vector2 };
};

/**
 * `count` bubbles and droplets around the hero, `bokeh` large discs near
 * the camera.
 */
export const buildFizz = (
  count: number,
  bokeh: number,
  floorY: number,
): Layer & { uniforms: FizzUniforms } => {
  const total = count + bokeh;
  const seed = new Float32Array(total * 4);
  const pos = new Float32Array(total * 3);
  let s = 1234567;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  for (let i = 0; i < total; i += 1) {
    const fore = i >= count;
    // x, z of the column; rise speed; size class.
    const a = rnd() * Math.PI * 2;
    const r = fore ? 0 : 0.3 + Math.pow(rnd(), 1.4) * 2.6;
    seed[i * 4] = fore ? (rnd() - 0.5) * 7 : Math.cos(a) * r * 1.3;
    seed[i * 4 + 1] = fore ? 3.6 + rnd() * 2.6 : -1.8 + Math.sin(a) * r * 0.8;
    seed[i * 4 + 2] = fore ? 0.05 + rnd() * 0.08 : 0.12 + rnd() * 0.38;
    seed[i * 4 + 3] = fore ? 1 + rnd() : rnd() * 0.999;
    pos[i * 3 + 1] = rnd() * 4.2; // phase along the rise
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("seed", new THREE.BufferAttribute(seed, 4));
  const uniforms: FizzUniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color() },
    uFocus: { value: 9 },
    uScale: { value: 1000 },
    uAmount: { value: 1 },
    uFloorY: { value: floorY },
    uRow: { value: 0 },
    uTopFade: { value: new THREE.Vector2(0.6, 0.86) },
  };
  const material = new THREE.ShaderMaterial({
    ...additive,
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec4 seed;
      uniform float uTime;
      uniform float uFocus;
      uniform float uScale;
      uniform float uFloorY;
      uniform vec2 uTopFade;
      uniform float uRow;
      varying float vBlur;
      varying float vAlpha;
      varying float vFore;
      void main() {
        float fore = step(1.0, seed.w);
        float span = mix(4.6, 3.4, fore);
        // Rise (bubbles) or a slow float (the foreground discs).
        float y = mod(position.y + uTime * seed.z, span);
        vec3 p = vec3(seed.x, uFloorY + 0.15 + y, seed.y);
        p.x += sin(uTime * (0.6 + seed.w) + seed.y * 3.0) * mix(0.05, 0.3, fore);
        p.y += fore * 1.2;
        p.x *= 1.0 + 0.35 * uRow * (1.0 - fore);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = -mv.z;
        // Circle of confusion from the focus distance: out-of-focus points
        // grow and fade (the energy spreads over the disc).
        float coc = abs(dist - uFocus) / max(dist, 0.1);
        float size = mix((0.008 + 0.018 * seed.w) * (1.0 + 1.4 * uRow * seed.w), 0.16, fore);
        float px = size * uScale / dist + coc * mix(22.0, 64.0, fore);
        vBlur = clamp(coc * mix(5.0, 2.5, fore), 0.0, 1.0);
        float sharpPx = size * uScale / dist;
        vAlpha = clamp((sharpPx * sharpPx) / (px * px), 0.04, 1.0);
        // Fade in at the bottom, out at the top of the rise.
        vAlpha *= smoothstep(0.0, 0.5, y) * smoothstep(span, span - 1.2, y);
        vFore = fore;
        gl_PointSize = clamp(px, 1.0, 96.0);
        gl_Position = projectionMatrix * mv;
        // Clear of the header: fade out toward the top of the frame.
        float ny = gl_Position.y / gl_Position.w;
        vAlpha *= 1.0 - smoothstep(uTopFade.x, uTopFade.y, ny);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uAmount;
      varying float vBlur;
      varying float vAlpha;
      varying float vFore;
      void main() {
        vec2 q = gl_PointCoord * 2.0 - 1.0;
        float r = length(q);
        if (r > 1.0) discard;
        // In focus: a bubble (bright rim, a glint). Defocused: a soft disc.
        float rim = smoothstep(0.62, 0.92, r) * smoothstep(1.0, 0.92, r);
        float glint = smoothstep(0.32, 0.0, length(q - vec2(-0.35, 0.35)));
        float sharp = rim * 0.9 + glint * 0.8 + 0.08;
        float soft = smoothstep(1.0, 0.55, r) * 0.55 + rim * 0.12;
        float shape = mix(sharp, soft, vBlur);
        float a = shape * vAlpha * uAmount * mix(0.5, 0.16, vFore);
        gl_FragColor = vec4(uColor * a, 1.0);
      }
    `,
  });
  material.customProgramCacheKey = () => "kova-fizz-3";
  const mesh = new THREE.Points(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return {
    mesh,
    uniforms,
    dispose() {
      geo.dispose();
      material.dispose();
    },
  };
};
