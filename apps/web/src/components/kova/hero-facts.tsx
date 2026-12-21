"use client";

// 📖 Docs: obsidian/frontend/can-scene.md → "The hero's UI"

import { animated, useSpring, type SpringValue } from "@react-spring/web";
import { useEffect } from "react";

import { Spring } from "@/components/common/robot-spring";
import { copy, FLAVOURS } from "@/data/kova";
import { useKova } from "@/lib/kova/store";

import { Ticker } from "./hero-text";
import { Chevron } from "./icons";

const SLITS = 10;
/** The scale runs up (or down) to its new mark slit by slit. */
const FILL = { tension: 90, friction: 19 } as const;
/** A wave that crosses the scale on every step, so both answer the switch. */
const WAVE = { tension: 60, friction: 17 } as const;

const Slit = ({ at, level, wave }: { at: number; level: SpringValue<number>; wave: SpringValue<number> }) => (
  <animated.i
    style={{
      transform: wave.to((p) => {
        const d = (p * 16 - 3 - at) / 1.5;
        return `scaleY(${1 + 0.85 * Math.exp(-d * d)})`;
      }),
    }}
    className="relative block h-3.5 w-0.5 origin-top bg-hero-slit"
  >
    <animated.b
      style={{ opacity: level.to((v) => Math.min(1, Math.max(0, v - at))) }}
      className="absolute inset-0 bg-accent"
    />
  </animated.i>
);

/** Ten slits cut like the pedestal's lamps, `value` of them lit. */
const Scale = ({ value, active, mirrored }: { value: number; active: number; mirrored?: boolean }) => {
  const { level } = useSpring({ from: { level: 0 }, to: { level: value }, config: FILL });
  const [{ wave }, api] = useSpring(() => ({ wave: 1 }));
  useEffect(() => {
    void api.start({ from: { wave: 0 }, to: { wave: 1 }, config: WAVE });
  }, [api, active]);
  return (
    <span aria-hidden="true" className={`flex gap-1.5 ${mirrored ? "flex-row-reverse" : ""}`}>
      {Array.from({ length: SLITS }, (_, i) => (
        <Slit key={i} at={i} level={level} wave={wave} />
      ))}
    </span>
  );
};

const TURN = { tension: 210, friction: 24 } as const;

/** The way out of the opened can, with its place in the range under it. */
const Back = ({ active }: { active: number }) => (
  <button
    type="button"
    data-action="back"
    onClick={() => useKova.getState().back()}
    className="group flex cursor-pointer flex-col gap-1.5 text-left focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-accent"
  >
    <span className="flex items-center gap-1.5 font-mega text-hero-fact text-hero-ink">
      <span className="-ml-1.5 size-6 transition-transform duration-[var(--duration-fast)] ease-entrance group-hover:-translate-x-1">
        <Chevron dir="left" />
      </span>
      {copy.back}
    </span>
    <span className="flex items-center gap-3.5 font-hero-text text-hero-note text-hero-ink-soft">
      <span aria-hidden="true" className="flex gap-1.5">
        {FLAVOURS.map((f, i) => (
          <i key={f.id} className={`block h-3.5 w-0.5 ${i === active ? "bg-accent" : "bg-hero-slit"}`} />
        ))}
      </span>
      {FLAVOURS[active].name}
    </span>
  </button>
);

/**
 * What is in the can, in the two top corners: caffeine left, sugar right.
 * With the can open the left corner turns into the way back.
 */
export const HeroFacts = ({
  active,
  shown,
  room,
}: {
  active: number;
  shown: boolean;
  room: boolean;
}) => {

  const row = "flex items-baseline gap-2 text-hero-fact font-mega text-hero-ink";
  const label = "font-hero-text text-hero-note text-hero-ink-soft";
  return (
    <Spring
      tag="div"
      enabled={shown}
      from={{ opacity: 0, y: -14 }}
      to={{ opacity: 1, y: 0 }}
      config={{ tension: 190, friction: 24 }}
      delayIn={260}
      className="absolute inset-x-12 top-10.5 stack:inset-x-6 stack:top-17"
    >
      <Spring
        tag="div"
        enabled={shown && room}
        from={{ opacity: 0, y: 14 }}
        to={{ opacity: 1, y: 0 }}
        config={TURN}
        delayIn={320}
        inert={!shown || !room}
        className={`absolute top-0 left-0 ${shown && room ? "pointer-events-auto" : ""}`}
      >
        <Back active={active} />
      </Spring>
      {/* One <dl> a fact (a valid dt + dd group; the bar sits outside it); the value reads first by
          `order`. The old single <dl> held divs two deep and the bars: A11y 92 (optimization pass 1). */}
      <div className="flex justify-between">
      <Spring
        tag="div"
        enabled={!room}
        from={{ opacity: 0, y: -14 }}
        to={{ opacity: 1, y: 0 }}
        config={TURN}
        delayIn={180}
        aria-hidden={room}
        className="flex flex-col gap-1.5"
      >
        <dl className={row}>
          <dt className={`order-2 ${label}`}>minimum</dt>
          <dd className="order-1">$10</dd>
        </dl>
        <Scale value={8} active={active} />
      </Spring>
      <div className="flex flex-col items-end gap-1.5">
        <dl className={row}>
          <dt className={`order-2 ${label}`}>of 08</dt>
          <dd className="order-1">
            <Ticker className="justify-items-end">{String(active+1).padStart(2,"0")}</Ticker>
          </dd>
        </dl>
        <Scale value={(active+1)*1.25} active={active} mirrored />
      </div>
      </div>
    </Spring>
  );
};
