"use client";

// 📖 Docs: obsidian/frontend/can-scene.md → "Scroll sections"

import { animated, useSpring } from "@react-spring/web";


import { useRobot } from "@/components/common/robot-view";
import { copy, ZERO_INDEX } from "@/data/kova";
import { useKova } from "@/lib/kova/store";

import { flavourVar, useZeroUi } from "./hero-overlay";
import { LineRise } from "./reveal";

/**
 * Zero: the scene owns this screen (`zero-set.ts`: the lettering, the can, the
 * smoke before them, the leaves). The DOM carries the heading for everyone who
 * does not see it, and two lines at the foot.
 */
export const ZeroSection = () => {
  const robot = useRobot();
  const flat = useKova((s) => s.flat) || robot;
  const shown = useZeroUi();
  const { out } = useSpring({
    out: shown || robot ? 0 : 1,
    config: { tension: 200, friction: 26 },
  });
  return (
    <section
      id="zero"
      data-section="zero"
      aria-labelledby="zero-title"
      className="pointer-events-none relative h-[160vh]"
      style={flavourVar(ZERO_INDEX)}
    >
      <div
        data-hero-ui=""
        className="sticky top-0 flex h-lvh flex-col items-center justify-end px-6 pb-11 text-hero-ink stack:pb-[max(var(--spacing)*8,env(safe-area-inset-bottom))]"
      >
        <h2
          id="zero-title"
          className={
            flat
              ? "my-auto -skew-x-12 text-center font-mega text-hero-name leading-display uppercase"
              : "sr-only"
          }
        >
          {copy.zeroGiant.join(" ")}
        </h2>
        <animated.div style={{ opacity: out.to((v) => 1 - v) }} className="w-90 max-w-full">
          <LineRise
            tag="p"
            lazy
            delay={420}
            className="justify-center text-center font-hero-text text-hero-body leading-hero stack:text-hero-line"
          >
            {copy.zeroBody}
          </LineRise>
        </animated.div>
      </div>
    </section>
  );
};

