"use client";

// 📖 Docs: obsidian/frontend/components/kova-footer.md

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";

import { useRobot } from "@/components/common/robot-view";
import { brand, footer, disclosure, FLAVOURS } from "@/data/kova";
import { useMotionOff } from "@/hooks/use-motion-off";
import { Social } from "@/components/Social";
import { readTier } from "@/lib/kova/device";
import { useKova } from "@/lib/kova/store";
import { watchContext } from "@/lib/scene/webgl-context";

import { VolumeKey } from "./hero-button";

/** How long the page must rest before the footer scene is built ahead of time (ms). */
const QUIET_MS = 1500;
import { FOOT_BUTTON, heroVars } from "./hero-kit";

/** The key is the lime of the block's words, whatever flavour is chosen (user, 2026-12-17). */
const FOOT_TONE = { "--accent": "var(--words-ink)" } as CSSProperties;

/** Phones take the stacked layout (the `stack` variant in globals.css). */
const STACK = "not all and (min-width: 40rem) and (min-aspect-ratio: 9/10)";
/** The share of the screen the footer fills before the pieces fly in. */
const ENTER_SHARE = 0.55;

/**
 * The footer (2026-12-15, Figma "KOVA Footer 17"): one black screen. The
 * newsletter's title is the giant type — a small white lead over COLD / ONES
 * in lime, slanted — and the ingredients float round it in zero gravity
 * (`footer-float.ts`: the scene's own 3D pieces, some behind the type, some
 * before it; the pointer pushes them away). Under it the promise, the field
 * and the key, then the links and the legal line in one row.
 */
export const SiteFooter = () => {
  const router = useRouter();
  const chosen = useKova((s) => s.orderFlavour);
  const host = useRef<HTMLElement>(null);
  const giant = useRef<HTMLSpanElement>(null);
  return (
    <footer
      ref={host}
      data-kova-footer=""
      data-hero-ui=""
      style={heroVars(chosen)}
      className="relative z-10 flex min-h-lvh w-full flex-col items-center overflow-hidden bg-background text-hero-ink"
    >
      <Float host={host} giant={giant} />
      {/* The header's height, then the type centred in what is left above
          the promise: the same air over it as under it. (Measured on the ink: the
          lead's letters start 13 px into their line, the giant's end 19 px
          above theirs, so the top pad is 12 px deeper than the bottom.) */}
      <div aria-hidden="true" className="h-13.5 shrink-0" />
      <div className="relative z-10 flex flex-1 flex-col items-center justify-center pt-9 pb-6">
        <h2
          id="newsletter-title"
          className="flex flex-col items-center text-center font-mega uppercase"
        >
          <span className="text-foot-lead leading-hero normal-case">
            {footer.lead}
          </span>
          <span
            ref={giant}
            className="flex -skew-x-12 flex-col items-center text-foot-giant leading-crush text-words-ink"
          >
            {footer.giant.map((line) => (
              <span key={line}>{line}</span>
            ))}
          </span>
        </h2>
      </div>

      <div className="relative z-30 flex w-full flex-col items-center px-6 font-hero-text">
        <p className="text-center text-hero-body leading-hero text-muted">
          Who would you like to surprise?
        </p>
        <form
          className="mt-4 flex items-center gap-3 stack:w-full stack:max-w-105 stack:flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            const name = String(
              new FormData(e.currentTarget).get("recipient") || "",
            );
            try {
              sessionStorage.setItem("giftavo.recipient", name.trim());
            } catch {}
            router.push("/dashboard/?new=" + FLAVOURS[chosen].id);
          }}
        >
          <input
            name="recipient"
            type="text"
            aria-label="Recipient name"
            maxLength={42}
            autoComplete="off"
            placeholder="Recipient name (optional)"
            className="h-13.5 w-80 max-w-full rounded-pill border border-hero-slit bg-white/5 px-5 font-hero-text text-hero-note focus:border-hero-ink"
          />
          <VolumeKey
            active={chosen}
            shape={FOOT_BUTTON}
            label="Create a gift"
            type="submit"
            tone={FOOT_TONE}
            className="h-13.5 w-44 font-hero text-hero-body"
          />
        </form>
        <p className="gf-legal">
          {disclosure} Value can fall. Eligibility restrictions apply. Designed
          for Robinhood Chain. Giftavo is independent and unaffiliated with
          Robinhood.
        </p>
      </div>

      <div className="relative z-30 flex w-full items-center justify-between gap-8 px-20 pt-2 pb-6.5 font-hero-text text-hero-note stack:flex-col stack:gap-3 stack:px-6 stack:pt-6 stack:pb-[max(calc(var(--spacing)*6),env(safe-area-inset-bottom))]">
        <nav aria-label="Footer">
          <ul className="flex flex-wrap gap-x-6 gap-y-2 stack:justify-center">
            {footer.columns.flatMap((col) =>
              col.links.map((l) => (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    className="text-muted transition-colors duration-[var(--duration-fast)] ease-entrance hover:text-hero-ink"
                  >
                    {l.label}
                  </Link>
                </li>
              )),
            )}
          </ul>
        </nav>
        <Social />
        <p className="text-subtle stack:text-center">© 2026 {brand.name}</p>
      </div>
    </footer>
  );
};

/**
 * The floating ingredients: two canvases, one under the giant type and one
 * over it, built when the footer comes near and run while it shows. Not in
 * the robot form or without WebGL (the type stands alone); reduced motion
 * draws them still. A lost context rebuilds the pair on fresh canvases.
 */
const Float = ({
  host,
  giant,
}: {
  host: RefObject<HTMLElement | null>;
  giant: RefObject<HTMLSpanElement | null>;
}) => {
  const robot = useRobot();
  const flat = useKova((s) => s.flat);
  const motionOff = useMotionOff();
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const [life, setLife] = useState(0);
  const off = robot || flat;

  useEffect(() => {
    const el = host.current;
    const type = giant.current;
    const b = back.current;
    const f = front.current;
    if (off || !el || !type || !b || !f) return;
    let gone = false;
    let near = false;
    let shown = false;
    // Most of the footer on screen: the pieces fly in (and park again once
    // it has wholly gone). A rebuild after a lost context keeps them home.
    let half = false;
    let float: Awaited<
      ReturnType<typeof import("@/lib/kova/footer-float").createFooterFloat>
    > | null = null;
    let lists: typeof import("@/lib/kova/footer-float") | null = null;
    const stack = window.matchMedia(STACK);

    const layout = () => {
      if (!float || !lists) return;
      const r = el.getBoundingClientRect();
      const t = type.getBoundingClientRect();
      float.layout({
        width: r.width,
        height: r.height,
        box: { x: t.left - r.left, y: t.top - r.top, w: t.width, h: t.height },
        pieces: stack.matches ? lists.FLOAT_STACK : lists.FLOAT_DESKTOP,
        stack: stack.matches,
      });
    };

    const build = async () => {
      const mod = await import("@/lib/kova/footer-float");
      if (gone) return;
      const made = await mod.createFooterFloat({
        host: el,
        back: b,
        front: f,
        tier: readTier().tier,
        motionOff,
        parked: !(life > 0 && half),
      });
      if (gone) {
        made.dispose();
        return;
      }
      lists = mod;
      float = made;
      layout();
      // Programs and the atlas before the first draw (optimization pass 1).
      await made.warm();
      if (gone) return;
      float.run(shown);
      if (half) float.enter();
    };

    // Built a screen ahead; run only while any of it shows.
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.target === el && e.isIntersecting && !near) {
            near = true;
            void build();
          }
        }
      },
      { rootMargin: "100% 0px" },
    );
    const vis = new IntersectionObserver((entries) => {
      shown =
        entries.some((e) => e.isIntersecting) &&
        document.visibilityState === "visible";
      float?.run(shown);
      if (!entries.some((e) => e.isIntersecting)) float?.leave();
    });
    const enter = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const now =
            e.intersectionRect.height >= ENTER_SHARE * window.innerHeight ||
            e.intersectionRatio >= ENTER_SHARE;
          if (now && !half) float?.enter();
          half = now;
        }
      },
      { threshold: Array.from({ length: 21 }, (_, i) => i / 20) },
    );
    io.observe(el);
    vis.observe(el);
    enter.observe(el);
    // Or earlier: under the loader, once the main scene stands (`built`, the page is still held),
    // or later in a pause (1.5 s without scroll). Then the two contexts, the programs and the
    // first draw never land in a scroll frame (built a screen ahead, they cost 100–200 ms by the
    // order block). A visitor, or the scroll test, scrolls right after the loader opens, so a pause
    // alone was not enough on the host (optimization pass 1).
    let still = performance.now();
    const moved = () => (still = performance.now());
    window.addEventListener("scroll", moved, { passive: true });
    const early = window.setInterval(() => {
      if (near) return window.clearInterval(early);
      const { built, ready } = useKova.getState();
      const underLoader = built && !ready;
      if (!underLoader && (!ready || performance.now() - still < QUIET_MS))
        return;
      window.clearInterval(early);
      near = true;
      void build();
    }, 500);
    const onVisibility = () => {
      shown = document.visibilityState === "visible" && shown;
      float?.run(shown && document.visibilityState === "visible");
    };
    document.addEventListener("visibilitychange", onVisibility);
    const ro = new ResizeObserver(layout);
    ro.observe(el);
    ro.observe(type);
    stack.addEventListener("change", layout);
    const lost = () => setLife((n) => n + 1);
    const stopB = watchContext(b, (e) => e === "lost" && lost());
    const stopF = watchContext(f, (e) => e === "lost" && lost());

    return () => {
      gone = true;
      window.clearInterval(early);
      window.removeEventListener("scroll", moved);
      io.disconnect();
      vis.disconnect();
      enter.disconnect();
      ro.disconnect();
      stack.removeEventListener("change", layout);
      document.removeEventListener("visibilitychange", onVisibility);
      stopB();
      stopF();
      float?.dispose();
    };
  }, [host, giant, off, motionOff, life]);

  if (off) return null;
  return (
    <>
      <canvas
        key={`back-${life}`}
        ref={back}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 size-full"
      />
      <canvas
        key={`front-${life}`}
        ref={front}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-20 size-full"
      />
    </>
  );
};
