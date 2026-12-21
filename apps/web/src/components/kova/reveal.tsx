"use client";

// 📖 Docs: obsidian/frontend/can-scene.md → "Text animation"

import type { ComponentProps } from "react";

import { RobotText } from "@/components/common/robot-text";

/**
 * KOVA's text reveals. Headlines blur in word by word (Seed, iteration 15);
 * body lines and small labels keep the **masked rise** through
 * spring-text-engine: the glyphs slide up out of a clip box at full
 * opacity, so whatever is visible in any mid-frame is already at its final
 * contrast (no half-faded text over the scene). The robot form gets the
 * plain text in the same tag (`RobotText`).
 *
 * The display type is set at `leading-crush` (0.88), tighter than the clip
 * box needs (≥ 1.1, see text-engine.md): the clip layer gets its room from a
 * padding that a matching negative margin takes back, plus a little on the
 * right for the italic overhang.
 */

type EngineProps = ComponentProps<typeof RobotText>;

/** Clip-box room for display type set tighter than 1.1 (italic overhang included). */
export const DISPLAY_CLIP = "py-[0.14em] -my-[0.14em] pr-[0.08em] -mr-[0.08em]";
/**
 * Goes on the engine's container with `DISPLAY_CLIP`. The engine sorts words
 * into lines by `floor((wordTop − containerTop) / wordHeight)`: a clip layer
 * pulled above the container by its negative margin lands on line −1, a
 * one-line block then has no lines at all and never plays. A slightly
 * larger top padding (taken back by a negative margin, so the layout does
 * not move) keeps every word at or below the container's top.
 */
export const DISPLAY_BOX = "pt-[0.15em] -mt-[0.15em]";
/** Clip-box room for text set at 1.1 or looser. */
const TEXT_CLIP = "pr-[0.06em] -mr-[0.06em]";

/** A slow, weighted rise: a hint of overshoot, no bounce. */
export const RISE = { tension: 150, friction: 22 } as const;
const QUICK = { tension: 210, friction: 26 } as const;

type RevealProps = Omit<EngineProps, "children"> & {
  children: string;
  /** Delay before the first unit moves (ms). */
  delay?: number;
};

/**
 * No orphans in display type (iteration 10: "EIGHT CANS, ONE / LEAF",
 * "GET THE FIRST / CASE"). The engine sets each word as a flex item, so
 * `text-wrap: balance` cannot reach it; a no-break space binds the last two
 * words of a three-word-or-longer headline instead (a short pair) (the engine splits on
 * plain spaces only), and the break falls before the pair at every width.
 */
export const noOrphan = (text: string): string => {
  const words = text.split(" ");
  if (words.length < 3) return text;
  const last = words[words.length - 1];
  const prev = words[words.length - 2];
  // A long pair could outgrow a narrow column: bind short pairs only.
  if (prev.length + last.length > 10) return text;
  return [...words.slice(0, -2), `${prev}\u00a0${last}`].join(" ");
};

/**
 * Seed's heading entrance (iteration 15, user direction): each word resolves
 * out of a soft blur, one after another, settling a hair upward. One filter
 * per word (never per letter — the Seed template measured per-letter blur
 * dropping most frames over a WebGL scene), and only a handful of words per
 * heading. No mask: the blur must spill past the glyphs.
 */
const BLUR_IN = { tension: 46, friction: 15 } as const;

/** A headline that builds word by word: each word blurs in (Seed). */
export const WordRise = ({
  children,
  delay = 0,
  className = "",
  ...rest
}: RevealProps) => (
  <RobotText
    wrapLineClassName={DISPLAY_CLIP}
    wordIn={{ opacity: 1, filter: "blur(0px)", y: "0em" }}
    wordOut={{ opacity: 0, filter: "blur(10px)", y: "0.12em" }}
    wordStagger={95}
    wordConfig={BLUR_IN}
    delayIn={delay}
    className={`${DISPLAY_BOX} ${className}`}
    {...rest}
  >
    {noOrphan(children)}
  </RobotText>
);

/** Body copy that rises line by line. */
export const LineRise = ({
  children,
  delay = 0,
  className = "",
  ...rest
}: RevealProps) => (
  <RobotText
    overflow
    wrapLineClassName={TEXT_CLIP}
    lineIn={{ y: "0%" }}
    lineOut={{ y: "105%" }}
    lineStagger={90}
    lineConfig={QUICK}
    delayIn={delay}
    className={className}
    {...rest}
  >
    {children}
  </RobotText>
);

/** A small label typed out of its mask letter by letter. */
export const LetterRise = ({
  children,
  delay = 0,
  className = "",
  ...rest
}: RevealProps) => (
  <RobotText
    overflow
    wrapLineClassName={TEXT_CLIP}
    letterIn={{ y: "0%" }}
    letterOut={{ y: "110%" }}
    letterStagger={18}
    letterConfig={QUICK}
    delayIn={delay}
    className={className}
    {...rest}
  >
    {children}
  </RobotText>
);
