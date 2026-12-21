import { useEffect } from "react";
import { EASE, RM, count, tween } from "../lib/motion.js";
import { setDonut, setGauge } from "../lib/charts.js";

const rise = {
  opacity: 0,
  transform: "translateY(calc(var(--u)*14))",
  filter: "blur(6px)",
};

/**
 * The page intro (the reel's 0.45-1.45 s, mapped to t=0): plate fade-in, cards rise out of a blur,
 * markers drop in, the field outline draws, and every chart fills. It starts once the font and the
 * plate have loaded (2.5 s failsafe); the background loop starts 700 ms later. Under reduced motion it
 * jumps straight to the final state.
 */
export function useIntro(dom, showCurrent, ready) {
  useEffect(() => {
    const root = dom.plate.closest(".dash");
    const timers = [];
    let alive = true;
    let ran = false;

    function finalState() {
      dom.cAr.setAttribute("width", 182);
      dom.cBr.setAttribute("width", 182);
      setGauge(dom.ticks, dom.rate);
      dom.nG.textContent = dom.rate;
      setDonut(dom.arcs, 1, dom.portions);
      dom.lps.slice(0, 10).forEach((l) => {
        l.style.transform = "none";
      });
      showCurrent();
      dom.fieldLine.style.strokeDasharray = "none";
    }

    function intro() {
      if (RM) {
        root.classList.remove("intro");
        finalState();
        return;
      }
      const a = (el, delay, dur = 450, from = rise) =>
        el.animate(
          [from, { opacity: 1, transform: "none", filter: "blur(0)" }],
          { duration: dur, delay, easing: EASE, fill: "backwards" },
        );
      root.classList.remove("intro");
      dom.plate.animate(
        [
          { opacity: 0, transform: "scale(1.03)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 700, easing: EASE, fill: "backwards" },
      );
      a(dom.brand, 120);
      a(dom.user, 120);
      a(dom.rail, 150, 450, {
        opacity: 0,
        transform: "translateX(calc(var(--u)*14))",
        filter: "blur(6px)",
      });
      a(dom.ov, 120);
      a(dom.wo, 230);
      a(dom.msgs, 270);
      a(dom.var, 250);
      a(dom.bo, 290);
      dom.markers.forEach((m, i) =>
        m.animate(
          [
            { opacity: 0, transform: "translateY(calc(var(--u)*8))" },
            { opacity: 1, transform: "none" },
          ],
          {
            duration: 380,
            delay: i === 2 ? 650 : 350 + i * 50,
            easing: EASE,
            fill: "backwards",
          },
        ),
      );
      a(dom.chips, 650, 420, {
        opacity: 0,
        transform: "translateX(calc(var(--u)*10))",
        filter: "blur(4px)",
      });
      dom.fieldLine.style.strokeDasharray = "1 1";
      dom.fieldLine.animate(
        [
          { strokeDashoffset: 1, opacity: 0 },
          { strokeDashoffset: 0, opacity: 0.9 },
        ],
        { duration: 900, delay: 650, easing: EASE, fill: "both" },
      );
      // overview charts draw in
      tween(800, (p) => dom.cAr.setAttribute("width", 182 * p), 550);
      tween(800, (p) => dom.cBr.setAttribute("width", 182 * p), 620);
      dom.lps
        .slice(0, 10)
        .forEach((l, i) =>
          l.animate([{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], {
            duration: 600,
            delay: 550 + i * 40,
            easing: EASE,
            fill: "backwards",
          }),
        );
      tween(
        800,
        (p) => {
          setGauge(dom.ticks, dom.rate * p);
          dom.nG.textContent = Math.round(dom.rate * p);
        },
        620,
      );
      // donut + bars
      tween(800, (p) => setDonut(dom.arcs, p, dom.portions), 700);
      count(dom.nD, 0, dom.total, 0, 800, 700);
      dom.tip.style.opacity = 0;
      dom.barFills.forEach((b, i) =>
        b.animate([{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], {
          duration: 600,
          delay: 700 + i * 30,
          easing: EASE,
          fill: "backwards",
        }),
      );
      timers.push(
        setTimeout(() => {
          showCurrent();
          dom.tip.style.opacity = 1;
        }, 1350),
      );
    }

    const run = () => {
      if (!alive || ran) return;
      ran = true;
      intro();
      timers.push(setTimeout(ready, RM ? 0 : 700));
    };
    const img = dom.plate;
    Promise.all([
      document.fonts.ready,
      img.complete
        ? 0
        : new Promise((r) => {
            img.onload = img.onerror = r;
          }),
    ]).then(run);
    timers.push(setTimeout(run, 2500)); // failsafe
    timers.push(setTimeout(() => root.classList.remove("intro"), 3000));
    return () => {
      alive = false;
      timers.forEach(clearTimeout);
    };
  }, [dom, showCurrent, ready]);
}
