"use client";

// 📖 Docs: obsidian/frontend/can-scene.md → "UI"

import { useEffect, useState } from "react";

import { useRobot } from "@/components/common/robot-view";
import { brand } from "@/data/kova";
import { encoreProgress, STOPPED } from "@/lib/kova/scene/encore";
import { useKova } from "@/lib/kova/store";

import { HeroHeader } from "./hero-header";

/**
 * The page's one header: the hero's black tab (`hero-header.tsx`), fixed at
 * the top from the hero to the footer. It used to hand over to a bar after
 * the line-up; the user wants the new header to stay all the way down.
 */
export const SiteChrome = () => {
  const robot = useRobot();
  const ready = useKova((s) => s.ready);
  // Short phones (360 × 640): with the order sheet up there is no room for
  // the stopped can between the header and the sheet, so the header steps
  // aside while the sheet is up (iteration 12).
  const sheetUp = useKova(
    (s) =>
      s.section === "order" &&
      s.orderExit < 0.05 &&
      encoreProgress(s.orderEnter, s.orderProgress) >= STOPPED - 0.03,
  );
  const [short, setShort] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(SHORT_PORTRAIT);
    const read = () => setShort(mq.matches);
    read();
    mq.addEventListener("change", read);
    return () => mq.removeEventListener("change", read);
  }, []);
  const shown = robot || (ready && !(short && sheetUp));

  return (
    <>
      <h1 className="sr-only">
        {brand.name} • {brand.tagline}
      </h1>
      <div data-hero-ui="" className="pointer-events-none fixed inset-x-0 top-0 z-30">
        <HeroHeader shown={shown} />
      </div>
    </>
  );
};

/** A short portrait screen: the header steps aside for the order sheet. */
export const SHORT_PORTRAIT = "(max-height: 46rem) and (max-aspect-ratio: 9/10)";
