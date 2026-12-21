export const RM =
  typeof window !== "undefined" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

export const EASE = "cubic-bezier(.22,1,.36,1)";
export const ease = (t) => 1 - Math.pow(1 - t, 3);
export const fmt = (v, d) =>
  d ? v.toFixed(d) : Math.round(v).toLocaleString("en-US");
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export const SMALL_QUERY =
  "(max-width:990px),(max-aspect-ratio:6/5),(max-height:635px)";
export const isSmall = () => matchMedia(SMALL_QUERY).matches;

// rAF tween: calls fn with the eased progress (0..1) for dur ms after delay ms; instant under reduced motion
export function tween(dur, fn, delay = 0) {
  return new Promise((r) => {
    if (RM) {
      fn(1);
      return r();
    }
    let t0 = null;
    const f = (now) => {
      if (t0 === null) t0 = now + delay;
      const p = Math.min(1, Math.max(0, (now - t0) / dur));
      fn(ease(p));
      if (p < 1) requestAnimationFrame(f);
      else r();
    };
    requestAnimationFrame(f);
  });
}

// counts an element's text from a to b with d decimals
export const count = (el, a, b, d, dur = 800, delay = 0) =>
  tween(
    dur,
    (p) => {
      el.textContent = fmt(a + (b - a) * p, d);
    },
    delay,
  );
