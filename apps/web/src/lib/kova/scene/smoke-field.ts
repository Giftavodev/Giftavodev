// 📖 Docs: obsidian/frontend/can-scene.md → "Iteration 9: smoke answers the cursor"

import * as THREE from "three";

/**
 * The Zero smoke's velocity field (iteration 9): the pointer pushes and
 * swirls the smoke.
 *
 * A tiny simulation in one RGBA half-float target (`SIZE`, ping-pong):
 * - **RG — velocity** (screen heights per second, x aspect-corrected). Each
 *   step self-advects (semi-Lagrangian), decays (`decay` per second) and
 *   takes the pointer's splat: its velocity under a Gaussian brush, plus a
 *   counter-rotating vortex pair either side of the stroke (a wake), so a
 *   pass through the smoke curls it.
 * - **BA — displacement** (screen heights): the integral of the velocity,
 *   advected with it, relaxing slowly (`relax` per second) so pushed smoke
 *   drifts back into its own slow motion.
 *
 * The cyc shader samples the smoke plate at `uv − displacement`. Every step
 * scales by `dt` in seconds (60 and 120 Hz behave the same). One full-screen
 * draw of 160 × 96 pixels per frame, only while the smoke is on screen.
 * Mouse moves and touch drags (touchmove fires during a scroll, so a finger
 * through the smoke on a phone stirs it too) feed the same splat. Reduced
 * motion: the field is never fed (no push).
 */
export const SMOKE_FIELD = {
  size: [160, 96] as const,
  /** Velocity decay (1/s). */
  decay: 1.7,
  /** Displacement relaxing back (1/s). */
  relax: 0.5,
  /** Brush radius (screen heights). */
  radius: 0.17,
  /** Pointer velocity → field velocity. */
  gain: 0.26,
  /**
   * The most the smoke is displaced (screen heights). Unclamped, a fast
   * circle folded the plate over itself into a hard-edged bubble.
   */
  maxShift: 0.16,
  /** Wake vortex strength. */
  swirl: 0.75,
  /** Fastest pointer the brush takes (screen heights / s). */
  maxSpeed: 4,
  /**
   * A finger pushes harder than a mouse (iteration 10: the touch push read
   * faint). A thumb stroke is short and slow in screen heights, and the
   * phone's smoke is seen close, so its splat is scaled up.
   */
  touchGain: 2.4,
} as const;

export interface SmokeField {
  texture: THREE.Texture;
  /** Step the field; `active` false skips it (smoke off screen). */
  step(dt: number, aspect: number, active: boolean): void;
  warm(): void;
  dispose(): void;
}

export const createSmokeField = (
  renderer: THREE.WebGLRenderer,
  motionOff: boolean,
): SmokeField => {
  const [W, H] = SMOKE_FIELD.size;
  const opts = {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
  } as const;
  let read = new THREE.WebGLRenderTarget(W, H, opts);
  let write = new THREE.WebGLRenderTarget(W, H, opts);

  const uniforms = {
    uPrev: { value: read.texture as THREE.Texture },
    uDt: { value: 0 },
    uAspect: { value: 1 },
    uSplat: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPrev;
      uniform float uDt;
      uniform float uAspect;
      uniform vec4 uSplat;
      varying vec2 vUv;
      void main() {
        vec4 here = texture2D(uPrev, vUv);
        // Semi-Lagrangian: fetch what flowed here (velocity in screen
        // heights / s, x aspect-corrected → uv).
        vec2 back = vUv - here.xy * vec2(1.0 / uAspect, 1.0) * uDt;
        vec4 s = texture2D(uPrev, back);
        vec2 v = s.xy * exp(-uDt * ${SMOKE_FIELD.decay.toFixed(3)});
        vec2 d = (s.zw + s.xy * uDt) * exp(-uDt * ${SMOKE_FIELD.relax.toFixed(3)});
        float dl = length(d);
        d *= min(1.0, ${SMOKE_FIELD.maxShift.toFixed(3)} / max(dl, 1e-4));
        // The pointer's splat: its velocity under a soft brush, and a wake
        // (counter-rotating swirls either side of the stroke).
        vec2 r = (vUv - uSplat.xy) * vec2(uAspect, 1.0);
        float rr = ${(SMOKE_FIELD.radius * SMOKE_FIELD.radius).toFixed(5)};
        float g = exp(-dot(r, r) / rr);
        vec2 sv = uSplat.zw;
        float side = (r.x * sv.y - r.y * sv.x) / rr;
        v += (sv + vec2(-r.y, r.x) * side * ${SMOKE_FIELD.swirl.toFixed(3)}) * g;
        // Smoke at the edges of the frame stays put (no wrap-around).
        vec2 e = smoothstep(vec2(0.0), vec2(0.04), vUv) * smoothstep(vec2(1.0), vec2(0.96), vUv);
        v *= e.x * e.y;
        gl_FragColor = vec4(v, d);
      }
    `,
  });
  material.customProgramCacheKey = () => "kova-smoke-field-1";
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const simScene = new THREE.Scene();
  simScene.add(quad);
  const simCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  /* The pointer (mouse / pen moves; touch drags, which keep firing through a scroll). */
  let lastX = -1;
  let lastY = -1;
  let accX = 0;
  let accY = 0;
  let atX = 0.5;
  let atY = 0.5;
  /** The current input's gain (a mouse 1, a finger `touchGain`). */
  let inputGain = 1;
  const feed = (cx: number, cy: number): void => {
    const h = Math.max(1, window.innerHeight);
    const w = Math.max(1, window.innerWidth);
    const x = cx / w;
    const y = 1 - cy / h;
    if (lastX >= 0) {
      // Screen heights (x aspect-corrected).
      accX += ((x - lastX) * w) / h;
      accY += y - lastY;
    }
    lastX = x;
    lastY = y;
    atX = x;
    atY = y;
  };
  const onPointer = (e: PointerEvent): void => {
    if (e.pointerType === "touch") return;
    inputGain = 1;
    feed(e.clientX, e.clientY);
  };
  const onTouch = (e: TouchEvent): void => {
    const t = e.touches[0];
    inputGain = SMOKE_FIELD.touchGain;
    if (t) feed(t.clientX, t.clientY);
  };
  const onTouchStart = (e: TouchEvent): void => {
    const t = e.touches[0];
    if (!t) return;
    // A new finger: no jump from wherever the last one lifted.
    lastX = -1;
    feed(t.clientX, t.clientY);
  };
  if (!motionOff) {
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouch, { passive: true });
  }

  let wasActive = false;
  const clearTargets = (): void => {
    const prev = renderer.getRenderTarget();
    const alpha = renderer.getClearAlpha();
    renderer.setClearAlpha(0);
    renderer.setRenderTarget(read);
    renderer.clear(true, false, false);
    renderer.setRenderTarget(write);
    renderer.clear(true, false, false);
    renderer.setRenderTarget(prev);
    renderer.setClearAlpha(alpha);
  };

  const run = (dt: number, aspect: number, splatOn: boolean): void => {
    uniforms.uPrev.value = read.texture;
    uniforms.uDt.value = dt;
    uniforms.uAspect.value = aspect;
    const sp = uniforms.uSplat.value;
    if (splatOn && dt > 0) {
      let vx = (accX / dt) * inputGain;
      let vy = (accY / dt) * inputGain;
      const speed = Math.hypot(vx, vy);
      const cap = SMOKE_FIELD.maxSpeed * (inputGain > 1 ? 1.5 : 1);
      if (speed > cap) {
        vx *= cap / speed;
        vy *= cap / speed;
      }
      sp.set(atX, atY, vx * SMOKE_FIELD.gain, vy * SMOKE_FIELD.gain);
    } else {
      sp.set(0.5, 0.5, 0, 0);
    }
    accX = 0;
    accY = 0;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(write);
    renderer.render(simScene, simCamera);
    renderer.setRenderTarget(prev);
    const t = read;
    read = write;
    write = t;
  };

  return {
    get texture() {
      return read.texture;
    },
    step(dt, aspect, active) {
      if (!active || motionOff) {
        wasActive = false;
        accX = 0;
        accY = 0;
        return;
      }
      if (!wasActive) {
        // Back on screen: start from still air.
        clearTargets();
        wasActive = true;
      }
      run(Math.min(dt, 0.05), aspect, true);
    },
    warm() {
      clearTargets();
      run(1 / 60, 1, false);
      clearTargets();
    },
    dispose() {
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouch);
      read.dispose();
      write.dispose();
      quad.geometry.dispose();
      material.dispose();
    },
  };
};
