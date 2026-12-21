"use client";

// 📖 Docs: obsidian/frontend/can-scene.md → "The opened can's UI"

import { animated, useSpring } from "@react-spring/web";
import { useId, useRef, type ReactNode } from "react";

import { copy, FEATURES } from "@/data/kova";
import { useKova } from "@/lib/kova/store";

import { tabPath, useDesignSize } from "./hero-kit";

const RISE = { tension: 170, friction: 23 } as const;
const LAMP = { tension: 190, friction: 22 } as const;

/** Where each stop stands: two a side of the button (a row above it when narrow). */
const PLACE = [
  "col-start-1 stack:col-start-1",
  "col-start-2 stack:col-start-2",
  "col-start-4 stack:col-start-3",
  "col-start-5 stack:col-start-4",
] as const;

const Stop = ({ index, on }: { index: number; on: boolean }) => {
  const { lit } = useSpring({ lit: on ? 1 : 0, config: LAMP });
  return (
    <li className={`row-start-1 flex stack:h-17 ${PLACE[index]}`}>
      <button
        type="button"
        data-feature={index}
        aria-current={on ? "step" : undefined}
        // The lit one again: back to the front of the can.
        onClick={() => useKova.getState().setFeature(on ? -1 : index)}
        className={`flex h-full w-full cursor-pointer flex-col items-center justify-center gap-2.5 whitespace-nowrap transition-colors duration-[var(--duration-fast)] ease-entrance focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-accent stack:gap-2 ${on ? "text-hero-ink" : "text-hero-ink-soft hover:text-hero-ink"}`}
      >
        <span aria-hidden="true" className="relative block h-0.75 w-7 rounded-pill bg-hero-slit">
          <animated.span
            style={{ opacity: lit, transform: lit.to((v) => `scaleX(${0.2 + 0.8 * v})`) }}
            className="lamp-lit absolute inset-0 rounded-pill bg-accent"
          />
        </span>
        {FEATURES[index].label}
      </button>
    </li>
  );
};

/**
 * The header's tab, stood on its head: it comes up from the bottom edge with
 * the can's four stops, a lamp over each, and the button (`children`) between
 * them on the can's axis.
 */
export const RoomDock = ({
  feature,
  shown,
  children,
}: {
  feature: number;
  shown: boolean;
  children: ReactNode;
}) => {
  const id = useId().replace(/[^\w-]/g, "");
  const box = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLElement>(null);
  const size = useDesignSize(box, probe);
  const { y } = useSpring({ y: shown ? 0 : 110, delay: shown ? 380 : 0, config: RISE });
  return (
    <animated.div
      ref={box}
      data-hero-ui=""
      data-dock=""
      style={{ transform: y.to((v) => (v === 0 ? "none" : `translate3d(0, ${v}%, 0)`)) }}
      className={`relative h-22 w-220 font-hero text-hero-body leading-hero stack:h-auto stack:w-full ${shown ? "pointer-events-auto" : ""}`}
    >
      <i ref={probe} className="invisible absolute size-4" />
      {size && (
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${size.w} ${size.h}`}
          fill="none"
          className="pointer-events-none absolute inset-0 size-full"
        >
          <defs>
            <linearGradient id={`${id}-fill`} x2="0" y2="1">
              <stop className="shell-top" />
              <stop offset="1" className="shell-foot" />
            </linearGradient>
            <linearGradient id={`${id}-edge`}>
              <stop stopOpacity="0" className="shell-edge" />
              <stop offset=".2" stopOpacity=".16" className="shell-edge" />
              <stop offset=".5" stopOpacity=".8" className="shell-edge" />
              <stop offset=".8" stopOpacity=".16" className="shell-edge" />
              <stop offset="1" stopOpacity="0" className="shell-edge" />
            </linearGradient>
          </defs>
          <g transform={`translate(0 ${size.h}) scale(1 -1)`}>
            <path d={`${tabPath(size.w, size.h)}Z`} fill={`url(#${id}-fill)`} />
            <path d={tabPath(size.w, size.h)} stroke={`url(#${id}-edge)`} />
          </g>
        </svg>
      )}
      <div
        role="group"
        aria-label={copy.tour}
        className="relative grid h-full grid-cols-[1fr_1fr_auto_1fr_1fr] px-11 stack:h-auto stack:grid-cols-4 stack:px-7 stack:pb-[max(var(--spacing)*4,env(safe-area-inset-bottom))] stack:text-hero-note"
      >
        <ol className="contents">
          {FEATURES.map((f, i) => (
            <Stop key={f.id} index={i} on={i === feature} />
          ))}
        </ol>
        <div className="col-start-3 row-start-1 flex items-center px-4 stack:col-span-4 stack:col-start-1 stack:row-start-2 stack:justify-center stack:px-0">
          {children}
        </div>
      </div>
    </animated.div>
  );
};
