"use client";

// 📖 Docs: obsidian/frontend/can-scene.md → "The hero's UI"

import { animated, useSpring } from "@react-spring/web";
import { useId, useState, type CSSProperties, type ReactNode } from "react";

import { Spring } from "@/components/common/robot-spring";
import { goTo } from "@/lib/kova/nav";
import { useKova } from "@/lib/kova/store";
import { copy, FLAVOURS } from "@/data/kova";

import { BUTTON, heroVars, useLayers, type Layer } from "./hero-kit";

interface KeyShape {
  w: number;
  h: number;
  face: number;
  depth: number;
  split: number;
  body: string;
}
import { Ticker } from "./hero-text";

const WIPE = { tension: 92, friction: 20, clamp: true } as const;
const TOUCH = { tension: 320, friction: 24 } as const;
/** The wipe's edge leans like the cans do. */
const LEAN = 26;
/** How far a press lets the face down (design px). */
const TRAVEL = 2;

/**
 * The flavour's accent, running over the one before it the way the cans went:
 * the face, lit a little from above, or the thin side under it.
 */
const Paint = ({
  layer,
  part,
  first,
  tone,
  w: W,
  h: H,
  onArrived,
}: {
  layer: Layer;
  part: "face" | "side";
  first: boolean;
  tone?: CSSProperties;
  w: number;
  h: number;
  onArrived?: (key: number) => void;
}) => {
  const { t } = useSpring({
    from: { t: first ? 1 : 0 },
    to: { t: 1 },
    config: WIPE,
    onRest: () => onArrived?.(layer.key),
  });
  // Forward, the cans come from the right: so does the colour.
  const edge = (v: number): number =>
    layer.dir > 0 ? W + LEAN - v * (W + LEAN * 2) : v * (W + LEAN * 2) - LEAN;
  const far = layer.dir > 0 ? W + LEAN * 4 : -LEAN * 4;
  const id = useId().replace(/[^\w-]/g, "");
  return (
    <g style={tone ?? heroVars(layer.i)}>
      {part === "face" ? (
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop className="key-top" />
          <stop offset="0.5" className="key-mid" />
          <stop offset="1" className="key-foot" />
        </linearGradient>
      ) : null}
      <animated.path
        fill={part === "face" ? `url(#${id})` : undefined}
        className={part === "side" ? "key-side" : undefined}
        d={t.to((v) => {
          const x = edge(v);
          return `M${x + LEAN / 2} 0H${far}V${H}H${x - LEAN / 2}Z`;
        })}
      />
    </g>
  );
};

/**
 * The volumetric key (the hero's button, the order's): a slightly raised
 * shape in the flavour's accent, standing on a thin side of the same shape;
 * the value has its own cell, which fills with black under the pointer, and
 * a press lets the face down on its side. A step wipes the new accent over
 * the old one the way the cans travel. Without a `value` it is one word
 * across the whole face (the footer's key). With a `tone` it keeps that one
 * colour whatever the flavour.
 */
export const VolumeKey = ({
  active,
  tone,
  shape = BUTTON,
  label,
  value,
  extra,
  type = "button",
  disabled,
  action,
  onClick,
  className,
}: {
  active: number;
  /** Its own `--accent` instead of the flavour's (the footer: the block's lime). */
  tone?: CSSProperties;
  shape?: KeyShape;
  label: string;
  value?: string;
  /** For screen readers, between the label and the value. */
  extra?: ReactNode;
  type?: "button" | "submit";
  disabled?: boolean;
  action?: string;
  onClick?: () => void;
  /** Its size (the shape's design px in spacing units) and type. */
  className: string;
}) => {
  const id = useId().replace(/[^\w-]/g, "");
  const { layers, settle } = useLayers(active);
  const [over, setOver] = useState(false);
  const [down, setDown] = useState(false);
  const { hover, press } = useSpring({
    hover: over ? 1 : 0,
    press: down ? 1 : 0,
    config: TOUCH,
  });
  const { w: W, h: H, face: FACE, depth: DEPTH, split: SPLIT, body } = shape;
  const sunk = press.to((p) => `translate(0 ${TRAVEL * p})`);
  // (Percent of the face: the words follow it at any size of the unit.)
  const words = press.to((p) => `translateY(${(100 * TRAVEL * p) / FACE}%)`);
  return (
    <animated.button
      type={type}
      disabled={disabled}
      data-action={action}
      style={tone ?? heroVars(active)}
      onClick={onClick}
      onPointerEnter={(e) => setOver(e.pointerType === "mouse")}
      onPointerLeave={() => {
        setOver(false);
        setDown(false);
      }}
      onPointerDown={() => setDown(true)}
      onPointerUp={() => setDown(false)}
      onPointerCancel={() => setDown(false)}
      className={`relative block cursor-pointer text-hero-on-accent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-hero-ink disabled:cursor-default ${className}`}
    >
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${W} ${H}`}
        fill="none"
        className="absolute inset-0 size-full"
      >
        <clipPath id={id}>
          <path d={body} />
        </clipPath>
        <linearGradient id={`${id}-rim`} x1="0" y1="0" x2="0" y2="1">
          <stop className="key-rim" />
          <stop offset="0.4" stopOpacity={0} className="key-rim-end" />
        </linearGradient>
        <g transform={`translate(0 ${DEPTH})`} clipPath={`url(#${id})`}>
          {layers.map((layer) => (
            <Paint
              key={layer.key}
              layer={layer}
              part="side"
              first={layer.key === 0}
              tone={tone}
              w={W}
              h={H}
            />
          ))}
        </g>
        <animated.g transform={sunk}>
          <g clipPath={`url(#${id})`}>
            {layers.map((layer) => (
              <Paint
                key={layer.key}
                layer={layer}
                part="face"
                first={layer.key === 0}
                tone={tone}
                w={W}
                h={H}
                onArrived={settle}
              />
            ))}
            {value !== undefined && (
              <>
                <path
                  d={`M${SPLIT} 15V${FACE - 15}`}
                  strokeOpacity={0.35}
                  className="stroke-hero-on-accent"
                />
                <animated.rect
                  x={SPLIT}
                  y={hover.to((h) => FACE * (1 - h))}
                  width={W - SPLIT}
                  height={FACE}
                  className="fill-hero-on-accent"
                />
              </>
            )}
            <path d={body} stroke={`url(#${id}-rim)`} strokeWidth={2} />
          </g>
        </animated.g>
      </svg>
      <animated.span
        style={{ transform: words, height: `${(100 * FACE) / H}%` }}
        className="absolute inset-x-0 top-0"
      >
        <span
          className={`absolute inset-y-0 flex items-center ${value === undefined ? "inset-x-0 justify-center" : "left-8"}`}
        >
          <Ticker
            className={
              value === undefined
                ? "justify-items-center leading-hero"
                : "leading-hero"
            }
          >
            {label}
          </Ticker>
          {extra && <span className="sr-only">{extra}</span>}
        </span>
        {value !== undefined && (
          <span
            style={{ left: `${(100 * SPLIT) / W}%` }}
            className={`absolute inset-y-0 right-0 flex items-center justify-center pr-2 transition-colors duration-[var(--duration-fast)] ease-entrance ${over ? "text-hero-ink" : ""}`}
          >
            <Ticker className="justify-items-center leading-hero">
              {value}
            </Ticker>
          </span>
        )}
      </animated.span>
    </animated.button>
  );
};

/**
 * Twelve cans of what is on screen, into the cart. Added, the button says
 * so, and leads to the order.
 */
export const HeroButton = ({
  active,
  shown,
}: {
  active: number;
  shown: boolean;
}) => {
  const selected = useKova((s) => s.cart[active] > 0);
  return (
    <Spring
      tag="div"
      enabled={shown}
      from={{ opacity: 0, y: 26 }}
      to={{ opacity: 1, y: 0 }}
      config={{ tension: 190, friction: 22 }}
      delayIn={340}
      className={shown ? "pointer-events-auto" : ""}
    >
      <VolumeKey
        active={active}
        action="add"
        label={selected ? "Personalise" : copy.add}
        extra={`, ${FLAVOURS[active].name},\u00a0`}
        value={selected ? "✓" : "$10+"}
        onClick={() => {
          if (!selected) useKova.getState().addCase(active);
          else useKova.getState().setOrderFlavour(active);
          window.setTimeout(() => goTo("order"), selected ? 0 : 330);
        }}
        className="h-13.5 w-75 font-hero text-hero-body"
      />
    </Spring>
  );
};
