"use client";

// 📖 Docs: obsidian/frontend/can-scene.md → "The hero's UI"

import { useRobot } from "@/components/common/robot-view";
import { copy, FLAVOURS, type FlavourTitle } from "@/data/kova";
import { rowUi, uiFlavour } from "@/lib/kova/line-up";
import { stepTo } from "@/lib/kova/nav";
import { HERO_LEFT, useKova } from "@/lib/kova/store";

import { HeroButton } from "./hero-button";
import { HeroFacts } from "./hero-facts";
import { HeroFrame } from "./hero-frame";
import { heroVars } from "./hero-kit";
import { HeroLine } from "./hero-text";
import { Chevron } from "./icons";

export { flavourVar } from "./hero-kit";

/** The hero, the Zero screen or the line-up is up: the hero's contour and facts stand. */
export const useHeroUi = (): boolean =>
  useKova((s) => s.section === "hero" || s.section === "zero" || rowUi(s));

/** The Zero screen, until its can takes off for the line-up. */
export const useZeroUi = (): boolean =>
  useKova((s) => s.section === "zero" && s.rangeEnter <= 0.12);

/** The name, for the form that has no scene to stand in (robot, no WebGL). */
export const FlatName = ({ title }: { title: FlavourTitle }) => {
  const { left, right, through, notes } = title;
  const row = (at: "above" | "below"): string =>
    notes
      .filter((n) => n.row === at)
      .map((n) => n.text)
      .join(" ")
      .replace(/^(YU|CUCU|PINE) /, "$1");
  const small = "min-h-[1.1em] text-hero-name-sm text-accent";
  return (
    <div
      aria-hidden="true"
      className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 -skew-x-12 flex-col items-center font-mega leading-display whitespace-nowrap uppercase"
    >
      <span className={small}>{row("above")}</span>
      <span className="text-hero-name text-hero-ink">
        {left}
        {through}
        {right}
      </span>
      <span className={small}>{row("below")}</span>
    </div>
  );
};

/**
 * ‹ › for the keyboard and screen readers. Sighted visitors have the two
 * objects on the floor (`switches.ts`): focus here lights the one it stands
 * for, so these stay unseen. Without a scene they show themselves.
 */
const Steps = ({ active, flat }: { active: number; flat: boolean }) => {
  const setAim = useKova((s) => s.setAim);
  const common = flat
    ? "pointer-events-auto size-12 p-3 text-hero-ink focus-visible:outline-2 focus-visible:outline-accent"
    : "sr-only";
  return (
    <div className={flat ? "absolute inset-x-0 bottom-1/4 flex justify-center gap-60" : ""}>
      {([-1, 1] as const).map((dir) => (
        <button
          key={dir}
          type="button"
          data-action={dir < 0 ? "prev" : "next"}
          aria-label={dir < 0 ? copy.prev : copy.next}
          onFocus={(e) => setAim(e.currentTarget.matches(":focus-visible") ? dir : 0)}
          onBlur={() => setAim(0)}
          onClick={() => stepTo(active + dir)}
          className={common}
        >
          {flat && <Chevron dir={dir < 0 ? "left" : "right"} />}
        </button>
      ))}
    </div>
  );
};

/**
 * The hero's UI (ADR-0052), fixed over the scene: it never rides up with the
 * page, it leaves where it stands. A hairline round the screen, two facts with
 * their scales, one line about the flavour and one button. The name, the ‹ ›
 * and the pagination are not here: they are things in the scene.
 *
 * Every part answers a step by itself (a wave, a roll, a colour running in).
 * When the can opens, the contour and the corners stay, and the
 * rest makes room for `RoomOverlay`.
 */
export const HeroOverlay = () => {
  const robot = useRobot();
  const active = useKova((s) => s.active);
  const ready = useKova((s) => s.ready);
  const flat = useKova((s) => s.flat) || robot;
  const ui = useHeroUi();
  const leaving = useKova((s) => s.heroExit > HERO_LEFT);
  const colour = useKova(uiFlavour);
  const header = robot || (ready && ui);
  // The rest goes first; the contour goes on to the next two screens. (The
  // header is `SiteChrome`'s and stays all the way down.)
  const stays = header && (robot || !leaving);
  const room = useKova((s) => s.mode === "room");
  const shown = stays && !room;
  const flavour = FLAVOURS[active];

  return (
    <div
      data-hero-ui=""
      style={heroVars(active)}
      className={robot ? "absolute inset-0" : "fixed inset-x-0 top-0 h-lvh"}
    >
      <HeroFrame active={robot ? active : colour} shown={header} />
      {flat && shown && <FlatName title={flavour.title} />}
      <HeroFacts active={active} shown={stays} room={room} />
      <div inert={!shown} className="absolute inset-0">
        <p className="sr-only" aria-live="polite">
          {flavour.name}, {active + 1} of {FLAVOURS.length}
        </p>
        <Steps active={active} flat={flat} />
        <button
          type="button"
          data-action="open"
          onClick={() => useKova.getState().open()}
          className="sr-only focus-visible:not-sr-only focus-visible:pointer-events-auto focus-visible:absolute focus-visible:bottom-10 focus-visible:left-1/2 focus-visible:-translate-x-1/2 focus-visible:px-5 focus-visible:py-3 focus-visible:font-hero focus-visible:text-hero-body focus-visible:text-hero-ink focus-visible:outline-2 focus-visible:outline-accent"
        >
          {copy.open} {flavour.name}
        </button>
        <div className="hero-actions absolute inset-x-12 bottom-12 flex items-end justify-between stack:inset-x-6 stack:bottom-[max(var(--spacing)*6,env(safe-area-inset-bottom))] stack:flex-col stack:items-center stack:gap-4">
          <HeroLine active={active} shown={shown} />
          <HeroButton active={active} shown={shown} />
        </div>
      </div>
    </div>
  );
};
