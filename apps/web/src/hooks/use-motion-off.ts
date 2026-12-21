"use client";

// 📖 Docs: obsidian/frontend/animation-system.md → "Loops and motion off"

import { useState } from "react";

import { useRobot } from "@/components/common/robot-view";

import { useMedia } from "./use-media";

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

const reducedAtStart = (): boolean =>
  typeof window !== "undefined" && window.matchMedia(REDUCED_QUERY).matches;

/**
 * True when motion is off: the visitor prefers reduced motion, or this is the
 * robot form. **Every looping spring must read it** — `loop: !motionOff` — and
 * every `while (alive) { await … }` spring loop must stop on it, because both
 * conditions switch on react-spring's global `skipAnimation`, under which a
 * loop finishes each lap instantly and starts the next in the same tick: the
 * page freezes (a hung page on load, measured on 6+ production sites; ~300 ms
 * of main thread per load at best).
 *
 * The media query is read on the first render, and watched with a plain
 * `matchMedia` subscription — **never react-spring's `useReducedMotion()`**:
 * that hook *assigns* `skipAnimation` from the OS setting on every mount, so
 * any component calling it switched the robot form's springs back on
 * (`ReducedMotion` at the root is the one writer). The flag doesn't touch the
 * DOM, so reading it during render can't mismatch.
 */
export const useMotionOff = (): boolean => {
  const [reducedFirst] = useState(reducedAtStart);
  const reduced = useMedia(REDUCED_QUERY);
  const robot = useRobot();
  return reducedFirst || reduced || robot;
};
