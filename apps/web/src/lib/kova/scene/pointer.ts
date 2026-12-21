// 📖 Docs: obsidian/frontend/can-scene.md → "Pointer"

import { Spring, type SpringConfig } from "./spring";

/**
 * The pointer as the scene feels it: two springs (x, y in -1…1, +y up) that
 * chase the cursor softly, so the can, the camera and the studio light lean
 * toward it with weight and never snap.
 *
 * - **Mouse / pen:** the target is the pointer, clamped to the viewport; it
 *   drifts home to the centre when the pointer leaves the window.
 * - **Touch (coarse pointers):** there is no hover, so the target is a
 *   gentle idle drift (two slow, unrelated sines): the light still rolls
 *   across the metal and the can still breathes.
 * - **Reduced motion:** the springs snap to the centre and stay there.
 *
 * Integrated by `dt` in seconds through `Spring`, so 60 and 120 Hz feel the
 * same.
 */

/** The follow: about half a second, a hint of overshoot. */
export const POINTER_SPRING: SpringConfig = { stiffness: 34, damping: 10.5 };

export interface ScenePointer {
  /** Current smoothed position, -1…1 (+y up). */
  readonly x: number;
  readonly y: number;
  /** Smoothed speed (units/s), for anything that reacts to a flick. */
  readonly speed: number;
  /** 1 while a real cursor is over the page, 0 on touch / after it leaves. */
  readonly presence: number;
  update(dt: number, t: number): void;
  dispose(): void;
}

export const createScenePointer = (options: {
  coarse: boolean;
  motionOff: boolean;
}): ScenePointer => {
  const sx = new Spring(0, POINTER_SPRING);
  const sy = new Spring(0, POINTER_SPRING);
  const presence = new Spring(0, { stiffness: 20, damping: 9 });
  let tx = 0;
  let ty = 0;
  let inside = false;

  const onMove = (e: PointerEvent): void => {
    if (e.pointerType === "touch") return;
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    tx = Math.max(-1, Math.min(1, (e.clientX / w) * 2 - 1));
    ty = Math.max(-1, Math.min(1, -((e.clientY / h) * 2 - 1)));
    inside = true;
  };
  const onLeave = (): void => {
    inside = false;
    tx = 0;
    ty = 0;
  };
  if (!options.coarse) {
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    window.addEventListener("blur", onLeave);
  }

  return {
    get x() {
      return sx.value;
    },
    get y() {
      return sy.value;
    },
    get speed() {
      return Math.hypot(sx.velocity, sy.velocity);
    },
    get presence() {
      return presence.value;
    },
    update(dt, t) {
      if (options.motionOff) {
        sx.snap(0);
        sy.snap(0);
        presence.snap(0);
        return;
      }
      if (options.coarse) {
        // Touch: a slow idle drift instead of a cursor.
        sx.set(Math.sin(t * 0.23) * 0.5 + Math.sin(t * 0.071 + 2) * 0.15);
        sy.set(Math.sin(t * 0.17 + 1.3) * 0.28);
      } else {
        sx.set(tx);
        sy.set(ty);
      }
      presence.set(inside ? 1 : 0);
      sx.update(dt);
      sy.update(dt);
      presence.update(dt);
    },
    dispose() {
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("blur", onLeave);
    },
  };
};
