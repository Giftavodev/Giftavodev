"use client";

// 📖 Docs: obsidian/frontend/preloaders.md → "On the home page"

import { animated, useSpring } from "@react-spring/web";
import { useEffect, useRef, useState } from "react";
import { preload } from "react-dom";

import { useRobot } from "@/components/common/robot-view";
import { brand } from "@/data/kova";
import { useLoop } from "@/hooks/animation/use-render-loop";
import { useScroll } from "@/hooks/smooth-scroll/use-scroll";
import { useMotionOff } from "@/hooks/use-motion-off";
import { opening } from "@/lib/kova/opening";
import { useKova } from "@/lib/kova/store";

import { coverBox, stillPoint, useGeo } from "./loader/kit";
import type { Play } from "./loader/play";
import { grow, HOME, PACE, prepareSlice } from "./loader/slice";

/** The fruit before its drawing is here: in the served HTML, the page's first picture. */
const STILL = "/assets/loader/seal.webp";
/** The count follows the real build, at a pace it can be read at. */
const FOLLOW = { tension: 46, friction: 15, clamp: true } as const;
/** Where it aims once the scene stands: past the end, or it would creep up on a hundred. */
const PAST = 1.05;
const FADE = { tension: 60, friction: 20, clamp: true } as const;
/** Seconds after the build that the drawing may take to show all of it. */
const PATIENCE = 4;

/** The page holds still from the first paint (by CSS) until the loader has opened. */
const useHold = (held: boolean): boolean => {
  const [released, setReleased] = useState(false);
  useEffect(() => {
    if (!held) return;
    const block = (e: Event) => e.preventDefault();
    const blockKeys = (e: KeyboardEvent) => {
      if ([" ", "PageDown", "PageUp", "Home", "End", "ArrowDown", "ArrowUp"].includes(e.key))
        e.preventDefault();
    };
    window.scrollTo(0, 0);
    useScroll.getState().stop();
    window.addEventListener("wheel", block, { passive: false });
    window.addEventListener("touchmove", block, { passive: false });
    window.addEventListener("keydown", blockKeys);
    const release = () => {
      useScroll.getState().start();
      window.removeEventListener("wheel", block);
      window.removeEventListener("touchmove", block);
      window.removeEventListener("keydown", blockKeys);
    };
    const safety = setTimeout(() => {
      release();
      setReleased(true);
    }, 15000);
    return () => {
      clearTimeout(safety);
      release();
    };
  }, [held]);
  return held && !released;
};

const Loader = () => {
  const motionOff = useMotionOff();
  const geo = useGeo();
  const progress = useKova((s) => s.progress);
  const built = useKova((s) => s.built);
  const ready = useKova((s) => s.ready);
  const [play, setPlay] = useState<{ draw: Play }>();
  /** No drawing: the still, then a fade. */
  const [plain, setPlain] = useState(false);
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const clock = useRef({ last: 0, waited: 0 });
  const faded = plain || motionOff;
  const held = useHold(!ready);
  const { p } = useSpring({ p: built ? PAST : progress, config: FOLLOW });

  preload(STILL, { as: "image", fetchPriority: "high" });

  useEffect(() => {
    let left = false;
    opening.set(0);
    prepareSlice(true).then(
      (draw) => {
        if (!left) setPlay({ draw });
      },
      () => {
        if (!left) setPlain(true);
      },
    );
    return () => {
      left = true;
    };
  }, []);

  const opens = open || (faded && built);
  useEffect(() => {
    if (!opens) return;
    const letGo = (): void => {
      if (useKova.getState().ready) return;
      // Lab mark (the hand-off timing probe reads it): the hero comes in now.
      performance.mark("kova:ready");
      useKova.getState().setReady(true);
    };
    void opening.start({
      to: 1,
      config: faded ? FADE : { ...PACE, clamp: true },
      onChange: () => {
        if (faded || opening.get() > HOME) letGo();
      },
      onRest: ({ finished }) => {
        if (!finished) return;
        letGo();
        setGone(true);
      },
    });
    return () => {
      opening.stop();
    };
  }, [opens, faded]);

  useLoop(
    (now) => {
      const el = canvas.current;
      const ctx = el?.getContext("2d");
      if (!el || !ctx || !play || faded) return;
      const c = clock.current;
      // The drawing steps at most 50 ms a frame; the wait after the build counts real seconds (giftavo 2026-12-21:
      // counted in capped frame steps, a scene drawing one frame a second held the loader ~80 s, not PATIENCE s).
      const elapsed = (now - (c.last || now)) / 1000;
      const dt = Math.min(0.05, elapsed);
      c.last = now;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.imageSmoothingQuality = "high";
      ctx.clearRect(0, 0, w, h);
      const go = opening.get();
      const s = grow(go);
      const top = stillPoint(geo, w, h, grow(0)) * (1 - s);
      ctx.save();
      const said = play.draw({
        ctx,
        w,
        h,
        geo,
        ...coverBox(geo, w, h),
        view: { top, bottom: top + h * s, left: (w - w * s) / 2, right: (w + w * s) / 2 },
        p: Math.min(1, p.get()),
        go,
        time: now / 1000,
        dt,
      });
      ctx.restore();
      if (built) c.waited += elapsed;
      if (!open && built && (said || c.waited > PATIENCE)) setOpen(true);
    },
    { framerate: 0 },
  );

  if (gone) return null;
  const pct = Math.round((built ? 1 : progress) * 100);

  return (
    <animated.section
      aria-label={`Loading ${brand.name}`}
      data-kova-loader=""
      inert={ready}
      data-scroll-lock={held ? "" : undefined}
      style={{ opacity: faded ? opening.to((v) => 1 - v) : 1 }}
      className={`fixed inset-x-0 top-0 z-40 h-lvh overflow-hidden ${ready ? "pointer-events-none" : ""}`}
    >
      <div
        role="progressbar"
        aria-label={`Loading ${brand.name}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="absolute inset-0"
      >
        {/* Out of the way before the drawing opens on the scene behind. */}
        {(!open || faded) && (
          <div aria-hidden="true" className="absolute inset-0 grid place-items-center bg-loader-field">
            {/* eslint-disable-next-line @next/next/no-img-element -- one pre-sized still, preloaded above */}
            <img
              src={STILL}
              alt=""
              width={900}
              height={900}
              fetchPriority="high"
              decoding="async"
              className="size-[min(46vw,46lvh)]"
            />
          </div>
        )}
        {/* A pixel over the edges, or a hairline of the page shows beside it. */}
        <div className="absolute -inset-px">
          <canvas ref={canvas} aria-hidden="true" className="size-full" />
        </div>
      </div>
    </animated.section>
  );
};

/**
 * The yuzu of the first can's label fills up with the real build of the scene;
 * at a hundred its middle opens on the live hero, which grows to its size as
 * the lens goes in. Robots get no loader; with less motion asked for, the fruit
 * stands still and fades.
 */
export const KovaLoader = () => {
  const robot = useRobot();
  const round = useKova((s) => s.round);
  return robot ? null : <Loader key={round} />;
};
