// 📖 Docs: obsidian/frontend/can-scene.md → "Look"

import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { FXAAPass } from "three/addons/postprocessing/FXAAPass.js";
import { FullScreenQuad, Pass } from "three/addons/postprocessing/Pass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

import type { TierBudget } from "@/lib/kova/device";

/**
 * The post chain, lifted from Kestrel Park's `scene/post.ts` and trimmed:
 * scene (half-float HDR, MSAA where the tier allows) → bloom (true emitters
 * only: the rig's rings, the glowing feature band) → one finishing pass
 * (vignette, exposure + ACES, a gentle grade, sRGB, ±1 LSB dither) → FXAA on
 * tiers without MSAA. Lens effects, in the finish pass's one gather (16
 * taps): per-object motion blur along the cans' velocity (`velocity.ts`,
 * only while something moves fast) and, on desktop, depth of field over a
 * disc of each pixel's circle of confusion (`dof.ts`, only while a can is
 * out of focus). With neither, the branch is off and the pass costs what
 * it did before.
 */
export const BLOOM = {
  strength: 0.8,
  radius: 0.22,
  threshold: 1.25,
  knee: 1.2,
} as const;

export const GRADE = {
  exposure: 1.05,
  contrast: 0.2,
  shadowTint: [0, 0, 0] as const,
  highlightTint: [0.012, 0.006, -0.008] as const,
  vignette: 0.55,
} as const;

/** The finish pass's tone curve and contrast (no vignette), linear in → sRGB out. */
const graded = (c: THREE.Color): THREE.Color => {
  const curve = (v: number): number =>
    (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
  const k = GRADE.exposure / 0.6;
  const r = curve((0.59719 * c.r + 0.35458 * c.g + 0.04823 * c.b) * k);
  const g = curve((0.076 * c.r + 0.90834 * c.g + 0.01566 * c.b) * k);
  const b = curve((0.0284 * c.r + 0.13383 * c.g + 0.83777 * c.b) * k);
  const out = new THREE.Color(
    1.60475 * r - 0.53108 * g - 0.07367 * b,
    -0.10208 * r + 1.10813 * g - 0.00605 * b,
    -0.00327 * r - 0.07276 * g + 1.07602 * b,
  );
  const shape = (v: number): number => {
    const x = Math.min(1, Math.max(0, v));
    const e = x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055;
    return e + (e * e * (3 - 2 * e) - e) * GRADE.contrast;
  };
  return out.setRGB(shape(out.r), shape(out.g), shape(out.b), THREE.LinearSRGBColorSpace);
};

/**
 * The scene colour that comes out of the grade as `hex`, for flat graphics
 * that have to match the page (the title). Solved by a few rounds of "too dark:
 * more", with every channel capped at `peak` so it stays out of the bloom.
 */
export const beforeGrade = (hex: string, peak: number): THREE.Color => {
  const want = new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);
  const c = new THREE.Color(hex);
  const fix = (v: number, got: number, goal: number): number =>
    Math.min(peak, Math.max(1e-4, v * Math.min(2, Math.max(0.5, (goal + 0.004) / (got + 0.004)))));
  for (let i = 0; i < 40; i += 1) {
    const now = graded(c);
    c.setRGB(fix(c.r, now.r, want.r), fix(c.g, now.g, want.g), fix(c.b, now.b, want.b));
  }
  return c;
};

const finishShader = () => ({
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uExposure: { value: GRADE.exposure },
    uContrast: { value: GRADE.contrast },
    uShadowTint: { value: new THREE.Vector3(...GRADE.shadowTint) },
    uHighlightTint: { value: new THREE.Vector3(...GRADE.highlightTint) },
    uVignette: { value: GRADE.vignette },
    uFrame: { value: 0 },
    tVel: { value: null as THREE.Texture | null },
    uBlur: { value: 0 },
    tCoc: { value: null as THREE.Texture | null },
    tSoft: { value: null as THREE.Texture | null },
    uDof: { value: 0 },
    uTexel: { value: new THREE.Vector2(1, 1) },
    uShock: { value: new THREE.Vector4(0.5, 0.5, 0, 0) },
    uWarp: { value: 0 },
    uFlash: { value: new THREE.Color(0, 0, 0) },
    uAspect: { value: 1 },
    uPaper: { value: new THREE.Vector3() },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uExposure;
    uniform float uContrast;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uVignette;
    uniform float uFrame;
    uniform sampler2D tVel;
    uniform float uBlur;
    uniform sampler2D tCoc;
    uniform sampler2D tSoft;
    uniform float uDof;
    uniform vec2 uTexel;
    uniform vec4 uShock;
    uniform float uWarp;
    uniform vec3 uFlash;
    uniform float uAspect;
    uniform vec3 uPaper;
    varying vec2 vUv;

    float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

    vec3 aces(vec3 c) {
      const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
      const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
      c = inM * (c / 0.6);
      vec3 a = c * (c + 0.0245786) - 0.000090537;
      vec3 b = c * (0.983729 * c + 0.4329510) + 0.238081;
      return clamp(outM * (a / b), 0.0, 1.0);
    }

    vec3 toSrgb(vec3 c) {
      return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    }

    // The soft copy holds only what is itself blurred (or the backdrop),
    // premultiplied by that mask (SoftPass): sharp type and the sharp can
    // never bleed into a blurred can's halo. Where it holds nothing, the
    // sharp frame stands in.
    vec3 softTap(vec3 sharp, vec2 at, float k) {
      vec4 sv = texture2D(tSoft, at);
      float has = smoothstep(0.02, 0.3, sv.a);
      return mix(sharp, sv.rgb / max(sv.a, 0.001), k * has);
    }
    void main() {
      // The burst's pressure wave: a ring (uShock.z, in frame heights) that
      // refracts the frame outward as it passes, and a flash at its core.
      vec2 uv = vUv;
      // How far red and blue part here (uv), along the way the frame bends.
      vec2 split = vec2(0.0);
      float shockD = 0.0;
      float shockRing = 0.0;
      if (uShock.w > 0.001) {
        vec2 dv = (vUv - uShock.xy) * vec2(uAspect, 1.0);
        shockD = length(dv);
        float x = (shockD - uShock.z) / 0.085;
        shockRing = exp(-x * x);
        vec2 push = (dv / max(shockD, 1e-4)) * vec2(1.0 / uAspect, 1.0) * shockRing * uShock.w;
        uv -= push * 0.034;
        split += push * 0.007;
      }
      // The step's warp: the edges stretch outward as at speed, and the
      // middle of the frame is dragged along with the cans. It only ever
      // samples inward, so no edge of the frame shows.
      if (abs(uWarp) > 0.002) {
        vec2 p = vUv - 0.5;
        float w = abs(uWarp);
        float r2 = dot(p, p);
        uv -= p * r2 * w * 0.3;
        uv.x += uWarp * 0.035 * (1.0 - 4.0 * p.x * p.x) * (1.0 - 4.0 * p.y * p.y);
        split += p * r2 * w * 0.05;
      }
      bool parted = dot(split, split) > 1e-8;
      vec3 col = texture2D(tDiffuse, uv).rgb;
      if (parted) {
        col.r = texture2D(tDiffuse, uv - split).r;
        col.b = texture2D(tDiffuse, uv + split).b;
      }
      // One gather for both lens effects: a defocused can spreads over a
      // disc (its CoC, from dof.ts), a fast one along its motion (velocity.ts);
      // a defocused can in motion over the disc swept along the motion.
      vec2 vel = uBlur > 0.5 ? texture2D(tVel, uv).xy : vec2(0.0);
      float coc = uDof > 0.5 ? texture2D(tCoc, uv).r : 0.0;
      bool moving = dot(vel, vel) > 1e-7;
      if (coc > 0.75 || moving) {
        // Motion: the disc turned per pixel, the jitter per frame, so 16 taps
        // read as a smooth smear. Defocus alone: one fixed spiral over the
        // pre-blurred frame — no per-pixel noise to crawl as things move.
        float rot = moving ? ign(gl_FragCoord.xy) * 6.2831853 : 0.0;
        float j = ign(gl_FragCoord.xy + uFrame * 1.618) - 0.5;
        // From the sharp frame to the soft one as the disc grows (no step).
        float softK = smoothstep(1.0, 5.0, coc);
        vec3 acc = softTap(col, uv, softK);
        float wsum = 1.0;
        for (int i = 0; i < 16; i++) {
          float fi = float(i) + 0.5;
          float r = sqrt(fi / 16.0);
          float a = fi * 2.3999632 + rot;
          vec2 disc = vec2(cos(a), sin(a)) * r * coc;
          float k = (fi + j) / 16.0 - 0.5;
          vec2 suv = uv + disc * uTexel + vel * k;
          // A tap counts only if its own CoC reaches this pixel: the sharp
          // hero (CoC 0) never bleeds into the halo of a can behind it.
          // The backdrop (nothing drawn there: alpha 0) is behind everything
          // and always counts, so a blurred can's edge fades into it both
          // ways instead of ending on a hard rim.
          float w = 1.0;
          if (coc > 0.75) {
            vec4 tc = texture2D(tCoc, suv);
            // (Sharp drawn things — the type, the subject — never feed a
            // blurred pixel: at a small disc they leaked a white rim.)
            float own = clamp(tc.r - r * coc + 1.0, 0.0, 1.0) * smoothstep(0.25, 0.75, tc.r);
            w = mix(1.0, own, tc.a);
          }
          vec3 sharp = texture2D(tDiffuse, suv).rgb;
          vec3 tap = coc > 0.75 ? softTap(sharp, suv, softK) : sharp;
          acc += tap * w;
          wsum += w;
        }
        // Fade in over the first pixels of CoC: the half-size CoC's steps
        // never show as a seam.
        col = mix(col, acc / wsum, moving ? 1.0 : smoothstep(0.75, 2.5, coc));
      }
      if (uShock.w > 0.001) {
        col += uFlash * (exp(-shockD * shockD / 0.03) + shockRing * 0.18);
      }
      vec2 v = (vUv - 0.5) * vec2(1.0, 0.9);
      col *= mix(uVignette, 1.0, smoothstep(0.95, 0.3, length(v)));
      col = toSrgb(aces(col * uExposure));
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col += uShadowTint * (1.0 - l) * (1.0 - l) + uHighlightTint * l * l;
      col = clamp(col, 0.0, 1.0);
      col = mix(col, col * col * (3.0 - 2.0 * col), uContrast);
      // The scene's black meets the page's own without a seam.
      col = max(col, uPaper);
      vec2 p = gl_FragCoord.xy + uFrame * vec2(5.588238, 3.1416);
      col += (ign(p) + ign(p + 71.3) - 1.0) / 255.0;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
});

/**
 * The defocus gather's source (iteration 18): the frame at half size,
 * softened by two Kawase steps. Sixteen taps of a sharp frame over a 14 px
 * disc read as grain; of this one, as a smooth lens blur. Runs only while
 * the defocus gather does; it never swaps the composer's buffers.
 */
class SoftPass extends Pass {
  readonly a: THREE.WebGLRenderTarget;
  private readonly b: THREE.WebGLRenderTarget;
  private readonly quad: FullScreenQuad;
  readonly material = new THREE.ShaderMaterial({
    uniforms: {
      tMap: { value: null as THREE.Texture | null },
      tCoc: { value: null as THREE.Texture | null },
      uTexel: { value: new THREE.Vector2() },
      uStep: { value: 0.5 },
      uMask: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tMap;
      uniform sampler2D tCoc;
      uniform vec2 uTexel;
      uniform float uStep;
      uniform float uMask;
      varying vec2 vUv;
      // First step: the frame premultiplied by "is this blurred?" — the
      // backdrop (nothing drawn: CoC alpha 0) or a CoC past a pixel. Sharp
      // things (the type, the subject can) stay out of the soft copy.
      vec4 take(vec2 at) {
        if (uMask < 0.5) return texture2D(tMap, at);
        vec4 tc = texture2D(tCoc, at);
        float m = mix(1.0, smoothstep(0.75, 2.5, tc.r), tc.a);
        return vec4(texture2D(tMap, at).rgb * m, m);
      }
      void main() {
        vec2 o = uTexel * (uStep + 0.5);
        vec4 c = take(vUv + vec2(-o.x, -o.y));
        c += take(vUv + vec2(o.x, -o.y));
        c += take(vUv + vec2(-o.x, o.y));
        c += take(vUv + vec2(o.x, o.y));
        gl_FragColor = c * 0.25;
      }
    `,
    depthTest: false,
    depthWrite: false,
  });
  constructor() {
    super();
    this.needsSwap = false;
    this.enabled = false;
    const opts = { type: THREE.HalfFloatType, depthBuffer: false } as const;
    this.a = new THREE.WebGLRenderTarget(1, 1, opts);
    this.b = new THREE.WebGLRenderTarget(1, 1, opts);
    this.quad = new FullScreenQuad(this.material);
  }
  override setSize(w: number, h: number): void {
    const hw = Math.max(1, Math.round(w / 2));
    const hh = Math.max(1, Math.round(h / 2));
    this.a.setSize(hw, hh);
    this.b.setSize(hw, hh);
  }
  private step(
    renderer: THREE.WebGLRenderer,
    from: THREE.Texture,
    to: THREE.WebGLRenderTarget,
    w: number,
    h: number,
    step: number,
    mask = false,
  ): void {
    const u = this.material.uniforms;
    u.tMap.value = from;
    u.uMask.value = mask ? 1 : 0;
    u.uTexel.value.set(1 / w, 1 / h);
    u.uStep.value = step;
    renderer.setRenderTarget(to);
    this.quad.render(renderer);
  }
  override render(
    renderer: THREE.WebGLRenderer,
    _write: THREE.WebGLRenderTarget,
    read: THREE.WebGLRenderTarget,
  ): void {
    const { width, height } = this.a;
    this.step(renderer, read.texture, this.a, read.width, read.height, 0.5, true);
    this.step(renderer, this.a.texture, this.b, width, height, 1);
    this.step(renderer, this.b.texture, this.a, width, height, 2);
  }
  override dispose(): void {
    this.a.dispose();
    this.b.dispose();
    this.material.dispose();
    this.quad.dispose();
  }
}

/** Scene-only draw stats (the RenderPass, before bloom and the finish). */
export interface SceneStats {
  calls: number;
  triangles: number;
  /** Draw calls of the velocity pass this frame (0 at rest). */
  velocity?: number;
  /** Draw calls of the CoC pass (desktop; 0 when every can is in focus). */
  dof?: number;
  /** Draw calls of the planar reflection (desktop, hero only). */
  reflection?: number;
}

/** A RenderPass that snapshots the renderer's counters right after the scene draw. */
class StatsRenderPass extends RenderPass {
  stats: SceneStats = { calls: 0, triangles: 0 };
  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ): void {
    const before = {
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
    };
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    this.stats = {
      calls: renderer.info.render.calls - before.calls,
      triangles: renderer.info.render.triangles - before.triangles,
    };
  }
}

export interface Post {
  composer: EffectComposer;
  stats(): SceneStats;
  setSize(w: number, h: number, dpr: number): void;
  setFrame(frame: number): void;
  /** The velocity target, and whether the gather runs this frame. */
  setBlur(velocity: THREE.Texture | null, on: boolean): void;
  /** The CoC target (dof.ts), and whether the defocus gather runs. */
  setDof(coc: THREE.Texture | null, on: boolean): void;
  /**
   * The burst's pressure wave: centre (uv), ring radius (frame heights),
   * strength (0 = off), and the flash colour (linear, already × amount).
   */
  /** The brightest a pixel counts for the bloom (the hero's chrome: no flares). */
  setSpark(peak: number): void;
  /** The step's warp: signed speed of the carousel (0 = none, ±1 a full step). */
  setWarp(amount: number): void;
  /** The darkest the frame goes: the page's colour (sRGB 0–1) × amount. */
  setPaper(r: number, g: number, b: number, amount: number): void;
  setShock(x: number, y: number, radius: number, amount: number, flash: THREE.Color): void;
  /**
   * Compile every pass's program asynchronously (under the loader), each
   * against the target it draws into — otherwise the first composer.render
   * compiles bloom, the finish and FXAA synchronously (iteration 5: part of
   * the phone's TBT).
   */
  warm(): Promise<void>;
  dispose(): void;
}

export const createPost = (
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  budget: TierBudget,
): Post => {
  const composer = new EffectComposer(
    renderer,
    new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: budget.samples,
    }),
  );
  renderer.info.autoReset = false;
  const renderPass = new StatsRenderPass(scene, camera);
  composer.addPass(renderPass);
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(1, 1),
    BLOOM.strength,
    BLOOM.radius,
    BLOOM.threshold,
  );
  (
    bloom.highPassUniforms as { smoothWidth: THREE.IUniform<number> }
  ).smoothWidth.value = BLOOM.knee;
  // A highlight may be a hundred times brighter than white: what it gives the
  // bloom is capped, or one spark on a moving rim washes over half the frame.
  const spark = { value: Infinity };
  bloom.materialHighPassFilter.uniforms.uSpark = spark;
  // The bright pass reads the whole of its footprint and takes the threshold
  // on each texel before averaging. The stock pass draws it at half the
  // bloom's size (a quarter of the frame here: 4 × 4 texels a pixel) with
  // one bilinear tap, which reads the middle 2 × 2 and skips the rest: a
  // thin emitter is in the bloom when it lies on those rows and out of it
  // when it lies between, so its halo flickers as it moves (the order's
  // rings of light on their bobbing drums: the glow round one jumped by a
  // third from frame to frame, and still swung ±15 % once a second with
  // four taps on the middle). Sixteen taps over the footprint: steady.
  const tap = { value: new THREE.Vector2() };
  bloom.materialHighPassFilter.uniforms.uTap = tap;
  bloom.materialHighPassFilter.fragmentShader = /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec3 defaultColor;
    uniform float defaultOpacity;
    uniform float luminosityThreshold;
    uniform float smoothWidth;
    uniform float uSpark;
    uniform vec2 uTap;
    varying vec2 vUv;
    vec4 bright( vec2 uv ) {
      vec4 texel = texture2D( tDiffuse, uv );
      texel.xyz *= min( 1.0, uSpark / max( max( texel.x, texel.y ), max( texel.z, 1e-4 ) ) );
      float v = luminance( texel.xyz );
      float alpha = smoothstep( luminosityThreshold, luminosityThreshold + smoothWidth, v );
      return mix( vec4( defaultColor.rgb, defaultOpacity ), texel, alpha );
    }
    void main() {
      vec4 sum = vec4( 0.0 );
      for ( int j = 0; j < 4; j ++ ) {
        for ( int i = 0; i < 4; i ++ ) {
          sum += bright( vUv + ( vec2( float( i ), float( j ) ) - 1.5 ) * uTap );
        }
      }
      gl_FragColor = sum / 16.0;
    }
  `;
  composer.addPass(bloom);
  const soft = new SoftPass();
  composer.addPass(soft);
  const final = new ShaderPass(finishShader());
  final.uniforms.tSoft.value = soft.a.texture;
  composer.addPass(final);
  const fxaa = budget.fxaa ? new FXAAPass() : null;
  if (fxaa) composer.addPass(fxaa);
  return {
    composer,
    stats: () => renderPass.stats,
    setSize(w, h, dpr) {
      final.uniforms.uTexel.value.set(1 / (w * dpr), 1 / (h * dpr));
      final.uniforms.uAspect.value = w / h;
      composer.setPixelRatio(dpr);
      composer.setSize(w, h);
      bloom.setSize(
        Math.round(w * dpr * budget.bloomScale),
        Math.round(h * dpr * budget.bloomScale),
      );
      // A quarter of a bright-pass pixel a step (the pass is half the
      // bloom's size): the frame's own texels under it at a quarter size.
      tap.value.set(
        0.25 / Math.round(Math.round(w * dpr * budget.bloomScale) / 2),
        0.25 / Math.round(Math.round(h * dpr * budget.bloomScale) / 2),
      );
    },
    setFrame(frame) {
      final.uniforms.uFrame.value = frame % 997;
    },
    setBlur(velocity, on) {
      final.uniforms.tVel.value = velocity;
      final.uniforms.uBlur.value = on && velocity ? 1 : 0;
    },
    setDof(coc, on) {
      final.uniforms.tCoc.value = coc;
      soft.material.uniforms.tCoc.value = coc;
      final.uniforms.uDof.value = on && coc ? 1 : 0;
      soft.enabled = on && !!coc;
    },
    setSpark(peak) {
      spark.value = peak;
    },
    setWarp(amount) {
      final.uniforms.uWarp.value = amount;
    },
    setPaper(r, g, b, amount) {
      final.uniforms.uPaper.value.set(r, g, b).multiplyScalar(amount);
    },
    setShock(x, y, radius, amount, flash) {
      final.uniforms.uShock.value.set(x, y, radius, amount);
      final.uniforms.uFlash.value.copy(flash);
    },
    async warm() {
      const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const quad = new THREE.PlaneGeometry(2, 2);
      // The passes draw a full-screen triangle with no normals, and three
      // keys a program on whether the geometry has them: with the plane's
      // normals every pass program here was a different program, and all
      // ten were built again on the first composer render (~110 ms at 4×
      // CPU; iteration 16).
      quad.deleteAttribute("normal");
      const sceneOf = (materials: readonly THREE.Material[]): THREE.Scene => {
        const sc = new THREE.Scene();
        materials.forEach((m) => sc.add(new THREE.Mesh(quad, m)));
        return sc;
      };
      // Into render targets: bloom's passes, and the finish when FXAA follows.
      const offscreen: THREE.Material[] = [
        bloom.materialHighPassFilter,
        ...bloom.separableBlurMaterials,
        bloom.compositeMaterial,
        bloom.blendMaterial,
        soft.material,
      ];
      if (fxaa) offscreen.push(final.material);
      const last = renderer.getRenderTarget();
      renderer.setRenderTarget(composer.readBuffer);
      const a = renderer.compileAsync(sceneOf(offscreen), cam);
      // The last pass draws to the canvas.
      renderer.setRenderTarget(null);
      const b = renderer.compileAsync(sceneOf([(fxaa ?? final).material]), cam);
      renderer.setRenderTarget(last);
      await Promise.all([a, b]);
      quad.dispose();
    },
    dispose() {
      composer.dispose();
      bloom.dispose();
      soft.dispose();
      final.dispose();
      fxaa?.dispose();
    },
  };
};
