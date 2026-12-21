// 📖 Docs: obsidian/frontend/can-scene.md → "Device tiers"

/**
 * What "phone" means for the can scene — the one module every budget reads.
 * Adapted from Kestrel Park's `lib/stadium/device.ts`.
 */

export type SceneTier = "desktop" | "mobile";

export interface TierBudget {
  tier: SceneTier;
  /** Renderer and composer pixel-ratio ceiling. */
  maxDpr: number;
  /** MSAA samples on the composer's render target (0 = none). */
  samples: number;
  /** Bloom runs at this fraction of the drawing buffer. */
  bloomScale: number;
  /** FXAA after the grade — the edge AA for tiers without MSAA. */
  fxaa: boolean;
  /** Radial segments of the levitation rig. */
  rigSegments: number;
  /** Width of the label prints (px). */
  labelSize: number;
  /** Desktop draws at most every ~12.5 ms; phones never gate. */
  drawGate: boolean;
  /**
   * Depth of field on the cans: `gather` = the CoC pass + the post gather
   * (dof.ts); `cheap` = a per-can mip bias and a softer rim in the can
   * shader, no extra pass.
   */
  dof: "gather" | "cheap";
  /** The planar floor reflection of the hero can and pedestal (reflect.ts). */
  reflection: boolean;
  /**
   * Motion blur on fast cans (velocity.ts + the post gather). Off on phones (owner, 2026-12-18:
   * "simplify the phone, keep the look"): the velocity pass redraws every can and the gather
   * runs in exactly the frames the hero's flavour steps already load, which were the phone's
   * last frames over 50 ms. Optimization pass 1.
   */
  motionBlur: boolean;
}

const DESKTOP: TierBudget = {
  tier: "desktop",
  maxDpr: 1.5,
  samples: 4,
  bloomScale: 0.5,
  fxaa: false,
  rigSegments: 72,
  labelSize: 2048,
  drawGate: true,
  dof: "gather",
  reflection: true,
  motionBlur: true,
};

const MOBILE: TierBudget = {
  tier: "mobile",
  // 1.5, not 2 (owner, 2026-12-18: a lighter phone tier): the hero's frames over 50 ms on a
  // phone were GPU-bound; FXAA keeps the edges. Optimization pass 1.
  maxDpr: 1.5,
  samples: 0,
  bloomScale: 0.4,
  fxaa: true,
  rigSegments: 48,
  labelSize: 1024,
  drawGate: false,
  dof: "cheap",
  reflection: false,
  motionBlur: false,
};

export const readTier = (): TierBudget => {
  if (typeof window === "undefined") return DESKTOP;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const narrow = window.innerWidth < 900;
  return coarse || narrow ? MOBILE : DESKTOP;
};
