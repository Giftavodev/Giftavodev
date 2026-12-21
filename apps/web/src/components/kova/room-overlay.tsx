"use client";

// 📖 Docs: obsidian/frontend/can-scene.md → "The opened can's UI"

import { useState } from "react";

import { Spring } from "@/components/animation/springs/spring";
import { RobotText } from "@/components/common/robot-text";
import { useRobot } from "@/components/common/robot-view";
import { copy, FEATURES, FLAVOURS } from "@/data/kova";
import { useKova } from "@/lib/kova/store";

import { HeroButton } from "./hero-button";
import { heroVars } from "./hero-kit";
import { FlatName } from "./hero-overlay";
import { RoomDock } from "./room-dock";

const WORD = { tension: 210, friction: 24 } as const;

/**
 * What the four stops say, as plain headings and text. The scene sets the
 * titles in split words and the line is rebuilt word by word, so this is the
 * form that search engines and screen readers get, whether the can is open or
 * not.
 */
const Written = () => (
  <section className="sr-only" aria-label={copy.tour}>
    <h2>{copy.tour}</h2>
    {FEATURES.map((f) => (
      <div key={f.id}>
        <h3>{f.title}</h3>
        <p>{f.body}</p>
      </div>
    ))}
  </section>
);

interface Said {
  key: string;
  text: string;
  dir: 1 | -1;
}

/**
 * The line under the can. On a step its words turn over like the letters of
 * the title: no masks, the old ones tip away and the new ones come round in
 * their place, from the side the can turns to.
 */
const RoomLine = ({ said, shown }: { said: Said; shown: boolean }) => {
  const [line, setLine] = useState<{ now: Said; before: Said | null }>({ now: said, before: null });
  // Derived state, adjusted while rendering (React's documented pattern).
  // Shut, it keeps what it said: a can changed in the hero is not its business.
  if (shown && line.now.key !== said.key) setLine({ now: said, before: line.now });
  const { now, before } = line;
  const rest = { opacity: 1, rotateX: 0, y: "0%" };
  const away = (side: 1 | -1) => ({ opacity: 0, rotateX: -100 * side, y: `${55 * side}%` });
  // (A block, not the engine's flex row: only lines of text can be balanced.)
  const type =
    "col-start-1 row-start-1 block! text-center text-balance leading-hero [&_.line-word]:mx-[0.15em]";
  return (
    <div
      aria-hidden="true"
      className="grid w-full items-end font-hero-text text-hero-body text-hero-ink stack:text-hero-note"
    >
      {before && (
        <RobotText
          key={`out-${now.key}`}
          tag="p"
          seo={false}
          className={type}
          wordIn={away(now.dir === 1 ? -1 : 1)}
          wordOut={rest}
          wordStagger={9}
          wordConfig={WORD}
          enabled
        >
          {before.text}
        </RobotText>
      )}
      <RobotText
        key={`in-${now.key}`}
        tag="p"
        seo={false}
        className={type}
        wordIn={rest}
        wordOut={away(now.dir)}
        wordStagger={22}
        wordConfig={WORD}
        delayIn={before ? 260 : 620}
        enabled={shown}
      >
        {now.text}
      </RobotText>
    </div>
  );
};

/**
 * The opened can's UI (ADR-0054), in the hero's language. Everything but the
 * title hangs on the can's axis: the line about what is on show, and under it
 * the dock with the four stops and, in its middle, the button. The way back
 * and the sugar are the hero's two corners (`hero-facts.tsx`); the title is in
 * the scene (`title.ts`).
 */
export const RoomOverlay = () => {
  const robot = useRobot();
  const active = useKova((s) => s.active);
  const feature = useKova((s) => s.feature);
  const flat = useKova((s) => s.flat);
  const shown = useKova((s) => s.mode === "room" && s.section === "hero");
  const flavour = FLAVOURS[active];

  // Each open builds the line afresh; a step knows which way it went.
  const [tour, setTour] = useState<{ shown: boolean; n: number; feature: number; dir: 1 | -1 }>({
    shown,
    n: 0,
    feature,
    dir: 1,
  });
  if (tour.shown !== shown || tour.feature !== feature) {
    setTour({
      shown,
      n: shown && !tour.shown ? tour.n + 1 : tour.n,
      feature,
      dir: feature >= tour.feature ? 1 : -1,
    });
  }

  if (robot) return <Written />;

  const stop = feature >= 0 ? FEATURES[feature] : null;
  return (
    <>
      <Written />
      <div
        data-hero-ui=""
        style={heroVars(active)}
        inert={!shown}
        aria-hidden={!shown}
        className="pointer-events-none fixed inset-x-0 top-0 z-20 h-lvh"
      >
        {/* The floor falls into black under the line and the dock. */}
        <Spring
          tag="div"
          aria-hidden="true"
          enabled={shown}
          from={{ opacity: 0 }}
          to={{ opacity: 1 }}
          config={{ tension: 90, friction: 24 }}
          mode="always"
          className="absolute inset-x-0 bottom-0 h-2/5 bg-linear-to-t from-background from-10% via-background/55 via-45% to-transparent"
        />
        {flat && shown && <FlatName title={stop ? stop.split : flavour.title} />}
        <p className="sr-only" aria-live="polite">
          {shown ? (stop ? `${stop.title}. ${stop.body}` : `${flavour.name}. ${flavour.blurb}`) : ""}
        </p>
        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-9 stack:gap-7">
          <div className="w-140 max-w-[calc(100%-var(--spacing)*14)]">
            {/* Mounted from the first open: the engine measures its words. */}
            {tour.n > 0 && (
              <RoomLine
                key={tour.n}
                said={{
                  key: `${active}/${feature}`,
                  text: stop ? stop.body : flavour.blurb,
                  dir: tour.dir,
                }}
                shown={shown}
              />
            )}
          </div>
          <RoomDock feature={feature} shown={shown}>
            <HeroButton active={active} shown={shown} />
          </RoomDock>
        </div>
      </div>
    </>
  );
};
