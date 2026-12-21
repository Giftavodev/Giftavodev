import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { Icon } from "../vendor/Icon";
const ITEMS = [
  ["Overview", "layout-grid"],
  ["Send a gift", "gift"],
  ["Inbox", "inbox"],
  ["Sent gifts", "send"],
  ["Wallet", "wallet-cards"],
  ["Activity", "chart-no-axes-combined"],
  ["Settings", "settings"],
].map(([label, icon]) => ({
  label,
  icon:
    icon === "gift" ? (
      <img className="rail-gift" src="/boxes/wrap.webp" alt="" />
    ) : (
      <Icon name={icon} />
    ),
}));
const PILL =
  "absolute left-0 right-0 top-0 h-[calc(var(--u)*51)] rounded-[calc(var(--u)*20)] small:w-[min(12vw,46px)] small:h-[43px] small:right-auto";

export default function Rail({ dom, small, onSection, active, unread }) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(false);
  const act = useRef(null);
  const hi = useRef(null);
  const items = useRef([]);

  // slide a pill onto a row: down the column on desktop, along the dock on the stacked layout
  const place = useCallback(
    (el, li) => {
      el.style.transform = small
        ? `translateX(${li.offsetLeft}px)`
        : `translateY(${li.offsetTop}px)`;
    },
    [small],
  );

  useLayoutEffect(() => {
    const placeActive = () => place(act.current, items.current[active]);
    placeActive();
    addEventListener("resize", placeActive);
    return () => removeEventListener("resize", placeActive);
  }, [active, small, place]);

  const select = (i) => {
    setOpen(false);
    setHover(false);
    onSection(i);
  };

  return (
    <nav
      ref={(el) => dom.setRail(el)}
      id="rail"
      aria-label="Sections"
      onMouseEnter={() => {
        if (!small) setOpen(true);
      }}
      onMouseLeave={() => {
        setOpen(false);
        setHover(false);
      }}
      className={`rv absolute top-[calc(var(--u)*97)] right-[calc(var(--u)*15)] p-[calc(var(--u)*7)] rounded-[calc(var(--u)*31)] bg-[rgba(26,22,21,.91)] border border-line backdrop-blur-[14px] [transition:width_.3s_var(--ease-soft)] overflow-hidden z-6 small:top-auto small:bottom-[14px] small:right-auto small:left-auto small:w-auto small:p-[5px] ${
        open ? "w-[calc(var(--u)*196)]" : "w-[calc(var(--u)*63)]"
      }`}
    >
      <ul className="relative small:flex">
        <li
          ref={act}
          role="presentation"
          className={`${PILL} bg-accent [transition:transform_.3s_var(--ease-soft)]`}
        />
        <li
          ref={hi}
          role="presentation"
          className={`${PILL} bg-[rgba(255,232,200,.10)] [transition:transform_.14s_var(--ease-soft),opacity_.2s,background_.25s] ${hover ? "opacity-100" : "opacity-0"}`}
        />
        {ITEMS.map((item, i) => (
          <li
            key={item.label}
            ref={(el) => {
              items.current[i] = el;
            }}
            data-i={i}
            role="button"
            tabIndex={0}
            aria-label={item.label}
            title={item.label}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                select(i);
              }
            }}
            onMouseEnter={(e) => {
              setHover(true);
              place(hi.current, e.currentTarget);
            }}
            onClick={() => select(i)}
            className={`relative z-1 flex items-center gap-[calc(var(--u)*13)] h-[calc(var(--u)*51)] pl-[calc(var(--u)*13)] rounded-[calc(var(--u)*20)] cursor-pointer whitespace-nowrap small:w-[min(12vw,46px)] small:h-[43px] small:p-0 small:justify-center [&>svg]:w-[calc(var(--u)*22)] [&>svg]:h-[calc(var(--u)*22)] [&>svg]:flex-none ${
              i === active ? "text-ink" : "text-sand"
            }`}
          >
            {item.icon}
            {i === 2 && unread && (
              <i className="absolute left-[calc(var(--u)*29)] top-[calc(var(--u)*13)] w-[calc(var(--u)*7)] h-[calc(var(--u)*7)] rounded-[50%] bg-[#ff9a3d]" />
            )}
            <span
              className={`text-[length:max(12px,calc(var(--u)*14.5))] small:hidden ${
                open
                  ? "opacity-100 [transform:none] [transition:opacity_.2s_.12s,transform_.3s_var(--ease-soft)_.12s]"
                  : "opacity-0 [transform:translateX(calc(var(--u)*-6))] [transition:opacity_.2s,transform_.3s_var(--ease-soft)]"
              }`}
            >
              {item.label}
            </span>
          </li>
        ))}
      </ul>
    </nav>
  );
}
