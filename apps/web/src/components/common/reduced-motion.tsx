"use client";

// 📖 Docs: obsidian/frontend/components/common.md

import { Globals } from "@react-spring/web";
import { useLayoutEffect } from "react";

import { isRobotView } from "./robot-view";

/**
 * Honours the OS "reduce motion" accessibility setting.
 *
 * Watches the `prefers-reduced-motion` media query and toggles react-spring's
 * global `skipAnimation`, so every spring — and `spring-text-engine`, which
 * runs on react-spring — jumps straight to its end state instead of
 * animating. Renders nothing; mount once at the app root.
 *
 * **The only writer of `skipAnimation` besides `<RobotView>`.** It never turns
 * animation back on in the robot form. react-spring's own `useReducedMotion()`
 * assigns `skipAnimation` from the OS setting on every mount — called from a
 * component deeper in the tree it switched the robot form's springs back on
 * (found in COATCHECK: elements slid into place under the crawler's eyes and
 * axe failed them mid-slide).
 */
export const ReducedMotion = (): null => {
  useLayoutEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => Globals.assign({ skipAnimation: query.matches || isRobotView() || window.__robotView === true });
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);
  return null;
};
