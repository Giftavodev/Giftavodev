"use client";
import Reader from "./Reader";
import { useEffect, useRef, useState, useCallback } from "react";
import dynamic from "next/dynamic";
const Vey = dynamic(() => import("@/archive/components/vey/Vey"), {
  ssr: false,
});

export default function Journey() {
  const [selection, change] = useState(null);
  const openPhoto = useCallback((photo, x, y) => {
    // Each photograph leads to a relevant book, with the clicked photo as its plate.
    const book = [3, 4, 3, 5, 2, 4, 9, 3, 4, 8, 10, 2, 4, 10, 1, 3, 0, 1, 1, 7][
      photo
    ];
    change({ index: book, photo: "photo" + photo, x, y, from: "gallery" });
  }, []);
  const close = () => {
    shelf.current?.contentWindow?.postMessage(
      { closeBook: true, index: selection.index },
      location.origin,
    );
    if (selection.from === "gallery")
      gallery.current?.dispatchEvent(new Event("restore-photo"));
    change(null);
  };
  const wrap = useRef(null),
    gallery = useRef(null),
    shelf = useRef(null);
  useEffect(() => {
    const hero = gallery.current,
      film = shelf.current,
      root = wrap.current;
    const reduced = matchMedia("(prefers-reduced-motion:reduce)");
    let raf = 0,
      progress = 0,
      goal = 0,
      on = false,
      running = false,
      last = 0;
    film.inert = true;
    function announce() {
      film.contentWindow?.postMessage(
        { shelfVisible: running },
        location.origin,
      );
    }
    function sample() {
      const range = Math.max(
        1,
        root.parentElement.offsetHeight - root.offsetHeight,
      );
      const t = Math.min(1, Math.max(0, scrollY / range));
      goal = reduced.matches
        ? t > 0.66
          ? 1
          : 0
        : Math.min(1, Math.max(0, (t - 0.44) / 0.45));
      if (!raf) raf = requestAnimationFrame(draw);
    }
    function resize() {
      if (on)
        window.scrollTo({
          top: root.parentElement.offsetHeight,
          behavior: "instant",
        });
      sample();
    }
    function draw(now) {
      raf = 0;
      const dt = last ? Math.min(now - last, 50) : 16;
      last = now;
      progress +=
        (goal - progress) * (reduced.matches ? 1 : 1 - Math.exp(-dt / 87));
      if (Math.abs(goal - progress) < 0.0005) progress = goal;
      const k = progress * progress * (3 - 2 * progress);
      // Only the photos move towards the camera. Keep the frame controls on screen.
      hero.style.setProperty("--zoom", String(1 + 0.4 * k));
      hero.style.opacity = String(1 - Math.min(1, k * 1.56));
      film.style.transform =
        "translateY(" + (1 - k) * 45 + "%) scale(" + (0.77 + 0.23 * k) + ")";
      film.style.opacity = String(Math.min(1, Math.max(0, (k - 0.19) * 1.3)));
      if (running !== k > 0.001) {
        running = k > 0.001;
        announce();
      }
      hero.inert = k > 0.6;
      if (on !== k > 0.84) {
        on = k > 0.84;
        film.inert = !on;
        film.style.pointerEvents = on ? "auto" : "none";
        if (
          on &&
          !document.querySelector("dialog.reader[open]") &&
          location.hash === "#chapters"
        )
          film.focus({ preventScroll: true });
      }
      if (goal !== progress) raf = requestAnimationFrame(draw);
      else last = 0;
    }
    function message(e) {
      if (e.source !== film.contentWindow || e.origin !== location.origin)
        return;
      if (
        Number.isInteger(e.data?.readBook) &&
        e.data.readBook >= 0 &&
        e.data.readBook < 12
      ) {
        change({
          index: e.data.readBook,
          x: e.data.x,
          y: e.data.y,
          from: "shelf",
        });
      }
      if (
        e.data === "gallery-up" &&
        on &&
        !document.querySelector("dialog.reader[open]")
      ) {
        const offset = innerHeight * 0.99;
        window.scrollBy({
          top: -offset,
          behavior: reduced.matches ? "instant" : "smooth",
        });
      }
    }
    const initial = Number(new URLSearchParams(location.search).get("book"));
    if (initial >= 1 && initial <= 12 && Number.isInteger(initial)) {
      queueMicrotask(() => change({ index: initial - 1, from: "shelf" }));
      history.replaceState(null, "", "/archive/#chapters");
    }
    if (location.hash === "#chapters")
      root.parentElement
        .querySelector("#chapters")
        .scrollIntoView({ behavior: "instant" });
    sample();
    announce();
    film.addEventListener("load", announce);
    window.addEventListener("message", message);
    window.addEventListener("scroll", sample, { passive: true });
    window.addEventListener("resize", resize);
    reduced.addEventListener("change", sample);
    return () => {
      cancelAnimationFrame(raf);
      film.removeEventListener("load", announce);
      window.removeEventListener("message", message);
      window.removeEventListener("scroll", sample);
      window.removeEventListener("resize", resize);
      reduced.removeEventListener("change", sample);
    };
  }, []);
  return (
    <>
      {" "}
      <div className="archive-stage" ref={wrap}>
        <section
          aria-label="Photographs"
          className="archive-photographs"
          ref={gallery}
        >
          <Vey onRead={openPhoto} />
        </section>
        <iframe
          ref={shelf}
          className="archive-shelf"
          title="Gift archive chapters"
          src="/chapters.html"
        />
      </div>{" "}
      {selection && (
        <Reader selection={selection} change={change} close={close} />
      )}{" "}
    </>
  );
}
