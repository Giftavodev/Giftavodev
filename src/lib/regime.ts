/**
 * The shared regime library (Backend 5 price-svc; B1): the same rules and the same test vectors as the contract.
 *   - guard 5 (age and exchange calendar) is packages/config/calendar.ts `regime`, the very function whose vectors the
 *     forge suite replays against the registry and router (contracts/calendar/us-equities-24x5.json);
 *   - guards 2 to 4 (sequencer, the token's pause flag, the multiplier window) are mirrored line by line from
 *     SwapRouter._guards; when any of them would stop a swap the label is PAUSED (SPEC_NOTES S-021);
 *   - guard 1 (registry status) decides the direction: buys need ACTIVE, sells any canonical status (S-011).
 * Labels: LIVE, HELD, PAUSED, STALE. "In PAUSED or STALE buy and sell are disabled and Keep remains" (Backend 5).
 */
import { regime as ageRegime, isOpen, type Closure } from "../../packages/config/calendar.ts";
import { MONITORING } from "../../packages/config/limits.ts";

export type Label = "LIVE" | "HELD" | "PAUSED" | "STALE";
export type Status = "NONE" | "ACTIVE" | "BUY_PAUSED" | "RETIRED";
export const STATUS: Status[] = ["NONE", "ACTIVE", "BUY_PAUSED", "RETIRED"];

export type RegimeInput = {
  now: number;
  status: Status;
  // null: no feed set, guard 2 is skipped (N-018); "unreadable": a feed is set and reverted (the router reverts too)
  sequencer: { answer: bigint; startedAt: number } | "unreadable" | null;
  sequencerGrace: number;
  pauseFlag: boolean | null; // null: unreadable
  effectiveAt: number;
  multiplierWindow: number;
  feed: { answer: bigint; updatedAt: number } | null; // null: the feed reverted
  liveMaxAge: number;
  maxHeldAge: number;
  openHours: bigint;
  closures: Closure[];
};

export type RegimeResult = {
  label: Label;
  /** why the label is PAUSED or STALE, in plain words for the status page */
  reason: string | null;
  open: boolean;
  age: number | null;
  buy: boolean;
  sell: boolean;
};

export function computeRegime(i: RegimeInput): RegimeResult {
  const open = isOpen(i.now, i.openHours, i.closures);
  const canonical = i.status !== "NONE";
  const done = (label: Label, reason: string | null, age: number | null): RegimeResult => {
    const swaps = label === "LIVE" || label === "HELD";
    return { label, reason, open, age, buy: swaps && i.status === "ACTIVE", sell: swaps && canonical };
  };
  // guard 2: sequencer up, and for the grace period, when a feed is set; skipped while none is set (N-018), exactly as
  // SwapRouter._guards
  if (i.sequencer === "unreadable") return done("PAUSED", "sequencer feed unreadable", null);
  if (i.sequencer) {
    if (i.sequencer.answer !== 0n) return done("PAUSED", "sequencer down", null);
    if (i.sequencer.startedAt === 0 || i.now - i.sequencer.startedAt < i.sequencerGrace) {
      return done("PAUSED", "sequencer back up, inside its grace period", null);
    }
  }
  // guard 3: the token's pause flag (unreadable counts as up)
  if (i.pauseFlag === null) return done("PAUSED", "pause flag unreadable", null);
  if (i.pauseFlag) return done("PAUSED", "the issuer's price pause flag is up", null);
  // guard 4: multiplier window, both sides of effectiveAt
  if (i.now + i.multiplierWindow >= i.effectiveAt && i.now <= i.effectiveAt + i.multiplierWindow) {
    return done("PAUSED", "inside the multiplier change window", null);
  }
  // guard 5: age and calendar
  if (!i.feed || i.feed.answer <= 0n || i.feed.updatedAt === 0 || i.feed.updatedAt > i.now) {
    return done("STALE", "the price feed gave no usable answer", null);
  }
  const age = i.now - i.feed.updatedAt;
  const r = ageRegime(i.now, i.feed.updatedAt, i.liveMaxAge, i.maxHeldAge, open);
  return done(r, r === "STALE" ? "the last price is older than the held limit" : null, age);
}

/** Guard 6: USD (18 decimals) per 1e18 raw. The multiplier is applied once, never twice (Backend 0 law 4). */
export function referencePrice(answer: bigint, feedDecimals: number, embedded: boolean, uiMultiplier: bigint): bigint {
  const p = answer * 10n ** BigInt(18 - feedDecimals);
  return embedded ? p : (p * uiMultiplier) / 10n ** 18n;
}

/** Gap between two prices in basis points of the second. */
export function gapBps(a: bigint, b: bigint): number {
  if (b === 0n) return Number.POSITIVE_INFINITY;
  const d = a > b ? a - b : b - a;
  return Number((d * 10_000n) / b);
}

/** Double-apply sentinel (Backend 10): a gap above 2% between the feed reference and the pool, outside HELD, pages
 *  and tightens. HELD is excluded because a held price is expected to drift from the pool while markets are closed. */
export const SENTINEL_GAP_BPS = MONITORING.sentinelGapBps;
export function sentinelFires(label: Label, refPrice: bigint, poolPrice: bigint): boolean {
  return label !== "HELD" && gapBps(refPrice, poolPrice) > SENTINEL_GAP_BPS;
}
