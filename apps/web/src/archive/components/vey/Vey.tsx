import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { art } from "../../lib/art";
import { prefersReducedMotion, watchVisible } from "../../lib/useNear";
import { PHOTOS, layoutTiles } from "./photos";
import { FAR, PERIOD, VeyScene } from "./scene";
import "./vey.css";

const BG = "#f8ecd8";
const NAV = ["archive", "chapters", "dashboard"];
/** a press held this long dives; shorter is a click (focus a photo, or a surge forward on empty space) */
const HOLD_MS = 170;
const TILE_COUNT = 100;

const pad = (n: number, w = 3) => String(Math.round(n)).padStart(w, "0");

export default function Vey({
  onRead,
}: {
  onRead: (photo: number, x: number, y: number) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hoverRef = useRef<HTMLDivElement>(null);
  const capRef = useRef<HTMLElement>(null);
  const statsRef = useRef<HTMLSpanElement>(null);
  const loadRef = useRef<HTMLElement>(null);
  const sceneRef = useRef<VeyScene | null>(null);
  const tiles = useMemo(() => layoutTiles(TILE_COUNT, PERIOD, FAR), []);
  const reduced = useMemo(() => prefersReducedMotion(), []);

  const [gl, setGl] = useState(true);
  const [loaded, setLoaded] = useState(0);
  const [intro, setIntro] = useState(!reduced);
  const [hover, setHover] = useState<number | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const [diving, setDiving] = useState(false);

  useEffect(() => {
    const root = rootRef.current!;
    const canvas = canvasRef.current!;
    let scene: VeyScene;
    try {
      scene = new VeyScene(
        canvas,
        tiles,
        PHOTOS.map((p) => art(p.slot)),
        BG,
        {
          onProgress: (l, t) => setLoaded(l / t),
          onHover: (i) => setHover(i),
          onFocusRect: (r) => {
            const cap = capRef.current;
            if (!cap || !r) return;
            const x = Math.max(12, Math.round(r.x));
            cap.style.transform = `translate(${x}px, ${Math.round(Math.min(r.y + r.h + 14, root.clientHeight - 84))}px)`;
            cap.style.maxWidth = `${Math.max(180, root.clientWidth - x - 12)}px`;
          },
          onStats: (passed, speed) => {
            if (statsRef.current)
              statsRef.current.textContent = `frames passed ${pad(passed)} · ${speed.toFixed(1)}×`;
          },
          onIntroDone: () => setIntro(false),
        },
        reduced,
      );
    } catch {
      queueMicrotask(() => {
        setGl(false);
        setIntro(false);
      });
      return;
    }
    sceneRef.current = scene;

    const size = () => {
      const r = root.getBoundingClientRect();
      scene.resize(r.width, r.height, window.devicePixelRatio || 1);
    };
    size();
    const ro = new ResizeObserver(size);
    let inView = false;
    const sweep = () => {
      const stage = root.closest(".archive")!;
      const max = stage.clientHeight - root.clientHeight;
      const active =
        inView &&
        !document.querySelector(".reader[open]") &&
        (max <= 0 || window.scrollY / max < 0.79);
      scene.setVisible(active);
      if (active) {
        scene.start();
        scene.setScroll(window.scrollY / window.innerHeight);
      }
    };
    window.addEventListener("scroll", sweep, { passive: true });
    window.addEventListener("resize", sweep);
    ro.observe(root);
    const unwatch = watchVisible(
      root,
      (v) => {
        inView = v;
        sweep();
      },
      0.01,
    );

    // pointer: tilt + hover everywhere; a held press dives; a click focuses a photo, puts it back, or surges forward
    let hold = 0;
    let dive = false;
    let downAt: [number, number] | null = null;
    const local = (e: PointerEvent) => {
      const r = root.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top, r.width, r.height];
    };
    const ndc = (x: number, y: number, w: number, h: number) => {
      const zoom =
        Number(getComputedStyle(root).getPropertyValue("--zoom")) || 1;
      return [((x / w) * 2 - 1) / zoom, ((y / h) * 2 - 1) / zoom] as const;
    };
    const restore = () => {
      scene.setFocus(null);
      setFocus(null);
      requestAnimationFrame(sweep);
    };
    const container = root.closest(".archive-photographs")!;
    container.addEventListener("restore-photo", restore);
    const onMove = (e: PointerEvent) => {
      const [x, y, w, h] = local(e);
      scene.pointer(...ndc(x, y, w, h));
      const lab = hoverRef.current;
      if (lab)
        lab.style.transform = `translate(${Math.round(x + 16)}px, ${Math.round(y + 18)}px)`;
      if (downAt && Math.hypot(x - downAt[0], y - downAt[1]) > 12 && !dive) {
        window.clearTimeout(hold);
        downAt = null;
      }
    };
    const onLeave = () => scene.pointerLeave();
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || (e.target as Element).closest("a, button")) return;
      const [x, y] = local(e);
      downAt = [x, y];
      window.clearTimeout(hold);
      hold = window.setTimeout(() => {
        if (sceneRef.current?.focus !== null) return;
        dive = true;
        scene.setDive(true);
        setDiving(true);
      }, HOLD_MS);
    };
    const onUp = (e: PointerEvent) => {
      window.clearTimeout(hold);
      if (dive) {
        dive = false;
        scene.setDive(false);
        setDiving(false);
        downAt = null;
        return;
      }
      if (!downAt || e.type === "pointercancel") {
        downAt = null;
        return;
      }
      downAt = null;
      const [x, y, w, h] = local(e);
      const hit = scene.pickAt(...ndc(x, y, w, h));
      if (scene.focus !== null) {
        scene.setFocus(null);
        setFocus(null);
      } else if (hit !== null) {
        scene.setFocus(hit);
        setFocus(hit);
        onRead(tiles[hit].photo, x / w, y / h);
        scene.setVisible(false);
      } else scene.surge();
    };
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !document.querySelector("dialog[open]") &&
        scene.focus !== null
      ) {
        scene.setFocus(null);
        setFocus(null);
      }
    };
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerleave", onLeave);
    root.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(hold);
      ro.disconnect();
      window.removeEventListener("resize", sweep);
      window.removeEventListener("scroll", sweep);
      unwatch();
      container.removeEventListener("restore-photo", restore);
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
      root.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey);
      scene.dispose();
      sceneRef.current = null;
    };
  }, [tiles, reduced, onRead]);

  // the loading counter eases toward the real progress
  useEffect(() => {
    let raf = 0;
    let shown = 0;
    const tick = () => {
      shown += (loaded * 100 - shown) * 0.14;
      if (Math.abs(loaded * 100 - shown) < 0.5) shown = loaded * 100;
      if (loadRef.current) loadRef.current.textContent = pad(shown);
      if (shown !== loaded * 100) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [loaded]);

  const hp = hover !== null ? PHOTOS[tiles[hover].photo] : null;
  const fp = focus !== null ? PHOTOS[tiles[focus].photo] : null;
  const fno = focus !== null ? tiles[focus].photo + 1 : 0;

  return (
    <div
      className="vy-root"
      ref={rootRef}
      data-intro={intro ? "" : undefined}
      data-ready={loaded >= 1 ? "" : undefined}
      data-hover={hover !== null && focus === null ? "" : undefined}
      data-focus={focus !== null ? "" : undefined}
      data-dive={diving ? "" : undefined}
      data-gl={gl ? "on" : "off"}
    >
      <canvas className="vy-canvas" ref={canvasRef} aria-hidden="true" />
      {!gl && (
        <div className="vy-fallback">
          {PHOTOS.slice(0, 9).map((p, i) => (
            <button
              key={p.slot}
              onClick={() => onRead(i, 0.5, 0.5)}
              aria-label={"Read about " + p.film}
            >
              <img src={art(p.slot)} alt="" style={{ ["--i" as string]: i }} />
            </button>
          ))}
        </div>
      )}

      <header className="vy-nav">
        <Link className="vy-mark" href="/" aria-label="Giftavo home">
          <img width={134} src="/Wordmark.png" alt="Giftavo" />
        </Link>
        <nav aria-label="Main">
          <ul>
            {NAV.map((n, i) => (
              <li key={n}>
                <a
                  href={["#gallery", "#chapters", "/dashboard/"][i]}
                  aria-current={i === 0 ? "page" : undefined}
                >
                  /{n}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <div className="vy-load" aria-hidden="true">
        loading <b ref={loadRef}>000</b>
      </div>

      <div className="vy-hover" ref={hoverRef} aria-hidden="true">
        {hp && (
          <span>
            {pad(tiles[hover!].photo + 1, 2)} · {hp.film.toLowerCase()} ↗
          </span>
        )}
      </div>

      <figure className="vy-cap" ref={capRef} aria-live="polite">
        {fp && (
          <>
            <figcaption>
              No. {pad(fno, 2)} — {fp.title}
            </figcaption>
            <span>
              {fp.year} · {fp.film}
            </span>
          </>
        )}
      </figure>

      <a className="vy-down" href="#chapters">
        <b>↓</b> Explore 12 chapters
      </a>
      <footer className="vy-meta">
        <p>giftavo / the holiday archive</p>
        <p>
          <span ref={statsRef}>frames passed 000 · 1.0×</span>
        </p>
      </footer>
    </div>
  );
}
