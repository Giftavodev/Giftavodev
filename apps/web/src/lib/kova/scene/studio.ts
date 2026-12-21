// 📖 Docs: obsidian/frontend/can-scene.md → "The studio"

import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

import { CAN } from "./can";
import { FLUTES } from "./lamps";

/**
 * The studio around the cans:
 * - `buildSoftbox`: a procedural product-shoot environment (graded softbox
 *   strips, an overhead scrim, a kicker, a cyclorama) baked once through
 *   PMREM — the long vertical highlights that sell the metal and the lacquer.
 * - `buildRig`: the levitation rig — a stacked pedestal with a polished,
 *   emissive top ring, and a ceiling emitter disc with a bright ring on its
 *   underside. Both rings are the bloom sources.
 * (The cyclorama, the cove strip, the flood and the contact shadows live in
 * `stage.ts`.)
 */

/** Light layout of the studio env — a product-shoot plot, by name. */
export const STUDIO = {
  /** Key: a tall strip box front-left; makes the long wall highlight. */
  key: { w: 1.5, h: 8.5, x: -4.1, y: 0.6, z: 4.0, power: 2.3 },
  /** Fill: a narrower strip front-right, a stop under the key. */
  fill: { w: 1.1, h: 8, x: 4.5, y: 0.4, z: 3.3, power: 1.25 },
  /** Two thin rims behind: the edge lines down each side of the can. */
  rimL: { w: 0.45, h: 8, x: -4.8, y: 0.6, z: -3.6, power: 1.35 },
  rimR: { w: 0.45, h: 8, x: 4.8, y: 0.6, z: -3.6, power: 1.35 },
  /** Overhead scrim: the soft sheen across the lid. */
  top: { w: 6, h: 4, x: 0, y: 5, z: 0.8, power: 1.7 },
  /** Kicker low front: lifts the chime and dome. */
  kick: { w: 4.5, h: 0.9, x: 0, y: -2.4, z: 4.4, power: 0.45 },
} as const;

/** A softbox face: a bright diffuser with a hot centre and soft, graded edges. */
const softboxMaterial = (power: number, warm: number, aspect: number) =>
  new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uColor: {
        value: new THREE.Color(1, 1 - 0.06 * warm, 1 - 0.14 * warm).multiplyScalar(
          power,
        ),
      },
      uAspect: { value: aspect },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uAspect;
      varying vec2 vUv;
      void main() {
        vec2 p = abs(vUv - 0.5) * 2.0;
        // Edge falloff in absolute units, so thin strips keep a crisp body.
        vec2 soft = vec2(0.22, 0.22 / uAspect);
        float box = (1.0 - smoothstep(1.0 - soft.x, 1.0, p.x)) * (1.0 - smoothstep(1.0 - soft.y, 1.0, p.y));
        // A diffuser is hotter in the middle and falls off toward its frame.
        float hot = 0.72 + 0.28 * (1.0 - p.x * p.x) * (1.0 - 0.5 * p.y * p.y);
        gl_FragColor = vec4(uColor * box * hot, 1.0);
      }
    `,
  });

/**
 * The studio as an environment map, built procedurally and baked once
 * through PMREM — zero bytes on the wire, where an HDRI would cost ~1 MB.
 * A product-shoot plot (`STUDIO`): a tall key strip, a fill, two rim strips,
 * an overhead scrim and a low kicker, each a diffuser with a hot centre and
 * graded edges (a hard-edged plane reads as a CG reflection; a graded one
 * reads as a softbox), inside a cyclorama that runs from a warm floor bounce
 * to a black ceiling. Every box stays under ~2.4: brighter, and the chime
 * reflections clear the bloom threshold and flare (quality bar 3).
 */
export const buildSoftbox = async (
  renderer: THREE.WebGLRenderer,
): Promise<THREE.WebGLRenderTarget> => {
  const env = new THREE.Scene();
  // The cyc: warm floor bounce → horizon → black ceiling.
  const cyc = new THREE.Mesh(
    new THREE.SphereGeometry(20, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          float y = vDir.y;
          vec3 floorCol = vec3(0.30, 0.25, 0.21);
          vec3 horizon = vec3(0.07, 0.065, 0.06);
          vec3 ceil = vec3(0.006, 0.006, 0.007);
          vec3 c = mix(floorCol, horizon, smoothstep(-0.65, -0.05, y));
          c = mix(c, ceil, smoothstep(-0.05, 0.35, y));
          gl_FragColor = vec4(c, 1.0);
        }
      `,
    }),
  );
  env.add(cyc);
  const box = (
    b: { w: number; h: number; x: number; y: number; z: number; power: number },
    warm: number,
    lookAtY?: number,
  ) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(b.w, b.h),
      softboxMaterial(b.power, warm, b.h / b.w),
    );
    m.position.set(b.x, b.y, b.z);
    m.lookAt(0, lookAtY ?? b.y, 0);
    env.add(m);
  };
  box(STUDIO.key, 0.2);
  box(STUDIO.fill, 0.5);
  box(STUDIO.rimL, 0);
  box(STUDIO.rimR, 0);
  box(STUDIO.top, 0.1, 0);
  box(STUDIO.kick, 0.8, 0);
  // Compile the plot's programs off the critical path first (parallel
  // compile, polled), against a linear float target like PMREM's own, so
  // the bake below finds them ready. Compiled inside `fromScene` they made
  // it one ~100 ms task at 4× CPU (iteration 16, `yarn qa:profile`).
  const probe = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const last = renderer.getRenderTarget();
  renderer.setRenderTarget(probe);
  const compiling = renderer.compileAsync(env, new THREE.PerspectiveCamera(90, 1, 0.1, 100));
  renderer.setRenderTarget(last);
  await compiling;
  probe.dispose();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileCubemapShader();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  const target = pmrem.fromScene(env, 0.015);
  pmrem.dispose();
  env.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });
  return target;
};

export interface Rig {
  pedestal: THREE.Group;
  emitter: THREE.Group;
  /**
   * The pedestal mirrored in the glossy floor: the same geometry flipped
   * about the floor plane, clipped to below it, fading with depth. Follows
   * the pedestal with `syncReflection`.
   */
  reflection: THREE.Group;
  syncReflection(): void;
  /** Emissive strength of both rings (0–1 of their peak). */
  setGlow(glow: number, tint: THREE.Color): void;
  /**
   * The hovering can's soft shadow on the polished top disc: its (x, z) and
   * a 0–1 strength (falls off with the gap and goes when the can leaves).
   */
  setCanShadow(x: number, z: number, strength: number): void;
  dispose(): void;
}

/** Height of the pedestal from its top face to the floor (scaled). */
export const PEDESTAL_DEPTH = 0.66 * 0.52;

/** What the ingredient pieces bump into: radius and y range (world units, from the part's own origin). */
export const RIG_BODIES = {
  top: { radius: 0.76 * 0.52, from: -0.31 * 0.52, to: -0.02 * 0.52 },
  base: { radius: 0.96 * 0.52, from: -0.66 * 0.52, to: -0.29 * 0.52 },
  /** × the emitter's own scale. */
  emitter: { radius: 0.8, from: -0.06, to: 0.2 },
} as const;

/** Lathe from a (r, y) list. */
const lathe = (pts: readonly (readonly [number, number])[], segments: number) =>
  new THREE.LatheGeometry(
    pts.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );

/** Press `FLUTES` concave channels into a drum's wall, between two heights. */
const flute = (
  geo: THREE.BufferGeometry,
  from: number,
  to: number,
  /** Only vertices at least this far out. */
  wall: number,
  depth: number,
): void => {
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i += 1) {
    const y = pos.getY(i);
    if (y < from || y > to) continue;
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < wall) continue;
    // A concave channel across 80 % of each pitch, a flat fillet between
    // (a column's fluting, not a knurled cap: the first try, 43 sine ribs
    // 0.022 deep, read as a bottle cap).
    const u = ((Math.atan2(x, z) / (Math.PI * 2)) * FLUTES + 100) % 1;
    const w = (u - 0.5) / 0.4;
    const ch = Math.abs(w) < 1 ? Math.sqrt(1 - w * w) : 0;
    const k = (r - depth * ch) / r;
    pos.setXYZ(i, x * k, y, z * k);
  }
};

/**
 * The pedestal's base (iteration 12): the same stepped lathe, its outer wall
 * fluted like a column — `FLUTES` shallow concave channels that taper out
 * before the bevels. Vertices welded across the lathe's seam so the
 * recomputed normals stay smooth all the way round. The channels sit either
 * side of the centre line, so eight of them face the eye: one per flavour,
 * each with its lamp (`lamps.ts`).
 */
const flutedBase = (segments: number): THREE.BufferGeometry => {
  const radial = segments * 3;
  const geo = lathe(
    [
      [0, -0.66],
      [0.92, -0.66],
      [0.96, -0.63],
      [0.96, -0.59],
      [0.96, -0.38],
      [0.96, -0.34],
      [0.92, -0.31],
      [0.78, -0.29],
      [0.76, -0.27],
      [0.76, -0.2],
      [0.72, -0.17],
      [0, -0.17],
    ],
    radial,
  );
  flute(geo, -0.595, -0.375, 0.95, 0.013);
  geo.deleteAttribute("normal");
  geo.deleteAttribute("uv");
  const welded = mergeVertices(geo, 1e-4);
  welded.computeVertexNormals();
  geo.dispose();
  return welded;
};

/** Where a highlight on the rig stops growing, and how far past it it may still go. */
const CALM = { from: 0.62, over: 0.3 } as const;

/**
 * Keep a polished material's highlights under the bloom's threshold. The plot's
 * rim lights on chrome are points a hundred times brighter than the rest: each
 * one flared across the frame, and they ran about with the pointer.
 */
export const calm = <M extends THREE.Material>(material: M, key: string): M => {
  const before = material.onBeforeCompile.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `{
          float hot = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
          const float FROM = ${CALM.from.toFixed(3)};
          const float OVER = ${CALM.over.toFixed(3)};
          if (hot > FROM) outgoingLight *= (FROM + OVER * (1.0 - exp((FROM - hot) / OVER))) / hot;
        }
        #include <opaque_fragment>`,
    );
  };
  material.customProgramCacheKey = () => `${key}-calm-1`;
  return material;
};

/** The emitter's drum: the base's fluting, shorter, under a rounded shoulder. */
const flutedHood = (segments: number): THREE.BufferGeometry => {
  const geo = lathe(
    [
      [0, 0.2],
      [0.6, 0.2],
      [0.66, 0.18],
      [0.69, 0.145],
      [0.755, 0.135],
      [0.79, 0.115],
      [0.8, 0.09],
      [0.8, 0.075],
      [0.8, -0.01],
      [0.8, -0.022],
      [0.796, -0.04],
    ],
    segments * 3,
  );
  flute(geo, -0.011, 0.076, 0.79, 0.011);
  geo.deleteAttribute("normal");
  geo.deleteAttribute("uv");
  const welded = mergeVertices(geo, 1e-4);
  welded.computeVertexNormals();
  geo.dispose();
  return welded;
};

/** The emitter's resting scale (the scene scales it to 0 to retract it). */
export const EMITTER_SCALE = 0.56;

export const buildRig = (segments: number, floorY: number): Rig => {
  // The pedestal sinks *into* the floor like a stage lift: everything below
  // the floor plane is clipped (a fixed plane count, so one program each).
  const floorClip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -floorY)];
  // Smoked gunmetal under a clear lacquer (iteration 12; a plain black puck
  // before): metal enough that the fluted wall catches the studio's strips
  // as a column of fine vertical highlights.
  const dark = new THREE.MeshPhysicalMaterial({
    color: 0x15161a,
    metalness: 0.88,
    roughness: 0.3,
    clearcoat: 0.7,
    clearcoatRoughness: 0.14,
    clippingPlanes: floorClip,
  });
  const polished = new THREE.MeshStandardMaterial({
    color: 0xd8d6d2,
    metalness: 1,
    roughness: 0.12,
  });
  const polishedClipped = new THREE.MeshStandardMaterial({
    color: 0xd8d6d2,
    metalness: 1,
    roughness: 0.16,
    clippingPlanes: floorClip,
  });
  // The top disc: polished, clipped, and darkened under the hovering can
  // (a contact shadow: the emitter right above is the dominant light).
  const shadowU = {
    uCanXZ: { value: new THREE.Vector2() },
    uCanShadow: { value: 0 },
  };
  const topMat = new THREE.MeshStandardMaterial({
    color: 0xd8d6d2,
    metalness: 1,
    roughness: 0.12,
    clippingPlanes: floorClip,
  });
  topMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shadowU);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vKovaWorld;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvKovaWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vKovaWorld;\nuniform vec2 uCanXZ;\nuniform float uCanShadow;",
      )
      .replace(
        "#include <opaque_fragment>",
        `outgoingLight *= 1.0 - uCanShadow * 0.82 * (1.0 - smoothstep(0.1, 0.34, distance(vKovaWorld.xz, uCanXZ)));
        #include <opaque_fragment>`,
      );
  };
  calm(topMat, "kova-pedestal-top");
  calm(dark, "kova-rig-dark");
  calm(polished, "kova-rig-chrome");
  calm(polishedClipped, "kova-rig-chrome-clipped");
  const glowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(3, 3, 3),
    toneMapped: false,
    clippingPlanes: floorClip,
  });
  // The emitter halo is a real light, not a flat white band (iteration 6):
  // a diffuser tube whose core is hottest where it faces the eye and falls
  // off toward its edges, plus a soft annulus of light round it (the glow
  // in the air and on the dish's underside). The core peaks just over the
  // bloom threshold (a slight bloom); nothing reaches the clip point.
  const haloU = {
    uColor: { value: new THREE.Color() },
  };
  const emitterGlow = new THREE.ShaderMaterial({
    uniforms: haloU,
    vertexShader: /* glsl */ `
      varying float vFacing;
      varying float vDown;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        vFacing = clamp(dot(n, normalize(-mv.xyz)), 0.0, 1.0);
        // The tube's underside (the light exits downward) is the hot side.
        vDown = clamp(-normalize(mat3(modelMatrix) * normal).y, 0.0, 1.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vFacing;
      varying float vDown;
      void main() {
        // Graded core: a narrow hot line in the tube's middle over a softer body.
        float core = vFacing * vFacing * vFacing;
        float body = 0.34 + 0.38 * vFacing + 0.3 * core * core;
        gl_FragColor = vec4(uColor * body * (0.72 + 0.28 * vDown), 1.0);
      }
    `,
  });
  emitterGlow.customProgramCacheKey = () => "kova-halo-1";
  const annulusU = { uColor: { value: new THREE.Color() } };
  const annulusMat = new THREE.ShaderMaterial({
    uniforms: annulusU,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec2 vP;
      void main() {
        float r = length(vP);
        // Falloff away from the tube on both sides: steep inward (under
        // the dish), long outward (into the air).
        float d = r - 0.62;
        float w = d < 0.0 ? 0.1 : 0.07;
        float g = exp(-(d * d) / (w * w));
        g += 0.3 * exp(-abs(d) / 0.12) * (1.0 - smoothstep(0.8, 0.92, r));
        gl_FragColor = vec4(uColor * g, 1.0);
      }
    `,
  });
  annulusMat.customProgramCacheKey = () => "kova-halo-air-2";

  // The emitter's own lacquer: it hangs over the floor, so nothing clips it.
  const darkHung = calm(
    new THREE.MeshPhysicalMaterial({
      color: 0x15161a,
      metalness: 0.88,
      roughness: 0.3,
      clearcoat: 0.7,
      clearcoatRoughness: 0.14,
      side: THREE.DoubleSide,
    }),
    "kova-hood",
  );
  const under = calm(
    new THREE.MeshStandardMaterial({
      color: 0x0b0b0d,
      metalness: 0.25,
      roughness: 0.78,
      side: THREE.DoubleSide,
    }),
    "kova-hood-under",
  );

  // Pedestal: a wide dark base, a step, a polished top disc with a glowing ring.
  const pedestal = new THREE.Group();
  const base = new THREE.Mesh(flutedBase(segments), dark);
  // A polished trim where the base steps in: the line of light that gives
  // the plinth its scale.
  const trim = new THREE.Mesh(new THREE.TorusGeometry(0.935, 0.011, 8, segments * 2), polishedClipped);
  trim.rotation.x = Math.PI / 2;
  trim.position.y = -0.305;
  const top = new THREE.Mesh(
    lathe(
      [
        [0, -0.17],
        [0.7, -0.17],
        [0.72, -0.15],
        [0.72, -0.07],
        [0.69, -0.05],
        [0.5, -0.04],
        [0.48, -0.02],
        [0, -0.02],
      ],
      segments,
    ),
    topMat,
  );
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.6, 0.012, 6, segments),
    glowMat,
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = -0.035;
  pedestal.add(base, trim, top, ring);

  // Emitter: the pedestal's twin, hung upside down. The same fluted, lacquered
  // drum with a chrome edge; its underside is a dark dish, and the light is a
  // thin ring let into it.
  const emitter = new THREE.Group();
  const dish = new THREE.Mesh(
    lathe(
      [
        [0.795, -0.04],
        [0.77, -0.062],
        [0.665, -0.062],
        [0.655, -0.04],
        [0.585, -0.04],
        [0.575, -0.062],
        [0.52, -0.06],
        [0.4, -0.03],
        [0.2, -0.008],
        [0, 0],
      ],
      segments,
    ),
    under,
  );
  const hood = new THREE.Mesh(flutedHood(segments), darkHung);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.797, 0.009, 8, segments * 2), polished);
  lip.rotation.x = Math.PI / 2;
  lip.position.y = -0.036;
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(0.62, 0.015, 8, segments * 2),
    emitterGlow,
  );
  halo.rotation.x = Math.PI / 2;
  halo.position.y = -0.05;
  const air = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.92, segments, 1), annulusMat);
  air.rotation.x = -Math.PI / 2;
  air.position.y = -0.066;
  air.renderOrder = 2;
  emitter.add(hood, dish, lip, halo, air);
  // Modelled at 1 = 100 mm like the can; the rig is about twice its width.
  pedestal.scale.setScalar(0.52);
  emitter.scale.setScalar(EMITTER_SCALE);

  // The reflection: mirrored about the floor, kept below it, fading with
  // depth like a lacquered floor's reflection does.
  const belowClip = [new THREE.Plane(new THREE.Vector3(0, -1, 0), floorY)];
  const fade = (m: THREE.Material, key: string, strength: number) => {
    m.transparent = true;
    m.depthWrite = false;
    m.clippingPlanes = belowClip;
    m.customProgramCacheKey = () => key;
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying float vKovaY;")
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvKovaY = (modelMatrix * vec4(transformed, 1.0)).y;",
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vKovaY;")
        .replace(
          "#include <opaque_fragment>",
          `diffuseColor.a = ${strength.toFixed(3)} * exp(-max(${floorY.toFixed(4)} - vKovaY, 0.0) * 6.0);
          #include <opaque_fragment>`,
        );
    };
  };
  const reflDark = new THREE.MeshStandardMaterial({
    color: 0x0c0c0e,
    metalness: 0.6,
    roughness: 0.45,
  });
  fade(reflDark, "kova-refl-dark-1", 0.3);
  const reflTop = new THREE.MeshStandardMaterial({
    color: 0xd8d6d2,
    metalness: 1,
    roughness: 0.2,
  });
  fade(reflTop, "kova-refl-top-1", 0.16);
  const reflGlow = new THREE.MeshBasicMaterial({ toneMapped: false });
  fade(reflGlow, "kova-refl-glow-1", 0.2);
  const reflection = new THREE.Group();
  reflection.add(
    new THREE.Mesh(base.geometry, reflDark),
    new THREE.Mesh(top.geometry, reflTop),
  );
  const reflRing = new THREE.Mesh(ring.geometry, reflGlow);
  reflRing.rotation.x = Math.PI / 2;
  reflRing.position.y = -0.035;
  reflection.add(reflRing);

  // Just over the bloom's threshold: a lit line, not a flare.
  const peak = 1.45;
  return {
    pedestal,
    emitter,
    reflection,
    syncReflection() {
      reflection.position.set(
        pedestal.position.x,
        2 * floorY - pedestal.position.y,
        pedestal.position.z,
      );
      reflection.scale.set(0.52, -0.52, 0.52);
      reflection.visible = pedestal.visible;
      reflGlow.color.copy(glowMat.color);
    },
    setGlow(glow, tint) {
      glowMat.color
        .copy(tint)
        .lerp(new THREE.Color(1, 1, 1), 0.65)
        .multiplyScalar(peak * glow);
      // The emitter is a white source with a breath of the stage's colour.
      haloU.uColor.value.setRGB(1, 0.97, 0.93).lerp(tint, 0.12).multiplyScalar(1.7 * glow);
      annulusU.uColor.value
        .setRGB(1, 0.95, 0.88)
        .lerp(tint, 0.72)
        .multiplyScalar(0.34 * glow);
    },
    setCanShadow(x, z, strength) {
      shadowU.uCanXZ.value.set(x, z);
      shadowU.uCanShadow.value = strength;
    },
    dispose() {
      [base, trim, top, ring, hood, dish, lip, halo, air].forEach((m) => m.geometry.dispose());
      polishedClipped.dispose();
      annulusMat.dispose();
      dark.dispose();
      polished.dispose();
      darkHung.dispose();
      under.dispose();
      topMat.dispose();
      glowMat.dispose();
      reflDark.dispose();
      reflTop.dispose();
      reflGlow.dispose();
      emitterGlow.dispose();
    },
  };
};

/** Height of the can's bottom above its centre (for pedestal placement). */
export const CAN_HALF = CAN.height / 2;
