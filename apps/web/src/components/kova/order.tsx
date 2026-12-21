"use client";

// 📖 Docs: obsidian/frontend/components/kova-order.md

import { animated, useSpring } from "@react-spring/web";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import { Spring } from "@/components/common/robot-spring";
import { useRobot } from "@/components/common/robot-view";
import { FLAVOURS, order } from "@/data/kova";

import { encoreProgress, STOPPED } from "@/lib/kova/scene/encore";
import { useKova } from "@/lib/kova/store";

import { VolumeKey } from "./hero-button";
import { HeroFrame } from "./hero-frame";
import { ORDER_BUTTON } from "./hero-kit";
import { SwapLine, Ticker } from "./hero-text";

const ARRIVE = { tension: 170, friction: 22 } as const;
const TOUCH = { tension: 320, friction: 24 } as const;
/** A flavour's colours easing over to the next one (with the scene's light). */
const TINT = { tension: 60, friction: 20 } as const;

/**
 * The 3D return and the order (iteration 11; rebuilt in iteration 18 to
 * Figma "KOVA Order 13"). A transparent, pinned section over the live scene:
 * while it scrolls in, the cans fly round the viewer and the drums rise out
 * of the floor through the smoke (`encore.ts`, `order-set.ts`); the chosen can
 * stops on the big drum in the middle, the rest land on the small ones.
 *
 * Then the hero's language comes in round it: the screen's contour runs up
 * both sides in the accent, the flavour's name rolls up line by line in its
 * slanted wide face, its line rises at the bottom left, and the order's glass
 * keys come up one after another at the bottom right, the big volumetric key
 * last. Clicking a can on a small drum (or the radios, from the keyboard)
 * swaps it in; the name, the line and the colours roll over to it.
 *
 * Personalisation continues in the dashboard. The
 * robot form gets it all at rest, no scene.
 */
export const OrderSection = () => {
  const robot = useRobot();
  const flat = useKova((s) => s.flat) || robot;
  const chosen = useKova((s) => s.orderFlavour);

  const stopped = useKova(
    (s) => encoreProgress(s.orderEnter, s.orderProgress) >= STOPPED - 0.03,
  );
  const shown = robot || stopped;
  // The accent and the can's colour cross over on a swap instead of jumping
  // (everything in the hero kit reads them from here).
  const tint = useSpring({
    accent: FLAVOURS[chosen].accent,
    flavour: FLAVOURS[chosen].color,
    config: TINT,
  });
  const tintVars = {
    "--accent": tint.accent,
    "--flavour": tint.flavour,
  } as unknown as CSSProperties;
  // Portrait: tell the scene the free band between the name and the form,
  // so the chosen can is centred and sized into it.
  const stage = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (robot) return;
    const box = stage.current;
    const top = head.current;
    const bottom = foot.current;
    if (!box || !top || !bottom) return;
    const measure = () => {
      const b = box.getBoundingClientRect();
      if (b.height <= 0 || b.width / b.height >= 0.9) return;
      const from = (top.getBoundingClientRect().bottom - b.top) / b.height;
      const to = (bottom.getBoundingClientRect().top - b.top) / b.height;
      useKova
        .getState()
        .setOrderBand(
          Math.min(0.45, from + 0.01),
          Math.max(from + 0.2, to - 0.01),
        );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    ro.observe(top);
    ro.observe(bottom);
    return () => ro.disconnect();
  }, [robot]);

  return (
    <section
      data-section="order"
      aria-labelledby="order-title"
      className="pointer-events-none relative h-[280vh]"
      data-glass-world=""
    >
      {/* The jump target (header, footer): the point where the can has stopped. */}
      <span id="order" aria-hidden="true" className="absolute top-[120vh]" />
      <animated.div
        ref={stage}
        data-hero-ui=""
        style={tintVars}
        className="sticky top-0 h-lvh overflow-clip"
      >
        <HeroFrame active={chosen} shown={shown} />
        <div
          ref={head}
          className="order-copy absolute inset-x-0 top-19.5 flex flex-col items-center px-6 text-center stack:top-20 short:stack:top-5"
        >
          <Spring
            tag="p"
            enabled={shown}
            from={{ opacity: 0, y: 10 }}
            to={{ opacity: 1, y: 0 }}
            config={ARRIVE}
            delayIn={120}
            className="font-hero-text text-hero-note leading-hero text-accent"
          >
            {order.eyebrow}
          </Spring>
          <OrderName chosen={chosen} shown={shown} />
        </div>
        <div
          ref={foot}
          className="order-controls absolute inset-x-12 bottom-12 flex items-end justify-between gap-8 stack:inset-x-6 stack:bottom-[max(calc(var(--spacing)*6),env(safe-area-inset-bottom))] stack:flex-col stack:items-center stack:gap-5"
        >
          <SwapLine
            index={chosen}
            shown={shown}
            text={(i) => FLAVOURS[i].blurb}
            className="w-85 max-w-full short:hidden"
            align="stack:justify-center stack:text-center"
          />
          <div inert={!shown} className="order-form-dock pointer-events-auto w-79 max-w-full">
            <OrderForm chosen={chosen} shown={shown} flat={flat} />
          </div>
        </div>
      </animated.div>
    </section>
  );
};

/**
 * The flavour's name, the section's heading: two lines in the hero's wide
 * face, slanted like the cans lean, each centred on the screen's middle. On arrival each line rises out of its
 * own mask; on a swap each rolls to the new name.
 */
const OrderName = ({ chosen, shown }: { chosen: number; shown: boolean }) => {
  const flavour = FLAVOURS[chosen];
  return (
    <h2
      id="order-title"
      className="mt-2.75 font-mega text-order-title leading-display whitespace-nowrap text-hero-ink"
    >
      <span className="sr-only">{flavour.name}</span>
      {flavour.lines.map((line, j) => (
        <span key={j} aria-hidden="true" className="block overflow-clip">
          <Spring
            tag="span"
            enabled={shown}
            from={{ y: "110%" }}
            to={{ y: "0%" }}
            config={ARRIVE}
            delayIn={220 + j * 90}
            className="block"
          >
            {/* (Each line slants about its own middle: one slant over both lines
                pushed the first right and the second left.) */}
            <Ticker className="-skew-x-12 justify-items-center leading-display">
              {line}
            </Ticker>
          </Spring>
        </span>
      ))}
    </h2>
  );
};

/**
 * One of the form's rows, coming up in its turn once the can has stopped.
 * A row of glass fades through `--arrive` on the glass itself: an ancestor
 * below full opacity cuts the backdrop off, and the blur would pop in at
 * the end instead of being there all along.
 */
const Arrive = ({
  shown,
  turn,
  glass = false,
  children,
}: {
  shown: boolean;
  turn: number;
  glass?: boolean;
  children: ReactNode;
}) => {
  const { k } = useSpring({
    k: shown ? 1 : 0,
    delay: shown ? 420 + turn * 70 : 0,
    config: ARRIVE,
  });
  const y = k.to((v) => `translateY(${((1 - v) * 22).toFixed(2)}px)`);
  const fade = k.to((v) => Math.min(1, Math.max(0, v)).toFixed(3));
  const style = (glass
    ? { transform: y, "--arrive": fade }
    : { transform: y, opacity: fade }) as unknown as CSSProperties;
  return <animated.div style={style}>{children}</animated.div>;
};

/**
 * A glass key: a frosted face standing on a thin lit side (the big key's
 * depth); chosen, the face is the accent lit from above. A press lets the
 * face down onto its side.
 */
const GlassKey = ({
  on = false,
  className,
  children,
}: {
  on?: boolean;
  className: string;
  children: ReactNode;
}) => {
  const [down, setDown] = useState(false);
  const { press } = useSpring({ press: down ? 1 : 0, config: TOUCH });
  return (
    <animated.span
      onPointerDown={() => setDown(true)}
      onPointerUp={() => setDown(false)}
      onPointerLeave={() => setDown(false)}
      onPointerCancel={() => setDown(false)}
      // (Plain px into one custom property: the side under it, in CSS, gives
      // way by as much. A var() inside a spring's string would be resolved
      // on the client and not on the server.)
      style={{
        ["--order-sink" as string]: press.to((p) => `${(2 * p).toFixed(2)}px`),
      }}
      className={`order-key order-sink flex items-center justify-center rounded-pill opacity-(--arrive) ${
        on
          ? "order-key-on text-hero-on-accent"
          : "border border-order-glass-edge bg-order-glass text-hero-ink backdrop-blur-order"
      } ${className}`}
    >
      {children}
    </animated.span>
  );
};

const OrderForm = ({
  chosen,
  shown,
  flat,
}: {
  chosen: number;
  shown: boolean;
  flat: boolean;
}) => {
  const id = useId();
  const setFlavour = useKova((s) => s.setOrderFlavour);
  const [pack, setPack] = useState(50);
  const [quantity, setQuantity] = useState(1);
  const [recipient, name] = useState("");
  const [done, finish] = useState(false);
  const amount = pack * quantity;
  const step =
    "order-key grid size-9 place-items-center rounded-pill bg-order-glass-step text-hero-body backdrop-blur-order transition-opacity duration-[var(--duration-fast)] ease-entrance focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hero-ink disabled:opacity-40";
  const flavour = FLAVOURS[chosen];
  if (done)
    return (
      <Spring
        tag="div"
        enabled
        from={{ opacity: 0, y: 14 }}
        to={{ opacity: 1, y: 0 }}
        config={ARRIVE}
        mode="always"
        role="status"
        className="order-key flex flex-col gap-3 rounded-card border border-order-glass-edge bg-order-glass p-6 font-hero-text text-hero-note leading-hero text-hero-ink backdrop-blur-order"
      >
        <p className="-skew-x-12 font-mega text-hero-fact text-accent">
          Ready to wrap
        </p>
        <p className="text-hero-body truncate">
          {recipient.trim() || "Your gift"} · {"$" + amount}
        </p>
        <a
          className="font-medium text-accent underline"
          onClick={() => {
            try {
              sessionStorage.setItem("giftavo.recipient", recipient.trim());
            } catch {}
          }}
          href={"/dashboard/?new=" + flavour.id + "&amount=" + amount}
        >
          Continue to dashboard ↗
        </a>
        <button
          className="text-left cursor-pointer text-order-ink-label"
          onClick={() => finish(false)}
        >
          Edit gift
        </button>
      </Spring>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        finish(true);
        useKova.getState().cheer();
      }}
      className="relative flex flex-col gap-2.5 font-hero-text text-hero-body leading-hero text-hero-ink"
    >
      <fieldset className={flat ? "mb-1" : "sr-only"}>
        <legend className="sr-only">{"Gift design"}</legend>
        <div className="flex flex-wrap justify-center gap-1.5">
          {FLAVOURS.map((f, i) => (
            <label key={f.id} className="cursor-pointer">
              <input
                type="radio"
                name="flavour"
                value={f.id}
                checked={i === chosen}
                onChange={() => setFlavour(i)}
                className="peer sr-only"
              />
              <span className="block rounded-pill border border-order-glass-edge px-3 py-1 text-hero-note peer-checked:border-hero-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-hero-ink">
                {f.name}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <Arrive shown={shown} turn={0} glass>
        <fieldset>
          <legend className="sr-only">{"Gift value"}</legend>
          <div className="grid grid-cols-2 gap-2">
            {[10, 50].map((p) => (
              <label
                key={p}
                className="block cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-3 has-focus-visible:outline-hero-ink rounded-pill"
              >
                <input
                  type="radio"
                  name="pack"
                  value={p}
                  checked={pack === p}
                  onChange={() => {
                    setPack(p);
                    setQuantity(1);
                  }}
                  aria-label={"$" + p + " gift"}
                  className="sr-only"
                />
                <GlassKey
                  on={pack === p}
                  className="h-12 gap-3 font-medium whitespace-nowrap"
                >
                  <span>{p === 10 ? "Little" : "Classic"}</span>
                  <span className="tabular-nums">{"$" + p}</span>
                </GlassKey>
              </label>
            ))}
          </div>
        </fieldset>
      </Arrive>

      <Arrive shown={shown} turn={1} glass>
        <div className="order-key flex h-12 items-center justify-between rounded-pill opacity-(--arrive) border border-order-glass-edge bg-order-glass pr-1.5 pl-5.75 backdrop-blur-order">
          <label
            htmlFor={`${id}-qty`}
            className="text-hero-note text-order-ink-label"
          >
            {"Gift multiple"}
          </label>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label={"Decrease amount"}
              aria-controls={`${id}-qty`}
              disabled={quantity <= 1}
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className={step}
            >
              −
            </button>
            <input
              id={`${id}-qty`}
              name="quantity"
              type="number"
              inputMode="numeric"
              min={1}
              max={1000 / pack}
              value={quantity}
              onChange={(e) => {
                const n = Math.round(Number(e.target.value));
                if (Number.isFinite(n))
                  setQuantity(Math.min(1000 / pack, Math.max(1, n)));
              }}
              className="w-9 appearance-none bg-transparent text-center font-medium tabular-nums outline-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <button
              type="button"
              aria-label={"Increase amount"}
              aria-controls={`${id}-qty`}
              disabled={quantity >= 1000 / pack}
              onClick={() => setQuantity((q) => Math.min(1000 / pack, q + 1))}
              className={step}
            >
              +
            </button>
          </div>
        </div>
      </Arrive>

      <Arrive shown={shown} turn={2} glass>
        <label htmlFor={`${id}-email`} className="sr-only">
          {"Recipient name"}
        </label>
        <input
          id={`${id}-email`}
          name="recipient"
          value={recipient}
          onChange={(e) => name(e.target.value)}
          type="text"
          maxLength={42}
          placeholder="Recipient name (optional)"
          autoComplete="off"
          className="order-key h-13 w-full rounded-pill opacity-(--arrive) border border-order-glass-edge bg-order-glass px-5.75 text-hero-note text-hero-ink outline-none backdrop-blur-order placeholder:text-order-ink-hint focus:border-hero-ink"
        />
      </Arrive>
      <Arrive shown={shown} turn={3}>
        <VolumeKey
          active={chosen}
          shape={ORDER_BUTTON}
          type="submit"
          label="Prepare gift"
          value={"$" + amount}
          className="h-13.5 w-79 max-w-full font-hero text-hero-body"
        />
      </Arrive>
    </form>
  );
};
