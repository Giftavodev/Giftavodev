"use client";

// 📖 Docs: obsidian/frontend/can-scene.md → "The hero's UI"

import { animated, useSpring } from "@react-spring/web";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import { useRobot } from "@/components/common/robot-view";
import { brand, copy } from "@/data/kova";
import { uiFlavour } from "@/lib/kova/line-up";

import { useKova } from "@/lib/kova/store";

import { heroVars, tabPath, useDesignSize } from "./hero-kit";
import { HeroMenu, hu, menuHeight } from "./hero-menu";
import { Ticker } from "./hero-text";

/** The tab at rest, and how wide it opens with the menu in it (design px). */
const CLOSED = 54;
const REST = 440;
const WIDE = 680;
const DROP = { tension: 190, friction: 24 } as const;
const SLIDE = { tension: 170, friction: 23 } as const;

/**
 * Design px in the header's own em (18 of them), for the animated strings: a
 * `var()` in those is written out by react-spring, and the server's is not.
 */
const em = (n: number): string => `${(n / 18).toFixed(4)}em`;

const FOCUS =
  "focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-accent";

const Logo = () => (
  // eslint-disable-next-line @next/next/no-img-element
  <img
    className="gfmark"
    src="/Wordmark.png"
    width="996"
    height="232"
    alt="Giftavo"
  />
);
/**
 * The hero's header: a black tab let down from the top edge. Menu pulls the
 * same tab further down and out, with the page's sections and the eight cans
 * in it (`HeroMenu`). `SiteChrome` holds it at the top of the whole page (the
 * preloader shows its own copy).
 */
export const HeroHeader = ({ shown }: { shown: boolean }) => {
  const robot = useRobot();
  const [wanted, setWanted] = useState(false);
  // Leaving the hero takes the menu with it.
  const open = wanted && shown;
  if (wanted && !shown) setWanted(false);
  const id = useId().replace(/[^\w-]/g, "");
  const box = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const size = useDesignSize(box, probe);
  const w = size?.w ?? WIDE;
  const rest = Math.min(REST, w);
  const widthAt = (d: number): number => rest + (w - rest) * d;
  const tall = menuHeight(w);
  // The cans' pictures wait for the first sign that the menu is wanted.
  const [warm, setWarm] = useState(false);
  const active = useKova(uiFlavour);

  const { y } = useSpring({
    y: shown || robot ? 0 : -130,
    delay: shown ? 140 : 0,
    config: SLIDE,
  });
  const { drop } = useSpring({ drop: open ? 1 : 0, config: DROP });
  const heightAt = (d: number): number => CLOSED + (tall - CLOSED) * d;
  // Menu and Cart go out with the tab's sides.
  const apart = (dir: 1 | -1) =>
    drop.to((d) => `translate3d(${em((dir * (widthAt(d) - rest)) / 2)}, 0, 0)`);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      // (The menu's alone: the same key also shuts the can.)
      e.stopPropagation();
      setWanted(false);
      toggle.current?.focus();
    };
    const onDown = (e: PointerEvent): void => {
      if (!box.current?.contains(e.target as Node)) setWanted(false);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return (
    <animated.header
      inert={!shown && !robot}
      style={{
        ...heroVars(active),
        transform: y.to((v) => (v === 0 ? "none" : `translate3d(0, ${v}%, 0)`)),
      }}
      className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center font-hero text-hero-body text-hero-ink"
    >
      <animated.div
        aria-hidden="true"
        style={{ opacity: drop.to((d) => Math.max(0, Math.min(1, d))) }}
        className="absolute inset-x-0 top-0 h-lvh bg-linear-to-b from-background/60 to-transparent"
      />
      <div
        ref={box}
        className="relative h-13.5 w-170 max-w-[calc(100%-var(--spacing)*6)]"
      >
        <i ref={probe} className="invisible absolute size-4" />
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${w} ${tall + 40}`}
          fill="none"
          className="pointer-events-none absolute inset-x-0 top-0 w-full"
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
          <animated.g
            transform={drop.to((d) => `translate(${(w - widthAt(d)) / 2} 0)`)}
          >
            <animated.path
              d={drop.to((d) => `${tabPath(widthAt(d), heightAt(d))}Z`)}
              fill={`url(#${id}-fill)`}
            />
            <animated.path
              d={drop.to((d) => tabPath(widthAt(d), heightAt(d)))}
              stroke={`url(#${id}-edge)`}
            />
          </animated.g>
        </svg>

        <div
          style={{ width: hu(rest) }}
          className={`relative z-10 mx-auto flex h-full items-stretch justify-between px-9 ${shown ? "pointer-events-auto" : ""}`}
        >
          <animated.button
            ref={toggle}
            type="button"
            data-action="menu"
            aria-expanded={open}
            aria-controls={`${id}-menu`}
            onPointerEnter={() => setWarm(true)}
            onFocus={() => setWarm(true)}
            onClick={() => {
              setWarm(true);
              setWanted((v) => !v);
            }}
            style={{ transform: apart(-1) }}
            className={`flex cursor-pointer items-center px-4 ${FOCUS}`}
          >
            <Ticker className="leading-hero">
              {open ? copy.close : copy.menu}
            </Ticker>
          </animated.button>
          <Link
            href="/"
            aria-label={`${brand.name}, back to the top`}
            onClick={(e) => {
              if (window.location.pathname !== "/") return;
              e.preventDefault();
              useKova.getState().back();
              window.scrollTo({ top: 0 });
            }}
            className={`absolute inset-y-0 left-1/2 flex -translate-x-1/2 items-center px-3 ${FOCUS}`}
          >
            <Logo />
          </Link>
          <animated.a
            href="/dashboard/"
            data-action="cart"
            style={{ transform: apart(1) }}
            className={`flex items-center gap-1.5 px-4 ${FOCUS}`}
          >
            {copy.cart}
          </animated.a>
        </div>

        <animated.div
          style={{
            height: hu(tall),
            clipPath: drop.to((d) => {
              const side = em((w - widthAt(d)) / 2 + 22);
              return `inset(${em(CLOSED)} ${side} ${em((1 - d) * (tall - CLOSED) + 1)} ${side} round 0 0 ${em(24)} ${em(24)})`;
            }),
          }}
          className={`absolute inset-x-0 top-0 ${open ? "pointer-events-auto" : "pointer-events-none"}`}
        >
          <HeroMenu
            id={`${id}-menu`}
            w={w}
            open={open}
            loaded={warm}
            active={active}
            onLeave={() => setWanted(false)}
            focus={FOCUS}
          />
        </animated.div>
      </div>
    </animated.header>
  );
};
