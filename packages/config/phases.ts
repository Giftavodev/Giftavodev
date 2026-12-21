/**
 * The phase switch (owner decision N-026, Overview 15 Rollout). One setting, GIFTAVO_PHASE, opens the gift formats, the
 * card choices, the email-code guard and the gift limit for the whole stack. The API refuses what a phase has not
 * opened and the web app shows it in the design's disabled style. Exits are never switched: a claim, cancel, refund,
 * extend, withdrawal or queued-card cancel works in every phase (Backend 0).
 *
 * Unset: "all" on the test chains (everything on, for testing) and "1" on mainnet (the private beta).
 */
export type Phase = {
  /** The phase name as set: "1" to "5" or "all". */
  name: string;
  formats: { single: boolean; bundle: boolean; monthly: boolean; chipin: boolean };
  /** Spend as card (the whole gift) and Split (part card, part stock). Spend also needs CARD_SPEND on. */
  spend: boolean;
  split: boolean;
  /** The email-code guard on new gifts. A gift that already has a guard can always be claimed. */
  guard: boolean;
  /** Gift limit in USD cents for a new gift, pot or monthly amount (the registry's own limits still apply). */
  giftMinCents: number;
  giftMaxCents: number;
};

const P1: Omit<Phase, "name"> = {
  formats: { single: true, bundle: false, monthly: false, chipin: false },
  spend: false,
  split: false,
  guard: false,
  giftMinCents: 1_000,
  giftMaxCents: 10_000,
};
const P2: Omit<Phase, "name"> = { ...P1, spend: true, split: true, guard: true, giftMaxCents: 25_000 };
const P3: Omit<Phase, "name"> = {
  ...P2,
  formats: { single: true, bundle: true, monthly: true, chipin: true },
  giftMaxCents: 100_000,
};

/** Overview 15: 1 private beta ($100, Single, Keep), 2 public opening (Spend, Split, guard, $250), 3 formats ($1,000).
 *  Phases 4 and 5 add the token and the channels; the gift side stays as phase 3. */
export const PHASES: Record<string, Omit<Phase, "name">> = { "1": P1, "2": P2, "3": P3, "4": P3, "5": P3, all: P3 };

export function phaseSetting(network: "local" | "testnet" | "mainnet", v = process.env.GIFTAVO_PHASE): Phase {
  const name = v === undefined || v === "" ? (network === "mainnet" ? "1" : "all") : v;
  const p = PHASES[name];
  if (!p) throw new Error(`GIFTAVO_PHASE must be 1, 2, 3, 4, 5 or all (got ${v})`);
  return { name, ...structuredClone(p) };
}

/** USD cents from 6-decimal USDG. */
export const centsOf = (usdg: bigint): bigint => usdg / 10_000n;
