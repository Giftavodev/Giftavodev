"use client";

// 📖 Docs: obsidian/frontend/can-scene.md → "Stepping"

import { useEffect } from "react";

import { FEATURES } from "@/data/kova";
import { useMotionOff } from "@/hooks/use-motion-off";
import { useScroll } from "@/hooks/smooth-scroll/use-scroll";
import { activeFromScroll, LAST_STOP, stepTo } from "@/lib/kova/nav";
import { useKova, type KovaSection } from "@/lib/kova/store";


/**
 * The page → scene bridge. On scroll it reads where the hero, Zero and
 * range sections sit and publishes the active flavour, the section that
 * owns the scene, the range row's progress and whether the opaque sections
 * below cover the canvas. It also owns the keys (← → step, Enter open,
 * Esc back, ↑ ↓ through the features) and locks the scroll in the room,
 * where a deliberate scroll down (or a swipe up) pulls the room back and,
 * past `PULL`, goes back to the range like the button does.
 */

/**
 * The room's scroll (iteration 13, user request; ADR-0044). The room has no
 * scrollable content, so the wheel and the swipe walk the ingredient tour:
 * the front, then the four label blocks. **One gesture = one stop**:
 * - `wheel`: px of delta, one way, that make a gesture an intent (a mouse
 *   notch is ~100, a trackpad flick passes it in its first frames);
 * - `quietMs`: a gap this long ends a gesture;
 * - `minGapMs`: at least this long between two stops, so each transition
 *   is seen (a mouse spun fast steps about twice a second);
 * - after a stop the rest of its gesture is swallowed: trackpad inertia only
 *   decays, so it never steps again. A delta that grows again (`fresh`) is
 *   a new push and counts once `minGapMs` has passed;
 * - `swipe`: share of the viewport height a finger travels for one stop
 *   (one stop per touch).
 * Past the last stop, a new gesture down is the pull to leave (`PULL`).
 */
const STEP = {
  wheel: 28,
  quietMs: 200,
  minGapMs: 560,
  fresh: 1.6,
  swipe: 0.07,
} as const;

/**
 * The pull to leave, after the last ingredient (iteration 8, moved to the
 * end of the tour in iteration 13):
 * - `wheel`: px of downward delta to commit (≈ 3 mouse notches, a short
 *   trackpad flick);
 * - `swipe`: share of the viewport height a finger travels up to commit;
 * - `releaseMs`: a pause this long under the threshold lets go (the pull
 *   springs back);
 * - after a commit the gesture's tail is swallowed so trackpad inertia
 *   can't scroll the page (the scroll is the active flavour): until
 *   `tailGapMs` of quiet, a delta that grows again (a new, deliberate push:
 *   inertia only decays) or `tailMaxMs` at most.
 */
const PULL = {
  wheel: 280,
  swipe: 0.16,
  releaseMs: 200,
  tailGapMs: 220,
  tailMaxMs: 4000,
} as const;

/** Moves through the tour from the keys, the wheel and the swipe alike. */
const LAST_FEATURE = FEATURES.length - 1;

export const ScrollDriver = () => {
  useEffect(() => {
    let raf = 0;
    // The sections' places in the document, measured once and again only when a size changes.
    // Reading five rects every scroll frame forced a layout right after the words block moved
    // its sentence: ~260 ms of every 7 s in that block on a 4× phone (optimization pass 1).
    let boxes: Map<string, { top: number; height: number }> | null = null;
    const SECTIONS = ["hero", "zero", "range", "order", "words"];
    const rect = (name: string): { top: number; bottom: number; height: number } | null => {
      if (!boxes) {
        const made = new Map<string, { top: number; height: number }>();
        let all = true;
        for (const n of SECTIONS) {
          const r = document.querySelector<HTMLElement>(`[data-section='${n}']`)?.getBoundingClientRect();
          if (r) made.set(n, { top: r.top + window.scrollY, height: r.height });
          else all = false;
        }
        // A section not mounted yet: measure again next frame rather than cache its absence.
        if (!all) {
          const b = made.get(name);
          return b ? { top: b.top - window.scrollY, bottom: b.top - window.scrollY + b.height, height: b.height } : null;
        }
        boxes = made;
      }
      const b = boxes.get(name);
      if (!b) return null;
      const top = b.top - window.scrollY;
      return { top, bottom: top + b.height, height: b.height };
    };
    const sizes = new ResizeObserver(() => {
      boxes = null;
      onScroll();
    });
    sizes.observe(document.body);
    for (const n of SECTIONS) {
      const el = document.querySelector(`[data-section='${n}']`);
      if (el) sizes.observe(el);
    }
    // Each pinned scene is measured in large viewport heights. Preserve the
    // current scene on rotation, even when the browser clamps the old scroll
    // position. Showing browser controls or the keyboard alone leaves vh intact.
    let lastHeroHeight = 0;
    let lastY = 0;
    let atEnd = false;
    let pageHeight = 0;
    const read = () => {
      raf = 0;
      const vh = window.innerHeight;
      const probe = vh * 0.5;
      if (!boxes) pageHeight = document.documentElement.scrollHeight;
      let hero = rect("hero");
      if (hero?.height && lastHeroHeight && hero.height !== lastHeroHeight && lastY > 0) {
        const top = atEnd ? pageHeight : (lastY * hero.height) / lastHeroHeight;
        const lenis = useScroll.getState().lenis;
        if (lenis) {
          lenis.resize();
          lenis.scrollTo(top, { immediate: true, force: true });
        } else window.scrollTo({ top, behavior: "instant" });
        hero = rect("hero");
      }
      lastHeroHeight = hero?.height ?? 0;
      lastY = Math.max(0, window.scrollY);
      atEnd = lastY + vh >= pageHeight - 2;
      const zero = rect("zero");
      const range = rect("range");
      const order = rect("order");
      const wordsBox = rect("words");
      // The order section (iteration 11) owns the scene from the moment its
      // top shows at the bottom edge (the cans fly in under the editorial
      // as it leaves) until its bottom has gone.
      const orderShown = order ? order.top < vh && order.bottom > 0 : false;
      let section: KovaSection = "below";
      if (hero && hero.bottom > probe) section = "hero";
      else if (zero && zero.bottom > probe) section = "zero";
      else if (range && range.bottom > probe) section = "range";
      else if (orderShown) section = "order";
      const progress = range
        ? Math.min(1, Math.max(0, -range.top / Math.max(1, range.height - vh)))
        : 0;
      // The opaque campaign sections and the footer cover the canvas
      // whenever neither the range nor the order section shows.
      // The words block covers it too, from the moment its opaque ground fills the
      // screen. It overlaps the range's end by 85lvh, so waiting for the range to
      // leave drew ~0.85 screens of scroll under the blue (optimization pass 1).
      const wordsCover = wordsBox ? wordsBox.top <= 0 && wordsBox.bottom >= vh : false;
      const covered = range ? (range.bottom <= 0 || wordsCover) && !orderShown : false;
      // The giant type assembles over the Zero section's first 0.8 screens.
      const zeroProgress = zero
        ? Math.min(1, Math.max(0, (vh * 0.5 - zero.top) / (vh * 0.8)))
        : 0;
      // The flight's launch: the range rising from the bottom edge to the
      // top (the smoke blows apart, the cans leave the Zero stage).
      const rangeEnter = range
        ? Math.min(1, Math.max(0, 1 - range.top / Math.max(1, vh)))
        : 0;
      // The range's bottom leaving (the scene scrolls away with the page).
      const rangeExit = range
        ? Math.min(1, Math.max(0, (vh - range.bottom) / Math.max(1, vh)))
        : 0;
      const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
      // The words block coming up over the line-up (it overlaps the range's
      // end): the scene's picture rises with its top edge.
      const wordsEnter = wordsBox ? clamp01((vh - wordsBox.top) / Math.max(1, vh)) : 0;
      // From the last flavour's stop to the line where Zero takes over.
      const heroExit = hero ? clamp01((vh - hero.bottom) / (vh - probe)) : 0;
      const orderEnter = order ? clamp01(1 - order.top / Math.max(1, vh)) : 0;
      const orderProgress = order
        ? clamp01(-order.top / Math.max(1, order.height - vh))
        : 0;
      const orderExit = order
        ? clamp01((vh - order.bottom) / Math.max(1, vh))
        : 0;
      const state = useKova.getState();
      state.setSection({
        orderEnter,
        orderProgress,
        orderExit,
        rangeExit,
        wordsEnter,
        heroExit,
        section,
        rangeProgress: progress,
        covered,
        zeroProgress,
        rangeEnter,
      });
      if (state.mode === "carousel") {
        // A flavour past the stops stays while the page rests on the last
        // one. Scrolled on, Zero takes the stage from it: the scene asks for
        // that once it can be done unseen (`HAND` in create-scene.ts); with
        // no scene, or far past the stage, it is done here.
        const off = state.active > LAST_STOP;
        const i = section === "hero" ? activeFromScroll() : null;
        if (off && section !== "hero" && (state.flat || section !== "zero")) state.handOver();
        else if (i !== null && (!off || i < LAST_STOP)) state.setActive(i);
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    const onResize = () => {
      boxes = null;
      onScroll();
    };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      sizes.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  // Keys.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']"))
        return;
      const state = useKova.getState();
      if (state.section !== "hero") return;
      if (state.mode === "room") {
        if (e.key === "Escape") {
          e.preventDefault();
          state.back();
        } else if (e.key === "ArrowDown" || e.key === "ArrowRight") {
          // The same stop as a scroll or a click: no wrap, no leaving.
          e.preventDefault();
          state.stepFeature(1);
        } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
          e.preventDefault();
          state.stepFeature(-1);
        }
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        stepTo(state.active + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepTo(state.active - 1);
      } else if (e.key === "Enter" && !target?.closest("button, a")) {
        e.preventDefault();
        state.open();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The room holds the page still; going back releases it. Not the
  // starter's `useScroll().stop()`: that pins <html> to 100% height, which
  // resets the scroll — and the scroll *is* the active flavour here. The
  // held wheel / touch moves are the scroll-down-to-leave gesture (`PULL`).
  const mode = useKova((s) => s.mode);
  const motionOff = useMotionOff();
  useEffect(() => {
    if (mode !== "room") return;
    const lenis = useScroll.getState().lenis;
    lenis?.stop();
    const store = useKova.getState;
    // Reduced motion: no pull cue, the commit alone.
    const cue = (p: number) => store().setRoomPull(motionOff ? 0 : p);
    let committed = false;
    let release = 0;
    const commit = () => {
      committed = true;
      window.clearTimeout(release);
      store().back();
    };

    // Wheel: gesture state.
    let acc = 0; // this gesture's delta toward a stop
    let pull = 0; // the pull to leave (px), past the last stop
    let lastT = -Infinity; // the last wheel event
    let lastAbs = 0; // its size
    let locked = false; // this gesture has spent its stop
    let peak = 0; // the locked gesture's largest delta so far
    let decaying = false; // … and it has fallen well below that peak
    let stepT = -Infinity; // the last stop
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (committed || e.ctrlKey) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
      const d = e.deltaY * unit;
      const abs = Math.abs(d);
      // The event's own time, not the handler's: a long frame delivers a
      // queue of inertia events late, and must not read as a pause.
      const now = e.timeStamp;
      const quiet = now - lastT > STEP.quietMs;
      lastT = now;
      // Pulling: this gesture belongs to the pull until it lets go.
      if (pull > 0) {
        pull = Math.max(0, pull + d);
        // Pushed back to nothing: the pull ends, the rest of this gesture
        // must not step back a stop.
        if (pull === 0) {
          locked = true;
          peak = abs;
          decaying = false;
        }
        window.clearTimeout(release);
        release = window.setTimeout(() => {
          pull = 0;
          locked = true; // its inertia must not start a stop
          peak = lastAbs;
          decaying = false;
          cue(0);
        }, PULL.releaseMs);
        if (pull >= PULL.wheel) commit();
        else cue(pull / PULL.wheel);
        lastAbs = abs;
        return;
      }
      if (locked) {
        // A gesture ramps up, peaks, then its inertia only decays. A delta
        // that jumps up *after* the decay began is a new push.
        if (abs > peak) peak = abs;
        else if (abs < peak * 0.6) decaying = true;
        const fresh = decaying && abs > lastAbs * STEP.fresh + 8;
        lastAbs = abs;
        if (!quiet && !(fresh && now - stepT > STEP.minGapMs)) return;
        locked = false;
        acc = 0;
      }
      lastAbs = abs;
      if (quiet || Math.sign(d) !== Math.sign(acc)) acc = 0;
      acc += d;
      if (Math.abs(acc) < STEP.wheel || now - stepT < STEP.minGapMs) return;
      const dir = acc > 0 ? 1 : -1;
      acc = 0;
      locked = true;
      peak = abs;
      decaying = false;
      if (dir > 0 && store().feature >= LAST_FEATURE) {
        // The end of the tour: a new gesture down starts the pull.
        locked = false;
        pull = Math.max(1, d);
        cue(pull / PULL.wheel);
        release = window.setTimeout(() => {
          pull = 0;
          locked = true;
          peak = lastAbs;
          decaying = false;
          cue(0);
        }, PULL.releaseMs);
        return;
      }
      // The front going back: nothing happens (never closes the room).
      if (store().stepFeature(dir)) stepT = now;
    };

    // Touch: one stop per touch; a touch that starts on the last stop and
    // travels up is the pull.
    let touchY: number | null = null;
    let touchDone = false;
    let touchPull = false;
    const onTouchStart = (e: TouchEvent) => {
      touchY = e.touches.length === 1 ? e.touches[0].clientY : null;
      touchDone = false;
      touchPull = store().feature >= LAST_FEATURE;
    };
    const onTouchMove = (e: TouchEvent) => {
      e.preventDefault();
      if (committed || touchY === null || touchDone) return;
      const up = (touchY - e.touches[0].clientY) / window.innerHeight;
      if (touchPull && up > 0) {
        const p = up / PULL.swipe;
        if (p >= 1) commit();
        else cue(p);
        return;
      }
      if (Math.abs(up) < STEP.swipe) {
        if (touchPull) cue(0);
        return;
      }
      touchDone = true;
      cue(0);
      store().stepFeature(up > 0 ? 1 : -1);
    };
    const onTouchEnd = () => {
      touchY = null;
      if (!committed) cue(0);
    };
    const blockKeys = (e: KeyboardEvent) => {
      if ([" ", "PageDown", "PageUp", "Home", "End"].includes(e.key))
        e.preventDefault();
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd);
    window.addEventListener("touchcancel", onTouchEnd);
    window.addEventListener("keydown", blockKeys);
    return () => {
      window.clearTimeout(release);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("keydown", blockKeys);
      store().setRoomPull(0);
      if (!committed) {
        lenis?.start();
        return;
      }
      // Left by the gesture: swallow its tail (inertia, the finger still
      // moving) before the page may scroll again.
      const started = performance.now();
      let gap = 0;
      const done = () => {
        window.clearTimeout(gap);
        window.removeEventListener("wheel", swallow);
        window.removeEventListener("touchmove", swallow);
        window.removeEventListener("touchend", done);
        lenis?.start();
      };
      let last = Infinity;
      const swallow = (e: Event) => {
        const d = e instanceof WheelEvent ? Math.abs(e.deltaY) : 0;
        const fresh = d > last * 1.5 + 4;
        last = Math.min(last, d || last);
        if (fresh || performance.now() - started > PULL.tailMaxMs) {
          done();
          return;
        }
        e.preventDefault();
        window.clearTimeout(gap);
        gap = window.setTimeout(done, PULL.tailGapMs);
      };
      gap = window.setTimeout(done, PULL.tailGapMs);
      window.addEventListener("wheel", swallow, { passive: false });
      window.addEventListener("touchmove", swallow, { passive: false });
      window.addEventListener("touchend", done);
    };
  }, [mode, motionOff]);

  return null;
};
