// 📖 Docs: obsidian/frontend/can-scene.md → "Depth of field"

import * as THREE from "three";

import { WARP_GLSL, type WarpUniforms } from "./warp";

/**
 * True depth of field on the cans (desktop tier): a circle-of-confusion
 * buffer the finish pass gathers along.
 *
 * The cans are discrete objects at known depths, so the CoC does not come
 * from the scene's depth buffer (that one is multisampled): the cans are
 * drawn a second time, at half resolution, into an R target holding each
 * pixel's CoC in drawing-buffer pixels. Two details make the gather right:
 *
 * - **Inflated silhouettes.** Each proxy is pushed outward in screen space
 *   by its own CoC, so the pixels *around* a defocused can carry its CoC too
 *   and the gather spreads its edge over the backdrop (a soft silhouette,
 *   not a sharp one with a blurred inside).
 * - **Depth-tested, sharp in front.** The in-focus hero is drawn with CoC 0
 *   and wins the depth test, and the gather weighs every tap by whether that
 *   tap's own CoC reaches the pixel — so a blurred can behind the hero never
 *   bleeds the hero's colour into its halo.
 *
 * The CoC is optical (|d − focus| / d × aperture) with a small dead zone, so
 * the hero and its first neighbours stay crisp and the ring softens with
 * distance; it follows the scene's focus spring, so the rack on select and
 * back really re-focuses the cans. When no can is out of focus by a pixel
 * (the room, Zero, the range row) nothing is drawn and the gather is off.
 */

/** Aperture: CoC in CSS px at 1440 px wide per unit of |d − f| / d. */
export const APERTURE_PX = 95;
/** |d − f| / d below this is in focus (the hero tilts; its first neighbours stay crisp). */
export const DEAD_ZONE = 0.03;
/** The largest CoC (CSS px at 1440 wide). */
export const MAX_COC_PX = 14;
/** Below this CoC (buffer px) a can counts as sharp. */
export const MIN_COC_PX = 0.75;

const vertexShader = /* glsl */ `
  #ifndef USE_INSTANCING
  ${WARP_GLSL}
  #endif
  uniform float uFocus;
  uniform float uAperture;
  uniform float uMax;
  uniform vec2 uSize;
  uniform vec4 uSharp;
  varying float vCoc;
  void main() {
    #ifdef USE_INSTANCING
      vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      // Outward from the centre: the pieces have hard edges (split normals),
      // and inflating along those would tear the proxy open.
      vec3 nrm = mat3(instanceMatrix) * position;
    #else
      vec4 mv = modelViewMatrix * vec4(kovaWarp(position), 1.0);
      vec3 nrm = kovaWarpNormal(normal, position.y);
    #endif
    float d = max(-mv.z, 0.1);
    float coc = min(uAperture * max(abs(d - uFocus) / d - ${DEAD_ZONE.toFixed(3)}, 0.0), uMax);
    #ifdef USE_INSTANCING
      // An instance standing in the sharp sphere (the order's big drum,
      // under the subject can) stays as sharp as the can.
      vec3 at = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      if (uSharp.w > 0.0 && distance(at, uSharp.xyz) < uSharp.w) coc = 0.0;
    #endif
    vec4 clip = projectionMatrix * mv;
    // Inflate the silhouette by the CoC (screen space, along the normal).
    vec2 n = (normalMatrix * nrm).xy;
    float l = length(n);
    if (l > 1e-4) clip.xy += (n / l) * coc * 2.0 / uSize * clip.w;
    gl_Position = clip;
    vCoc = coc;
  }
`;

const fragmentShader = /* glsl */ `
  varying float vCoc;
  void main() {
    gl_FragColor = vec4(vCoc, 0.0, 0.0, 1.0);
  }
`;

export interface DofPass {
  /** CoC (drawing-buffer px) in R. */
  texture: THREE.Texture;
  /**
   * Copy the cans' matrices, set the focus; returns true if any can is out
   * of focus (then `render` must run and the gather is on).
   */
  update(
    meshes: readonly THREE.Mesh[],
    camera: THREE.Camera,
    focus: number,
    /** The ingredient pieces' largest |d − focus| / d (burst.spread). */
    pieces?: number,
    /**
     * The subject can (index): always drawn with CoC 0. Autofocus aims at
     * its centre, but its print is up to a radius nearer — at the room's
     * close-up that was 3–4 px of blur on the label (iteration 5).
     */
    subject?: number,
    /** The lens's blur, 0 (all sharp) to 1. */
    amount?: number,
    /** The pieces' share of it: the hero keeps them readable in front of the lens. */
    piecesAmount?: number,
  ): boolean;
  /**
   * Draw these instanced meshes too (the ingredient pieces): proxies share
   * their geometry and instance matrices, so the pieces are true bokeh.
   */
  attachInstanced(meshes: readonly THREE.InstancedMesh[]): void;
  /**
   * Draw these too, with a material of their own that writes CoC 0: flat type
   * standing in front of a blurred can stays sharp.
   */
  attachSharp(flats: readonly { src: THREE.Mesh; material: THREE.Material }[]): void;
  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void;
  warm(renderer: THREE.WebGLRenderer, camera: THREE.Camera): Promise<void>;
  /** Drawing-buffer size (full res, px). */
  setSize(bufferW: number, bufferH: number): void;
  calls(): number;
  /** Instances centred within `r` of (x, y, z) draw CoC 0 (r 0: none). */
  setSharp(x: number, y: number, z: number, r: number): void;
  dispose(): void;
}

export const createDofPass = (
  geometry: THREE.BufferGeometry,
  /** One per can: its warp, shared with its material. */
  warps: readonly WarpUniforms[],
): DofPass => {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    depthBuffer: true,
    stencilBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = false;
  const uniforms = {
    uFocus: { value: 9 },
    uAperture: { value: APERTURE_PX },
    uMax: { value: MAX_COC_PX },
    uSize: { value: new THREE.Vector2(1, 1) },
    uSharp: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
  const build = (extra: Partial<WarpUniforms> & { uAperture?: { value: number } } = {}) => {
    const m = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...extra },
      vertexShader,
      fragmentShader,
    });
    m.customProgramCacheKey = () => "kova-coc-3";
    return m;
  };
  // One program for all: the pieces share a material, each can has its own
  // (for its warp) and a sharp twin for when it is the subject: zero
  // aperture, so CoC 0 and no inflation.
  const pieceAperture = { value: APERTURE_PX };
  const material = build({ uAperture: pieceAperture });
  const soft = warps.map(({ uWarp, uTwist }) => build({ uWarp, uTwist }));
  const sharp = warps.map(({ uWarp, uTwist }) =>
    build({ uWarp, uTwist, uAperture: { value: 0 } }),
  );
  const proxies: THREE.Mesh[] = [];
  for (const own of soft) {
    const p = new THREE.Mesh(geometry, own);
    p.matrixAutoUpdate = false;
    p.frustumCulled = false;
    scene.add(p);
    proxies.push(p);
  }
  const flat: { src: THREE.Mesh; proxy: THREE.Mesh }[] = [];
  const instanced: { src: THREE.InstancedMesh; proxy: THREE.InstancedMesh }[] = [];
  const view = new THREE.Vector3();
  let pxScale = 1;
  let lastCalls = 0;

  return {
    texture: target.texture,
    attachInstanced(meshes) {
      meshes.forEach((src) => {
        const proxy = new THREE.InstancedMesh(src.geometry, material, src.count || 1);
        proxy.instanceMatrix = src.instanceMatrix;
        proxy.matrixAutoUpdate = false;
        proxy.frustumCulled = false;
        scene.add(proxy);
        instanced.push({ src, proxy });
      });
    },
    attachSharp(flats) {
      flats.forEach(({ src, material: own }) => {
        const proxy = new THREE.Mesh(src.geometry, own);
        proxy.matrixAutoUpdate = false;
        proxy.frustumCulled = false;
        scene.add(proxy);
        flat.push({ src, proxy });
      });
    },
    update(meshes, camera, focus, pieces = 0, subject = -1, amount = 1, piecesAmount = 1) {
      const aperture = APERTURE_PX * pxScale * amount;
      uniforms.uAperture.value = aperture;
      pieceAperture.value = aperture * piecesAmount;
      camera.updateMatrixWorld();
      uniforms.uFocus.value = focus;
      instanced.forEach(({ src, proxy }) => {
        // The models swap their geometry in when they load.
        if (proxy.geometry !== src.geometry) proxy.geometry = src.geometry;
        proxy.count = src.count;
        proxy.visible = src.visible && src.parent?.visible !== false;
      });
      flat.forEach(({ src, proxy }) => {
        proxy.visible = src.visible;
        proxy.matrixWorld.copy(src.matrixWorld);
      });
      let worst =
        aperture * piecesAmount * Math.max(pieces - DEAD_ZONE, 0);
      meshes.forEach((mesh, i) => {
        const p = proxies[i];
        p.visible = mesh.visible;
        p.material = i === subject ? sharp[i] : soft[i];
        mesh.updateMatrix();
        p.matrix.copy(mesh.matrix);
        p.matrixWorld.copy(mesh.matrix);
        if (!mesh.visible || i === subject) return;
        // The can's centre is a fair estimate of its CoC (± its tilt).
        view.copy(mesh.position).applyMatrix4(camera.matrixWorldInverse);
        const d = Math.max(-view.z, 0.1);
        const coc =
          aperture * Math.max(Math.abs(d - focus) / d - DEAD_ZONE, 0);
        if (coc > worst) worst = coc;
      });
      return worst >= MIN_COC_PX;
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
    setSize(bufferW, bufferH) {
      // Authored in px at 1440 wide; stored in drawing-buffer px, so the
      // blur covers the same share of the frame at every size and DPR.
      pxScale = bufferW / 1440;
      uniforms.uAperture.value = APERTURE_PX * pxScale;
      uniforms.uMax.value = MAX_COC_PX * pxScale;
      uniforms.uSize.value.set(bufferW, bufferH);
      target.setSize(
        Math.max(1, Math.round(bufferW / 2)),
        Math.max(1, Math.round(bufferH / 2)),
      );
    },
    calls: () => lastCalls,
    setSharp(x, y, z, r) {
      uniforms.uSharp.value.set(x, y, z, r);
    },
    dispose() {
      target.dispose();
      [material, ...soft, ...sharp].forEach((m) => m.dispose());
    },
  };
};
