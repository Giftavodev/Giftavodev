// 📖 Docs: obsidian/frontend/can-scene.md → "The order set"

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import { FLAVOURS } from "@/data/kova";

import { calm } from "./studio";

/**
 * The order's furniture (iteration 18, Figma "KOVA Order 13"): a drum for
 * every can, the chosen one's big in the middle, seven small ones scattered
 * round it at their own heights, depths and tilts. A drum is the hero
 * pedestal's family, not its copy: a low black-lacquer puck between two
 * chrome rims, a chrome plate on top with a white ring of light and a ring
 * of the accent under it. No lamps on the wall (calmer, iteration 18b).
 *
 * Can and drum are one: the scene poses each drum under its can, where the
 * can actually is (`drumUnder` in encore.ts), so a drum comes in, swaps and
 * bobs with its can. Plus one soft beam onto the chosen can.
 *
 * The drums are instanced, one draw per part for all eight, index =
 * flavour. Each part is drawn at unit radius and scaled per drum.
 */

/** A drum's wall height per unit of radius. */
const WALL = 0.26;
/** The plate on top: its height, per unit of radius. */
export const PLATE = 0.09;

export interface OrderDrum {
  /** The drum's centre (the plate's underside) and attitude (its can's). */
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  r: number;
  /** Its lights, 0 → 1 as it arrives. */
  lit: number;
}

export interface OrderSetFrame {
  /** One drum per flavour. */
  drums: readonly OrderDrum[];
  /** The chosen flavour (the beam's drum) and its accent (linear). */
  chosen: number;
  accent: THREE.Color;
  /** The chosen can's centre height (the beam's target). */
  beamTop: number;
  beam: number;
  /**
   * Where the beam stands (the big drum's plate centre) and its radius: the
   * caller holds it on the middle place while two cans trade, so the light
   * stays and the cans pass through it.
   */
  beamAt: THREE.Vector3;
  beamR: number;
}

export interface OrderSet {
  group: THREE.Group;
  /** The instanced parts, for the depth of field. */
  meshes: readonly THREE.InstancedMesh[];
  update(frame: OrderSetFrame): void;
  dispose(): void;
}

const ring = (r: number, tube: number, radial: number, tubular: number, y: number) =>
  new THREE.TorusGeometry(r, tube, radial, tubular).rotateX(Math.PI / 2).translate(0, y, 0);

/**
 * The rings of light: the tube's radius per unit of drum radius, and its
 * brightness along the middle (over 1: bloom). The part that shows white is
 * the middle 0.7 of the tube.
 */
const RING = {
  white: { tube: 0.026, peak: 1.95 },
  accent: { tube: 0.025, peak: 2.7 },
} as const;

/** Glow colours over 1 (bloom), not tone-mapped. */
const glow = (out: THREE.Color, from: THREE.Color, k: number): THREE.Color =>
  out.copy(from).multiplyScalar(k);

export const buildOrderSet = (floorY: number): OrderSet => {
  const group = new THREE.Group();
  group.name = "order-set";
  group.visible = false;
  const n = FLAVOURS.length;
  // Nothing of a drum shows under the floor.
  const floorClip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -floorY)];

  const lacquer = calm(
    new THREE.MeshPhysicalMaterial({
      color: 0x15161a,
      metalness: 0.88,
      roughness: 0.3,
      clearcoat: 0.7,
      clearcoatRoughness: 0.14,
      clippingPlanes: floorClip,
    }),
    "kova-order-lacquer",
  );
  const chrome = calm(
    new THREE.MeshStandardMaterial({
      color: 0xd8d6d2,
      metalness: 1,
      roughness: 0.14,
      clippingPlanes: floorClip,
    }),
    "kova-order-chrome",
  );
  /*
   * The rings of light are soft tubes: brightest along the middle of the
   * tube as it is seen, fading to nothing at its edge, added over the
   * picture. (How squarely the surface faces the eye, over how far the tube
   * runs across the view: its place across the tube whatever the angle, so
   * the ring's two ends, seen along the tube, stay as bright as its front.) A hard thin tube at 2–3× white
   * was 2–3 px wide on a small drum, and as the drum bobbed it fell on the
   * bloom's grid one way, then the other: the halo round it jumped by a
   * third from frame to frame (the lens blur had hidden it). A soft profile
   * a few px wide gives the bloom the same sum wherever it falls.
   */
  const light = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    clipping: true,
    clippingPlanes: floorClip,
    vertexShader: /* glsl */ `
      #include <clipping_planes_pars_vertex>
      varying vec3 vFace;
      varying vec3 vAlong;
      varying vec3 vEye;
      varying vec3 vGlow;
      void main() {
        #ifdef USE_INSTANCING
          mat4 im = instanceMatrix;
        #else
          mat4 im = mat4(1.0);
        #endif
        vec4 mvPosition = modelViewMatrix * im * vec4(position, 1.0);
        vFace = normalMatrix * mat3(im) * normal;
        // The ring lies flat about the drum's axis: this is the way it runs.
        vAlong = normalMatrix * mat3(im) * vec3(-position.z, 0.0, position.x);
        vEye = -mvPosition.xyz;
        #ifdef USE_INSTANCING_COLOR
          vGlow = instanceColor;
        #else
          vGlow = vec3(1.0);
        #endif
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <clipping_planes_pars_fragment>
      varying vec3 vFace;
      varying vec3 vAlong;
      varying vec3 vEye;
      varying vec3 vGlow;
      void main() {
        #include <clipping_planes_fragment>
        vec3 eye = normalize(vEye);
        float f = dot(normalize(vFace), eye);
        float along = dot(normalize(vAlong), eye);
        // 1 on the tube's middle line as seen, 0 on its edge.
        float q = clamp(f * f / max(1.0 - along * along, 0.02), 0.0, 1.0);
        gl_FragColor = vec4(vGlow * q, 1.0);
      }
    `,
  });
  light.customProgramCacheKey = () => "kova-order-light-1";

  const bodyGeo = new THREE.CylinderGeometry(1, 1, WALL, 96, 1, false).translate(0, -WALL / 2, 0);
  const chromeGeo = mergeGeometries(
    [
      ring(1, 0.02, 8, 144, 0),
      ring(0.985, 0.02, 8, 144, -WALL),
      new THREE.CylinderGeometry(0.82, 0.84, PLATE, 96).translate(0, PLATE / 2, 0),
    ],
    false,
  );
  // Each sits clear of the drum, so its bright middle is never cut by it.
  const whiteGeo = ring(0.6, RING.white.tube, 10, 96, PLATE + RING.white.tube * 0.94);
  const accentGeo = ring(0.7, RING.accent.tube, 10, 144, -WALL - RING.accent.tube * 0.94);

  const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number, name: string) => {
    const m = new THREE.InstancedMesh(geo, mat, count);
    m.name = name;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(m);
    return m;
  };
  const body = instanced(bodyGeo, lacquer, n, "order-drum");
  const rims = instanced(chromeGeo, chrome, n, "order-chrome");
  const whites = instanced(whiteGeo, light, n, "order-ring");
  const accents = instanced(accentGeo, light, n, "order-under");
  const black = new THREE.Color(0, 0, 0);
  [whites, accents].forEach((m) => {
    for (let i = 0; i < n; i += 1) m.setColorAt(i, black);
  });

  /* The beam onto the chosen can: thickest where the eye looks through it. */
  const beamUniforms = { uColor: { value: new THREE.Color() } };
  const beamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
    uniforms: beamUniforms,
    vertexShader: /* glsl */ `
      varying float vFacing;
      varying float vY;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 nrm = normalize(normalMatrix * normal);
        vFacing = abs(dot(nrm, normalize(-mv.xyz)));
        vY = uv.y;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vFacing;
      varying float vY;
      void main() {
        // (No pow(): NaN on Metal at 0, and bloom spreads it frame-wide.)
        float f = clamp(vFacing, 0.0, 1.0);
        float through = f * sqrt(f);
        float fall = smoothstep(0.0, 0.25, vY) * (0.25 + 0.75 * vY);
        gl_FragColor = vec4(uColor * through * fall, 1.0);
      }
    `,
  });
  beamMat.customProgramCacheKey = () => "kova-order-beam-1";
  // Unit cone section, origin at its top.
  const beamGeo = new THREE.CylinderGeometry(0.45, 0.62, 1, 64, 1, true).translate(0, -0.5, 0);
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.renderOrder = 2;
  beam.frustumCulled = false;
  group.add(beam);

  const m = new THREE.Matrix4();
  const sc = new THREE.Vector3();
  const c = new THREE.Color();
  const white = new THREE.Color(1, 0.985, 0.975);

  return {
    group,
    meshes: [body, rims, whites, accents],
    update(frame) {
      frame.drums.forEach((d, i) => {
        sc.setScalar(d.r);
        m.compose(d.position, d.quaternion, sc);
        body.setMatrixAt(i, m);
        rims.setMatrixAt(i, m);
        whites.setMatrixAt(i, m);
        accents.setMatrixAt(i, m);
        whites.setColorAt(i, glow(c, white, RING.white.peak * d.lit));
        accents.setColorAt(i, glow(c, frame.accent, RING.accent.peak * d.lit));
      });
      [body, rims, whites, accents].forEach((mesh) => {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      });
      // The beam: from high above down onto the chosen drum's plate. On the
      // way in it comes down from the top as the can settles, then brightens.
      const at = frame.beamAt;
      const top = frame.beamTop + 5.2;
      const bottom = at.y + PLATE * frame.beamR * 0.6;
      const fall = Math.min(1, frame.beam / 0.6);
      const reach = 1 - (1 - fall) * (1 - fall) * (1 - fall);
      beam.position.set(at.x, top, at.z);
      beam.scale.set(frame.beamR / 0.62, Math.max(0.01, (top - bottom) * reach), frame.beamR / 0.62);
      beamUniforms.uColor.value
        .copy(frame.accent)
        .multiplyScalar(0.22 * (0.45 + 0.55 * frame.beam) * Math.min(1, frame.beam * 4));
      beam.visible = frame.beam > 0.01;
    },
    dispose() {
      [bodyGeo, chromeGeo, whiteGeo, accentGeo, beamGeo].forEach((g) => g.dispose());
      [lacquer, chrome, light, beamMat].forEach((mat) => mat.dispose());
      [body, rims, whites, accents].forEach((mesh) => mesh.dispose());
    },
  };
};
