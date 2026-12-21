// 📖 Docs: obsidian/frontend/can-scene.md → "The warp"

import * as THREE from "three";

import { CAN } from "./can-size";
import { Spring } from "./spring";

/**
 * The cans warp as they travel: a can in motion stretches along its way, its
 * middle runs ahead of its ends (it bows), and it wrings round its own axis.
 * Each amount follows the can's speed on a loose spring, so a can that lands
 * wobbles once and stands straight. At rest all of it is exactly zero.
 *
 * The same GLSL runs in every pass that draws the cans (the material, the
 * velocity pass, the CoC pass), so their silhouettes always agree.
 */
export interface WarpUniforms {
  /** The bow (object space, world units at the can's middle). */
  uWarp: { value: THREE.Vector3 };
  /** The wring: how far the rims turn against each other, each way (rad). */
  uTwist: { value: number };
}

export const WARP = {
  /** Bow per unit of speed (s), and its limit (the can is 0.52 wide). */
  bow: 0.05,
  bowMax: 0.3,
  /** Wring per unit of sideways speed (rad·s), and its limit. */
  twist: 0.16,
  twistMax: 0.85,
  /** Loose on purpose (ζ ≈ 0.4): one visible wobble on landing. */
  spring: { stiffness: 300, damping: 14 },
} as const;

const H = (CAN.height / 2).toFixed(4);

export const WARP_GLSL = /* glsl */ `
  uniform vec3 uWarp;
  uniform float uTwist;
  vec3 kovaWring(vec3 v, float y) {
    float a = uTwist * y / ${H};
    float c = cos(a);
    float s = sin(a);
    return vec3(c * v.x + s * v.z, v.y, c * v.z - s * v.x);
  }
  vec3 kovaWarp(vec3 p) {
    float y = p.y / ${H};
    vec3 q = kovaWring(p, p.y);
    float l = length(uWarp);
    if (l > 1e-4) {
      vec3 d = uWarp / l;
      float along = dot(q, d);
      // Longer along the motion, slimmer across it.
      q = mix(q, d * along, l * 0.45) + d * along * l * 0.9;
    }
    // The middle leads, the rims trail.
    return q + uWarp * (0.4 - y * y);
  }
  vec3 kovaWarpNormal(vec3 n, float py) {
    vec3 m = kovaWring(n, py);
    m.y += 2.0 * py / (${H} * ${H}) * dot(uWarp, m);
    return normalize(m);
  }
`;

/** One can's warp, driven by its velocity. */
export class CanWarp {
  private readonly x = new Spring(0, WARP.spring);
  private readonly y = new Spring(0, WARP.spring);
  private readonly z = new Spring(0, WARP.spring);
  private readonly turn = new Spring(0, WARP.spring);
  private readonly want = new THREE.Vector3();
  private readonly inv = new THREE.Quaternion();

  constructor(private readonly uniforms: WarpUniforms) {}

  /** How far the can reaches past its own shape (for the collisions). */
  get reach(): number {
    return this.uniforms.uWarp.value.length() * 0.6;
  }

  update(vx: number, vy: number, vz: number, quat: THREE.Quaternion, dt: number): void {
    this.want.set(vx, vy, vz).multiplyScalar(WARP.bow).clampLength(0, WARP.bowMax);
    this.x.set(this.want.x);
    this.y.set(this.want.y);
    this.z.set(this.want.z);
    this.turn.set(
      THREE.MathUtils.clamp(vx * WARP.twist, -WARP.twistMax, WARP.twistMax),
    );
    this.uniforms.uWarp.value
      .set(this.x.update(dt), this.y.update(dt), this.z.update(dt))
      .applyQuaternion(this.inv.copy(quat).invert());
    this.uniforms.uTwist.value = this.turn.update(dt);
  }

  reset(): void {
    [this.x, this.y, this.z, this.turn].forEach((s) => s.snap(0));
    this.uniforms.uWarp.value.set(0, 0, 0);
    this.uniforms.uTwist.value = 0;
  }
}
