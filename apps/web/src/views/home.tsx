import {ScrollLayout} from "@/layouts/scroll-layout";
import {ReducedMotion} from "@/components/common/reduced-motion";
import {AdaptiveGrid} from "@/components/common/grid";
// 📖 Docs: obsidian/frontend/can-scene.md

import { RobotProvider, RobotView } from "@/components/common/robot-view";
import { SiteFooter } from "@/components/kova/footer";
import { HeroOverlay } from "@/components/kova/hero-overlay";
import { KovaLoader } from "@/components/kova/kova-loader";
import { KovaStage } from "@/components/kova/kova-stage";
import { OrderSection } from "@/components/kova/order";
import { RangeSection } from "@/components/kova/range-section";
import { RoomOverlay } from "@/components/kova/room-overlay";
import { ScrollDriver } from "@/components/kova/scroll-driver";
import { ZeroSection } from "@/components/kova/sections";
import { SiteChrome } from "@/components/kova/site-chrome";
import { WordsSection } from "@/components/kova/words-section";
import { STEP_VH, STOPS } from "@/lib/kova/nav";

/**
 * KOVA home — a Server Component composing client leaves.
 *
 * The 3D stage is fixed behind the page; the hero is one screen plus one
 * scroll step per extra flavour, its chrome sticky; Zero and the range row
 * are transparent sections over the scene. Then the words block, and the
 * order section, transparent again — the cans fly back in on their drums
 * and one stands in the middle of the order panel; the footer closes it
 * (the campaign and FAQ blocks were removed on 2026-12-15). The robot form gets the same content at
 * rest, with a static studio instead of the WebGL scene.
 */
export const HomeView = ({ robot = false }: { robot?: boolean }) => {
  const heroVh = 100 + (STOPS - 1) * STEP_VH * 100;
  return (
    <ScrollLayout><AdaptiveGrid/><ReducedMotion/><RobotProvider robot={robot}>
      {robot && <RobotView />}
      <KovaStage />
      <KovaLoader />
      <SiteChrome />
      <ScrollDriver />
      <main className="pointer-events-none relative z-10 w-full">
        <section
          id="top"
          data-section="hero"
          aria-label="Stock Token gifts"
          className="relative"
          style={{ height: `${heroVh}vh` }}
        >
          <div className="sticky top-0 h-lvh">
            <HeroOverlay />
          </div>
        </section>
        <ZeroSection />
        <RangeSection />
        <WordsSection />
        <OrderSection />
      </main>
      <div className="pointer-events-auto relative z-10 w-full">
        <SiteFooter />
      </div>
      <RoomOverlay />
    </RobotProvider></ScrollLayout>
  );
};
