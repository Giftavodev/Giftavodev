import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { SceneTier } from "@/lib/kova/device";
import { PRINT } from "./label";
import { WARP_GLSL, type WarpUniforms } from "./warp";
export { CAN } from "./can-size";

// The native hero, lens, velocity and reflection passes share one merged mesh.
// UVs 0..1 wrap four panels. The atlas seam sits at the middle of the back.
export const loadCanGeometry = async (tier: SceneTier) => {
  const all: THREE.BufferGeometry[] = [];
  const V = THREE.Vector3;
  const quality = tier === "desktop" ? 2 : 1;
  function finish(g: THREE.BufferGeometry, surface = 0) {
    if (g.index) g = g.toNonIndexed();
    const p = g.getAttribute("position"),
      n = g.getAttribute("normal");
    const tex = [],
      tan = [];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i),
        a = n.getX(i),
        b = n.getY(i),
        c = n.getZ(i);
      const t = new V(a, b, c)
        .cross(Math.abs(b) > 0.9 ? new V(0, 0, 1) : new V(0, -1, 0))
        .normalize();
      tan.push(t.x, t.y, t.z, 1);
      let u = 0.5 + (x / 0.69) * 0.25;
      if (Math.abs(a) > Math.abs(c))
        u = a > 0 ? 0.75 - (z / 0.54) * 0.25 : 0.25 + (z / 0.54) * 0.25;
      else if (c < 0) u = (-x / 0.69) * 0.25;
      if (Math.abs(b) > 0.75) u = 0.25 + x * 0.25;
      tex.push(
        surface ? 0.5 : u,
        surface || THREE.MathUtils.clamp((0.368 - y) / 1.025, 0.005, 0.995),
      );
    }
    g.setAttribute("uv", new THREE.Float32BufferAttribute(tex, 2));
    g.setAttribute("tangent", new THREE.Float32BufferAttribute(tan, 4));
    g.clearGroups();
    all.push(g);
  }
  function box(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    bevel: number,
    part = 0,
  ) {
    finish(
      new RoundedBoxGeometry(w, h, d, quality, bevel).translate(x, y, z),
      part,
    );
  }
  box(0.686, 0.856, 0.53, 0, -0.229, 0, 0.016);
  box(0.711, 0.184, 0.551, 0, 0.275, 0, 0.012);
  box(0.714, 0.012, 0.553, 0, 0.201, 0, 0.004, 2);
  box(0.689, 0.009, 0.533, 0, -0.626, 0, 0.003, 2);
  box(0.682, 0.014, 0.522, 0, 0.18, 0, 0.005, 3);
  // The centre ribbon wraps the sides and the underside, leaving the print visible.
  box(0.694, 0.853, 0.103, 0, -0.228, 0, 0.009, 2);
  box(0.72, 0.19, 0.108, 0, 0.277, 0, 0.01, 2);
  box(0.102, 0.013, 0.555, 0, 0.372, 0, 0.005, 2);
  box(0.711, 0.017, 0.104, 0, 0.373, 0, 0.006, 2);
  // A hollow folded loop is a swept strip with a slightly cambered cross section.
  function silk(
    curve: THREE.CatmullRomCurve3,
    width: number,
    side: number,
    tail = false,
  ) {
    const verts: number[] = [],
      idx: number[] = [],
      u = quality * 18 + 12,
      v = 8;
    for (let i = 0; i <= u; i++) {
      const k = i / u,
        center = curve.getPointAt(k),
        dir = curve.getTangentAt(k);
      const across = (tail ? new V(0, 0, 1) : new V(0, -0.24, 1))
        .cross(dir)
        .normalize()
        .cross(dir)
        .normalize();
      across.applyAxisAngle(
        dir,
        side * (tail ? 0.32 - k * 0.38 : 0.48 * Math.sin(k * Math.PI * 2)),
      );
      const up = dir.clone().cross(across).normalize();
      for (let j = 0; j <= v; j++) {
        const r = (2 * j) / v - 1;
        const a = center
          .clone()
          .addScaledVector(
            across,
            r * width * (0.71 + 0.32 * Math.sin(k * Math.PI)),
          )
          .addScaledVector(up, 0.009 * (1 - r * r) + 0.003 * Math.cos(r * 6));
        if (tail && i === u) a.y += 0.055 * (1 - Math.abs(r));
        verts.push(a.x, a.y, a.z);
        if (j && i) {
          const q = i * (v + 1) + j;
          idx.push(q - v - 2, q - 1, q, q - v - 2, q, q - v - 1);
        }
      }
    }
    const strip = new THREE.BufferGeometry();
    strip.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    strip.setIndex(idx);
    strip.computeVertexNormals();
    finish(strip, 2);
  }
  for (const side of [-1, 1]) {
    const arc = (points: number[][]) =>
      new THREE.CatmullRomCurve3(
        points.map(([x, y, z]) => new V(x * side, y, z)),
      );
    silk(
      arc([
        [0.006, 0.419, 0],
        [0.176, 0.595, -0.009],
        [0.298, 0.576, -0.026],
        [0.329, 0.499, -0.027],
        [0.268, 0.433, 0],
        [0.106, 0.412, 0.023],
        [0.009, 0.431, 0],
      ]),
      0.096,
      side,
    );
    silk(
      arc([
        [0.02, 0.42, 0],
        [0.18, 0.395, 0.048],
        [0.332, 0.401, 0.07],
        [0.39, 0.36, 0.064],
        [0.4, 0.249, 0.088],
        [0.431, 0.107 + 0.045 * side, 0.12],
      ]),
      0.071,
      side,
      true,
    );
    silk(
      arc([
        [0.02, 0.414, 0.01],
        [0.114, 0.489, 0.096],
        [0.195, 0.456, 0.121],
        [0.157, 0.409, 0.116],
        [0.022, 0.414, 0.025],
      ]),
      0.046,
      side,
    );
  }
  box(0.141, 0.13, 0.193, 0, 0.447, 0.033, 0.058, 2);
  for (const x of [-0.054, 0.054])
    box(0.009, 0.126, 0.193, x, 0.448, 0.033, 0.004, 2);
  const merged = mergeGeometries(all, false)!;
  all.forEach((g) => g.dispose());
  merged.computeBoundingSphere();
  return merged;
};

/** The tour's light on a feature block: half its size, and its soft edges (mm on the print). */
const SPOT = { x: 16, y: 5.5, softX: 32, softY: 13 } as const;

/** Per-can uniforms the scene animates. */
export type CanUniforms = WarpUniforms & {
  uLit: { value: number };
  uRim: { value: THREE.Color };
  /** The label's flat field colour (linear): field = gloss lacquer, shapes = matte ink. */
  uField: { value: THREE.Color };
  /** The tour's dusk (0 … 1): the can in the dark but for one light on its back plate. */
  uDusk: { value: number };
  /** That light: the height it is on (0 the foot, 1 the lid seam), and how far it is open (0 … 1). */
  uAim: { value: number };
  uOpen: { value: number };
  /**
   * The light sweep: a bright bar of reflected light that travels across
   * the can (object space, bottom-left → top-right at +1) as it lands.
   * `uSweep` is the bar's position (-1.1…1.1), `uSweepAmt` its strength.
   */
  uSweep: { value: number };
  uSweepAmt: { value: number };
  /**
   * The phone tier's cheap depth of field: a mip bias on the print (and a
   * softer, wider rim) for cans away from the focus plane. 0 = sharp. The
   * desktop tier blurs in the post pass instead and leaves this at 0.
   */
  uDefocus: { value: number };
  /**
   * Aerial perspective: the far cans of the ring sink toward the stage's
   * air colour (`uHaze`) by `uHazeAmt`, so an unlit silhouette half hidden
   * behind its neighbour reads as a can in the distance, never as a black
   * hole cut out of the backdrop.
   */
  uHaze: { value: THREE.Color };
  uHazeAmt: { value: number };
};

/** Finish of each surface — the numbers the product shots are tuned on. */
export const FINISH = {
  /** Bare aluminium: the dome. */
  bare: { roughness: 0.28, metalness: 1, anisotropy: 0.45 },
  /** Black metal: the lid and the tab. */
  lid: { roughness: 0.26, shade: 0.02 },
  /** The flat colour field: metallic lacquer under a hard clear coat. */
  lacquer: {
    roughness: 0.52,
    metalness: 0.16,
    clearcoat: 0.3,
    coatRoughness: 0.3,
  },
  /** The cut-paper shapes: matte ink, a satin coat. */
  matte: {
    roughness: 0.56,
    metalness: 0.12,
    clearcoat: 0.35,
    coatRoughness: 0.22,
  },
} as const;

/**
 * Aluminium + lacquer + ink, from one `MeshPhysicalMaterial`:
 * - bare metal on the dome and black metal on the lid (v outside 0–1):
 *   metalness 1, **anisotropic** across the circumferential grooves (rotated
 *   onto the meridian): radial streaks on the spun lid and dome;
 * - the print: the flat colour field is a metallic lacquer under a hard
 *   clear coat, the label's shapes print as matte ink under a satin coat
 *   (split by distance from `uField`).
 * Then two scene controls, after lighting:
 * - `uLit` 0 → a dark silhouette with a thin colour rim (inactive cans);
 * - `uDusk`, `uAim`, `uOpen` → the tour: a light on one block of the back
 *   plate, the rest of the can in the dark. The print itself never changes.
 */
export const buildCanMaterial = (
  label: THREE.Texture,
  color: string,
  field: THREE.Color,
): { material: THREE.MeshPhysicalMaterial; uniforms: CanUniforms } => {
  const rim = new THREE.Color(color);
  const uniforms: CanUniforms = {
    uLit: { value: 0 },
    uRim: { value: rim },
    uField: { value: field.clone() },
    uDusk: { value: 0 },
    uAim: { value: 0.5 },
    uOpen: { value: 0 },
    uSweep: { value: -2 },
    uSweepAmt: { value: 0 },
    uDefocus: { value: 0 },
    uHaze: { value: new THREE.Color() },
    uHazeAmt: { value: 0 },
    uWarp: { value: new THREE.Vector3() },
    uTwist: { value: 0 },
  };
  const material = new THREE.MeshPhysicalMaterial({
    map: label,
    side: THREE.DoubleSide,
    color: 0xffffff,
    metalness: 1,
    roughness: FINISH.bare.roughness,
    clearcoat: 1,
    clearcoatRoughness: FINISH.lacquer.coatRoughness,
    anisotropy: FINISH.bare.anisotropy,
    // Stretch along the meridian (the bitangent of the circumferential
    // tangents): radial streaks on the spun lid and dome, long vertical
    // streaks on the neck and chime — how drawn-and-spun aluminium reads.
    anisotropyRotation: Math.PI / 2,
    envMapIntensity: 1,
  });
  const f = (n: number) => n.toFixed(3);
  material.customProgramCacheKey = () => "kova-can-26";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec3 vKovaObj;\n${WARP_GLSL}`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        /* glsl */ `#include <beginnormal_vertex>
        objectNormal = kovaWarpNormal(objectNormal, position.y);
        #ifdef USE_TANGENT
          objectTangent = kovaWring(objectTangent, position.y);
        #endif`,
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvKovaObj = position;\ntransformed = kovaWarp(transformed);",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        varying vec3 vKovaObj;
        uniform float uSweep;
        uniform float uSweepAmt;
        uniform float uDefocus;
        uniform vec3 uHaze;
        uniform float uHazeAmt;
        uniform float uLit;
        uniform vec3 uRim;
        uniform vec3 uField;
        uniform float uDusk;
        uniform float uAim;
        const vec4 SPOT = vec4(${f(SPOT.x)}, ${f(SPOT.y)}, ${f(SPOT.softX)}, ${f(SPOT.softY)});
        uniform float uOpen;`,
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        // v runs down the can: 0–1 the print, 2 the dome, 3 the lid.
        float inLabel = step(vMapUv.y, 1.5);
        float inLid = step(2.5, vMapUv.y);
        vec3 labelCol = texture2D(map, vMapUv, uDefocus).rgb;
        // Field (gloss lacquer) vs the art's shapes (matte ink).
        float shape = smoothstep(0.035, 0.12, distance(labelCol, uField));
        vec3 metalCol = mix(vec3(1.0, 0.55, 0.17), vec3(${f(FINISH.lid.shade)}), inLid);
        diffuseColor.rgb = mix(metalCol, labelCol, inLabel);
        `,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `
        float printRough = mix(${f(FINISH.lacquer.roughness)}, ${f(FINISH.matte.roughness)}, shape);
        float metalRough = mix(${f(FINISH.bare.roughness)}, ${f(FINISH.lid.roughness)}, inLid);
        float roughnessFactor = mix(metalRough, printRough, inLabel);`,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        /* glsl */ `
        float printMetal = mix(${f(FINISH.lacquer.metalness)}, ${f(FINISH.matte.metalness)}, shape);
        float metalnessFactor = mix(0.68, printMetal, inLabel);`,
      )
      .replace(
        "#include <lights_physical_fragment>",
        /* glsl */ `#include <lights_physical_fragment>
        {
          // Brushing only on the bare metal; the print is isotropic.
          material.anisotropy *= 1.0 - inLabel;
          material.alphaT = mix(pow2(material.roughness), 1.0, pow2(material.anisotropy));
          float coat = mix(${f(FINISH.lacquer.clearcoat)}, ${f(FINISH.matte.clearcoat)}, shape);
          material.clearcoat = mix(0.0, coat, inLabel);
          material.clearcoatRoughness = max(mix(${f(FINISH.lacquer.coatRoughness)}, ${f(FINISH.matte.coatRoughness)}, shape), 0.045) + geometryRoughness;
        }`,
      )
      .replace(
        "#include <lights_fragment_end>",
        /* glsl */ `#include <lights_fragment_end>
        {
          // The punctual plot (key, rims, kicker, the rig's lights) is a
          // point-like source: on polished metal and the hard clear coat its
          // specular peak runs far past the bloom threshold and flares.
          // Soft-cap it (a knee, no plateau): the lights give form and a
          // glint; the softbox environment carries the big reflections.
          vec3 ds = reflectedLight.directSpecular;
          reflectedLight.directSpecular = 0.32 * (1.0 - exp(-ds / 0.32));
          #ifdef USE_CLEARCOAT
            clearcoatSpecularDirect = 0.22 * (1.0 - exp(-clearcoatSpecularDirect / 0.22));
          #endif
        }`,
      )
      .replace(
        "#include <opaque_fragment>",
        /* glsl */ `
        {
          float fres = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
          // The light sweep: a soft bar of reflected light crossing the can.
          // Reflected, so it is strong on the lacquer and bare metal and
          // weak on the matte ink (roughness), and tinted by metal.
          if (uSweepAmt > 0.001) {
            float sw = vKovaObj.y * 0.8 + vKovaObj.x * 1.1;
            float d0 = (sw - uSweep) / 0.085;
            float d1 = (sw - uSweep + 0.2) / 0.05;
            float bar = exp(-d0 * d0) + 0.35 * exp(-d1 * d1);
            float sm = 1.0 - clamp(roughnessFactor, 0.0, 1.0);
            float gloss = mix(0.12, 1.0, sm * sm);
            vec3 tint = mix(vec3(1.0, 0.98, 0.95), diffuseColor.rgb * 1.6 + 0.2, metalnessFactor * 0.45);
            outgoingLight += tint * bar * gloss * uSweepAmt * (0.55 + 0.6 * fres);
          }
          // The dusk: one soft light on a block of the back plate (millimetres on
          // the print), a neutral shade on every side of it.
          vec2 at = vec2((fract(vMapUv.x + 0.5) - 0.5) * ${f(PRINT.width)}, (1.0 - vMapUv.y - uAim) * ${f(PRINT.height)});
          float off = length(max(abs(at) - SPOT.xy * uOpen, 0.0) / SPOT.zw);
          float inLight = (1.0 - smoothstep(0.0, 1.0, off)) * uOpen * inLabel;
          outgoingLight *= mix(1.0, mix(0.15, 1.2, inLight * sqrt(inLight)), uDusk);
          // A defocused rim spreads wider and dimmer. (exp/log, not pow():
          // fres reaches 0 facing the camera.)
          float rimExp = 3.5 - 1.6 * clamp(uDefocus * 0.25, 0.0, 1.0);
          float rimPow = exp(log(max(fres, 1e-4)) * rimExp);
          // A rim is a light behind the can, not a neon outline (iteration
          // 6): it rides the edges that face the stage's back light (up and
          // a little to the right) and fades on the far side; its colour is
          // the scene's light (set per frame), only tinted by the can's own.
          vec3 nv = normalize(normal);
          float side = smoothstep(-0.55, 0.85, dot(nv, vec3(0.38, 0.92, 0.0)));
          vec3 rimCol = uRim * rimPow * (0.18 + 0.82 * side) * mix(1.0, 0.7, clamp(uDefocus * 0.25, 0.0, 1.0));
          // Iteration 8: 0.045 → 0.1 of the lit can. At 4.5 % the
          // neighbours read as black cylinders (label and colour gone); at
          // 10 % the line-up reads in low key, still well behind the hero.
          vec3 dim = outgoingLight * 0.1 + rimCol;
          // In the dusk the glow behind the can draws a hairline round it.
          outgoingLight += rimCol * fres * fres * 0.9 * uDusk;
          outgoingLight = mix(dim, outgoingLight, uLit);
          outgoingLight = mix(outgoingLight, uHaze, uHazeAmt);
        }
        #include <opaque_fragment>`,
      );
  };
  return { material, uniforms };
};
