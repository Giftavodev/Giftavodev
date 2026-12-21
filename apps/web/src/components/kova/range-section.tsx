"use client";

// 📖 Docs: obsidian/frontend/can-scene.md → "The line-up's UI"

import { animated, useSpring } from "@react-spring/web";

import { useRobot } from "@/components/common/robot-view";
import { useMotionOff } from "@/hooks/use-motion-off";
import { copy, FLAVOURS } from "@/data/kova";
import { aimRow, pickInRow, rowMarks, rowStands } from "@/lib/kova/line-up";
import { FRONT_FIRST } from "@/lib/kova/scene/flight";
import { useKova } from "@/lib/kova/store";

import { heroVars } from "./hero-kit";
import { SwapLine } from "./hero-text";
import { noOrphan } from "./reveal";

const RISE = { tension: 210, friction: 24 } as const;
/** The row's order from the middle out: its words come up that way. */
const turnOf = (place: number): number => Math.ceil(place / 2);

/**
 * One word over a can's lid, and its lamp. The scene carries it along with the
 * can (`rowMarks`). It is the can's button for the keyboard, and reaches down
 * over the lid, so a can that rises under the pointer keeps it.
 */
const Mark = ({ flavour, place, shown }: { flavour: number; place: number; shown: boolean }) => {
  const motionOff = useMotionOff();
  const picked = useKova((s) => s.rowPick);
  const on = picked === flavour;
  const { mood, name } = FLAVOURS[flavour];
  const { up } = useSpring({
    up: shown ? 1 : 0,
    delay: shown ? 90 * turnOf(place) : 0,
    config: RISE,
    immediate: motionOff,
  });
  return (
    <div
      ref={(el) => {
        rowMarks[flavour] = el;
      }}
      className={`absolute top-0 left-0 ${on ? "z-10" : ""}`}
    >
      <animated.div
        style={{
          ...heroVars(flavour),
          opacity: up,
          transform: up.to((v) => (v === 1 ? "none" : `translate3d(0, ${(1 - v) * 40}%, 0)`)),
        }}
      >
        <button
          type="button"
          data-action="row"
          aria-pressed={on}
          aria-label={`${mood}, ${name}`}
          onPointerEnter={(e) => {
            if (e.pointerType !== "touch") aimRow(flavour);
          }}
          onPointerLeave={(e) => {
            if (e.pointerType !== "touch") aimRow(-1);
          }}
          onFocus={(e) => {
            if (e.currentTarget.matches(":focus-visible")) aimRow(flavour);
          }}
          onBlur={() => aimRow(-1)}
          onClick={() => pickInRow(flavour)}
          className={`absolute -bottom-9 -left-13 flex h-26 w-26 cursor-pointer flex-col items-center pt-3 font-hero text-hero-ink transition-opacity duration-[var(--duration-fast)] ease-entrance focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-accent stack:-left-5 stack:w-10 ${shown ? "pointer-events-auto" : ""} ${picked >= 0 && !on ? "opacity-60" : ""}`}
        >
          <span
            className={`text-hero-mood leading-hero whitespace-nowrap transition-opacity duration-[var(--duration-fast)] ease-entrance ${on ? "" : "stack:opacity-0"}`}
          >
            {mood}
          </span>
          <span
            aria-hidden="true"
            className={`mt-1 h-0.75 w-7 rounded-full transition-[background-color,box-shadow] duration-[var(--duration-fast)] ease-entrance stack:w-4 ${on ? "bg-accent shadow-lamp" : "bg-hero-slit"}`}
          />
        </button>
      </animated.div>
    </div>
  );
};

/** The range as a plain list: for readers, robots and browsers without a scene. */
const Flavours = ({ flat }: { flat: boolean }) => (
  <ol
    className={
      flat
        ? "grid grid-cols-4 gap-x-10 gap-y-4 font-hero text-hero-body leading-hero stack:grid-cols-2 stack:gap-x-6"
        : "sr-only"
    }
  >
    {FLAVOURS.map((f) => (
      <li key={f.id}>
        {f.name}
        <span className="sr-only">: {f.blurb}</span>
      </li>
    ))}
  </ol>
);

/**
 * The range: the cans stand on the floor in a mirrored arc, with two short
 * words lying before them (both in the scene: `flight.ts`, `floor-type.ts`).
 * Over each lid stands a word for how the can feels. The can under the pointer,
 * the focus or the last tap rises, its word lights up, the floor spells its
 * name and the room takes its colour.
 */
export const RangeSection = () => {
  const robot = useRobot();
  const flat = useKova((s) => s.flat) || robot;
  const stands = useKova(rowStands);
  const picked = useKova((s) => s.rowPick);
  const shown = stands && !flat;
  return (
    <section
      id="range"
      data-section="range"
      aria-labelledby="range-title"
      className="pointer-events-none relative h-[350vh]"
    >
      {flat ? (
        <div className="h-[260vh]">
          <div
            data-hero-ui=""
            className="sticky top-0 flex h-lvh flex-col items-center justify-between px-6 pt-24 pb-12 text-hero-ink"
          >
            <div className="text-center">
              <h2
                id="range-title"
                className="-skew-x-12 font-mega text-hero-name-sm leading-display uppercase"
              >
                {copy.rangeTitle}
              </h2>
              <p className="mt-4 font-hero-text text-hero-body leading-hero">{copy.rangeBody}</p>
            </div>
            <Flavours flat />
          </div>
        </div>
      ) : (
        <div data-hero-ui="" inert={!shown} className="fixed inset-x-0 top-0 h-lvh">
          <h2 id="range-title" className="sr-only">
            {copy.rangeTitle}
          </h2>
          <Flavours flat={false} />
          <div className="absolute inset-x-6 top-22 flex justify-center stack:top-20">
            <SwapLine
              index={picked}
              shown={shown}
              text={(i) =>
                noOrphan(i < 0 ? copy.rangeLine : (FLAVOURS[i].oneLine ?? FLAVOURS[i].blurb))
              }
              className="w-180 max-w-full"
              align="justify-center text-center"
            />
          </div>
          <p className="sr-only" aria-live="polite">
            {shown && picked >= 0 ? `${FLAVOURS[picked].name}. ${FLAVOURS[picked].blurb}` : ""}
          </p>
          {FRONT_FIRST.map((flavour, place) => (
            <Mark key={flavour} flavour={flavour} place={place} shown={shown} />
          ))}
        </div>
      )}
    </section>
  );
};
