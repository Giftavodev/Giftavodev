"use client";

// 📖 Docs: obsidian/frontend/can-scene.md

import { FLAVOURS } from "@/data/kova";
import { animated } from "@react-spring/web";
import { useEffect, useRef } from "react";

import { useRobot } from "@/components/common/robot-view";
import { SceneViewport } from "@/components/common/scene-viewport";
import { useMotionOff } from "@/hooks/use-motion-off";
import { opening } from "@/lib/kova/opening";
import { useKova } from "@/lib/kova/store";
import { keepSceneAlive, watchContext } from "@/lib/scene/webgl-context";

import { stillPoint, useGeo } from "./loader/kit";
import { grow } from "./loader/slice";

/**
 * giftavo 2026-12-21 (giftavo.org sat on the home loader): a browser that can only draw WebGL in software (no GPU,
 * GPU blocked, acceleration off) drew the scene at ~0.3 frames a second, so the page looked frozen. Such a browser,
 * and one that draws under SLOW_FPS once built, gets the still (the same `flat` state as no WebGL).
 */
const SLOW_FPS = 5;
// The probe canvases are left to the garbage collector: releasing them (WEBGL_lose_context) makes Firefox log
// "WebGL context was lost" in the console.
const softwareOnly = (): boolean => {
  if (document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true })) return false;
  return !!document.createElement("canvas").getContext("webgl2"); // no WebGL2 at all: the scene's own path decides
};
/** Frames the page draws per second over `ms`. */
const measureFps = (ms: number): Promise<number> =>
  new Promise((resolve) => {
    let frames = 0;
    const start = performance.now();
    const tick = (now: number) => {
      if (now - start >= ms) return resolve((frames * 1000) / (now - start));
      frames += 1;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

/**
 * The live can scene behind the whole page: three.js is loaded with
 * `import()`, so its chunk never reaches the robot form, and the scene is
 * kept alive through context loss (`keepSceneAlive` + `watchContext`).
 * Robots get the static studio still (`<StageStill>`) instead.
 */
export const KovaStage = () => {
  const robot = useRobot();
  const hostRef = useRef<HTMLDivElement>(null);
  const motionOff = useMotionOff();
  const built = useKova((s) => s.built);
  const geo = useGeo();

  useEffect(() => {
    const host = hostRef.current;
    if (!host || robot) return;
    let left = false;
    const goFlat = () => {
      stop();
      useKova.getState().setFlat();
      useKova.getState().setBuilt();
    };
    const stop = keepSceneAlive({
      container: host,
      build: async ({ settled, onContextChange }) => {
        if (softwareOnly()) throw new Error("WebGL in software only: the still");
        const { setProgress } = useKova.getState();
        setProgress(0.08);
        const { createKovaScene } =
          await import("@/lib/kova/scene/create-scene");
        setProgress(0.16);
        const scene = await createKovaScene(host, {
          motionOff,
          settled,
          onProgress: settled ? undefined : setProgress,
        });
        const unwatch = watchContext(scene.canvas, onContextChange);
        performance.mark("kova:built");
        useKova.getState().setBuilt();
        if (!settled) {
          void new Promise((r) => setTimeout(r, 1000))
            .then(() => (left || document.hidden ? Infinity : measureFps(3000)))
            .then((fps) => {
              if (!left && fps < SLOW_FPS) goFlat();
            });
        }
        return {
          isBroken: scene.isBroken,
          frames: scene.frames,
          dispose: () => {
            unwatch();
            scene.dispose();
          },
        };
      },
      // No WebGL: the still stays; the loader opens on it so the page is usable.
      onFail: () => {
        useKova.getState().setFlat();
        useKova.getState().setBuilt();
      },
    });
    return () => {
      left = true;
      stop();
      useKova.getState().leave();
    };
  }, [motionOff, robot]);

  return (
    <SceneViewport className="z-0">
      <StageStill />
      {!robot && (
        // Presentational (iteration 15): a labelled <figure> outside every
        // landmark failed axe's "region" rule. The scene illustrates what
        // the DOM already says (each flavour's name, copy and controls are
        // real text and buttons in <main>), so it is hidden from the
        // accessibility tree; the pointer still reaches the canvas.
        // It stands full and lit under the loader, and grows with its opening.
        <animated.div
          aria-hidden="true"
          style={{
            opacity: built ? 1 : 0,
            transform:
              built && !motionOff
                ? opening.to((v) => {
                    if (v >= 1) return "none";
                    const { innerWidth: w, innerHeight: h } = window;
                    const s = grow(v);
                    const still = (stillPoint(geo, w, h, grow(0)) / h) * (1 - s) * 100;
                    return `translate3d(0, ${still}%, 0) scale(${s})`;
                  })
                : "none",
          }}
          className="absolute inset-0 origin-top"
        >
          <div ref={hostRef} className="size-full" />
        </animated.div>
      )}
    </SceneViewport>
  );
};

/** The studio as plain CSS: what robots and no-WebGL visitors see. */
const StageStill = () => {
  const active=useKova(s=>s.active);
  const flat=useKova(s=>s.flat);
  const robot=useRobot();
  return <div aria-hidden="true" className="gf-still" style={{backgroundImage:(flat||robot)?"linear-gradient(#17110ec9,#17110ec9),url(/desk.webp)":"none"}}>
   {(flat||robot)&&<img src={"/assets/gifts/"+FLAVOURS[active].id+".webp"} alt="" />}
  </div>;
}
