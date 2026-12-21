"use client";

// 📖 Docs: obsidian/frontend/can-scene.md → "The hero's UI"

import { animated, useSpring } from "@react-spring/web";
import { useRef, useState } from "react";

import { framePath, heroVars, useDesignSize, useLayers, type Layer } from "./hero-kit";

/** Slow off the mark, so the line is seen running round the screen. */
const RUN = { tension: 46, friction: 19 } as const;
/** How much of a half the bright head takes. */
const HEAD = 0.07;

/** One colour of the contour, running up both sides from the bottom's middle. */
const Run = ({
  layer,
  d,
  w,
  onArrived,
}: {
  layer: Layer;
  d: string;
  w: number;
  onArrived: (key: number) => void;
}) => {
  const { t } = useSpring({
    from: { t: 0 },
    to: { t: 1 },
    config: { ...RUN, clamp: true },
    onRest: () => onArrived(layer.key),
  });
  const half = (
    <>
      <animated.path
        d={d}
        pathLength={1}
        strokeDasharray="1 2"
        strokeDashoffset={t.to((v) => 1 - v)}
        className="stroke-accent"
      />
      <animated.path
        d={d}
        pathLength={1}
        strokeDasharray={`${HEAD} 3`}
        strokeDashoffset={t.to((v) => HEAD - v * (1 + HEAD))}
        opacity={t.to((v) => Math.min(1, (1 - v) * 4))}
        strokeWidth={2}
        className="stroke-hero-ink"
      />
    </>
  );
  return (
    <g style={heroVars(layer.i)}>
      {half}
      <g transform={`translate(${w} 0) scale(-1 1)`}>{half}</g>
    </g>
  );
};

/**
 * The hairline round the screen, in the flavour's accent. On a step the new
 * colour leaves the pedestal and runs up both edges over the old one, with a
 * bright head, and the two ends meet behind the header.
 */
export const HeroFrame = ({ active, shown }: { active: number; shown: boolean }) => {
  // Drawn the first time it is shown; from then on it only fades.
  const [drawn, setDrawn] = useState(shown);
  if (shown && !drawn) setDrawn(true);
  const box = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLElement>(null);
  const size = useDesignSize(box, probe);
  const { layers, settle } = useLayers(active);
  const { opacity } = useSpring({ opacity: shown ? 0.65 : 0, config: { tension: 170, friction: 26 } });
  // The design's margin and corners; tighter on a narrow screen.
  const narrow = !!size && size.w < 800;
  const d = size && framePath(size.w, size.h, narrow ? 8.5 : 16.5, narrow ? 28 : 40, narrow ? 18 : 25);
  return (
    <animated.div ref={box} aria-hidden="true" style={{ opacity }} className="absolute inset-0">
      <i ref={probe} className="invisible absolute size-4" />
      {size && d && drawn && (
        <svg viewBox={`0 0 ${size.w} ${size.h}`} fill="none" className="absolute inset-0 size-full">
          {layers.map((layer) => (
            <Run key={layer.key} layer={layer} d={d} w={size.w} onArrived={settle} />
          ))}
        </svg>
      )}
    </animated.div>
  );
};
