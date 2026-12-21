"use client";

// 📖 Docs: obsidian/frontend/words.md

import {
  animated,
  useSpring,
  useSprings,
  type SpringValue,
} from "@react-spring/web";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import { useRobot } from "@/components/common/robot-view";
import { words } from "@/data/kova";
import { useMotionOff } from "@/hooks/use-motion-off";
import { readTier } from "@/lib/kova/device";
import { useKova } from "@/lib/kova/store";
import {
  GROUND,
  ITEMS,
  SCREEN,
  TALL_BAND,
  SENTENCE,
  TRACK,
  type WordsItem,
} from "@/lib/kova/words";

/** A print or a sticker is laid down with the scroll (soft, no bounce). */
const STICK_SPRING = { tension: 260, friction: 30 } as const;
/**
 * Over the pinned stretch: where the first print starts to stick on, the gap
 * to the next, and how long one takes to press down.
 */
const STICK = { first: 0.02, gap: 0.085, span: 0.15 } as const;
/**
 * Within one sticker's own stretch: it comes in over the first `come` of it
 * (fading up, a little large and askew, held off the page), and its first
 * corner touches down at `touch`. Nothing pops in or out.
 */
const LAY = { come: 0.34, touch: 0.16 } as const;
/**
 * The sentence's timing over the pinned stretch: its first letter comes in
 * at the right edge at `IN` (before the pin: it is running as the block comes up),
 * and when its full stop reaches the middle of the screen (`REST`) the pin
 * ends and the block leaves (`OUT`). It moves at one pace with the scroll
 * and never stops: it goes on out to the left as the block leaves.
 */
const IN = -0.3;
const OUT = 1;
const REST = 0.5;
/** How much of the screen's width a tall screen shows (its right part). */
const TALL_WIDTH = 1080;
/** Prints and stickers are drawn this much larger there (the plane is small on a phone). */
const TALL_GROW = 1.45;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

type FoilSpec = WordsItem["foil"];
type Dims = { w: number; h: number };

/**
 * Each foil's own field of pearl (a token), drawn far larger than the
 * sticker so only a slow shift of hue crosses it.
 */
const PATTERN: Record<FoilSpec["pattern"] | "sheen", string> = {
  pearl: "inset-0 bg-[image:var(--words-foil-pearl)] bg-size-[340%_340%]",
  opal: "inset-0 bg-[image:var(--words-foil-opal)] bg-size-[300%_300%]",
  aurora: "inset-0 bg-[image:var(--words-foil-aurora)] bg-size-[240%_240%]",
  // The disc turns about the sticker's centre (and still covers its corners).
  disc: "-inset-1/4 bg-[image:var(--words-foil-disc)]",
  sheen: "inset-0 bg-[image:var(--words-foil-sheen)] bg-size-[320%_320%]",
};
const GLINT: Record<FoilSpec["glint"], string> = {
  slash: "bg-[image:var(--words-glint-slash)] bg-size-[300%_100%]",
  spot: "bg-[image:var(--words-glint-spot)] bg-size-[230%_230%]",
};

const maskOf = (src?: string) =>
  src
    ? {
        maskImage: `url(${src})`,
        maskSize: "contain",
        maskPosition: "center",
        maskRepeat: "no-repeat",
      }
    : {};

const TURN = Math.PI * 2;
/** Back and forth between the field's two ends (0 → 100 %): no edge of it ever shows. */
const sway = (v: number) => (50 + 50 * Math.sin(v * TURN)).toFixed(1);

/**
 * A layer of foil: the pearl sways across the sticker with the scroll, like
 * a card tilted in the hand (the disc turns instead). `blend` is how it
 * lies on what is under it; `mask` cuts it to a sticker's own outline.
 */
const Foil = ({
  sheen,
  phase,
  pattern,
  blend,
  mask,
}: {
  sheen: SpringValue<number>;
  phase: number;
  pattern: keyof typeof PATTERN;
  blend: string;
  mask?: string;
}) => (
  <span
    aria-hidden="true"
    style={maskOf(mask)}
    className={`pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] in-data-lite:hidden ${blend}`}
  >
    <animated.span
      style={
        pattern === "disc"
          ? {
              transform: sheen.to(
                (v) => `rotate(${((v * 0.6 + phase) * 360).toFixed(1)}deg)`,
              ),
            }
          : {
              backgroundPosition: sheen.to(
                (v) =>
                  `${sway(v * 0.8 + phase)}% ${sway(v * 0.55 + phase * 1.6 + 0.25)}%`,
              ),
            }
      }
      className={`absolute ${PATTERN[pattern]}`}
    />
  </span>
);

/** The glint: one soft light that crosses the sticker now and then. */
const Glint = ({
  sheen,
  phase,
  kind,
  mask,
}: {
  sheen: SpringValue<number>;
  phase: number;
  kind: FoilSpec["glint"];
  mask?: string;
}) => (
  <animated.span
    aria-hidden="true"
    style={{
      ...maskOf(mask),
      backgroundPosition: sheen.to((v) => {
        const x = 50 + 95 * Math.sin((v * 1.2 + phase * 1.7) * TURN);
        return kind === "spot"
          ? `${x.toFixed(1)}% ${(100 - x).toFixed(1)}%`
          : `${x.toFixed(1)}% 50%`;
      }),
    }}
    className={`pointer-events-none absolute inset-0 rounded-[inherit] bg-no-repeat mix-blend-screen in-data-lite:hidden ${GLINT[kind]}`}
  />
);

/** What a print or a sticker shows (both its laid half and its lifted one). */
const Face = ({
  item,
  sheen,
  phase,
}: {
  item: WordsItem;
  sheen: SpringValue<number>;
  phase: number;
}) => {
  const sizes = `${Math.round((item.w / SCREEN.width) * 100)}vw`;
  const { pattern, glint } = item.foil;
  if (item.kind === "fact")
    return (
      <span className="relative flex flex-col gap-1 overflow-hidden rounded-3xl bg-words-paper px-6 py-4 whitespace-nowrap text-words-paper-ink">
        <Foil
          sheen={sheen}
          phase={phase}
          pattern={pattern}
          blend="opacity-80 mix-blend-multiply"
        />
        <span className="relative font-hero text-words-fact leading-none">
          {item.value}
        </span>
        <span className="relative font-hero-text text-words-note leading-tight">
          {item.note}
        </span>
        <Glint sheen={sheen} phase={phase} kind={glint} />
      </span>
    );
  if (item.kind === "art")
    return (
      <span className="relative block size-full">
        <Image
          src={item.src}
          alt=""
          width={item.w}
          height={item.h}
          unoptimized={item.src.endsWith(".svg")}
          sizes={sizes}
          className="size-full object-contain"
        />
        <Foil
          sheen={sheen}
          phase={phase}
          pattern={pattern}
          blend="opacity-70 mix-blend-multiply"
          mask={item.src}
        />
        <Glint sheen={sheen} phase={phase} kind={glint} mask={item.src} />
      </span>
    );
  // A print: pearl on its paper border, a vivid sheen in soft light on the
  // photograph (it still reads), one glint over both.
  return (
    <span className="relative block size-full overflow-hidden rounded-sm bg-words-paper p-3">
      <Foil
        sheen={sheen}
        phase={phase}
        pattern={pattern}
        blend="opacity-90 mix-blend-multiply"
      />
      <span className="relative block size-full overflow-hidden">
        <Image
          src={item.src}
          alt=""
          fill
          sizes={sizes}
          className="object-cover"
        />
        <Foil
          sheen={sheen}
          phase={phase + 0.3}
          pattern="sheen"
          blend="opacity-60 mix-blend-soft-light"
        />
      </span>
      <Glint sheen={sheen} phase={phase} kind={glint} />
    </span>
  );
};

const CORNER: Record<WordsItem["from"], readonly [number, number]> = {
  tl: [0, 0],
  tr: [1, 0],
  br: [1, 1],
  bl: [0, 1],
};

/**
 * A sticker laid down from a corner, `v` of the way (0 → 1): the fold runs
 * across it from that corner to the opposite one. Behind the fold it is
 * pressed flat (`laid`); the rest is still lifted off the page (`lifted`),
 * turned up about the fold by `lift` degrees, and casts a shadow.
 */
const peel = ({ w, h }: Dims, from: WordsItem["from"], v: number) => {
  const [cx, cy] = CORNER[from];
  const ax = cx * w;
  const ay = cy * h;
  const len = Math.hypot(w, h) || 1;
  const dx = ((1 - 2 * cx) * w) / len;
  const dy = ((1 - 2 * cy) * h) / len;
  // How much of it is laid (the fold's way across), and how far it has come in.
  const f = clamp01((v - LAY.touch) / (1 - LAY.touch));
  const k = clamp01(v / LAY.come);
  const come = k * k * (3 - 2 * k);
  const fold = f * len;
  const corners: [number, number][] = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
  // The box cut by the fold line: the part on one side of it.
  const half = (sign: number) => {
    const side = (x: number, y: number) =>
      sign * ((x - ax) * dx + (y - ay) * dy - fold);
    const out: string[] = [];
    corners.forEach(([x, y], i) => {
      const [nx, ny] = corners[(i + 1) % 4];
      const a = side(x, y);
      const b = side(nx, ny);
      if (a <= 0) out.push(`${x.toFixed(1)}px ${y.toFixed(1)}px`);
      if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
        const t = a / (a - b);
        out.push(
          `${(x + (nx - x) * t).toFixed(1)}px ${(y + (ny - y) * t).toFixed(1)}px`,
        );
      }
    });
    return out.length > 2
      ? `polygon(${out.join(",")})`
      : "polygon(0 0,0 0,0 0)";
  };
  // Held up at first, lower as it goes on, the last of it eased down.
  const lift = 58 * (1 - f) ** 0.8;
  const rad = (lift * Math.PI) / 180;
  return {
    come,
    laid: half(1),
    lifted: half(-1),
    origin: `${(ax + dx * fold).toFixed(1)}px ${(ay + dy * fold).toFixed(1)}px`,
    turn: `perspective(900px) rotate3d(${(-dy).toFixed(3)},${dx.toFixed(3)},0,${(-lift).toFixed(2)}deg)`,
    // The shade on the lifted part, darkest at the fold (none before it
    // starts: the first paint matches the server, which has no colours parsed).
    shade:
      v <= 0.001
        ? "none"
        : `linear-gradient(${((Math.atan2(dx, -dy) * 180) / Math.PI).toFixed(1)}deg, transparent ${(f * 100).toFixed(1)}%, var(--words-fold) ${(f * 100 + 0.5).toFixed(1)}%, transparent ${(f * 100 + 35).toFixed(1)}%)`,
    shadow: Math.round(Math.sin(rad) * 500) / 1000,
    reach: `translate(${(dx * Math.sin(rad) * 22).toFixed(1)}px,${(dy * Math.sin(rad) * 22 + 8 * Math.sin(rad)).toFixed(1)}px)`,
  };
};

/**
 * One print or sticker, laid down with the scroll (`on`, 0 → 1) from a
 * corner: the pressed part grows across it while the rest, still held up,
 * folds down after it with its shadow under it. Scrolling back peels it off.
 */
const Sticker = ({
  item,
  on,
  sheen,
  phase,
  dims,
  index,
  setRef,
  tall,
}: {
  /** A tall screen's visible top and bottom edges (design px), or null. */
  tall: { top: number; bottom: number } | null;
  item: WordsItem;
  on: SpringValue<number>;
  sheen: SpringValue<number>;
  phase: number;
  dims: { current: Dims[] };
  index: number;
  setRef: (el: HTMLDivElement | null) => void;
}) => {
  const at = (v: number) => peel(dims.current[index], item.from, v);
  const shape =
    item.kind === "art"
      ? ""
      : item.kind === "fact"
        ? "rounded-3xl"
        : "rounded-sm";
  const mask = item.kind === "art" ? item.src : undefined;
  return (
    <animated.div
      ref={setRef}
      className="absolute"
      style={{
        left: tall ? item.tall.x : item.x,
        top: !tall
          ? item.y
          : item.tall.edge === "top"
            ? tall.top + item.tall.at * (TALL_BAND.top - tall.top)
            : tall.bottom - item.tall.at * (tall.bottom - TALL_BAND.bottom),
        // A fact sizes to its words; prints and stickers to the layout.
        width: item.kind === "fact" ? undefined : item.w,
        height: item.kind === "fact" ? undefined : item.h,
        // It comes in a little large and askew, fading up, then settles.
        opacity: on.to((v) => at(v).come),
        transform: on.to((v) => {
          const away = 1 - at(v).come;
          return `translate(-50%,-50%) rotate(${(item.rot + away * 7).toFixed(2)}deg) scale(${((tall ? TALL_GROW : 1) * (1 + away * 0.14)).toFixed(3)})`;
        }),
        visibility: on.to((v) => (v > 0.002 ? "visible" : "hidden")),
      }}
    >
      {/* The lifted part's shadow on the page. Its own layer (will-change), so Safari blurs it
          on the GPU instead of re-rasterising the blur with every frame the sentence moves:
          about half the block's dropped frames in desktop Safari (optimization pass 1). */}
      <animated.span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 blur-md will-change-transform"
        style={{
          opacity: on.to((v) => at(v).shadow),
          transform: on.to((v) => at(v).reach),
        }}
      >
        <animated.span
          className={`absolute inset-0 bg-words-shadow ${shape}`}
          style={{ ...maskOf(mask), clipPath: on.to((v) => at(v).lifted) }}
        />
      </animated.span>
      <animated.div
        className={item.kind === "fact" ? "relative" : "relative size-full"}
        style={{ clipPath: on.to((v) => at(v).laid) }}
      >
        <Face item={item} sheen={sheen} phase={phase} />
      </animated.div>
      <animated.div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          clipPath: on.to((v) => at(v).lifted),
          transformOrigin: on.to((v) => at(v).origin),
          transform: on.to((v) => at(v).turn),
        }}
      >
        <Face item={item} sheen={sheen} phase={phase} />
        <animated.span
          className={`pointer-events-none absolute inset-0 ${shape}`}
          style={{
            ...maskOf(mask),
            backgroundImage: on.to((v) => at(v).shade),
          }}
        />
      </animated.div>
    </animated.div>
  );
};

/**
 * The words block, after the line-up (2D, opaque: the scene rests under it).
 * The screen stands still: black, a green field with a fruit print, campaign
 * prints and a few foil stickers. A lime sentence runs along its track with
 * the scroll and never stops, first word first like a ticker: in from the
 * right edge, over the crest and through the valley, off at the left. Its
 * first word comes in just after the block pins. The prints stick on one by
 * one as the page scrolls (and come off again going back up).
 *
 * The robot form gets the sentence alone.
 */
export const WordsSection = () => {
  const robot = useRobot();
  const motionOff = useMotionOff();
  const section = useRef<HTMLElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const line = useRef<SVGTextElement>(null);
  const rail = useRef<SVGPathElement>(null);
  const along = useRef<SVGTextPathElement>(null);
  const [springs, api] = useSprings(ITEMS.length, () => ({ on: 0 }));
  const [{ sheen }, sheenApi] = useSpring(() => ({ sheen: 0 }));
  // Each print's own size (design px; a fact's from its words), for its fold.
  const dims = useRef<Dims[]>(ITEMS.map((item) => ({ w: item.w, h: item.h })));
  const held = useRef<(HTMLDivElement | null)[]>([]);
  const [tallView, setTallView] = useState<{
    top: number;
    bottom: number;
  } | null>(null);

  // The prints and stickers load and decode once the page has opened and is idle, not in the
  // scroll frame that reveals them (next/image is lazy). On a 4× phone, cold, the block dropped
  // 37 frames against 7 warm while six images arrived mid-scroll. Optimization pass 1.
  useEffect(() => {
    const el = section.current;
    if (!el) return;
    let idle = 0;
    const warm = () =>
      el.querySelectorAll("img").forEach((img) => {
        img.loading = "eager";
        img.decode().catch(() => {});
      });
    const go = () => {
      idle = window.requestIdleCallback
        ? window.requestIdleCallback(warm, { timeout: 3000 })
        : (setTimeout(warm, 1500) as unknown as number);
    };
    if (useKova.getState().ready) {
      go();
      return () => window.cancelIdleCallback?.(idle);
    }
    const stop = useKova.subscribe((st) => {
      if (!st.ready) return;
      stop();
      go();
    });
    return () => {
      stop();
      window.cancelIdleCallback?.(idle);
    };
  }, []);

  // Safari (desktop and iOS) and phones show the stickers without their foil and glint. The owner's call:
  // with the moving sentence, WebKit repaints every masked, blended foil layer each frame
  // (~4–5 % dropped frames in desktop Safari; without them, ideal). Optimization pass 1.
  useEffect(() => {
    const ua = navigator.userAgent;
    const safari = /safari/i.test(ua) && !/chrome|chromium|crios|fxios|edgios|android/i.test(ua);
    // Phones too (owner, 2026-12-18: simplify the phone): the first paint of the foil layers
    // cost a cold phone ~60 dropped frames as the block came in.
    if (safari || readTier().tier === "mobile") section.current?.setAttribute("data-lite", "");
  }, []);

  useEffect(() => {
    if (robot) return;
    const el = section.current;
    const frame = box.current;
    const plane = world.current;
    const text = line.current;
    const path = along.current;
    const curve = rail.current;
    if (!el || !frame || !plane || !text || !path || !curve) return;
    // The length along the track where it reaches a design x (it runs left
    // to right throughout).
    const total = curve.getTotalLength();
    const lengthAt = (x: number) => {
      let lo = 0;
      let hi = total;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        if (curve.getPointAtLength(mid).x < x) lo = mid;
        else hi = mid;
      }
      return lo;
    };
    const stuck = ITEMS.map(() => -1);
    // The sentence's length along the track, measured once the face is in.
    let run = 0;
    const measure = () => {
      try {
        run = text.getComputedTextLength();
      } catch {
        run = 0;
      }
      held.current.forEach((node, i) => {
        if (node?.offsetWidth)
          dims.current[i] = { w: node.offsetWidth, h: node.offsetHeight };
      });
    };
    let lastPlane = "";
    let lastEdges = "-";
    let lastOffset = "";
    let lastEnds = "";
    let startAt = 0;
    let endAt = 0;
    let raf = 0;
    const read = () => {
      raf = 0;
      const vw = frame.clientWidth;
      const vh = frame.clientHeight;
      if (!vw || !vh) return;
      // The screen, fitted whole and centred. Tall screens show its right part
      // (the crest and where the sentence comes in) larger.
      const tall = vw <= vh;
      const s = tall
        ? vw / TALL_WIDTH
        : Math.min(vw / SCREEN.width, vh / SCREEN.height);
      const x = tall ? vw - SCREEN.width * s : (vw - SCREEN.width * s) / 2;
      // A tall screen's visible edges in design px, for the prints' places.
      const edges = tall
        ? `${Math.round(SCREEN.height / 2 - vh / s / 2)},${Math.round(SCREEN.height / 2 + vh / s / 2)}`
        : "";
      if (edges !== lastEdges) {
        lastEdges = edges;
        const [top = 0, bottom = 0] = edges.split(",").map(Number);
        setTallView(tall ? { top, bottom } : null);
      }
      const t = `translate3d(${x.toFixed(1)}px,${((vh - SCREEN.height * s) / 2).toFixed(1)}px,0) scale(${s.toFixed(4)})`;
      if (t !== lastPlane) {
        plane.style.transform = t;
        lastPlane = t;
      }
      const r = el.getBoundingClientRect();
      // The sentence goes back along the track, first word leading.
      if (!run) measure();
      const pinned = Math.max(1, r.height - vh);
      const through = -r.top / pinned;
      const p = clamp01(through);
      const left = -x / s;
      const right = (vw - x) / s;
      // Both ends depend only on the viewport (and the sentence's length): searched once per size,
      // not every frame. 48 getPointAtLength calls a frame were ~60 % of this block's main-thread
      // time on a 4× phone (optimization pass 1).
      const ends = `${left.toFixed(2)},${right.toFixed(2)},${run}`;
      if (ends !== lastEnds) {
        lastEnds = ends;
        startAt = lengthAt(right + 40);
        endAt = lengthAt(left + (right - left) * REST) - run;
      }
      const start = startAt;
      const end = endAt;
      const offset = (
        start +
        ((end - start) * (through - IN)) / (OUT - IN)
      ).toFixed(1);
      if (offset !== lastOffset) {
        path.setAttribute("startOffset", offset);
        lastOffset = offset;
      }
      // The prints stick on through the pinned stretch, with the scroll; the
      // foil turns with it.
      sheenApi.start({ sheen: p, immediate: motionOff });
      let moved = false;
      const at = ITEMS.map((_, i) => {
        const v =
          Math.round(
            clamp01((p - STICK.first - i * STICK.gap) / STICK.span) * 200,
          ) / 200;
        if (v !== stuck[i]) moved = true;
        return v;
      });
      if (moved) {
        at.forEach((v, i) => (stuck[i] = v));
        api.start((i) => ({
          on: at[i],
          immediate: motionOff,
          config: STICK_SPRING,
        }));
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    read();
    void document.fonts.ready.then(() => {
      measure();
      onScroll();
    });
    // A new size can change a fact's width (its type scales with the
    // viewport): measure again, or its fold would cut it.
    const ro = new ResizeObserver(() => {
      measure();
      onScroll();
    });
    ro.observe(frame);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, [robot, motionOff, api, sheenApi]);

  if (robot)
    return (
      <section
        aria-labelledby="words-title"
        className="bg-words-ground px-6 py-24"
      >
        <h2
          id="words-title"
          className="font-mega text-hero-name-sm leading-display text-words-ink"
        >
          {words.sentence}
        </h2>
      </section>
    );

  return (
    <section
      ref={section}
      data-section="words"
      aria-labelledby="words-title"
      className="relative -mt-[85lvh] h-[480lvh] bg-words-ground"
    >
      <h2 id="words-title" className="sr-only">
        {words.sentence}
      </h2>
      <div ref={box} className="sticky top-0 h-lvh overflow-hidden">
        <div
          ref={world}
          aria-hidden="true"
          className="absolute top-0 left-0 origin-top-left"
        >
          {/* `decoding="async"`: Safari rasterises this 4100×2200 SVG (187 motifs) off the main
              thread instead of in the frame the block first paints: a 55–63 ms frame in about
              half of the cold Safari runs (optimization pass 1). next/image sets it already. */}
          {/* eslint-disable-next-line @next/next/no-img-element -- a flat SVG, no optimiser */}
          <img
            src={GROUND.src}
            alt=""
            decoding="async"
            width={GROUND.width}
            height={GROUND.height}
            className="absolute max-w-none"
            style={{
              left: GROUND.x,
              top: GROUND.y,
              width: GROUND.width,
              height: GROUND.height,
            }}
          />
          {ITEMS.map((item, i) => (
            <Sticker
              key={item.kind === "fact" ? item.value : item.src}
              item={item}
              on={springs[i].on}
              sheen={sheen}
              phase={i * 0.13}
              dims={dims}
              index={i}
              tall={tallView}
              setRef={(el) => {
                held.current[i] = el;
              }}
            />
          ))}
          <svg
            className="absolute top-0 left-0 overflow-visible"
            width="1"
            height="1"
          >
            <path ref={rail} id="words-track" d={TRACK} fill="none" />
            {/* The sentence off the track, unseen: its length. */}
            <text
              ref={line}
              visibility="hidden"
              className="font-mega whitespace-pre"
              fontSize={SENTENCE.size}
              style={{ letterSpacing: SENTENCE.tracking }}
            >
              {words.sentence}
            </text>
            <text
              className="fill-words-ink font-mega whitespace-pre"
              fontSize={SENTENCE.size}
              style={{ letterSpacing: SENTENCE.tracking }}
            >
              <textPath ref={along} href="#words-track" startOffset="100%">
                {words.sentence}
              </textPath>
            </text>
          </svg>
        </div>
      </div>
      {/* Black falls off into the scene below. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-full h-[40lvh] bg-linear-to-b from-words-ground to-transparent"
      />
    </section>
  );
};
