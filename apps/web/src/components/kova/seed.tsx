"use client";

// 📖 Docs: obsidian/frontend/can-scene.md → "Iteration 15: the Seed UI"

import { animated, useSpring } from "@react-spring/web";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Inview } from "@/components/common/robot-inview";
import { useRobot } from "@/components/common/robot-view";
import { useMotionOff } from "@/hooks/use-motion-off";

/**
 * KOVA's chrome in the GetLayers "Seed" language (iteration 15, user
 * direction; values ported from the template `seed` and style `seed-style`):
 *
 * - **Glass is the only surface.** Cream keys with forest ink for
 *   actions (`PILL`); dark glass cards, tinted to the flavour (`CARD`).
 * - **Type and rules are white, straight on the scene**, no panels behind copy.
 * - **Instrument Serif 400** for labels, nav and pills (`LABEL`); Mulish for
 *   body and captions. Display type stays Inter Tight black italic.
 * - **Pills stand a little proud** of a thin side: cream, white under the pointer.
 * - **Motion:** headings blur in word by word (`WordRise` in `reveal.tsx`),
 *   rules draw out from their ends (`Rule`), pills open by clip-path
 *   (`PillOpen`).
 */

/** A Seed label: Instrument Serif at 20 px, line-height 1. */
export const LABEL = "font-label text-label leading-none font-normal";
/** The small label (dense panels): the serif at 16 px. */
export const LABEL_SM = "font-label text-label-sm leading-none font-normal";

/**
 * Seed labels are set in sentence case, not micro caps; content authored
 * lower-case for the old caps labels ("electric lime") is title-cased here.
 * (A CSS `capitalize` would cap every letter the text engine splits.)
 */
export const titleCase = (text: string): string =>
  text.replace(/(^|\s)(\p{L})/gu, (_, gap: string, ch: string) => gap + ch.toUpperCase());

/** The CSS half of a hover: colour / border only, token timing. */
const EDGE = "transition-colors duration-[var(--duration-normal)] ease-entrance";

/** The cream pill: a little proud of its side, white under the pointer; a press lets it down. */
export const PILL = `inline-flex items-center justify-center gap-2.5 whitespace-nowrap rounded-seed bg-pill text-on-glass ${LABEL} hover:bg-pill-hover focus-visible:bg-pill-hover focus-visible:outline-1 focus-visible:outline-offset-3 focus-visible:outline-rule disabled:opacity-60 shadow-pill-raised active:translate-y-0.5 active:shadow-pill-pressed transition-[background-color,box-shadow,translate] duration-[var(--duration-fast)] ease-entrance`;

/** The glass card: 24 px radius, a white-20 % edge, a 16 px frost. */
export const CARD = `rounded-card border border-glass-card-border bg-[image:var(--glass-card-fill)] backdrop-blur-glass-card hover:border-glass-card-border-hover ${EDGE}`;

/** Seed's pill opening: soft, no overshoot. */
const PILL_SPRING = { tension: 140, friction: 24 } as const;
/** Rules draw slower than copy rises — a line being drawn, not dropped. */
const RULE_SPRING = { tension: 60, friction: 22 } as const;

/**
 * A pill that opens by clip-path from its centre line out to its ends.
 * `open` drives it; leave it out and the pill opens once it scrolls into
 * view. At rest the clip is dropped, so the hover halo is not cut off.
 * Robots and reduced motion get the pill open.
 */
export const PillOpen = ({
  open,
  delay = 0,
  className = "",
  children,
}: {
  open?: boolean;
  delay?: number;
  className?: string;
  children: ReactNode;
}) => {
  const robot = useRobot();
  const motionOff = useMotionOff();
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (open !== undefined || robot) return;
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) {
        setSeen(true);
        io.disconnect();
      }
    }, { rootMargin: "0px 0px -8% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [open, robot]);
  const shown = robot || (open ?? seen);
  const [rest, setRest] = useState(shown && (robot || motionOff));
  const { k } = useSpring({
    k: shown ? 1 : 0,
    delay: shown ? delay : 0,
    immediate: robot || motionOff,
    config: PILL_SPRING,
    onStart: () => setRest(false),
    onRest: () => setRest(shown),
  });
  return (
    <animated.div
      ref={box}
      className={className}
      // A full round, not `var(--seed-pill-radius)`: react-spring resolves a
      // var() to its value on the client only, and every pill failed to hydrate.
      style={{
        clipPath:
          rest && shown
            ? "none"
            : k.to((v) => `inset(-25% ${(50 * (1 - v)).toFixed(2)}% -25% ${(50 * (1 - v)).toFixed(2)}% round 99rem)`),
      }}
    >
      {children}
    </animated.div>
  );
};

/**
 * A white hairline that draws out from its end (`from` = the edge it hangs
 * from) as it scrolls into view, once. `soft` is the quieter rule for lists
 * on the page colour; the full white is for rules on the scene.
 */
export const Rule = ({
  from = "left",
  soft = false,
  delay = 0,
  className = "",
}: {
  from?: "left" | "right";
  soft?: boolean;
  delay?: number;
  className?: string;
}) => (
  <Inview
    tag="span"
    mode="once"
    aria-hidden="true"
    from={{ scaleX: 0 }}
    to={{ scaleX: 1 }}
    config={RULE_SPRING}
    delayIn={delay}
    className={`pointer-events-none block h-px w-full ${from === "left" ? "origin-left" : "origin-right"} ${soft ? "bg-rule-soft" : "bg-rule"} ${className}`}
  />
);
