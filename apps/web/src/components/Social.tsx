"use client";
import { useRef, useState, useEffect } from "react";
import { animated, useSpring, useTrail } from "@react-spring/web";
import { createPortal } from "react-dom";

export function GiftReveal() {
  const [open, set] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => set(true), 390);
    return () => clearTimeout(timer);
  }, []);
  const box = useSpring({
    from: { scale: 0.35, y: 28, rotate: -18 },
    to: { scale: 1, y: 0, rotate: 0 },
    config: { tension: 325, friction: 12 },
  });
  const lid = useSpring({
    y: open ? -46 : 0,
    x: open ? -23 : 0,
    rotate: open ? -18 : 0,
    config: { tension: 240, friction: 12 },
  });
  const spark = useTrail(12, {
    from: { p: 0 },
    to: { p: open ? 1 : 0 },
    config: { tension: 360, friction: 17 },
  });
  return (
    <animated.div
      className="gift-reveal"
      aria-hidden
      style={{ ...box, width: 172, margin: "auto" }}
    >
      <svg viewBox="0 0 200 185" style={{ width: "100%", overflow: "visible" }}>
        <defs>
          <linearGradient id="foil" x2="1" y2=".24">
            <stop stopColor="#f6be65" />
            <stop offset=".5" stopColor="#ffe6aa" />
            <stop offset="1" stopColor="#b57435" />
          </linearGradient>
          <linearGradient id="wrap">
            <stop stopColor="#961f37" />
            <stop offset=".6" stopColor="#d2464d" />
            <stop offset="1" stopColor="#892739" />
          </linearGradient>
        </defs>
        {spark.map(({ p }, i) => {
          const a = i * 2.4;
          return (
            <animated.path
              key={i}
              transform={p.to(
                (v) =>
                  "translate(" +
                  (100 + v * Math.cos(a) * (54 + i * 6)) +
                  " " +
                  (94 + v * (Math.sin(a) * 62 - 27)) +
                  ") rotate(" +
                  (v * 142 + i * 31) +
                  ") scale(" +
                  v +
                  ")",
              )}
              d="M0 -9L2 -2 7 0 2 2 0 9 -2 2 -7 0 -2 -2Z"
              fill={i % 3 ? "#f6c777" : "#fff3d7"}
            />
          );
        })}
        <rect x="47" y="101" width="106" height="70" fill="url(#wrap)" rx="5" />
        <path d="M90 101h20v70H90Z" fill="url(#foil)" />
        <animated.g style={{ ...lid, transformOrigin: "100px 100px" }}>
          <path
            d="M100 93C20 82 74 23 100 93C126 23 180 82 100 93"
            fill="none"
            stroke="url(#foil)"
            strokeWidth="8"
          />
          <rect
            x="39"
            y="87"
            width="122"
            height="27"
            fill="url(#wrap)"
            rx="5"
          />
          <path d="M90 87h20v27H90Z" fill="url(#foil)" />
        </animated.g>
      </svg>
    </animated.div>
  );
}
const paths = {
  X: "M18.9 2H22l-7.22 8.25L23.25 22h-6.64l-5.18-6.78L5.5 22H2.35l7.61-8.69L1.83 2h6.8l4.68 6.2L18.9 2zm-1.12 18h1.84L7.62 3.9H5.65L17.78 20z",
  GitHub:
    "M12 .7a11.5 11.5 0 0 0-3.63 22.41c.57.1.78-.25.78-.55v-2.14c-3.19.69-3.86-1.35-3.86-1.35-.52-1.32-1.27-1.67-1.27-1.67-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.02 1.75 2.69 1.24 3.34.95.1-.74.4-1.25.73-1.54-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.04 0 0 .97-.31 3.16 1.18a11 11 0 0 1 5.75 0c2.19-1.49 3.16-1.18 3.16-1.18.63 1.58.23 2.75.11 3.04.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.25 5.67.42.36.78 1.06.78 2.14v3.16c0 .3.21.66.79.55A11.5 11.5 0 0 0 12 .7Z",
  Telegram:
    "M21.94 3.52c.97-.37 1.82.24 1.54 1.52l-3.54 16.67c-.27 1.17-.97 1.46-1.96.91l-5.39-4-2.61 2.53c-.29.29-.53.53-1.08.53l.39-5.5L19.3 7.13c.44-.39-.1-.6-.68-.21L6.26 14.7.94 13.03c-1.16-.37-1.18-1.16.24-1.71Z",
};
export function Social() {
  const [network, change] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (network) ref.current?.showModal();
  }, [network]);
  return (
    <div className="social">
      {Object.entries(paths).map(([n, d]) => (
        <button type="button" key={n} aria-label={n} onClick={() => change(n)}>
          <svg viewBox="0 0 24 24" width="18" height="18">
            <path fill="currentColor" d={d} />
          </svg>
        </button>
      ))}
      {network &&
        createPortal(
          <dialog
            data-lenis-prevent=""
            className="gf-socialmodal"
            ref={ref}
            onClose={() => change("")}
            aria-label={network + " coming soon"}
            onClick={(e) => {
              if (e.target === e.currentTarget) ref.current?.close();
            }}
          >
            <div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => ref.current?.close()}
              >
                ×
              </button>
              <GiftReveal />
              <small>GIFTAVO ON {network.toUpperCase()}</small>
              <h2>Coming soon</h2>
              <p>We’re putting the finishing touches on our {network} page.</p>
            </div>
          </dialog>,
          document.body,
        )}
    </div>
  );
}
