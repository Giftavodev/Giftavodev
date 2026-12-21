"use client";

// 📖 Docs: obsidian/frontend/can-scene.md → "The hero's UI"

import { animated, useSpring, useTransition } from "@react-spring/web";
import { useSyncExternalStore } from "react";

import { RobotText } from "@/components/common/robot-text";
import { useRobot } from "@/components/common/robot-view";
import { FLAVOURS } from "@/data/kova";
import { readTier } from "@/lib/kova/device";

import { useLayers } from "./hero-kit";

const TICK = { tension: 240, friction: 25 } as const;
const LINE = { tension: 200, friction: 25 } as const;

/** A short value on a drum: it rolls on to the next one inside its own mask. */
export const Ticker = ({
  children,
  dir = 1,
  className = "",
}: {
  children: string;
  dir?: 1 | -1;
  className?: string;
}) => {
  const roll = useTransition(children, {
    initial: { y: 0 },
    from: { y: 115 * dir },
    enter: { y: 0 },
    leave: { y: -115 * dir },
    config: TICK,
  });
  return (
    <span className={`inline-grid overflow-clip whitespace-nowrap ${className}`}>
      {roll(({ y }, text, state) => (
        <animated.span
          aria-hidden={state.phase === "leave" ? true : undefined}
          style={{ transform: y.to((v) => (v === 0 ? "none" : `translate3d(0, ${v}%, 0)`)) }}
          className="col-start-1 row-start-1 block"
        >
          {text}
        </animated.span>
      ))}
    </span>
  );
};

/**
 * A text with one version per flavour, always in the same place. On a step the
 * old lines carry on out of their masks and the new ones follow them in, the
 * way the cans travel.
 */
export const SwapLine = ({
  index,
  shown,
  text,
  className,
  align,
}: {
  index: number;
  shown: boolean;
  text: (i: number) => string;
  /** The box. */
  className: string;
  /** The text in it (its container is a flex). */
  align: string;
}) => {
  const robot = useRobot();
  const phone = usePhone();
  const { layers } = useLayers(index);
  const now = layers[layers.length - 1];
  const before = layers.length > 1 ? layers[layers.length - 2] : null;
  const rest = { y: "0%" };
  if (phone && !robot)
    return (
      <PhoneSwap now={now} shown={shown} text={text} className={className} align={align} />
    );
  return (
    <div className={`grid items-end font-hero-text text-hero-body text-hero-ink stack:text-hero-note ${className}`}>
      {before && !robot && (
        <RobotText
          key={`out-${now.key}`}
          tag="p"
          seo={false}
          aria-hidden="true"
          overflow
          className={`col-start-1 row-start-1 leading-hero ${align}`}
          lineIn={{ y: `${-now.dir * 110}%` }}
          lineOut={rest}
          lineStagger={30}
          lineConfig={LINE}
          enabled
        >
          {text(before.i)}
        </RobotText>
      )}
      <RobotText
        key={`in-${now.key}`}
        tag="p"
        overflow
        className={`col-start-1 row-start-1 leading-hero ${align}`}
        lineIn={rest}
        lineOut={{ y: `${now.dir * 110}%` }}
        lineStagger={70}
        lineConfig={LINE}
        delayIn={before ? 130 : 420}
        enabled={shown}
      >
        {text(now.i)}
      </RobotText>
    </div>
  );
};

/** The flavour in two lines at the hero's foot. */
export const HeroLine = ({ active, shown }: { active: number; shown: boolean }) => (
  <SwapLine
    index={active}
    shown={shown}
    text={(i) => FLAVOURS[i].short ?? FLAVOURS[i].blurb}
    className="w-85 max-w-full"
    align="stack:justify-center stack:text-center"
  />
);

/** The phone tier (read after mount: the server and the first paint take the full form). */
const never = () => () => {};
const usePhone = (): boolean =>
  useSyncExternalStore(never, () => readTier().tier === "mobile", () => false);

/**
 * `SwapLine` on a phone (owner, 2026-12-18: "simplify the phone, keep the look"). The same
 * masked roll with the same spring, but the paragraph moves as one block instead of line by
 * line. Each step mounted two text engines that measured their lines in the scroll frame
 * that changed the flavour: the phone's last frames over 50 ms. Optimization pass 1.
 */
const PhoneSwap = ({
  now,
  shown,
  text,
  className,
  align,
}: {
  now: { i: number; key: number; dir: 1 | -1 };
  shown: boolean;
  text: (i: number) => string;
  className: string;
  align: string;
}) => {
  const roll = useTransition(now, {
    keys: (l) => l.key,
    initial: { y: 0 },
    from: (l) => ({ y: 110 * l.dir }),
    enter: { y: 0, delay: 130 },
    leave: () => ({ y: -110 * now.dir }),
    config: LINE,
  });
  const show = useSpring({ y: shown ? 0 : 110, config: LINE });
  return (
    <div
      className={`grid items-end overflow-clip font-hero-text text-hero-body text-hero-ink stack:text-hero-note ${className}`}
    >
      <animated.div
        style={{ transform: show.y.to((v) => (v === 0 ? "none" : `translate3d(0, ${v}%, 0)`)) }}
        className="col-start-1 row-start-1 grid"
      >
        {roll(({ y }, l, state) => (
          <animated.p
            aria-hidden={state.phase === "leave" ? true : undefined}
            style={{ transform: y.to((v) => (v === 0 ? "none" : `translate3d(0, ${v}%, 0)`)) }}
            className={`col-start-1 row-start-1 leading-hero ${align}`}
          >
            {text(l.i)}
          </animated.p>
        ))}
      </animated.div>
    </div>
  );
};
