"use client";

// 📖 Docs: obsidian/frontend/can-scene.md → "The header's menu"

import {
  animated,
  to,
  useSpring,
  useTrail,
  type SpringValue,
} from "@react-spring/web";
import { useState, type MouseEvent } from "react";

import {
  canMenu,
  copy,
  FLAVOURS,
  INGREDIENTS,
  MENU,
  pieceImage,
  ZERO_INDEX,
} from "@/data/kova";
import { goTo, stepTo } from "@/lib/kova/nav";

import { flavourVar, UNIT } from "./hero-kit";

/** Design px as a CSS length. */
export const hu = (n: number): string => `calc(var(--hero-unit) * ${n / UNIT})`;

const ROW = 48;
/** The entries' top, and the air between the last one and the cans at rest. */
const TOP = 104;
const AIR = 76;
/** The tab's own side (its shoulders), and the shelf's margin inside it. */
const SIDE = 21;
const N = FLAVOURS.length;

const LIFT = { tension: 300, friction: 22 } as const;
const ROLL = { tension: 280, friction: 28 } as const;

/** The shelf on a tab `w` wide: its cans are cut off by the tab's foot. */
const shelfOf = (w: number) => {
  const margin = w > 480 ? 56 : 16;
  const gap = w > 480 ? 16 : 7;
  const can = (w - 2 * (SIDE + margin) - gap * (N - 1)) / N;
  return { margin, gap, can, seen: can * 1.56, lift: can * 0.42 };
};

/** How far the tab comes down with the menu in it. */
export const menuHeight = (w: number): number =>
  TOP + MENU.length * ROW + AIR + shelfOf(w).seen;

/**
 * The flavour's own pieces round the entries: `of` is its first or second
 * ingredient, `x` the middle's distance from the tab's side, `tilt` in degrees.
 * The tab's side cuts the large one; on a phone they keep to the short
 * entries, the first and the last.
 */
const PIECES = [
  {
    of: 0,
    side: -1,
    tilt: -16,
    wide: { x: 62, y: 226, size: 158 },
    phone: { x: 34, y: 112, size: 84 },
  },
  {
    of: 1,
    side: 1,
    tilt: 22,
    wide: { x: 82, y: 142, size: 112 },
    phone: { x: 36, y: 282, size: 78 },
  },
  {
    of: 0,
    side: 1,
    tilt: 48,
    wide: { x: 138, y: 288, size: 46 },
    phone: { x: 74, y: 88, size: 26 },
  },
] as const;
const FLY = { tension: 150, friction: 19 } as const;

/** Which cans stand up: one, all of them, or (null) the flavour on show. */
type Hot = number | "all" | null;

const Entry = ({
  label,
  href,
  at,
  dim,
  onHot,
  onGo,
  focus,
}: {
  label: string;
  href: string;
  at: SpringValue<number>;
  dim: boolean;
  onHot: (on: boolean) => void;
  onGo: (e: MouseEvent) => void;
  focus: string;
}) => {
  const [on, setOn] = useState(false);
  const { roll, fade } = useSpring({
    roll: on ? 1 : 0,
    fade: dim ? 0.38 : 1,
    config: ROLL,
  });
  const set = (next: boolean) => (): void => {
    setOn(next);
    onHot(next);
  };
  return (
    <li style={{ height: hu(ROW) }} className="flex justify-center">
      <animated.a
        href={href}
        onClick={onGo}
        onPointerEnter={set(true)}
        onPointerLeave={set(false)}
        onFocus={set(true)}
        onBlur={set(false)}
        style={{ opacity: fade }}
        className={`block h-full -skew-x-12 overflow-y-clip px-4 font-mega text-hero-menu whitespace-nowrap uppercase ${focus}`}
      >
        <animated.span
          style={{
            transform: to(
              [at, roll],
              (a, r) => `translate3d(0, ${a - r * 50}%, 0)`,
            ),
          }}
          className="block"
        >
          <span
            style={{ height: hu(ROW), lineHeight: hu(ROW) }}
            className="block"
          >
            {label}
          </span>
          <span
            aria-hidden="true"
            style={{ height: hu(ROW), lineHeight: hu(ROW) }}
            className="block text-accent"
          >
            {label}
          </span>
        </animated.span>
      </animated.a>
    </li>
  );
};

const Can = ({
  i,
  up,
  lit,
  current,
  rise,
  shelf,
  loaded,
  onHot,
  onGo,
  focus,
}: {
  i: number;
  up: boolean;
  /** Its light is on: one can at a time, eight colours at once run to mud. */
  lit: boolean;
  current: boolean;
  rise: SpringValue<number>;
  shelf: ReturnType<typeof shelfOf>;
  loaded: boolean;
  onHot: (on: boolean) => void;
  onGo: () => void;
  focus: string;
}) => {
  const { lift, glow } = useSpring({
    lift: up ? 1 : 0,
    glow: lit ? 1 : 0,
    config: LIFT,
  });
  const { id, name } = FLAVOURS[i];
  const picture = canMenu(id);
  return (
    <li
      style={{ width: hu(shelf.can), ...flavourVar(i) }}
      className="relative h-full"
    >
      <animated.span
        aria-hidden="true"
        style={{
          opacity: to([glow, rise], (l, r) => Math.max(0, Math.min(1, l)) * r),
          width: hu(shelf.can * 6.4),
          height: hu(shelf.can * 4.6),
        }}
        className="pointer-events-none absolute top-3/4 left-1/2 -translate-1/2 bg-[radial-gradient(closest-side,var(--flavour),transparent)]"
      />
      <button
        type="button"
        data-action="flavour"
        aria-label={name}
        aria-current={current ? "true" : undefined}
        onClick={onGo}
        onPointerEnter={() => onHot(true)}
        onPointerLeave={() => onHot(false)}
        onFocus={() => onHot(true)}
        onBlur={() => onHot(false)}
        className={`absolute inset-0 z-10 cursor-pointer ${focus}`}
      >
        <animated.span
          style={{
            transform: to(
              [rise, lift],
              (r, l) =>
                `translate3d(0, ${(1 - r) * 110 - ((l * shelf.lift) / (shelf.can * 1.75)) * 100}%, 0)`,
            ),
          }}
          className="block"
        >
          {loaded && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              {...picture}
              alt=""
              draggable={false}
              className="block h-auto w-full max-w-none"
            />
          )}
        </animated.span>
      </button>
    </li>
  );
};

/** One flavour's pieces: they come in from their own sides, and tip over with the entries. */
const Pieces = ({
  i,
  on,
  tip,
  w,
}: {
  i: number;
  on: boolean;
  tip: number;
  w: number;
}) => {
  const pieces = useTrail(PIECES.length, { at: on ? 1 : 0, config: FLY });
  const { turn } = useSpring({ turn: tip, config: FLY });
  return pieces.map(({ at }, k) => {
    const { of, side, tilt, wide, phone } = PIECES[k];
    const { x, y, size } = w > 480 ? wide : phone;
    return (
      <animated.span
        key={k}
        style={{
          width: hu(size),
          height: hu(size),
          top: hu(y - size / 2),
          left: hu((side < 0 ? x : w - x) - size / 2),
          opacity: at.to((a) => Math.max(0, Math.min(1, a * 1.6))),
          visibility: at.to((a) => (a > 0.01 ? "visible" : "hidden")),
          transform: to(
            [at, turn],
            (a, r) =>
              `translate3d(${side * (1 - a) * 90}%, ${(1 - a) * 24}%, 0) rotate(${tilt + side * ((1 - a) * 70 + r * 9)}deg) scale(${0.6 + a * 0.4})`,
          ),
        }}
        className="absolute"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={pieceImage(INGREDIENTS[FLAVOURS[i].id][of].asset)}
          alt=""
          draggable={false}
          className="size-full object-contain"
        />
      </animated.span>
    );
  });
};

/**
 * What the tab brings down: the page's sections with the flavour's fruit and
 * leaves round them, and under them the eight cans on a shelf, cut off by the
 * tab's own foot. The can on show stands
 * up out of the row in its own light; a hovered one takes its place, and an
 * entry raises the cans it is about.
 */
export const HeroMenu = ({
  id,
  w,
  open,
  loaded,
  active,
  onLeave,
  focus,
}: {
  id: string;
  /** The open tab's width (design px). */
  w: number;
  open: boolean;
  /** The pictures are asked for only once the menu is about to open. */
  loaded: boolean;
  active: number;
  onLeave: () => void;
  focus: string;
}) => {
  const [hot, setHot] = useState<Hot>(null);
  const [entry, setEntry] = useState(-1);
  const shelf = shelfOf(w);
  const lines = useTrail(MENU.length, {
    at: open ? 0 : 60,
    config: { tension: 280, friction: 27 },
    delay: open ? 80 : 0,
  });
  const cans = useTrail(N, {
    rise: open ? 1 : 0,
    config: { tension: 340, friction: 27 },
    delay: open ? 170 : 0,
  });
  const raised = (i: number): boolean =>
    hot === null ? i === active : hot === "all" || hot === i;
  // Whose fruit is round the entries: the raised can's.
  const shown = typeof hot === "number" ? hot : active;
  const about = (target: string): Hot =>
    target === "range" ? "all" : target === "zero" ? ZERO_INDEX : null;

  return (
    <nav
      id={id}
      aria-label={copy.menu}
      inert={!open}
      style={{ height: hu(menuHeight(w)) }}
      className="relative"
    >
      {/* The lacquer goes down into black here, so the cans' light stays clean. */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-linear-to-b from-transparent to-background to-75%"
      />
      {loaded && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
        >
          {FLAVOURS.map(({ id: key }, i) => (
            <Pieces
              key={key}
              i={i}
              on={open && i === shown}
              tip={entry < 0 ? 0 : entry + 1}
              w={w}
            />
          ))}
        </div>
      )}
      <ul style={{ paddingTop: hu(TOP) }} className="relative">
        {lines.map(({ at }, i) => {
          const { label, target, into } = MENU[i];
          return (
            <Entry
              key={target}
              label={label}
              href={target === "archive" ? "/" + target + "/" : `#${target}`}
              at={at}
              dim={entry >= 0 && entry !== i}
              focus={focus}
              onHot={(on) => {
                setEntry(on ? i : -1);
                setHot(on ? about(target) : null);
              }}
              onGo={(e) => {
                if (target === "archive") return;
                e.preventDefault();
                onLeave();
                goTo(target, into);
              }}
            />
          );
        })}
      </ul>
      <ul
        aria-label={copy.shelf}
        style={{
          height: hu(shelf.seen),
          gap: hu(shelf.gap),
          paddingInline: hu(SIDE + shelf.margin),
        }}
        className="absolute inset-x-0 bottom-0 flex justify-center"
      >
        {cans.map(({ rise }, i) => (
          <Can
            key={FLAVOURS[i].id}
            i={i}
            up={raised(i)}
            lit={hot !== "all" && raised(i)}
            current={i === active}
            rise={rise}
            shelf={shelf}
            loaded={loaded}
            focus={focus}
            onHot={(on) => setHot(on ? i : null)}
            onGo={() => {
              onLeave();
              stepTo(i);
            }}
          />
        ))}
      </ul>
    </nav>
  );
};
