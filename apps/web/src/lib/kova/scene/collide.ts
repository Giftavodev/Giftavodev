// 📖 Docs: obsidian/frontend/can-scene.md → "Solid cans"

import * as THREE from "three";

/**
 * Solid bodies for the ingredient pieces: the cans, the pedestal and the
 * emitter as capped cylinders, a piece as the sphere that holds it at any
 * angle. A piece that would enter a body is put back on its surface and
 * loses the speed that carried it in (a moving body passes its own on), so
 * pieces slide round a can and are shoved aside by one, never through it.
 */
export interface Body {
  center: THREE.Vector3;
  quat: THREE.Quaternion;
  radius: number;
  half: number;
  vel: THREE.Vector3;
  /** Off: gone from the stage, nothing to hit. */
  on: boolean;
}

export const createBody = (): Body => ({
  center: new THREE.Vector3(),
  quat: new THREE.Quaternion(),
  radius: 0,
  half: 0,
  vel: new THREE.Vector3(),
  on: false,
});

/** A body faster than this has been re-placed, not moved (units/s). */
const JUMP = 14;

/** Move a body to this frame's pose; its velocity follows from the last one. */
export const placeBody = (
  b: Body,
  from: THREE.Object3D,
  size: { radius: number; from: number; to: number },
  scale: number,
  dt: number,
): void => {
  const on = from.visible && scale > 0.05;
  scratch
    .set(0, ((size.from + size.to) / 2) * scale, 0)
    .applyQuaternion(from.quaternion)
    .add(from.position);
  if (on && b.on && dt > 1e-4) {
    b.vel.subVectors(scratch, b.center).divideScalar(dt);
    if (b.vel.lengthSq() > JUMP * JUMP) b.vel.set(0, 0, 0);
  } else b.vel.set(0, 0, 0);
  b.center.copy(scratch);
  b.quat.copy(from.quaternion);
  b.radius = size.radius * scale;
  b.half = ((size.to - size.from) / 2) * scale;
  b.on = on;
};

const scratch = new THREE.Vector3();
const inv = new THREE.Quaternion();
const normal = new THREE.Vector3();

/**
 * Signed distance from a point to a body's surface (negative inside); the
 * way out, in world space, is left in `normal`.
 */
const distance = (b: Body, p: THREE.Vector3): number => {
  const l = scratch.subVectors(p, b.center).applyQuaternion(inv.copy(b.quat).invert());
  const r = Math.hypot(l.x, l.z);
  const side = r - b.radius;
  const cap = Math.abs(l.y) - b.half;
  const up = l.y < 0 ? -1 : 1;
  const ux = r > 1e-5 ? l.x / r : 0;
  const uz = r > 1e-5 ? l.z / r : 1;
  let d: number;
  if (side > 0 && cap > 0) {
    // Past the rim: away from the edge.
    d = Math.hypot(side, cap);
    normal.set((ux * side) / d, (up * cap) / d, (uz * side) / d);
  } else if (side > cap) {
    d = side;
    normal.set(ux, 0, uz);
  } else {
    d = cap;
    normal.set(0, up, 0);
  }
  normal.applyQuaternion(b.quat);
  return d;
};

/** Passes over the bodies: leaving one may enter its neighbour. */
const PASSES = 3;

/** Put a sphere outside every body; with `vel`, take away the speed into it. */
export const pushOut = (
  bodies: readonly Body[],
  pos: THREE.Vector3,
  radius: number,
  vel?: THREE.Vector3,
): void => {
  for (let k = 0; k < PASSES; k += 1) {
    let hit = false;
    for (const b of bodies) {
      if (!b.on) continue;
      const reach = b.radius + b.half + radius;
      if (pos.distanceToSquared(b.center) > reach * reach) continue;
      const depth = radius - distance(b, pos);
      if (depth <= 1e-5) continue;
      hit = true;
      pos.addScaledVector(normal, depth);
      if (vel) {
        const into = vel.dot(normal) - b.vel.dot(normal);
        if (into < 0) vel.addScaledVector(normal, -into);
      }
    }
    if (!hit) return;
  }
};

const between = new THREE.Vector3();

/**
 * Two spheres that may not come nearer than `apart`: each gives way by half.
 * With velocities, the speed that closes them is taken out, and `bounce` of it
 * given back. True when they had to move.
 */
export const partSpheres = (
  a: THREE.Vector3,
  b: THREE.Vector3,
  apart: number,
  va?: THREE.Vector3,
  vb?: THREE.Vector3,
  bounce = 0,
): boolean => {
  between.subVectors(b, a);
  const d2 = between.lengthSq();
  if (d2 >= apart * apart) return false;
  const d = Math.sqrt(d2);
  if (d > 1e-5) between.divideScalar(d);
  else between.set(0, 1, 0);
  const half = (apart - d) / 2;
  a.addScaledVector(between, -half);
  b.addScaledVector(between, half);
  if (va && vb) {
    const closing = va.dot(between) - vb.dot(between);
    if (closing > 0) {
      const j = (closing * (1 + bounce)) / 2;
      va.addScaledVector(between, -j);
      vb.addScaledVector(between, j);
    }
  }
  return true;
};

/** The smallest gap between a sphere and any body (negative: overlapping). */
export const gapTo = (
  bodies: readonly Body[],
  pos: THREE.Vector3,
  radius: number,
): number =>
  bodies.reduce((g, b) => (b.on ? Math.min(g, distance(b, pos) - radius) : g), Infinity);
