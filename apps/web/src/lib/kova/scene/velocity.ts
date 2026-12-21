// 📖 Docs: obsidian/frontend/can-scene.md → "Motion blur"

import * as THREE from "three";

import { WARP_GLSL, type WarpUniforms } from "./warp";

/**
 * Per-object velocity for the cans' motion blur — on only while something
 * moves fast, exactly off at rest.
 *
 * Each frame the scene hands over the cans' world matrices; this keeps last
 * frame's model-view-projection per can and decides whether any can's
 * screen motion would blur by more than `MIN_BLUR_PX`. Only then does it
 * draw the cans again into a half-resolution velocity target (8 draws, a
 * trivial shader) and the finish pass gathers the colour along it.
 *
 * The velocity geometry is **stretched** along the motion (the vertices
 * facing the motion move forward by half the blur, the ones facing away
 * move back by half), so the velocity covers the whole swept area: the
 * trail behind a can and the smear ahead of it blur too, not only the
 * pixels the can covers this frame.
 *
 * Velocity is scaled to a fixed shutter in seconds, so the blur is the same
 * length at 60 and 120 Hz; frames skipped by the desktop draw gate are
 * accounted for (the scene passes the time since the last *drawn* frame).
 */

/** Exposure of the virtual shutter (s). 1/45 s: a soft, readable smear. */
export const SHUTTER = 1 / 45;
/** Below this blur length (px) nothing is drawn: no blur at rest. */
export const MIN_BLUR_PX = 1.6;
/** The longest blur, in uv units of the screen. */
export const MAX_BLUR_UV = 0.075;

const vertexShader = /* glsl */ `
  ${WARP_GLSL}
  uniform mat4 uPrevMVP;
  uniform float uScale;
  uniform float uMax;
  varying vec2 vVel;
  void main() {
    vec3 p = kovaWarp(position);
    vec4 curr = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    vec4 prev = uPrevMVP * vec4(p, 1.0);
    // NDC motion over the shutter, clamped.
    vec2 v = (curr.xy / curr.w - prev.xy / prev.w) * uScale;
    float len = length(v * 0.5);
    if (len > uMax) v *= uMax / len;
    // Stretch: leading faces forward, trailing faces back, by half each.
    vec3 n = normalize(normalMatrix * normal);
    float lead = dot(n.xy, v) >= 0.0 ? 0.5 : -0.5;
    gl_Position = curr;
    gl_Position.xy += v * lead * curr.w;
    vVel = v * 0.5;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec2 vVel;
  void main() { gl_FragColor = vec4(vVel, 0.0, 1.0); }
`;

export interface VelocityPass {
  /** The velocity target (uv units over the shutter, RG). */
  texture: THREE.Texture;
  /**
   * Record this frame's matrices; returns true if the blur should run.
   * `dt` = seconds since the last drawn frame.
   */
  update(
    meshes: readonly THREE.Mesh[],
    camera: THREE.Camera,
    dt: number,
    widthPx: number,
  ): boolean;
  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void;
  /**
   * Forget the last frame's matrices (after the scene rested: the cans
   * jumped to new poses while nothing was drawn, which is not motion).
   */
  reset(): void;
  /** Compile the program and touch the target once (prewarm). */
  warm(renderer: THREE.WebGLRenderer, camera: THREE.Camera): Promise<void>;
  setSize(w: number, h: number): void;
  /** Draw calls of the last velocity render (0 when off). */
  calls(): number;
  dispose(): void;
}

export const createVelocityPass = (
  geometry: THREE.BufferGeometry,
  /** One per can: its warp, shared with its material. */
  warps: readonly WarpUniforms[],
): VelocityPass => {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    depthBuffer: true,
    stencilBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = false;
  const base = new THREE.ShaderMaterial({
    uniforms: {
      uPrevMVP: { value: new THREE.Matrix4() },
      uScale: { value: 0 },
      uMax: { value: MAX_BLUR_UV },
      uWarp: { value: new THREE.Vector3() },
      uTwist: { value: 0 },
    },
    vertexShader,
    fragmentShader,
  });
  base.customProgramCacheKey = () => "kova-velocity-2";
  const proxies: THREE.Mesh[] = [];
  const prev: (THREE.Matrix4 | null)[] = [];
  for (const { uWarp, uTwist } of warps) {
    const m = base.clone();
    Object.assign(m.uniforms, { uWarp, uTwist });
    m.customProgramCacheKey = base.customProgramCacheKey;
    const p = new THREE.Mesh(geometry, m);
    p.matrixAutoUpdate = false;
    p.frustumCulled = false;
    scene.add(p);
    proxies.push(p);
    prev.push(null);
  }
  const curr = new THREE.Matrix4();
  const viewProj = new THREE.Matrix4();
  const probe = [
    new THREE.Vector3(0, 0.66, 0),
    new THREE.Vector3(0, -0.66, 0),
    new THREE.Vector3(0.27, 0, 0),
    new THREE.Vector3(-0.27, 0, 0),
  ];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  let hold = 0;
  let lastCalls = 0;

  return {
    texture: target.texture,
    update(meshes, camera, dt, widthPx) {
      camera.updateMatrixWorld();
      viewProj.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      );
      const scale = dt > 1e-4 ? SHUTTER / dt : 0;
      let maxPx = 0;
      meshes.forEach((mesh, i) => {
        mesh.updateMatrix();
        curr.multiplyMatrices(viewProj, mesh.matrix);
        const p = proxies[i];
        const was = prev[i];
        p.visible = mesh.visible;
        if (was && mesh.visible && scale > 0) {
          for (const v of probe) {
            a.copy(v).applyMatrix4(curr);
            b.copy(v).applyMatrix4(was);
            const px = Math.hypot(a.x - b.x, a.y - b.y) * 0.5 * widthPx * scale;
            if (px > maxPx) maxPx = px;
          }
        }
        p.matrix.copy(mesh.matrix);
        p.matrixWorld.copy(mesh.matrix);
        const u = (p.material as THREE.ShaderMaterial).uniforms;
        (u.uPrevMVP.value as THREE.Matrix4).copy(was ?? curr);
        u.uScale.value = scale;
        if (was) was.copy(curr);
        else prev[i] = curr.clone();
      });
      // A few frames of hold so the blur fades out with the motion instead
      // of cutting off at the threshold.
      if (maxPx >= MIN_BLUR_PX) hold = 4;
      else hold = Math.max(0, hold - 1);
      return hold > 0;
    },
    reset() {
      prev.fill(null);
      hold = 0;
    },
    render(renderer, camera) {
      const before = renderer.info.render.calls;
      const last = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, true, false);
      renderer.render(scene, camera);
      renderer.setRenderTarget(last);
      renderer.setClearColor(0x000000, 1);
      lastCalls = renderer.info.render.calls - before;
    },
    async warm(renderer, camera) {
      // Compile against the target it draws into (programs are keyed on
      // the output colour space; see create-scene.ts → prewarm).
      const last = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      const compiling = renderer.compileAsync(scene, camera);
      renderer.setRenderTarget(last);
      await compiling;
      this.render(renderer, camera);
      lastCalls = 0;
    },
    setSize(w, h) {
      target.setSize(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
    },
    calls: () => lastCalls,
    dispose() {
      target.dispose();
      proxies.forEach((p) => (p.material as THREE.Material).dispose());
      base.dispose();
    },
  };
};
